# ig-mcp

MCP para publicar historias de Instagram con la API privada de la app de
Android: los mismos requests que manda la app, capturados con Frida y
replicados directo contra `i.instagram.com`. No usa navegador ni emulador.

> Es la API privada de la app, no una pública: Instagram no la autoriza para
> clientes de terceros, puede cambiar con cualquier versión de la app y una
> cuenta que la usa puede quedar marcada. Probar con Mejores amigos.

## Qué se puede hacer

| Capacidad | Estado | Cómo |
|---|---|---|
| Historia de foto (.png/.jpg) | ✅ | `upload_story` |
| Historia de video (.mp4/.mov, hasta 60 s) | ✅ | `upload_story` |
| Para todos o solo Mejores amigos | ✅ | `upload_story.audience`: `public` / `besties` |
| Sticker de pregunta | ✅ | `upload_story.question` |
| Sticker de encuesta (2 a 4 opciones) | ✅ | `upload_story.poll` |
| Sticker de deslizador con emoji | ✅ | `upload_story.slider` |
| Sticker de cuenta regresiva | ✅ | `upload_story.countdown` |
| Música del catálogo de Instagram (hasta 45 s) | ✅ | `search_music` + `upload_story.music` |
| Iniciar sesión con usuario y contraseña, sin pasar por el chat | ✅ | `/mcp` → ig-mcp → Authenticate (OAuth) |
| Verificación en dos pasos (código) | ❌ | no implementado |
| Ver las historias activas | ✅ | `list_stories` |
| Borrar una historia | ✅ | `delete_story` |
| Tarjeta visible de la canción | ➖ | Instagram no la dibuja: dibujarla en la imagen si se quiere |
| Otros stickers (link, mención, ubicación...) | ❌ | no implementados |
| Programar una historia | ❌ | no implementado: se publica en el momento |
| Leer respuestas de stickers | ❌ | no implementado |
| Feed, reels, carruseles | ❌ | fuera de alcance |

Lo que falta: [`TODO.md`](TODO.md).

## Tools

| Tool | Para qué | Devuelve |
|---|---|---|
| `upload_story` | Publicar una foto o un video, con stickers y música opcionales | id de la historia |
| `search_music` | Buscar una canción para `upload_story.music` | título, artista, duración, id y momentos destacados |
| `list_stories` | Confirmar una publicación u obtener ids | una línea por historia activa: hora, público, foto/video, canción, id, preguntas |
| `delete_story` | Borrar una historia por id | confirmación |
| `list_accounts` | Saber qué cuentas hay y si la sesión sigue viva | una línea por cuenta |

Cada conexión al MCP es de una sola cuenta de Instagram: la que se eligió al
autenticarse. Las tools no reciben cuenta.

## Stickers: el `slot`

Los stickers los dibuja Instagram. La imagen va **limpia** y cada sticker
lleva un `slot`: el hueco donde tiene que caer, en px de la historia
(1080×1920), como un `div` del diseño:

```
slot: [left, top, ancho, alto, grados]     // grados: horarios, alrededor del centro
```

| Sticker | Cómo ocupa el slot |
|---|---|
| `question` | Ancho exacto; el alto lo decide Instagram según las líneas del texto (~0,51 × ancho con una línea), centrado. Un círculo con la foto de perfil sobresale ~54 px arriba |
| `poll` | Llena el slot (ancho y alto) con 2 a 4 opciones |
| `slider` | Llena el slot; forma natural ~2,1 : 1 |
| `countdown` | Proporción fija ~1,695 : 1: lo más grande que entra, centrado |

Un archivo por sticker, con captura, propiedades y detalle técnico: [`docs/stickers/`](docs/stickers/README.md). Los requests: [`docs/endpoints.md`](docs/endpoints.md).

## Música

Detalle: [`docs/stickers/music.md`](docs/stickers/music.md).

1. `search_music` con el nombre de la canción o del artista → elegir un `id`
   y, si se quiere, un momento destacado.
2. `upload_story` con `music: { id, start_ms }` (y `duration_ms` si es una
   foto).

- **Reemplaza todo el audio** del video: el sonido original se pierde.
- **Dura lo que dura la historia**: con video, el largo del video (máximo
  45 s con música); con foto, `duration_ms` (por defecto 15 s, máximo 45 s;
  el MCP convierte la foto en video).
