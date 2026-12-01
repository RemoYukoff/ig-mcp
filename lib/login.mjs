// Login con usuario y contraseña, como la pantalla de inicio de sesión de la
// app de Android (capturado el 2026-12-01, Instagram 446.0.0.0.17). Da una
// sesión nueva sin emulador. Es el flujo CAA/Bloks actual: el endpoint viejo
// (/api/v1/accounts/login/) está retirado y responde needs_upgrade.
//
//   1. POST /api/v1/launcher/mobileconfig/ sin sesión → headers
//      ig-set-x-mid y ig-set-password-encryption-{key-id,pub-key}.
//   2. POST .../bloks.caa.login.process_client_data_and_redirect/ → devuelve
//      el "aac" (CAA_ACCOUNT_ACCESS_CONTEXT) que el login necesita.
//   3. POST /api/v1/attestation/create_android_keystore/ → challenge_nonce
//      para el header X-IG-Attest-Params del login.
//   4. La contraseña se cifra como "#PWD_INSTAGRAM:4:<unix>:<base64>":
//      [1][key id][iv 12][largo RSA, 2 bytes LE][clave AES cifrada con RSA
//      PKCS#1 v1.5][tag GCM 16][contraseña con AES-256-GCM, AAD = <unix>].
//   5. POST .../bloks.caa.login.async.send_login_request/ con aac + nonce.
//      La respuesta es un payload de Bloks: adentro va un literal JSON con
//      login_response (el usuario) y headers (IG-Set-Authorization, etc.).
//
// Si la cuenta ya tenía sesión se reusa su dispositivo (ids y user-agent):
// para Instagram es el mismo teléfono que vuelve a entrar.
//
// Dos cosas fuera de lo normal, las dos nativas de Node (sin librerías):
// - La huella TLS tiene que parecerse a la de la app (TLS 1.3, un solo cipher,
//   X25519/P-256, sin extensiones de TLS 1.2). Con el TLS por defecto de
//   OpenSSL el edge de Meta corta el send_login_request con un 429 de cuerpo
//   vacío. Ver subzeroid/instagrapi#2852 y #2862.
// - No se usa fetch: agrega sec-fetch-mode y sin sesión Instagram responde
//   400 "SecFetch Policy violation".

import http2 from 'node:http2';
import zlib from 'node:zlib';
import { randomUUID, randomBytes, randomInt, publicEncrypt, createCipheriv, constants } from 'node:crypto';

const API = 'https://i.instagram.com';
const APP_ID = '567067343352427';
const VERSION = '446.0.0.0.17';
const VERSION_CODE = '1053765402';
const BLOKS = '49c8709194ee1d04c2c3afe39209a02a520c181a91aed21561b31b17abd459a9';
// Teléfono que se declara cuando la cuenta no tenía sesión.
const NEW_DEVICE = { manufacturer: 'Google', model: 'Pixel 7', android_version: 34, android_release: '14' };
const userAgent = (d) =>
  `Instagram ${VERSION} Android (${d.android_version}/${d.android_release}; 420dpi; 1080x2400; ${d.manufacturer}/${d.manufacturer.toLowerCase()}; ${d.model}; panther; panther; en_US; ${VERSION_CODE})`;

// Headers fijos de la app (no dependen de la cuenta).
const APP_HEADERS = {
  'accept-language': 'en-US',
  'x-bloks-is-layout-rtl': 'false',
  'x-bloks-prism-button-version': 'INDIGO_PRIMARY_BORDERED_SECONDARY',
  'x-bloks-prism-colors-enabled': 'true',
  'x-bloks-prism-extended-palette-gray': 'true',
  'x-bloks-prism-extended-palette-indigo': 'true',
  'x-bloks-prism-extended-palette-polish-enabled': 'true',
  'x-bloks-prism-extended-palette-red': 'true',
  'x-bloks-prism-extended-palette-rest-of-colors': 'true',
  'x-bloks-prism-font-enabled': 'true',
  'x-bloks-prism-indigo-link-version': '1',
  'x-bloks-version-id': BLOKS,
  'x-fb-client-ip': 'True',
  'x-fb-connection-type': 'WIFI',
  'x-fb-server-cluster': 'True',
  'x-ig-app-id': APP_ID,
  'x-ig-app-locale': 'en_US',
  'x-ig-bloks-serialize-payload': 'true',
  'x-ig-capabilities': '3brTv10=',
  'x-ig-connection-type': 'WIFI',
  'x-ig-device-locale': 'en_US',
  'x-ig-mapped-locale': 'en_US',
  'x-ig-timezone-offset': String(-new Date().getTimezoneOffset() * 60),
  'x-fb-http-engine': 'Tigon/MNS/TCP',
  'accept-encoding': 'gzip, deflate',
};
// Headers de la sesión vieja que no se reusan: los da el login nuevo.
const SESSION_HEADERS = /^(authorization|ig-u-|ig-intended-user-id|x-ig-www-claim)/i;

