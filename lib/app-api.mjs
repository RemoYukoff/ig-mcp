// Cliente de la API interna de la app de Instagram para Android: los mismos
// requests que manda la app, capturados con las herramientas de research/
// (ver research/README.md). No hay navegador ni emulador en el camino: la
// sesión (headers de la app y ids del dispositivo) se importa una vez desde una
// captura y después se habla directo con i.instagram.com.
//
// Historia de foto (capturado el 2026-12-01, Instagram 446.0.0.0.17):
//   1. POST /rupload_igphoto/<upload_id>_0_<hash>   bytes de la imagen + x-instagram-rupload-params
//   2. POST /api/v1/media/configure_to_story/        signed_body=SIGNATURE.<json>
// Historia de video (con o sin música): POST /rupload_igvideo/... y
// POST /api/v1/media/configure_to_story/?video=1 (ver uploadVideo).
// audience: "besties" la publica para Mejores amigos. Los stickers van como
// tap_models/static_models y los dibuja Instagram (docs/STICKERS.md).

import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, randomInt } from 'node:crypto';

const API = 'https://i.instagram.com';

// Headers que dependen de cada request: no se guardan en la sesión.
const PER_REQUEST = new Set([
  'content-length', 'content-type', 'x-fb-friendly-name', 'priority', 'x-tigon-is-retry', 'retry_context',
  'x-ig-salt-ids', 'x-pigeon-rawclienttime', 'accept-encoding', 'x-fb-rmd', 'x-fb-conn-uuid-client',
  'offset', 'x-entity-name', 'x-entity-length', 'x-entity-type', 'x_fb_photo_waterfall_id',
  'x-instagram-rupload-params', 'x-ig-client-endpoint', 'x-ig-nav-chain',
]);

// ---------- Sesiones ----------

export const sessionsDir = (home) => join(home, 'sessions');

export async function loadSessions(home) {
  const dir = sessionsDir(home);
  let files = [];
  try { files = (await readdir(dir)).filter((f) => f.endsWith('.json')); } catch {}
  const out = [];
  for (const f of files) out.push(JSON.parse(await readFile(join(dir, f), 'utf8')));
  return out;
}

async function saveSession(home, session) {
  const dir = sessionsDir(home);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(join(dir, `${session.username}.json`), JSON.stringify(session, null, 1), { mode: 0o600 });
}

