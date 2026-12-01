// Página local de login: el usuario escribe usuario y contraseña en el
// navegador y la contraseña nunca pasa por el chat ni por el agente.
//
// Escucha en 127.0.0.1, en un puerto libre, con un token al azar en la URL.
// Cada envío del formulario llama a onSubmit (el login); si sale bien, o se
// cumple el tiempo, el servidor se cierra.

import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = ({ username = '', locked = false, message = '', ok = false }) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ig-mcp · Iniciar sesión</title>
<style>
  body { font: 16px system-ui, sans-serif; background: #fafafa; display: grid; place-items: center; min-height: 100vh; margin: 0; }
  main { background: #fff; border: 1px solid #dbdbdb; border-radius: 12px; padding: 32px; width: 320px; }
  h1 { font-size: 20px; margin: 0 0 4px; } p { color: #555; font-size: 14px; }
  label { display: block; font-size: 13px; margin: 14px 0 4px; color: #333; }
  input { width: 100%; box-sizing: border-box; padding: 10px; border: 1px solid #ccc; border-radius: 6px; font-size: 15px; }
  button { margin-top: 20px; width: 100%; padding: 11px; border: 0; border-radius: 8px; background: #0095f6; color: #fff; font-size: 15px; font-weight: 600; cursor: pointer; }
  button:disabled { opacity: .6; }
  .msg { margin-top: 16px; padding: 10px; border-radius: 6px; font-size: 14px; background: ${ok ? '#e7f6ec' : '#fdecec'}; color: ${ok ? '#1d6b36' : '#a12626'}; }
</style></head><body><main>
<h1>Instagram</h1>
<p>Iniciar sesión para ig-mcp. La contraseña va directo a Instagram desde esta computadora: no se guarda ni pasa por el chat.</p>
${ok ? '' : `<form method="post" onsubmit="this.querySelector('button').disabled=true;this.querySelector('button').textContent='Entrando…'">
  <label for="u">Usuario</label>
  <input id="u" name="username" value="${esc(username)}" ${locked ? 'readonly' : 'autofocus'} autocomplete="username" required>
  <label for="p">Contraseña</label>
  <input id="p" name="password" type="password" ${locked ? 'autofocus' : ''} autocomplete="current-password" required>
  <button>Iniciar sesión</button>
</form>`}
${message ? `<div class="msg">${esc(message)}</div>` : ''}
</main></body></html>`;

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch {}
}

// onSubmit({ username, password }) → { ok: true, message } | { error }
// Devuelve { url, done }: done se resuelve con el resultado final.
export async function loginPage({ username = "", locked = false, timeoutMs = 10 * 60 * 1000, open = true, onSubmit }) {
  const token = randomBytes(16).toString('hex');
  let finish;
  const done = new Promise((r) => { finish = r; });
  let last = null;
  let busy = false;

  const server = http.createServer(async (req, res) => {
    const send = (code, html) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(html); };
    if (new URL(req.url, 'http://x').pathname !== `/${token}`) return send(404, 'No encontrado');
    if (req.method === 'GET') return send(200, page({ username, locked }));
    if (req.method !== 'POST') return send(405, '');
    if (busy) return send(429, page({ username, locked, message: 'Ya hay un intento en curso.' }));
    let raw = '';
    for await (const c of req) { raw += c; if (raw.length > 10000) return send(413, ''); }
    const f = new URLSearchParams(raw);
    const user = (locked ? username : f.get('username') ?? '').trim().replace(/^@/, '');
    const password = f.get('password') ?? '';
    if (!user || !password) return send(400, page({ username: user, locked, message: 'Falta el usuario o la contraseña.' }));
    busy = true;
    let r;
    try { r = await onSubmit({ username: user, password }); } catch (e) { r = { error: `No se pudo conectar con Instagram: ${e.message}` }; }
    busy = false;
    last = r;
    if (r.ok) {
      send(200, page({ ok: true, message: `${r.message} Ya podés cerrar esta pestaña.` }));
      close(r);
    } else {
      send(200, page({ username: user, locked, message: r.error }));
    }
  });

  const timer = setTimeout(() => close(last ?? { error: 'Se cerró la página de login sin que se iniciara sesión (pasaron 10 minutos).' }), timeoutMs);
  function close(result) {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections?.();
    finish(result);
  }

  await new Promise((ok, ko) => server.listen(0, '127.0.0.1', ok).on('error', ko));
  const url = `http://127.0.0.1:${server.address().port}/${token}`;
  if (open) openBrowser(url);
  return { url, done };
}