// Opciones TLS que imitan el ClientHello de la app: TLS 1.3 con un solo cipher,
// X25519/P-256, y secureOptions que apaga las extensiones de TLS 1.2 que
// OpenSSL mete igual (NO_EXTENDED_MASTER_SECRET | NO_TICKET | NO_ENCRYPT_THEN_MAC;
// Node no exporta la primera). Sin esto, send_login_request da 429 con cuerpo vacío.
const TLS = {
  ALPNProtocols: ['h2'], minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3',
  ciphers: 'TLS_AES_128_GCM_SHA256', ecdhCurve: 'X25519:P-256',
  sigalgs: 'ecdsa_secp256r1_sha256:ecdsa_secp384r1_sha384:rsa_pss_rsae_sha256',
  secureOptions: 0x1 | 0x4000 | 0x80000,
  settings: { headerTableSize: 65536, enablePush: false, maxConcurrentStreams: 1000, initialWindowSize: 6291456, maxHeaderListSize: 262144 },
};

// Una sola sesión HTTP/2 para todo el flujo de login (como la app).
let session = null;
function connect() {
  if (session && !session.closed && !session.destroyed) return session;
  session = http2.connect(API, TLS);
  session.on('error', () => { session = null; });
  session.on('close', () => { session = null; });
  return session;
}
function closeSession() { session?.close(); session = null; }

function decode(buf, enc) {
  try {
    if (enc === 'gzip') return zlib.gunzipSync(buf).toString();
    if (enc === 'deflate') return zlib.inflateSync(buf).toString();
    if (enc === 'zstd' && zlib.zstdDecompressSync) return zlib.zstdDecompressSync(buf).toString();
    if (enc === 'br') return zlib.brotliDecompressSync(buf).toString();
  } catch {}
  return buf.toString();
}

// HTTP/2 con la huella TLS de arriba (con el TLS de OpenSSL el login da 429).
function request(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((ok, ko) => {
    const client = connect();
    const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
    const r = client.request({
      ':method': method, ':path': path, ...h,
      ...(body ? { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', 'content-length': Buffer.byteLength(body) } : {}),
    });
    let status = 0; let resHeaders = {};
    r.on('response', (hs) => { status = hs[':status']; resHeaders = hs; });
    const chunks = [];
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => { ok({ status, headers: resHeaders, text: decode(Buffer.concat(chunks), resHeaders['content-encoding']) }); });
    r.on('error', ko);
    r.setTimeout(30000, () => r.close(http2.constants.NGHTTP2_CANCEL));
    if (body) r.write(body);
    r.end();
  });
}

const form = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v))}`).join('&');

export function encryptPassword(password, keyId, pubKeyB64, ts = Math.floor(Date.now() / 1000)) {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const rsa = publicEncrypt({ key: Buffer.from(pubKeyB64, 'base64').toString(), padding: constants.RSA_PKCS1_PADDING }, key);
  const aes = createCipheriv('aes-256-gcm', key, iv);
  aes.setAAD(Buffer.from(String(ts)));
  const ct = Buffer.concat([aes.update(password, 'utf8'), aes.final()]);
  const len = Buffer.alloc(2);
  len.writeUInt16LE(rsa.length);
  const payload = Buffer.concat([Buffer.from([1, Number(keyId)]), iv, len, rsa, aes.getAuthTag(), ct]);
  return `#PWD_INSTAGRAM:4:${ts}:${payload.toString('base64')}`;
}

// El dispositivo: el de la sesión anterior de la cuenta, o uno nuevo.
function deviceFor(previous) {
  if (previous) {
    const h = previous.headers;
    return {
      android_id: h['x-ig-android-id'], uuid: h['x-ig-device-id'], family: h['x-ig-family-device-id'] ?? randomUUID(),
      mid: h['x-mid'], device: previous.device, headers: Object.fromEntries(Object.entries(h).filter(([k]) => !SESSION_HEADERS.test(k))),
    };
  }
  const uuid = randomUUID();
  return {
    android_id: `android-${randomBytes(8).toString('hex')}`, uuid, family: randomUUID(), mid: null, device: NEW_DEVICE,
    headers: {
      ...APP_HEADERS, 'user-agent': userAgent(NEW_DEVICE), 'x-ig-device-id': uuid,
      'x-pigeon-session-id': `UFS-${randomUUID()}-0`,
    },
  };
}

