// OAuth 2.1 mínimo para que el cliente MCP (Claude Code: /mcp → Authenticate)
// haga el login de Instagram. El MCP corre como servidor HTTP local; el
// cliente descubre estos endpoints con el 401 de /mcp, registra un cliente,
// abre /authorize en el navegador (el formulario de usuario y contraseña de
// Instagram), recibe un code en su callback y lo cambia por un token que
// queda atado a esa cuenta de Instagram. La contraseña va del navegador a
// este proceso y de acá a Instagram: no pasa por el agente.
//
//   GET  /.well-known/oauth-protected-resource[/mcp]
//   GET  /.well-known/oauth-authorization-server
//   POST /register        registro dinámico de clientes (RFC 7591)
//   GET  /authorize       formulario; POST /authorize hace el login
//   POST /token           authorization_code (PKCE S256) y refresh_token
//
// Estado en <home>/oauth.json (0600): clientes y hashes de los tokens.

import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { page } from './login-page.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const b64url = (buf) => buf.toString('base64url');
const newToken = () => b64url(randomBytes(32));
const ACCESS_TTL = 30 * 24 * 3600; // s; el vencimiento real es el de la sesión de Instagram
const CODE_TTL = 120 * 1000;

export function createOAuth({ home, base, login }) {
  const file = join(home, 'oauth.json');
  let state = null;
  const codes = new Map(); // code → { client_id, redirect_uri, challenge, account, resource, exp }

  async function load() {
    if (state) return state;
    try { state = JSON.parse(await readFile(file, 'utf8')); } catch { state = {}; }
    state.clients ??= {}; state.access ??= {}; state.refresh ??= {};
    return state;
  }
  async function save() {
    await mkdir(home, { recursive: true, mode: 0o700 });
    await writeFile(file, JSON.stringify(state, null, 1), { mode: 0o600 });
  }

  const metadataResource = (resource) => ({
    resource, authorization_servers: [base], bearer_methods_supported: ['header'],
  });
  const metadataServer = () => ({
    issuer: base,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    registration_endpoint: `${base}/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
  });

  // Cuenta fijada por la URL del MCP (…/mcp?account=x), si la hay.
  const accountOf = (resource) => {
    try { return new URL(resource).searchParams.get('account')?.replace(/^@/, '') || null; } catch { return null; }
  };

  async function issue(account) {
    const s = await load();
    const access = newToken(); const refresh = newToken();
    s.access[sha(access)] = { account, exp: Date.now() + ACCESS_TTL * 1000 };
    s.refresh[sha(refresh)] = { account };
    await save();
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh };
  }

  // Token → cuenta, o null.
  async function verify(header) {
    const m = /^Bearer (.+)$/i.exec(header ?? '');
    if (!m) return null;
    const s = await load();
    const t = s.access[sha(m[1])];
    if (!t || t.exp < Date.now()) return null;
    return t.account;
  }

  // Cuando Instagram cierra la sesión: los tokens de esa cuenta dejan de
  // valer y el cliente vuelve a pedir Authenticate.
  async function revoke(account) {
    const s = await load();
    for (const k of ['access', 'refresh']) for (const [h, v] of Object.entries(s[k])) if (v.account === account) delete s[k][h];
    await save();
  }

  const json = (res, code, body, headers = {}) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  };
  const html = (res, code, body) => {
    res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body);
  };
  async function readBody(req) {
    let raw = '';
    for await (const c of req) { raw += c; if (raw.length > 100000) throw new Error('body demasiado grande'); }
    return raw;
  }
  const form = async (req) => {
    const raw = await readBody(req);
    return (req.headers['content-type'] ?? '').includes('json') ? JSON.parse(raw || '{}') : Object.fromEntries(new URLSearchParams(raw));
  };

  // Devuelve true si atendió el request.
  async function handle(req, res, url) {
    const p = url.pathname;
    if (req.method === 'GET' && p.startsWith('/.well-known/oauth-protected-resource')) {
      return json(res, 200, metadataResource(`${base}${p.slice('/.well-known/oauth-protected-resource'.length) || '/mcp'}${url.search}`)), true;
    }
    if (req.method === 'GET' && p.startsWith('/.well-known/oauth-authorization-server')) return json(res, 200, metadataServer()), true;

    if (req.method === 'POST' && p === '/register') {
      const body = await form(req);
      const uris = body.redirect_uris;
      if (!Array.isArray(uris) || !uris.length) return json(res, 400, { error: 'invalid_redirect_uri' }), true;
      const s = await load();
      const client_id = newToken();
      s.clients[client_id] = { redirect_uris: uris, name: body.client_name ?? null, at: new Date().toISOString() };
      await save();
      return json(res, 201, { client_id, client_id_issued_at: Math.floor(Date.now() / 1000), redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }), true;
    }

    if (p === '/authorize' && (req.method === 'GET' || req.method === 'POST')) {
      const q = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await form(req);
      const s = await load();
      const client = s.clients[q.client_id];
      if (!client || !client.redirect_uris.includes(q.redirect_uri)) return html(res, 400, page({ message: 'Cliente o redirect_uri desconocidos: volver a intentar desde /mcp.' })), true;
      if (q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !q.code_challenge) return html(res, 400, page({ message: 'Pedido de OAuth inválido (hace falta PKCE S256).' })), true;
      const pinned = accountOf(q.resource);
      const hidden = Object.fromEntries(['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'response_type', 'resource', 'scope'].filter((k) => q[k] != null).map((k) => [k, q[k]]));
      if (req.method === 'GET') return html(res, 200, page({ username: pinned ?? '', locked: Boolean(pinned), hidden })), true;

      const username = (pinned ?? q.username ?? '').trim().replace(/^@/, '');
      if (!username || !q.password) return html(res, 400, page({ username, locked: Boolean(pinned), hidden, message: 'Falta el usuario o la contraseña.' })), true;
      let r;
      try { r = await login({ username, password: q.password }); } catch (e) { r = { error: `No se pudo conectar con Instagram: ${e.message}` }; }
      if (!r.ok) return html(res, 200, page({ username, locked: Boolean(pinned), hidden, message: r.error })), true;
      const code = newToken();
      codes.set(code, { client_id: q.client_id, redirect_uri: q.redirect_uri, challenge: q.code_challenge, account: r.username, exp: Date.now() + CODE_TTL });
      const to = new URL(q.redirect_uri);
      to.searchParams.set('code', code);
      if (q.state != null) to.searchParams.set('state', q.state);
      res.writeHead(302, { location: to.toString() });
      return res.end(), true;
    }

    if (req.method === 'POST' && p === '/token') {
      const q = await form(req);
      if (q.grant_type === 'authorization_code') {
        const c = codes.get(q.code);
        codes.delete(q.code);
        if (!c || c.exp < Date.now() || c.client_id !== q.client_id || c.redirect_uri !== q.redirect_uri) return json(res, 400, { error: 'invalid_grant' }), true;
        if (!q.code_verifier || b64url(createHash('sha256').update(q.code_verifier).digest()) !== c.challenge) return json(res, 400, { error: 'invalid_grant', error_description: 'PKCE' }), true;
        return json(res, 200, await issue(c.account)), true;
      }
      if (q.grant_type === 'refresh_token') {
        const s = await load();
        const t = s.refresh[sha(q.refresh_token ?? '')];
        if (!t) return json(res, 400, { error: 'invalid_grant' }), true;
        delete s.refresh[sha(q.refresh_token)];
        return json(res, 200, await issue(t.account)), true;
      }
      return json(res, 400, { error: 'unsupported_grant_type' }), true;
    }
    return false;
  }

  const challenge = (res, path = '/mcp') => {
    res.writeHead(401, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource${path}"`, 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'invalid_token', error_description: 'Iniciar sesión: /mcp → ig-mcp → Authenticate' }));
  };

  return { handle, verify, revoke, challenge, accountOf };
}
