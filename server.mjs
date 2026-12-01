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
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from './lib/app-api.mjs';

const HOME = process.env.IG_MCP_HOME ?? join(homedir(), '.local/share/ig-mcp');
const DEFAULT_CAPTURE = join(dirname(fileURLToPath(import.meta.url)), 'research/run/reqs.out');
// IG_MCP_ACCOUNT fija la cuenta del proyecto (ver README).
const PINNED = process.env.IG_MCP_ACCOUNT?.replace(/^@/, '') || null;

const run = promisify(execFile);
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

const VIDEO = new Set(['.mp4', '.mov']);
// La API acepta más, pero la app no deja poner más de 45 s de canción: no
// salir de lo que puede hacer un usuario normal.
const MAX_MUSIC_MS = 45000;

// Duración (ms), ancho y alto de un video con ffprobe.
async function probe(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file]);
  const j = JSON.parse(stdout);
  return { durationMs: Math.round(Number(j.format.duration) * 1000), width: j.streams[0].width, height: j.streams[0].height };
}

// Una foto con música se publica como video (así lo hace la app): la foto
// fija durante durationMs, sin audio (Instagram pone la canción).
async function photoToVideo(file, durationMs, dir) {
  const out = join(dir, 'historia.mp4');
  await run('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-framerate', '30', '-i', file, '-t', String(durationMs / 1000),
    '-vf', 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-movflags', '+faststart', out]);
  return out;
}

async function uploadStory({ path, account, audience, question, poll, slider, countdown, music }) {
  const { session, error } = await pickSession(account);
  if (error) return fail(error);
  const file = resolve(path);
  const ext = extname(file).toLowerCase();
  const isVideo = VIDEO.has(ext);
  const mime = api.imageMime(ext);
  if (!isVideo && !mime) return fail(`Formato no soportado: ${ext || 'sin extensión'}. Imágenes .png/.jpg o video .mp4/.mov.`);
  const { size } = await stat(file);
  if (size > 100 * 1024 * 1024) return fail(`El archivo pesa ${(size / 1e6).toFixed(1)} MB; el máximo es 100 MB.`);
  if (countdown && !(new Date(countdown.end).getTime() > Date.now())) return fail(`countdown.end tiene que ser una fecha futura (llegó "${countdown.end}").`);

  const stickers = [
    question && { type: 'question', ...question },
    poll && { type: 'poll', ...poll },
    slider && { type: 'slider', ...slider },
    countdown && { type: 'countdown', ...countdown },
  ].filter(Boolean);
  const besties = audience === 'besties';
  let r;
  let note = '';

  if (isVideo || music) {
    const dir = await mkdtemp(join(tmpdir(), 'ig-mcp-'));
    try {
      let video = file, info;
      if (isVideo) {
        info = await probe(file);
        if (info.durationMs > 60000) return fail(`El video dura ${(info.durationMs / 1000).toFixed(1)} s; una historia admite hasta 60 s.`);
        if (music && info.durationMs > MAX_MUSIC_MS) return fail(`Con música el video puede durar hasta 45 s (dura ${(info.durationMs / 1000).toFixed(1)} s): es el tope de la app de Instagram. Recortarlo antes.`);
      } else {
        const ms = music.duration_ms ?? 15000;
        video = await photoToVideo(file, ms, dir);
        info = { durationMs: ms, width: 1080, height: 1920 };
      }
      if (music) stickers.push({ type: 'music', id: music.id, start_ms: music.start_ms ?? 0, duration_ms: info.durationMs });
      const up = await api.uploadVideo(session, await readFile(video), { ...info, music: music ? { id: music.id, start_ms: music.start_ms ?? 0 } : null });
      if (up.error) return fail(up.loginRequired ? EXPIRED : `Falló la subida: ${up.error}`);
      r = await api.configureVideoStory(session, up.uploadId, { besties, stickerFields: api.stickerFields(stickers, { profilePicUrl: session.profilePicUrl }) });
      if (music) note = `, con música desde ${((music.start_ms ?? 0) / 1000).toFixed(1)} s durante ${(info.durationMs / 1000).toFixed(1)} s${isVideo ? ' (reemplaza el audio del video)' : ''}`;
    } catch (e) {
      return fail(e.code === 'ENOENT' ? 'Para video o música hacen falta ffmpeg y ffprobe instalados.' : `No se pudo preparar el video: ${e.message}`);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  } else {
    const up = await api.uploadPhoto(session, await readFile(file), mime);
    if (up.error) return fail(up.loginRequired ? EXPIRED : `Falló la subida: ${up.error}`);
    r = await api.configureStory(session, up.uploadId, { besties, stickerFields: api.stickerFields(stickers, { profilePicUrl: session.profilePicUrl }) });
  }
  if (r.error) return fail(r.loginRequired ? EXPIRED : `Falló la publicación: ${r.error}`);
  const who = besties ? 'Mejores amigos' : 'todos los seguidores';
  const names = { question: 'pregunta', poll: 'encuesta', slider: 'deslizador', countdown: 'cuenta regresiva' };
  const named = stickers.filter((x) => names[x.type]);
  const with_ = named.length ? `, con ${named.map((x) => names[x.type]).join(', ')}` : '';
  return text(`Historia publicada en @${session.username} para ${who}${with_}${note} (id ${r.postId}, ${r.state}).`);
}

async function searchMusic({ query, account }) {
  const { session, error } = await pickSession(account);
  if (error) return fail(error);
  const r = await api.searchMusic(session, query);
  if (r.error) return fail(r.loginRequired ? EXPIRED : r.error);
  if (!r.tracks.length) return text(`Sin resultados para "${query}".`);
  const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
  return text(r.tracks.slice(0, 15).map((t) => `${t.title} — ${t.artist} · ${mmss(t.durationMs)}${t.explicit ? ' · explícita' : ''} · id ${t.id} · destacados ${t.highlightsMs.map(mmss).join(', ') || '-'}`).join('\n'));
}

async function deleteStory({ id, account }) {
  const { session, error } = await pickSession(account);
  if (error) return fail(error);
  const r = await api.deleteStory(session, id);
  if (r.error) return fail(r.loginRequired ? EXPIRED : r.error);
  return text(r.deleted ? `Historia ${id} borrada de @${session.username}.` : `Instagram no confirmó el borrado de ${id}.`);
}

async function listStories({ account }) {
  const { session, error } = await pickSession(account);
  if (error) return fail(error);
  const r = await api.stories(session);
  if (r.error) return fail(r.loginRequired ? EXPIRED : r.error);
  if (!r.items.length) return text(`@${session.username} no tiene historias activas.`);
  return text(r.items.map((it) => `${localTime(it.takenAt)} · ${it.audience === 'besties' ? 'Mejores amigos' : 'pública'} · ${it.video ? `video ${it.durationS} s` : 'foto'}${it.song ? ` · música: ${it.song}` : ''} · id ${it.id}${it.questions.length ? ` · pregunta: "${it.questions.join('", "')}"` : ''}`).join('\n'));
}

const SLOT = z.array(z.number()).min(4).max(5);
const SLOT_DOC = 'Hueco del diseño en px de 1080×1920: [left, top, ancho, alto, grados], como el div del HTML.';

const server = new McpServer({ name: 'ig-mcp', version: '0.4.0' });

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
  description: 'Publica ya una imagen (.png o .jpg) o un video (.mp4/.mov, hasta 60 s), 1080×1920, como historia de Instagram por la API de la app. audience "besties" la publica solo para Mejores amigos (para pruebas). question, poll, slider y countdown agregan esos stickers de Instagram (se pueden combinar); los dibuja Instagram en el hueco slot: la imagen va limpia. Publicar es visible: pedir OK al usuario antes de publicar para todos.',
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
      slot: SLOT.describe(SLOT_DOC + ' Ocupa el hueco entero con 2 a 4 opciones (las opciones se acomodan al alto)'),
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
    music: z.object({
      id: z.string().describe('id de la canción (de search_music)'),
      start_ms: z.number().int().min(0).default(0).describe('Desde qué momento de la canción suena, en ms (search_music sugiere destacados). Si start_ms + duración pasa el final de la canción, el resto queda mudo'),
      duration_ms: z.number().int().min(1000).max(45000).optional().describe('Solo con foto: cuánto dura la historia y la canción (por defecto 15000, máximo 45000). Con video manda el largo del video, que con música puede durar hasta 45 s'),
    }).optional().describe('Canción del catálogo de Instagram. Reemplaza el audio del video. Con una foto el MCP arma un video de duration_ms. Instagram no dibuja tarjeta de la canción: la historia la muestra arriba, junto al nombre'),
  },
}, uploadStory);

server.registerTool('search_music', {
  description: 'Busca canciones en el catálogo de música de Instagram (el del sticker de música). Devuelve título, artista, duración, id (para upload_story.music) y los momentos destacados que sugiere Instagram para empezar.',
  inputSchema: {
    query: z.string().min(1).describe('Canción, artista o palabras'),
    account: z.string().optional().describe('Usuario de Instagram (con o sin @)'),
  },
}, searchMusic);

server.registerTool('delete_story', {
  description: 'Borra una historia activa de la cuenta (id de list_stories). No se puede deshacer: pedir OK al usuario, salvo pruebas propias en Mejores amigos.',
  inputSchema: {
    id: z.string().describe('id de la historia (de list_stories)'),
    account: z.string().optional().describe('Usuario de Instagram (con o sin @)'),
  },
}, deleteStory);

server.registerTool('list_stories', {
  description: 'Las historias activas de la cuenta: hora, público (pública o Mejores amigos), id y preguntas de sus stickers. Sirve para confirmar una publicación. No publica nada.',
  inputSchema: {
    account: z.string().optional().describe('Usuario de Instagram (con o sin @)'),
  },
}, listStories);

await server.connect(new StdioServerTransport());