- **Si el tramo pasa el final de la canción**, el resto queda mudo.
- **No hay tarjeta visible**: la historia muestra "artista · canción" arriba,
  junto al nombre de la cuenta. Si se quiere una tarjeta, se dibuja en la
  imagen (cualquier diseño).

## Ejemplos

Foto para Mejores amigos con encuesta y música:

```json
{
  "path": "/ruta/historia.png",
  "audience": "besties",
  "poll": { "question": "¿Qué pedimos?", "options": ["Pizza", "Sushi", "Tacos"], "slot": [600, 700, 360, 339, 8] },
  "music": { "id": "1809233962706336", "start_ms": 65000, "duration_ms": 15000 }
}
```

Video con cuenta regresiva:

```json
{
  "path": "/ruta/video.mp4",
  "audience": "besties",
  "countdown": { "text": "Nochebuena", "end": "2026-12-24T21:00:00-03:00", "slot": [380, 1500, 560, 330, -5] }
}
```

## Reglas para agentes

- Probar con `audience: "besties"` y confirmar con `list_stories`.
- Publicar con `public` es visible para todos: pedir OK al usuario antes.
- `delete_story` es irreversible: pedir OK, salvo pruebas propias en
  Mejores amigos.
- No dibujar en la imagen los stickers interactivos: los dibuja Instagram.
- Si el MCP figura como "Needs authentication" o una tool dice que la sesión
  venció: pedirle al usuario que entre con `/mcp` → ig-mcp → Authenticate.
  Nunca pedir la contraseña por el chat.

## Instalación

Necesita Node 20+, y ffmpeg/ffprobe para video y música.

Es un servidor HTTP local (`http://127.0.0.1:8765/mcp`) que tiene que estar
corriendo; con systemd de usuario:

```bash
git clone https://github.com/RemoYukoff/ig-mcp.git ~/repos/ig-mcp
cd ~/repos/ig-mcp && npm install
cp contrib/ig-mcp.service ~/.config/systemd/user/   # ajustar la ruta de node si hace falta
systemctl --user enable --now ig-mcp
claude mcp add --transport http --scope user ig-mcp http://127.0.0.1:8765/mcp
```

**Login:** en Claude Code, `/mcp` → ig-mcp → **Authenticate**. Se abre en el
navegador el formulario de Instagram (servido por el MCP local); al entrar,
el MCP inicia sesión en Instagram como la app (`lib/login.mjs`), guarda la
sesión y le devuelve al cliente un token OAuth atado a esa cuenta. La
contraseña va del navegador al MCP y de ahí a Instagram: no pasa por el
agente ni se guarda. Si Instagram cierra la sesión, ese token deja de valer y
`/mcp` vuelve a pedir Authenticate.

El entorno de [`research/`](research/README.md) (emulador con Frida) es solo
para encontrar endpoints nuevos: el MCP no lo usa.

## Una cuenta por proyecto

Para fijar la cuenta de un proyecto, agregar en su raíz un `.mcp.json` con el
mismo nombre de server y `?account=` en la URL; pisa al de usuario, el
formulario de login trae ese usuario fijo y un token de otra cuenta no sirve:

```json
{
  "mcpServers": {
    "ig-mcp": { "type": "http", "url": "http://127.0.0.1:8765/mcp?account=mi.cuenta" }
  }
}
```

Claude Code guarda un token por URL: cada proyecto con su URL se autentica
aparte.

## Datos

`~/.local/share/ig-mcp/` (o `IG_MCP_HOME`):

- `sessions/<usuario>.json` (0600): headers de la app (incluido el token
  `authorization`), ids del dispositivo, foto de perfil y fecha del login. La contraseña no se
  guarda.
- `oauth.json` (0600): clientes OAuth registrados y hashes de los tokens que
  tiene cada cliente, con su cuenta.

El MCP nunca devuelve tokens.

## Variables

| Variable | Por defecto |
| --- | --- |
| `IG_MCP_PORT` | `8765` |
| `IG_MCP_HOME` | `~/.local/share/ig-mcp` |

## Límites

- La sesión es la de un dispositivo: el primer login de una cuenta
  declara un teléfono nuevo (Pixel 7) y los siguientes reusan sus ids. Si la
  cuenta cierra sesión en todos los dispositivos, o Instagram la invalida, hay
  que volver a entrar.
- Sin verificación en dos pasos: con 2FA activado el login falla.
- Si Instagram cambia los headers o el login de la app, hay que volver a
  capturarlos con `research/`.