// Lee una salida de research/ (run/reqs.out) y toma los headers del último
// request autenticado a i.instagram.com. Los ids del body (_uid, _uuid,
// device_id) son los mismos que van en headers.
export function sessionFromCapture(text) {
  const blocks = text.split('\n===== ').filter((b) => b.startsWith('>>> REQUEST'));
  for (let i = blocks.length - 1; i >= 0; i--) {
    const lines = blocks[i].split('\n\n')[0].split('\n');
    if (!/^(GET|POST) https:\/\/i\.instagram\.com\//.test(lines[1] ?? '')) continue;
    const headers = {};
    for (const l of lines.slice(2)) {
      const at = l.indexOf(': ');
      if (at > 0 && !PER_REQUEST.has(l.slice(0, at).toLowerCase())) headers[l.slice(0, at)] = l.slice(at + 2);
    }
    if (!headers.authorization?.startsWith('Bearer IGT:') || !headers['ig-u-ds-user-id']) continue;
    return { headers, capturedAt: blocks[i].match(/\d{4}-\d\d-\d\dT[\d:.]+Z/)?.[0] ?? null };
  }
  return null;
}

// "Instagram 446.0.0.0.17 Android (30/11; 420dpi; 1080x2400; Google/google; sdk_gphone_x86_64; ...)"
function deviceFromUA(ua) {
  const m = ua.match(/Android \((\d+)\/([\d.]+); [^;]+; [^;]+; ([^/;]+)\/[^;]+; ([^;]+);/);
  return m ? { manufacturer: m[3], model: m[4], android_version: Number(m[1]), android_release: m[2] } : null;
}

export async function importSession(home, captureText) {
  const found = sessionFromCapture(captureText);
  if (!found) return { error: 'La captura no tiene ningún request autenticado a i.instagram.com (¿se capturó con la sesión iniciada y conexiones nuevas?).' };
  const h = found.headers;
  const session = {
    uid: h['ig-u-ds-user-id'], uuid: h['x-ig-device-id'], device_id: h['x-ig-android-id'],
    device: deviceFromUA(h['user-agent'] ?? ''), headers: h, capturedAt: found.capturedAt,
  };
  const me = await userInfo(session);
  if (me.error) return { error: `La sesión de la captura no funciona: ${me.error}` };
  session.username = me.user.username;
  session.profilePicUrl = me.user.profile_pic_url;
  session.importedAt = new Date().toISOString();
  await saveSession(home, session);
  return { session };
}

// ---------- HTTP ----------

const now = () => (Date.now() / 1000).toFixed(3);
const RETRY = JSON.stringify({ num_reupload: 0, cover_photo_re_upload_count: 0, num_step_manual_retry: 0, num_step_auto_retry: 0 });

async function call(session, name, path, { method = 'GET', headers = {}, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { ...session.headers, 'x-pigeon-rawclienttime': now(), 'accept-encoding': 'gzip, deflate', 'x-fb-friendly-name': `IgApi: ${name}`, ...headers },
    body,
  });
  const text = await res.text();
  let json = null;
  // Los ids de 19 cifras no entran en un Number: se leen como texto.
  try { json = JSON.parse(text.replace(/"(id|pk|media_id)":(\d{16,})/g, '"$1":"$2"')); } catch {}
  if (!res.ok || json?.status === 'fail') {
    const why = json ? [json.message, json.error_type].filter(Boolean).join(' / ') : text.slice(0, 200);
    return { error: `${name}: HTTP ${res.status} ${why}`, loginRequired: json?.message === 'login_required' || res.status === 401 };
  }
  return json ?? { text };
}

export const userInfo = (session) => call(session, 'users/info/', `/api/v1/users/${session.uid}/info/`);

export async function stories(session) {
  const r = await call(session, 'feed/user/story/', `/api/v1/feed/user/${session.uid}/story/`);
  if (r.error) return r;
  return {
    items: (r.reel?.items ?? []).map((it) => ({
      id: it.pk, takenAt: it.taken_at, audience: it.audience ?? 'public',
      video: it.media_type === 2, durationS: it.video_duration ?? null,
      song: it.story_music_stickers?.[0]?.music_asset_info?.title ?? null,
      questions: (it.story_questions ?? []).map((q) => q.question_sticker?.question),
    })),
  };
}

// ---------- Historia ----------

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };
export const imageMime = (ext) => MIME[ext.toLowerCase()];

export async function uploadPhoto(session, bytes, mime) {
  const uploadId = String(Date.now());
  const entity = `${uploadId}_0_${randomInt(-(2 ** 31), 2 ** 31 - 1)}`;
  const r = await call(session, 'media-upload', `/rupload_igphoto/${entity}`, {
    method: 'POST',
    headers: {
      'x-fb-friendly-name': 'undefined:media-upload',
      'content-type': 'application/octet-stream',
      'offset': '0',
      'x-entity-name': entity,
      'x-entity-length': String(bytes.length),
      'x-entity-type': mime,
      'x_fb_photo_waterfall_id': randomUUID(),
      'x-instagram-rupload-params': JSON.stringify({
        upload_id: uploadId, session_id: uploadId, media_type: '1', upload_engine_config_enum: '0', share_type: 'stories',
        is_optimistic_upload: 'false',
        image_compression: JSON.stringify({ lib_name: 'moz', lib_version: '3.1.m', quality: '92', original_width: 1080, original_height: 1920 }),
        xsharing_user_ids: '[]', retry_context: RETRY,
      }),
    },
    body: bytes,
  });
  return r.error ? r : { uploadId: r.upload_id ?? uploadId };
}

// ---------- Stickers ----------
// Los dibuja Instagram: la imagen va limpia y el request lleva el tipo y la
// caja. La caja se da como `slot`: el hueco del diseño en px de 1080×1920
// [left, top, ancho, alto, grados], como un div con transform: rotate().
// Cómo interpreta Instagram cada caja: docs/STICKERS.md.

