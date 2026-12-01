#!/usr/bin/env node
// MCP para publicar historias de Instagram con la API interna de la app de
// Android (lib/app-api.mjs). La sesión se importa de una captura hecha con
// research/ (ver research/README.md); después no hace falta emulador ni
// navegador.
//
// Datos en ~/.local/share/ig-mcp (o IG_MCP_HOME):
//   sessions/<usuario>.json   headers de la app e ids del dispositivo (0600)

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from './lib/app-api.mjs';

const HOME = process.env.IG_MCP_HOME ?? join(homedir(), '.local/share/ig-mcp');
const DEFAULT_CAPTURE = join(dirname(fileURLToPath(import.meta.url)), 'research/run/reqs.out');
// IG_MCP_ACCOUNT fija la cuenta del proyecto (ver README).
const PINNED = process.env.IG_MCP_ACCOUNT?.replace(/^@/, '') || null;

const text = (t) => ({ content: [{ type: 'text', text: t }] });
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true });
const localTime = (unix) => new Date(unix * 1000).toLocaleString('es-AR', {
  weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
});
const EXPIRED = 'Instagram rechazó la sesión (login_required): capturar una nueva con research/ e importarla con import_session.';

async function pickSession(account) {
  const wanted = account?.replace(/^@/, '') || PINNED;
  if (PINNED && account && wanted !== PINNED) return { error: `Este proyecto publica solo en @${PINNED} (IG_MCP_ACCOUNT).` };
  const all = await api.loadSessions(HOME);
  if (!all.length) return { error: 'No hay sesiones: capturar una con research/ e importarla con import_session.' };
  if (wanted) {
    const s = all.find((x) => x.username === wanted);
    return s ? { session: s } : { error: `No hay sesión de @${wanted} (hay: ${all.map((x) => '@' + x.username).join(', ')}).` };
  }
  if (all.length > 1) return { error: `Hay varias cuentas (${all.map((x) => '@' + x.username).join(', ')}): pasar account.` };
  return { session: all[0] };
}

async function importSession({ capture_path }) {
  const file = resolve(capture_path ?? DEFAULT_CAPTURE);
  let captured;
  try { captured = await readFile(file, 'utf8'); } catch { return fail(`No se pudo leer la captura ${file}.`); }
  const r = await api.importSession(HOME, captured);
  if (r.error) return fail(r.error);
  const s = r.session;
  if (PINNED && s.username !== PINNED) return fail(`La captura es de @${s.username}, pero este proyecto usa @${PINNED}. Se guardó igual, sin usarla acá.`);
  return text(`Sesión de @${s.username} importada (capturada ${s.capturedAt ?? '?'}, dispositivo ${s.device?.manufacturer ?? '?'} ${s.device?.model ?? ''}).`);
}

async function listAccounts() {
  const all = await api.loadSessions(HOME);
  if (!all.length) return text('No hay sesiones: capturar una con research/ e importarla con import_session.');
  const lines = [];
  for (const s of all) {
    const me = await api.userInfo(s);
    const state = me.error ? (me.loginRequired ? 'sesión vencida' : `error: ${me.error}`) : 'sesión ok';
    lines.push(`@${s.username} · capturada ${s.capturedAt ?? '?'} · ${state}${PINNED === s.username ? ' · cuenta del proyecto' : ''}`);
  }
  return text(lines.join('\n'));
}