// 1. x-mid y clave pública para la contraseña, sin sesión.
async function prelogin(dev) {
  const headers = { ...dev.headers, 'x-ig-android-id': dev.android_id, 'x-ig-device-id': dev.uuid, 'x-ig-family-device-id': dev.family, 'ig-intended-user-id': '0', 'x-ig-www-claim': '0', ...(dev.mid ? { 'x-mid': dev.mid } : {}) };
  const body = 'signed_body=SIGNATURE.' + encodeURIComponent(JSON.stringify({
    bool_opt_policy: '0', mobileconfigsessionless: '', api_version: '10', client_context: '["opt,value_hash"]', unit_type: '1',
    use_case: 'STANDARD', query_hash: '6f876200d20da305f3c3d3de336eb073e5b64ba7d03b967d57605e52ed359112', device_id: dev.uuid,
    fetch_mode: 'CONFIG_SYNC_ONLY', fetch_type: 'SYNC_FULL', family_device_id: dev.family.toUpperCase(), missing_params_count: '0',
  }));
  const r = await request('/api/v1/launcher/mobileconfig/', { method: 'POST', headers: { ...headers, 'x-fb-friendly-name': 'IgApi: launcher/mobileconfig/' }, body });
  const keyId = r.headers['ig-set-password-encryption-key-id'];
  const pubKey = r.headers['ig-set-password-encryption-pub-key'];
  if (!keyId || !pubKey) return { error: `Instagram no dio la clave para cifrar la contraseña (HTTP ${r.status} ${r.text.slice(0, 100)}).` };
  return { keyId, pubKey, mid: r.headers['ig-set-x-mid'] || dev.mid };
}

// Cuerpo de una llamada Bloks (async_action o apps).
const bloksBody = (params, uuid) => form({
  params, _uuid: uuid, bk_client_context: { bloks_version: BLOKS, styles_id: 'instagram' }, bloks_versioning_id: BLOKS,
});
const flowHeaders = (dev, mid, name) => ({
  ...dev.headers, 'x-ig-android-id': dev.android_id, 'x-ig-device-id': dev.uuid, 'x-ig-family-device-id': dev.family,
  'ig-intended-user-id': '0', 'x-ig-www-claim': '0', ...(mid ? { 'x-mid': mid } : {}), 'x-fb-friendly-name': `IgApi: ${name}`,
});

// Info de red (SIM) que el login manda tal cual; valores de la captura.
const networkInfo = () => ({
  active_subscriptions_info: null,
  default_subscription_info: {
    network_type: null, is_data_roaming: 1, is_esim: null, is_gsm_roaming: 0, is_sim_sms_capable: null,
    is_mobile_data_enabled: 1, sim_carrier_id: 1, sim_carrier_id_name: null, sim_state: 5, sim_operator: '310260',
    sim_operator_name: 'T-Mobile', signal_strength: null, group_id_level_1: null, network_operator: '310260',
  },
  is_airplane_mode: 0, is_active_network_cellular: 0, is_device_sms_capable: 1, sim_count: 1, is_wifi: 1,
});

// 2. aac (CAA_ACCOUNT_ACCESS_CONTEXT): lo necesita el login.
async function processClientData(dev, mid, waterfall) {
  const name = 'bloks/async_action/com.bloks.www.bloks.caa.login.process_client_data_and_redirect/';
  const params = {
    is_from_logged_out: false, logged_out_user: '', qpl_join_id: null, family_device_id: dev.family, device_id: dev.android_id,
    offline_experiment_group: 'caa_iteration_v3_perf_ig_4', waterfall_id: waterfall, logout_source: '', show_internal_settings: false,
    last_auto_login_time: 0, disable_auto_login: false, qe_device_id: dev.uuid, use_auto_login_interstitial: true,
    disable_recursive_auto_login_interstitial: true, auto_login_interstitial_experiment_group_name: '', is_from_logged_in_switcher: false,
    switcher_logged_in_uid: '', account_list: [], blocked_uid: [], INTERNAL_INFRA_THEME: 'THREE_NEUTRAL_GRAY',
    layered_homepage_experiment_group: 'Deploy: Not in Experiment', launched_url: '', sim_phone_numbers: [], is_from_registration_reminder: false,
  };
  const r = await request(`/api/v1/${name}`, { method: 'POST', headers: flowHeaders(dev, mid, name), body: bloksBody(params, dev.uuid) });
  try {
    const data = JSON.parse(r.text)?.layout?.bloks_payload?.data;
    for (const node of Array.isArray(data) ? data : []) {
      if (node?.data?.key !== 'CAA_ACCOUNT_ACCESS_CONTEXT:aac') continue;
      const init = node.data.initial;
      if (typeof init === 'string' && init.trim()) return init;
      const lispy = node.data.initial_lispy;
      if (typeof lispy === 'string') return lispy.match(/"((?:[^"\\]|\\.)*)"/)?.[1] ?? '';
    }
  } catch {}
  return '';
}