// Caja en fracciones de la pantalla, centrada en el hueco.
function geometry([l, t, w, h, deg = 0], { dy = 0 } = {}) {
  const width = w / 1080, height = h / 1920;
  const scale_x = width * 0.0014;
  return {
    x: (l + w / 2) / 1080, y: (t + h / 2 + dy) / 1920, width, height,
    rotation: deg / 360, scale_x, scale_y: scale_x * 0.5625,
  };
}

const tap = (geo, model) => ({ ...geo, z: 0, ...model, is_sticker: true, tap_state: 0 });

// Pregunta. Instagram respeta el ancho; el alto sale de las líneas del texto
// (~0,51 × ancho con una línea). (x, y) es el centro del sticker entero, con
// el círculo de la foto que sobresale ~54 px arriba: se sube medio círculo
// para que la tarjeta quede centrada en el hueco.
function question({ text, slot }, { profilePicUrl }) {
  const [l, t, w, h, deg = 0] = slot;
  const geo = { ...geometry(slot, { dy: -27 }), scale_x: (w / 1080) * 0.00136, scale_y: (h / 1920) * 0.00219, rotation: deg / 360 };
  return {
    id: 'expressive_question_sticker',
    tap: tap(geo, {
      type: 'question', background_color: '#ffffff', is_clips_v2_media: false,
      ...(profilePicUrl ? { profile_pic_url: profilePicUrl } : {}),
      question: text, question_response_count: 0, question_type: 'text', response_types: ['text', 'media'],
      text_color: '#000000', viewer_can_interact: false, tap_state_str_id: 'expressive_question_sticker',
    }),
    static: { ...geo, z: 6000030, str_id: 'expressive_question', sticker_type: 'question' },
  };
}

// Encuesta: ancho y alto se respetan (con 3 opciones la forma natural es
// ~1,06 de ancho por 1 de alto).
function poll({ question: q, options, slot }) {
  return {
    id: 'polling_sticker_v2', feature: 'poll_sticker_v2',
    tap: tap(geometry(slot), {
      type: 'poll', color: 'black', finished: false, is_multi_option_poll: options.length > 2,
      is_shared_result: false, poll_type: '', question: q,
      tallies: options.map((text) => ({ count: 0, font_size: 37.0, text })),
      viewer_can_vote: true, viewer_vote: 0, poll_id: '', tap_state_str_id: 'polling_sticker_v2',
    }),
  };
}

// Deslizador con emoji: ancho y alto se respetan (forma natural ~2,1 : 1).
function slider({ question: q, emoji = '😍', slot }) {
  const id = `emoji_slider_${emoji}`;
  return {
    id,
    tap: tap(geometry(slot), {
      type: 'slider', background_color: '#ffffff', emoji, question: q, text_color: '#000000', tap_state_str_id: id,
    }),
  };
}

// Cuenta regresiva: Instagram respeta el alto y saca el ancho de una
// proporción fija (~1,695). Se encaja en el hueco sin pasarse: el alto es el
// mayor que entra en el hueco con esa proporción, centrado.
const COUNTDOWN_RATIO = 1.695;
function countdown({ text, end, slot }) {
  const [l, t, w, h, deg = 0] = slot;
  const ch = Math.min(h, w / COUNTDOWN_RATIO), cw = ch * COUNTDOWN_RATIO;
  return {
    id: 'countdown_sticker_time',
    tap: tap(geometry([l + (w - cw) / 2, t + (h - ch) / 2, cw, ch, deg]), {
      type: 'countdown', text, end_ts: Math.floor(new Date(end).getTime() / 1000),
      digit_card_color: '#efefefff', digit_color: '#262626', start_background_color: '#ffffff',
      end_background_color: '#ffffff', text_color: '#262626', following_enabled: true, is_owner: true,
      viewer_is_following: true, style: '', tap_state_str_id: 'countdown_sticker',
    }),
  };
}

