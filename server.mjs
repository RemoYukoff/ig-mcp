#!/usr/bin/env node
// MCP para publicar historias de Instagram con la API interna de la app de
// Android (lib/app-api.mjs). La sesión sale de authenticate (usuario y
// contraseña, lib/login.mjs): no hace falta emulador ni navegador.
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
import { extname, join, resolve } from 'node:path';
import * as api from './lib/app-api.mjs';
import { login } from './lib/login.mjs';
import { loginPage } from './lib/login-page.mjs';

const HOME = process.env.IG_MCP_HOME ?? join(homedir(), '.local/share/ig-mcp');
// IG_MCP_ACCOUNT fija la cuenta del proyecto (ver README).
const PINNED = process.env.IG_MCP_ACCOUNT?.replace(/^@/, '') || null;

const run = promisify(execFile);
const text = (t) => ({ content: [{ type: 'text', text: t }] });
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true });
const localTime = (unix) => new Date(unix * 1000).toLocaleString('es-AR', {
  weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
});
// Errores de sesión: con cualquiera de los dos, la tool abre sola la página
// de login y, si el usuario entra, se vuelve a ejecutar.
const EXPIRED = 'Instagram cerró la sesión (login_required).';
const NO_SESSION = 'No hay sesión de Instagram.';

async function pickSession(account) {
  const wanted = account?.replace(/^@/, '') || PINNED;
  if (PINNED && account && wanted !== PINNED) return { error: `Este proyecto publica solo en @${PINNED} (IG_MCP_ACCOUNT).` };
  const all = await api.loadSessions(HOME);
  if (!all.length) return { error: NO_SESSION };
  if (wanted) {
    const s = all.find((x) => x.username === wanted);
    return s ? { session: s } : { error: NO_SESSION };
  }
  if (all.length > 1) return { error: `Hay varias cuentas (${all.map((x) => '@' + x.username).join(', ')}): pasar account.` };
  return { session: all[0] };
}

// Login de una cuenta; devuelve { ok, message } o { error }.
async function loginAccount({ username, password }) {
  if (PINNED && username !== PINNED) return { error: `Este proyecto usa solo @${PINNED} (IG_MCP_ACCOUNT).` };
  const previous = (await api.loadSessions(HOME)).find((x) => x.username === username) ?? null;
  const r = await login({ username, password, previous });
  if (r.error) return r;
  const me = await api.userInfo(r.session);
  if (me.error) return { error: `Instagram dio la sesión pero no la acepta: ${me.error}` };
  await api.saveSession(HOME, r.session);
  return { ok: true, message: `Sesión de @${r.session.username} guardada (${previous ? 'mismo dispositivo que la sesión anterior' : 'dispositivo nuevo'}).` };
}

// Abre una página local para que el usuario escriba usuario y contraseña: la
// contraseña no pasa por el chat. Espera a que entre (o a que pasen 10 min).
// Una sola página a la vez: si ya hay una abierta, se espera esa.
let pending = null;
function loginFlow(account, extra) {
  if (pending) return pending;
  pending = (async () => {
    const username = account?.replace(/^@/, '') || PINNED || '';
    const { url, done } = await loginPage({ username, locked: Boolean(PINNED), open: !process.env.IG_MCP_NO_BROWSER, onSubmit: loginAccount });
    console.error(`ig-mcp: login en ${url}`);
    const token = extra?._meta?.progressToken;
    if (token !== undefined) {
      await extra.sendNotification({ method: 'notifications/progress', params: { progressToken: token, progress: 0, message: `Abrí ${url} para iniciar sesión` } }).catch(() => {});
    }
    const r = await done;
    return { ...r, url };
  })().finally(() => { pending = null; });
  return pending;
}

async function authenticate({ account }, extra) {
  const r = await loginFlow(account, extra);
  return r.ok ? text(r.message) : fail(`${r.error} (página de login: ${r.url}, ya cerrada)`);
}

// Si la tool falla por falta de sesión, abre el login y la repite una vez.
const withLogin = (fn) => async (args, extra) => {
  const r = await fn(args, extra);
  const why = r?.isError && r.content?.[0]?.text;
  if (why !== EXPIRED && why !== NO_SESSION) return r;
  const l = await loginFlow(args?.account, extra);
  if (!l.ok) return fail(`${why} Se abrió la página de login y no se pudo entrar: ${l.error}`);
  return fn(args, extra);
};