// 3. challenge_nonce para el header de atestación del login.
async function createKeystore(dev, mid) {
  const name = 'attestation/create_android_keystore/';
  const r = await request(`/api/v1/${name}`, {
    method: 'POST', headers: flowHeaders(dev, mid, name),
    body: form({ app_scoped_device_id: dev.uuid, key_hash: '' }),
  });
  try { return JSON.parse(r.text).challenge_nonce || ''; } catch { return ''; }
}

// La respuesta es JSON; el payload de Bloks va en strings adentro, y en uno
// de ellos está el literal JSON que trae login_response.
function loginResult(raw) {
  let found = null;
  const walk = (o) => {
    if (found) return;
    if (typeof o === 'string') { if (o.includes('login_response')) found = literal(o); }
    else if (o && typeof o === 'object') Object.values(o).forEach(walk);
  };
  try { walk(JSON.parse(raw)); } catch {}
  return found;
}

function literal(text) {
  const at = text.indexOf('{\\"login_response\\"');
  if (at < 1 || text[at - 1] !== '"') return null;
  let end = at;
  for (; end < text.length; end++) {
    if (text[end] === '\\') { end++; continue; }
    if (text[end] === '"') break;
  }
  try { return JSON.parse(JSON.parse(text.slice(at - 1, end + 1))); } catch { return null; }
}

// Por qué no entró, si la respuesta no trae sesión.
function failure(text) {
  if (/two_factor|two_step_verification|2fac/i.test(text)) return 'La cuenta tiene verificación en dos pasos: Instagram pide un código y el MCP todavía no lo soporta.';
  if (/checkpoint|challenge_required|suspicious/i.test(text)) return 'Instagram pide confirmar el inicio de sesión (checkpoint). Abrir Instagram en el teléfono, aprobar "Fui yo" y volver a intentar.';
  if (/incorrect|password.*(wrong|incorrect)|bad_password|contraseña/i.test(text)) return 'Usuario o contraseña incorrectos.';
  if (/rate.?limit|please wait|wait a few minutes|429/i.test(text)) return 'Instagram frenó los intentos de login: esperar unos minutos antes de reintentar.';
  return null;
}

export async function login({ username, password, previous = null }) {
  try {
    return await runLogin({ username, password, previous });
  } finally {
    closeSession();
  }
}