// Música: Instagram no la dibuja (la app pinta la tarjeta en el video). El
// modelo solo hace que la historia muestre la canción arriba; `display_type`
// es obligatorio para eso. El audio lo mezcla Instagram con
// music_burnin_params en el upload del video (uploadVideo).
function music({ id, start_ms = 0, duration_ms }) {
  return {
    id: 'music_overlay_sticker_simple',
    tap: { type: 'music', display_type: 'music_overlay_simple', audio_asset_id: String(id), audio_asset_start_time_in_ms: start_ms, overlap_duration_in_ms: duration_ms },
  };
}

const BUILDERS = { question, poll, slider, countdown, music };
export const STICKER_TYPES = Object.keys(BUILDERS);

// stickers: [{ type: 'question' | 'poll' | 'slider' | 'countdown', slot, ...campos del tipo }]
// → campos del body de configure_to_story.
export function stickerFields(stickers, { profilePicUrl } = {}) {
  if (!stickers?.length) return null;
  const built = stickers.map((s, i) => {
    const b = BUILDERS[s.type](s, { profilePicUrl });
    if (s.type !== 'music') b.tap.z = i;
    return b;
  });
  const statics = built.filter((b) => b.static).map((b) => b.static);
  const features = built.filter((b) => b.feature).map((b) => b.feature);
  return {
    story_sticker_ids: built.map((b) => b.id).join(','),
    tap_models: JSON.stringify(built.map((b) => b.tap)),
    ...(statics.length ? { static_models: JSON.stringify(statics) } : {}),
    ...(features.length ? { internal_features: [...new Set(features)].join(',') } : {}),
  };
}

// ---------- Música ----------

// Busca canciones del catálogo de Instagram (el mismo buscador del sticker de
// música de la app). Devuelve el id para music_burnin_params y los momentos
// destacados que sugiere Instagram para empezar.
export async function searchMusic(session, q) {
  const r = await call(session, 'music/search_v2/', '/api/v1/music/search_v2/', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: new URLSearchParams({
      q, product: 'story_camera_music_overlay_post_capture', search_session_id: randomUUID(), browse_session_id: randomUUID(),
      from_typeahead: 'false', from_search: 'false', _uuid: session.uuid,
    }),
  });
  if (r.error) return r;
  return {
    tracks: (r.items ?? []).filter((it) => it.track).map(({ track: t }) => ({
      id: String(t.id), title: t.title, artist: t.display_artist, durationMs: t.duration_in_ms,
      highlightsMs: t.highlight_start_times_in_ms ?? [], explicit: !!t.is_explicit,
    })),
  };
}

// ---------- Video ----------

// Sube un mp4. Con music ({ id, start_ms }) Instagram reemplaza el audio del
// video por la canción desde start_ms, durante lo que dure el video.
// extract_cover_frame y for_album son obligatorios (sin ellos el configure
// falla con "Missing media url" / "invalid product type").
export async function uploadVideo(session, bytes, { durationMs, width = 1080, height = 1920, music: m = null }) {
  const uploadId = String(Date.now());
  const entity = `${uploadId}_0_${randomInt(-(2 ** 31), 2 ** 31 - 1)}`;
  const r = await call(session, 'media-upload', `/rupload_igvideo/${entity}`, {
    method: 'POST',
    headers: {
      'x-fb-friendly-name': 'undefined:media-upload',
      'content-type': 'application/octet-stream',
      'offset': '0',
      'x-entity-name': entity,
      'x-entity-length': String(bytes.length),
      'x-entity-type': 'video/mp4',
      'x-instagram-rupload-params': JSON.stringify({
        upload_id: uploadId, media_type: '2', share_type: 'stories',
        upload_media_width: String(width), upload_media_height: String(height), upload_media_duration_ms: String(durationMs),
        extract_cover_frame: '1', for_album: '1',
        ...(m ? { music_burnin_params: JSON.stringify({ asset_fbid: String(m.id), offset_ms: m.start_ms ?? 0 }) } : {}),
      }),
    },
    body: bytes,
  });
  return r.error ? r : { uploadId };
}

