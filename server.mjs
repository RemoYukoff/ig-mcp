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

async function uploadStory({ path, account, audience, question, poll, slider, countdown }) {
  const { session, error } = await pickSession(account);
  if (error) return fail(error);
  const file = resolve(path);
  const mime = api.imageMime(extname(file));
  if (!mime) return fail(`Formato no soportado: ${extname(file) || 'sin extensión'}. Por ahora solo imágenes .png o .jpg (el video no está capturado todavía).`);
  const { size } = await stat(file);
  if (size > 30 * 1024 * 1024) return fail(`La imagen pesa ${(size / 1e6).toFixed(1)} MB; el máximo es 30 MB.`);
  if (countdown && !(new Date(countdown.end).getTime() > Date.now())) return fail(`countdown.end tiene que ser una fecha futura (llegó "${countdown.end}").`);

  const stickers = [
    question && { type: 'question', ...question },
    poll && { type: 'poll', ...poll },
    slider && { type: 'slider', ...slider },
    countdown && { type: 'countdown', ...countdown },
  ].filter(Boolean);

  const up = await api.uploadPhoto(session, await readFile(file), mime);
  if (up.error) return fail(up.loginRequired ? EXPIRED : `Falló la subida: ${up.error}`);

  const stickerFields = api.stickerFields(stickers, { profilePicUrl: session.profilePicUrl });
  const r = await api.configureStory(session, up.uploadId, { besties: audience === 'besties', stickerFields });
  if (r.error) return fail(r.loginRequired ? EXPIRED : `Falló la publicación: ${r.error}`);
  const who = audience === 'besties' ? 'Mejores amigos' : 'todos los seguidores';
  const names = { question: 'pregunta', poll: 'encuesta', slider: 'deslizador', countdown: 'cuenta regresiva' };
  const with_ = stickers.length ? `, con ${stickers.map((s) => names[s.type]).join(', ')}` : '';
  return text(`Historia publicada en @${session.username} para ${who}${with_} (id ${r.postId}, ${r.state}).`);
}

async function listStories({ account }) {
  const { session, error } = await pickSession(account);
  if (error) return fail(error);
  const r = await api.stories(session);
  if (r.error) return fail(r.loginRequired ? EXPIRED : r.error);
  if (!r.items.length) return text(`@${session.username} no tiene historias activas.`);
  return text(r.items.map((it) => `${localTime(it.takenAt)} · ${it.audience === 'besties' ? 'Mejores amigos' : 'pública'} · id ${it.id}${it.questions.length ? ` · pregunta: "${it.questions.join('", "')}"` : ''}`).join('\n'));
}

const SLOT = z.array(z.number()).min(4).max(5);
const SLOT_DOC = 'Hueco del diseño en px de 1080×1920: [left, top, ancho, alto, grados], como el div del HTML.';

const server = new McpServer({ name: 'ig-mcp', version: '0.3.0' });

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
  description: 'Publica ya una imagen (.png o .jpg, 1080×1920) como historia de Instagram por la API de la app. audience "besties" la publica solo para Mejores amigos (para pruebas). question, poll, slider y countdown agregan esos stickers de Instagram (se pueden combinar); los dibuja Instagram en el hueco slot: la imagen va limpia. Publicar es visible: pedir OK al usuario antes de publicar para todos.',
  inputSchema: {
    path: z.string().describe('Ruta absoluta a la imagen'),
    account: z.string().optional().describe('Usuario de Instagram (con o sin @). Opcional si el proyecto fija IG_MCP_ACCOUNT o si hay una sola sesión'),
    audience: z.enum(['public', 'besties']).default('public').describe('public: todos los seguidores; besties: Mejores amigos'),
    question: z.object({
      text: z.string().min(1).describe('La pregunta'),
      slot: SLOT.describe(SLOT_DOC + ' La tarjeta blanca queda centrada ahí con ese ancho; el alto lo pone Instagram según las líneas del texto (~0,51 × ancho con una línea)'),
    }).optional().describe('Sticker de pregunta'),
    poll: z.object({
      question: z.string().describe('Título de la encuesta'),
      options: z.array(z.string().min(1)).min(2).max(4).describe('Opciones (2 a 4)'),
      slot: SLOT.describe(SLOT_DOC + ' Ocupa el hueco entero; con 3 opciones la forma natural es ~1,06 : 1'),
    }).optional().describe('Sticker de encuesta'),
    slider: z.object({
      question: z.string().describe('Texto arriba del deslizador'),
      emoji: z.string().default('😍').describe('Emoji del deslizador'),
      slot: SLOT.describe(SLOT_DOC + ' Ocupa el hueco entero; forma natural ~2,1 : 1'),
    }).optional().describe('Sticker de deslizador con emoji'),
    countdown: z.object({
      text: z.string().min(1).describe('Título de la cuenta regresiva'),
      end: z.string().describe('Fecha y hora de fin, ISO 8601 con zona (ej. 2026-12-24T21:00:00-03:00)'),
      slot: SLOT.describe(SLOT_DOC + ' Tiene proporción fija ~1,695 : 1: queda lo más grande que entra en el hueco, centrada'),
    }).optional().describe('Sticker de cuenta regresiva'),
  },
}, uploadStory);

server.registerTool('list_stories', {
  description: 'Las historias activas de la cuenta: hora, público (pública o Mejores amigos), id y preguntas de sus stickers. Sirve para confirmar una publicación. No publica nada.',
  inputSchema: {
    account: z.string().optional().describe('Usuario de Instagram (con o sin @)'),
  },
}, listStories);

await server.connect(new StdioServerTransport());