async function runLogin({ username, password, previous }) {
  const dev = deviceFor(previous);
  const pre = await prelogin(dev);
  if (pre.error) return pre;
  // Pasos del flujo CAA que dejan listo el login.
  const waterfall = randomUUID();
  const aac = await processClientData(dev, pre.mid, waterfall);
  const nonce = await createKeystore(dev, pre.mid);
  const now = Date.now();
  const tid = `${randomBytes(2).toString('hex')}ig`;
  const params = {
    client_input_params: {
      blocked_uids: [], aac, sim_phones: [], aymh_accounts: [], network_bssid: null, secure_family_device_id: '',
      has_granted_read_contacts_permissions: 0, auth_secure_device_id: '', has_whatsapp_installed: 0,
      si_device_param_network_info: networkInfo(), password: encryptPassword(password, pre.keyId, pre.pubKey),
      sso_token_map_json_string: '', block_store_machine_id: '', ig_vetted_device_nonces: null, cloud_trust_token: null,
      event_flow: 'login_manual', password_contains_non_ascii: /[^\x00-\x7f]/.test(password) ? 'true' : 'false',
      client_known_key_hash: '', sso_accounts_auth_data: [], encrypted_msisdn: '', has_granted_read_phone_permissions: 0,
      app_manager_id: '', should_show_nested_nta_from_aymh: 0, device_id: dev.android_id, zero_balance_state: '', login_attempt_count: 1,
      machine_id: pre.mid, flash_call_permission_status: { READ_PHONE_STATE: 'DENIED', READ_CALL_LOG: 'DENIED', ANSWER_PHONE_CALLS: 'DENIED' },
      accounts_list: [], gms_incoming_call_retriever_eligibility: 'eligible', family_device_id: dev.family, fb_ig_device_id: [],
      device_emails: [], try_num: 1, lois_settings: { lois_token: '' }, event_step: 'home_page', headers_infra_flow_id: '',
      openid_tokens: {}, contact_point: username,
    },
    server_params: {
      should_trigger_override_login_2fa_action: 0, is_from_logged_out: 0, should_trigger_override_login_success_action: 0,
      login_credential_type: 'none', server_login_source: 'login', waterfall_id: waterfall, two_step_login_type: 'one_step_login',
      login_source: 'Login', is_platform_login: 0, login_entry_point: 'logged_out', INTERNAL__latency_qpl_marker_id: 36707139, is_from_aymh: 0,
      offline_experiment_group: 'caa_iteration_v3_perf_ig_4', is_from_landing_page: 0, left_nav_button_action: 'NONE',
      password_text_input_id: `${tid}:82`, is_from_empty_password: 0, is_from_msplit_fallback: 0, ar_event_source: 'login_home_page',
      qe_device_id: dev.uuid, username_text_input_id: `${tid}:81`, layered_homepage_experiment_group: 'Deploy: Not in Experiment', device_id: dev.android_id,
      login_surface: 'login_home', INTERNAL__latency_qpl_instance_id: Number(`${now}${randomInt(100, 999)}`),
      reg_flow_source: 'login_home_native_integration_point', is_caa_perf_enabled: 1, credential_type: 'password',
      is_from_password_entry_page: 0, caller: 'gslr', family_device_id: dev.family, is_from_assistive_id: 0,
      access_flow_version: 'pre_mt_behavior', is_from_logged_in_switcher: 0,
    },
  };
  const body = bloksBody(params, dev.uuid);
  const name = 'bloks/async_action/com.bloks.www.bloks.caa.login.async.send_login_request/';
  const headers = {
    ...flowHeaders(dev, pre.mid, name),
    'x-pigeon-rawclienttime': (now / 1000).toFixed(3), priority: 'u=3', 'x-tigon-is-retry': 'False',
    'x-ig-client-endpoint': 'com.bloks.www.caa.login.login_homepage', 'x-fb-network-properties': 'Wifi;Validated;',
    'x-fb-request-analytics-tags': '{"network_tags":{"product":"567067343352427","surface":"undefined","request_category":"api","purpose":"fetch","retry_attempt":"0"}}',
    'x-ig-attest-params': JSON.stringify({ attestation: [{ version: 2, type: 'keystore', errors: [-1013], challenge_nonce: nonce, signed_nonce: '', key_hash: '' }] }),
  };
  const r = await request(`/api/v1/${name}`, { method: 'POST', headers, body });
  if (r.status === 429) return { error: `Instagram frenó el login (HTTP 429${r.headers['proxy-status'] ? `, ${String(r.headers['proxy-status']).split(';')[0]}` : ''}): esperar unos minutos antes de reintentar.` };
  const res = loginResult(r.text);
  const auth = res?.headers && JSON.parse(res.headers);
  if (!auth?.['IG-Set-Authorization']?.startsWith('Bearer IGT:')) {
    return { error: failure(r.text) ?? `Instagram no devolvió sesión (HTTP ${r.status}${res?.error_code ? `, error_code ${res.error_code}` : ''}).` };
  }
  const user = JSON.parse(res.login_response).logged_in_user;
  const uid = String(auth['ig-set-ig-u-ds-user-id'] ?? user.pk_id ?? user.pk);
  return {
    session: {
      uid, uuid: dev.uuid, device_id: dev.android_id, device: dev.device,
      headers: {
        ...dev.headers, 'x-ig-android-id': dev.android_id, 'x-ig-device-id': dev.uuid, 'x-ig-family-device-id': dev.family,
        'x-mid': pre.mid, authorization: auth['IG-Set-Authorization'], 'ig-u-ds-user-id': uid, 'ig-intended-user-id': uid,
        'ig-u-rur': auth['ig-set-ig-u-rur'] ?? '', 'x-ig-www-claim': auth['x-ig-set-www-claim'] ?? '0',
      },
      username: user.username, profilePicUrl: user.profile_pic_url, loggedInAt: new Date().toISOString(),
    },
  };
}