async function uploadStory({ path, account, audience, question }) {
  const { session, error } = await pickSession(account);
  if (error) return fail(error);
  const file = resolve(path);
  const mime = api.imageMime(extname(file));
  if (!mime) return fail(`Formato no soportado: ${extname(file) || 'sin extensión'}. Por ahora solo imágenes .png o .jpg (el video no está capturado todavía).`);
  const { size } = await stat(file);
  if (size > 30 * 1024 * 1024) return fail(`La imagen pesa ${(size / 1e6).toFixed(1)} MB; el máximo es 30 MB.`);

  const up = await api.uploadPhoto(session, await readFile(file), mime);
  if (up.error) return fail(up.loginRequired ? EXPIRED : `Falló la subida: ${up.error}`);

  const stickerFields = question
    ? api.questionSticker({ text: question.text, slot: question.slot, box: question.box, profilePicUrl: session.profilePicUrl })
    : null;
  const r = await api.configureStory(session, up.uploadId, { besties: audience === 'besties', stickerFields });
  if (r.error) return fail(r.loginRequired ? EXPIRED : `Falló la publicación: ${r.error}`);
  const who = audience === 'besties' ? 'Mejores amigos' : 'todos los seguidores';
  return text(`Historia publicada en @${session.username} para ${who}${question ? `, con la pregunta "${question.text}"` : ''} (id ${r.postId}, ${r.state}).`);
}

async function listStories({ account }) {
  const { session, error } = await pickSession(account);
  if (error) return fail(error);
  const r = await api.stories(session);
  if (r.error) return fail(r.loginRequired ? EXPIRED : r.error);
  if (!r.items.length) return text(`@${session.username} no tiene historias activas.`);
  return text(r.items.map((it) => `${localTime(it.takenAt)} · ${it.audience === 'besties' ? 'Mejores amigos' : 'pública'} · id ${it.id}${it.questions.length ? ` · pregunta: "${it.questions.join('", "')}"` : ''}`).join('\n'));
}

const server = new McpServer({ name: 'ig-mcp', version: '0.2.0' });

server.registerTool('import_session', {
  description: 'Importa la sesión de la app de Instagram desde una captura de research/ (por defecto research/run/reqs.out): toma los headers del último request autenticado, comprueba que funcione y la guarda por usuario. Correrla después de capturar con la sesión iniciada en el emulador, o cuando otra tool diga que la sesión venció. No devuelve tokens.',
  inputSchema: {
    capture_path: z.string().optional().describe('Ruta a la salida de research/bin/capture.sh. Por defecto research/run/reqs.out'),
  },
}, importSession);

server.registerTool('list_accounts', {
  description: 'Lista las cuentas con sesión importada y si Instagram todavía la acepta. No devuelve tokens.',
  inputSchema: {},
}, listAccounts);

server.registerTool('upload_story', {
  description: 'Publica ya una imagen (.png o .jpg, 1080×1920) como historia de Instagram por la API de la app. audience "besties" la publica solo para Mejores amigos (para pruebas). question agrega el sticker de pregunta de Instagram, que lo dibuja Instagram: la imagen va limpia. Publicar es visible: pedir OK al usuario antes de publicar para todos.',
  inputSchema: {
    path: z.string().describe('Ruta absoluta a la imagen'),
    account: z.string().optional().describe('Usuario de Instagram (con o sin @). Opcional si el proyecto fija IG_MCP_ACCOUNT o si hay una sola sesión'),
    audience: z.enum(['public', 'besties']).default('public').describe('public: todos los seguidores; besties: Mejores amigos'),
    question: z.object({
      text: z.string().min(1).describe('La pregunta del sticker'),
      slot: z.array(z.number()).min(4).max(5).optional()
        .describe('Hueco del diseño en px de 1080×1920: [left, top, ancho, alto, grados], como el div del HTML. La tarjeta blanca queda centrada ahí con ese ancho; el alto lo pone Instagram según las líneas del texto'),
      box: z.array(z.number()).min(4).max(5).optional()
        .describe('Caja cruda en vez de slot: [centro x, centro y, ancho, alto] en fracciones de la pantalla + grados'),
    }).optional().describe('Sticker de pregunta (docs/STICKERS.md)'),
  },
}, uploadStory);

server.registerTool('list_stories', {
  description: 'Las historias activas de la cuenta: hora, público (pública o Mejores amigos), id y preguntas de sus stickers. Sirve para confirmar una publicación. No publica nada.',
  inputSchema: {
    account: z.string().optional().describe('Usuario de Instagram (con o sin @)'),
  },
}, listStories);

await server.connect(new StdioServerTransport());