async function listAccounts() {
  const all = await api.loadSessions(HOME);
  if (!all.length) return fail(NO_SESSION);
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
const SLOT_DOC = 'Dónde va el sticker: [left, top, ancho, alto, grados] en px de la historia (1080×1920), como un div con transform: rotate() (grados horarios alrededor del centro). Si el diseño es HTML, son los valores del div que marca el hueco.';

const INSTRUCTIONS = `ig-mcp publica historias de Instagram con la API privada de la app de Android, sin navegador ni emulador.

Qué se puede hacer:
- Publicar una foto (.png/.jpg) o un video (.mp4/.mov, hasta 60 s), 1080×1920, para todos (audience "public") o solo para Mejores amigos ("besties"). Se publica en el momento: no hay programación.
- Agregar stickers interactivos que dibuja Instagram, combinables en la misma historia: pregunta (question), encuesta de 2 a 4 opciones (poll), deslizador con emoji (slider), cuenta regresiva (countdown). Cada uno va en un hueco (slot) en px; la imagen va limpia, sin dibujar el sticker. Se ven en la app del celular; en la web de escritorio el hueco queda vacío (solo una zona clickeable que pide usar el celular).
- Poner una canción del catálogo de Instagram (music): buscarla con search_music y pasar su id. Suena y la historia muestra "artista · canción" arriba. Instagram no dibuja tarjeta de la canción: si se quiere una, va dibujada en la imagen.
- Listar las historias activas (list_stories) y borrarlas (delete_story).

Qué no se puede: otros stickers (link, mención, ubicación...), programar, leer respuestas, publicar en el feed o reels.

Flujo típico: (1) list_accounts si no se sabe qué cuenta; (2) search_music si lleva música; (3) upload_story con audience "besties" para probar; (4) list_stories para confirmar; (5) recién con OK del usuario, upload_story con audience "public".

Documentación: README.md (capacidades, tools, ejemplos), docs/stickers/<tipo>.md (qué es cada sticker, cómo se ve, propiedades y cómo ocupa el slot: question, poll, slider, countdown, music) y docs/endpoints.md (los requests).

Reglas: publicar para todos y borrar historias ajenas a la prueba son acciones visibles o irreversibles: pedir OK al usuario. Las pruebas van a "besties". Sesión: si no hay o venció, cualquier tool abre sola en el navegador una página local de login, espera a que el usuario entre (hasta 10 min) y sigue. Avisarle al usuario que escriba usuario y contraseña en esa página; nunca pedir la contraseña por el chat. authenticate hace lo mismo a pedido (cambiar de cuenta o renovar).`;

const server = new McpServer({ name: 'ig-mcp', version: '0.5.0' }, { instructions: INSTRUCTIONS });

server.registerTool('authenticate', {
  description: 'Inicia sesión en Instagram y guarda la sesión de la cuenta (reemplaza la anterior). Normalmente no hace falta llamarla: las demás tools abren el login solas si no hay sesión o venció. Usarla para entrar a pedido del usuario o cambiar de cuenta. Abre en el navegador una página local (127.0.0.1) donde el usuario escribe usuario y contraseña: no pedirle la contraseña por el chat. La tool espera hasta que el usuario entre (hasta 10 minutos) y devuelve el usuario con sesión o el motivo del error. Avisarle al usuario que se abrió la página antes de llamarla. No soporta verificación en dos pasos.',
  inputSchema: {
    account: z.string().optional().describe('Usuario a precargar en la página (con o sin @). Si el proyecto fija IG_MCP_ACCOUNT, se usa esa y no se puede cambiar'),
  },
}, authenticate);

// En Claude Code aparece como el comando /ig-mcp:login [cuenta].
server.registerPrompt('login', {
  description: 'Iniciar sesión en Instagram (o cambiar de cuenta): abre la página local de login',
  argsSchema: {
    account: z.string().optional().describe('Usuario a precargar (opcional)'),
  },
}, ({ account }) => ({
  messages: [{
    role: 'user',
    content: {
      type: 'text',
      text: `Llamá a la tool authenticate de ig-mcp${account ? ` con account "${account}"` : ''}. Avisame que se abrió la página de login en el navegador para que escriba usuario y contraseña ahí, y después decime con qué cuenta quedó la sesión.`,
    },
  }],
}));

server.registerTool('list_accounts', {
  description: 'Lista las cuentas con sesión guardada y si Instagram todavía la acepta ("sesión ok" / "sesión vencida"). Usarla para saber qué valor pasar en account o para diagnosticar errores de sesión. No publica nada ni devuelve tokens.',
  inputSchema: {},
}, withLogin(listAccounts));

server.registerTool('upload_story', {
  description: `Publica ya una historia de Instagram. Devuelve el id de la historia.

Archivo: foto .png/.jpg o video .mp4/.mov (hasta 60 s; con música hasta 45 s), pensado para 1080×1920. Ruta absoluta.

Stickers (opcionales, combinables, uno de cada tipo): question, poll, slider, countdown. Los dibuja Instagram en el slot: la imagen tiene que ir limpia, sin el sticker dibujado. En la web de escritorio (PC) no se ven: el hueco queda vacío, con una zona clickeable que pide abrir la historia en el celular. Cómo encaja cada uno en el slot:
- question: ancho exacto del slot; el alto lo decide Instagram según las líneas del texto (~0,51 × ancho con una línea) y queda centrado en el slot. Un círculo con la foto de perfil sobresale ~54 px arriba de la tarjeta.
- poll: llena el slot entero (ancho y alto), con 2 a 4 opciones.
- slider: llena el slot entero; su forma natural es ~2,1 : 1.
- countdown: proporción fija ~1,695 : 1; queda lo más grande que entra en el slot, centrada.
Detalle y capturas de cada uno: docs/stickers/<tipo>.md.

Música (music): id de search_music y start_ms. Reemplaza todo el audio del video (el sonido original se pierde). Dura lo que dura la historia: con video, el largo del video; con foto, duration_ms (el MCP arma un video con la foto fija). Si start_ms + duración pasa el final de la canción, el resto queda mudo. No dibuja tarjeta: la canción aparece arriba, junto al nombre de la cuenta.

audience "besties" (Mejores amigos) para probar; "public" es visible para todos los seguidores: pedir OK al usuario antes.`,
  inputSchema: {
    path: z.string().describe('Ruta absoluta a la foto (.png/.jpg) o al video (.mp4/.mov)'),
    account: z.string().optional().describe('Usuario de Instagram (con o sin @). Opcional si hay una sola sesión o si el proyecto fija IG_MCP_ACCOUNT'),
    audience: z.enum(['public', 'besties']).default('public').describe('"public": todos los seguidores (pedir OK). "besties": solo Mejores amigos, para pruebas'),
    question: z.object({
      text: z.string().min(1).describe('La pregunta que muestra el sticker'),
      slot: SLOT.describe(SLOT_DOC + ' La tarjeta blanca toma ese ancho y queda centrada; el alto sale del texto'),
    }).optional().describe('Sticker de pregunta: los seguidores responden con texto'),
    poll: z.object({
      question: z.string().describe('Título de la encuesta'),
      options: z.array(z.string().min(1)).min(2).max(4).describe('Opciones, de 2 a 4'),
      slot: SLOT.describe(SLOT_DOC + ' La encuesta llena el slot; las opciones se acomodan al alto'),
    }).optional().describe('Sticker de encuesta: los seguidores votan una opción'),
    slider: z.object({
      question: z.string().describe('Texto arriba del deslizador'),
      emoji: z.string().default('😍').describe('Un emoji, el que se desliza'),
      slot: SLOT.describe(SLOT_DOC + ' Llena el slot; queda mejor con proporción ~2,1 : 1'),
    }).optional().describe('Sticker de deslizador con emoji: los seguidores puntúan deslizando'),
    countdown: z.object({
      text: z.string().min(1).describe('Título de la cuenta regresiva'),
      end: z.string().describe('Fin, ISO 8601 con zona horaria (ej. 2026-12-24T21:00:00-03:00). Tiene que ser futuro'),
      slot: SLOT.describe(SLOT_DOC + ' Proporción fija ~1,695 : 1: queda lo más grande que entra, centrada'),
    }).optional().describe('Sticker de cuenta regresiva hasta una fecha'),
    music: z.object({
      id: z.string().describe('id de la canción, de search_music'),
      start_ms: z.number().int().min(0).default(0).describe('Desde qué momento de la canción suena, en ms. search_music da los destacados que sugiere Instagram'),
      duration_ms: z.number().int().min(1000).max(45000).optional().describe('Solo con foto: cuánto dura la historia y la canción, en ms (por defecto 15000, máximo 45000). Con video se usa el largo del video'),
    }).optional().describe('Canción del catálogo de Instagram (ver search_music). Reemplaza el audio del video'),
  },
}, withLogin(uploadStory));

server.registerTool('search_music', {
  description: 'Busca canciones en el catálogo de música de Instagram (el mismo del sticker de música de la app). Devuelve hasta 15 resultados: título — artista · duración · explícita · id · destacados (momentos que sugiere Instagram para empezar, en m:ss). Pasar el id y un destacado (en ms) a upload_story.music. No publica nada.',
  inputSchema: {
    query: z.string().min(1).describe('Canción, artista o palabras (ej. "gorillaz feel good")'),
    account: z.string().optional().describe('Usuario de Instagram (con o sin @)'),
  },
}, withLogin(searchMusic));

server.registerTool('delete_story', {
  description: 'Borra una historia activa de la cuenta, por su id (de list_stories o de upload_story). Irreversible: pedir OK al usuario, salvo que sea una prueba que el propio agente publicó en Mejores amigos.',
  inputSchema: {
    id: z.string().describe('id de la historia'),
    account: z.string().optional().describe('Usuario de Instagram (con o sin @)'),
  },
}, withLogin(deleteStory));

server.registerTool('list_stories', {
  description: 'Historias activas de la cuenta (las de las últimas 24 h), una por línea: hora · público (pública o Mejores amigos) · foto o video y duración · canción · id · preguntas. Usarla para confirmar una publicación o para obtener ids. No publica nada.',
  inputSchema: {
    account: z.string().optional().describe('Usuario de Instagram (con o sin @)'),
  },
}, withLogin(listStories));

await server.connect(new StdioServerTransport());
