// Formulario de login de Instagram que muestra /authorize (lib/oauth.mjs).
// Los parámetros de OAuth viajan como campos ocultos; la contraseña va del
// navegador al MCP local y de ahí a Instagram, no pasa por el agente.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const page = ({ username = '', locked = false, hidden = null, message = '' }) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ig-mcp · Iniciar sesión</title>
<style>
  body { font: 16px system-ui, sans-serif; background: #fafafa; display: grid; place-items: center; min-height: 100vh; margin: 0; }
  main { background: #fff; border: 1px solid #dbdbdb; border-radius: 12px; padding: 32px; width: 320px; }
  h1 { font-size: 20px; margin: 0 0 4px; } p { color: #555; font-size: 14px; }
  label { display: block; font-size: 13px; margin: 14px 0 4px; color: #333; }
  input { width: 100%; box-sizing: border-box; padding: 10px; border: 1px solid #ccc; border-radius: 6px; font-size: 15px; }
  input[readonly] { background: #f3f3f3; }
  button { margin-top: 20px; width: 100%; padding: 11px; border: 0; border-radius: 8px; background: #0095f6; color: #fff; font-size: 15px; font-weight: 600; cursor: pointer; }
  button:disabled { opacity: .6; }
  .msg { margin-top: 16px; padding: 10px; border-radius: 6px; font-size: 14px; background: #fdecec; color: #a12626; }
</style></head><body><main>
<h1>Instagram</h1>
<p>Iniciar sesión para ig-mcp. La contraseña va directo a Instagram desde esta computadora: no se guarda ni pasa por el chat.</p>
${hidden ? `<form method="post" action="/authorize" onsubmit="this.querySelector('button').disabled=true;this.querySelector('button').textContent='Entrando…'">
  ${Object.entries(hidden).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('\n  ')}
  <label for="u">Usuario</label>
  <input id="u" name="username" value="${esc(username)}" ${locked ? 'readonly' : 'autofocus'} autocomplete="username" required>
  <label for="p">Contraseña</label>
  <input id="p" name="password" type="password" ${locked ? 'autofocus' : ''} autocomplete="current-password" required>
  <button>Iniciar sesión</button>
</form>` : ''}
${message ? `<div class="msg">${esc(message)}</div>` : ''}
</main></body></html>`;