// configure_mode es obligatorio (sin él, HTTP 500). Mientras Instagram
// procesa el video responde 202 "Transcode not finished yet.": se reintenta.
export async function configureVideoStory(session, uploadId, { besties = false, stickerFields = null } = {}) {
  const body = {
    configure_mode: '1', upload_id: uploadId, _uid: session.uid, _uuid: session.uuid, device_id: session.device_id,
    client_timestamp: String(Math.floor(Date.now() / 1000)),
    ...(besties ? { audience: 'besties' } : {}),
    ...(stickerFields ?? {}),
  };
  for (let i = 0; i < 30; i++) {
    const r = await call(session, 'media/configure_to_story/', '/api/v1/media/configure_to_story/?video=1', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', retry_context: RETRY },
      body: 'signed_body=SIGNATURE.' + encodeURIComponent(JSON.stringify(body)),
    });
    if (r.error && /HTTP 202/.test(r.error)) { await new Promise((ok) => setTimeout(ok, 4000)); continue; }
    if (r.error) return r;
    return { postId: r.media?.pk ?? null, state: r.media ? 'COMPLETED' : r.status };
  }
  return { error: 'configure_to_story: Instagram no terminó de procesar el video en 2 minutos.' };
}

// ---------- Borrar ----------

export async function deleteStory(session, id) {
  const mediaId = String(id).includes('_') ? String(id) : `${id}_${session.uid}`;
  const r = await call(session, 'media/delete/', `/api/v1/media/${mediaId}/delete/?media_type=REEL`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: 'signed_body=SIGNATURE.' + encodeURIComponent(JSON.stringify({ media_id: mediaId, _uid: session.uid, _uuid: session.uuid })),
  });
  if (r.error) return r;
  return { deleted: !!r.did_delete };
}

export async function configureStory(session, uploadId, { besties = false, stickerFields = null } = {}) {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = {
    supported_capabilities_new: JSON.stringify([
      { name: 'SUPPORTED_SDK_VERSIONS', value: Array.from({ length: 54 }, (_, i) => `${149 + i}.0`).join(',') },
      { name: 'FACE_TRACKER_VERSION', value: '14' }, { name: 'COMPRESSION', value: 'ETC2_COMPRESSION' },
      { name: 'gyroscope', value: 'gyroscope_enabled' },
    ]),
    has_original_sound: '1', has_camera_metadata: '0', camera_entry_point: '360', original_media_type: '1',
    camera_session_id: randomUUID(), original_width: '1080', original_height: '1920', include_e2ee_mentioned_user_list: '1',
    hide_from_profile_grid: 'false', scene_capture_type: '', timezone_offset: session.headers['x-ig-timezone-offset'] ?? '0',
    client_shared_at: ts, client_timestamp: ts, media_folder: 'Pictures', configure_mode: '1', source_type: '4',
    camera_position: 'unknown', _uid: session.uid, _uuid: session.uuid, device_id: session.device_id, async_publish: '1',
    composition_id: randomUUID(), creation_surface: 'camera', capture_type: 'normal', upload_id: uploadId,
    bottom_camera_dial_selected: '2', publish_id: '1',
    media_transformation_info: JSON.stringify({ width: '1080', height: '1920', x_transform: '0', y_transform: '0', zoom: '1.0', rotation: '0.0', background_coverage: '0.0' }),
    edits: { filter_type: 0, filter_strength: 1.0, crop_original_size: [1080.0, 1920.0] },
    extra: { source_width: 1080, source_height: 1920 },
    ...(session.device ? { device: session.device } : {}),
    ...(besties ? { audience: 'besties' } : {}),
    ...(stickerFields ?? {}),
  };
  const r = await call(session, 'media/configure_to_story/', '/api/v1/media/configure_to_story/', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', retry_context: RETRY },
    body: 'signed_body=SIGNATURE.' + encodeURIComponent(JSON.stringify(body)),
  });
  if (r.error) return r;
  return { postId: r.posts?.[0]?.id ?? r.media?.pk ?? null, state: r.posts?.[0]?.status ?? r.status };
}
