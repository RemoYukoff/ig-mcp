# ig-mcp

MCP para publicar historias de Instagram con la API interna de la app de
Android: los mismos requests que manda la app, capturados con Frida y
replicados directo contra `i.instagram.com`. Publica para todos o solo para
**Mejores amigos**, fotos o videos, con **música** del catálogo de Instagram
y con los stickers de **pregunta**, **encuesta**, **deslizador** y **cuenta
regresiva**.

El repo trae también el entorno de investigación con el que se sacan esos
requests ([`research/`](research/README.md)): un emulador Android con root,
Instagram y Frida enganchado al cifrado de la app, que muestra cada request
con su URL, headers y body. Con eso se importa la sesión y se suman flujos
nuevos. Lo que falta está en [`TODO.md`](TODO.md).

> Es la API privada de la app, no una pública: Instagram no la autoriza para
> clientes de terceros, puede cambiar con cualquier versión de la app y una
> cuenta que la usa puede quedar marcada. Probar con Mejores amigos.

## Instalación

Necesita Node 20+, y ffmpeg/ffprobe para video y música.

```bash
git clone https://github.com/RemoYukoff/ig-mcp.git
cd ig-mcp && npm install
claude mcp add --scope user ig-mcp -- node "$PWD/server.mjs"
```

Para la sesión hace falta, una vez, el entorno de [`research/`](research/README.md):
iniciar sesión en la app dentro del emulador, capturar y correr
`import_session`. Después el MCP no usa el emulador.

## Tools

| Tool | Qué hace |
| --- | --- |
| `import_session` | Toma la sesión de la app (headers e ids del dispositivo) del último request autenticado de una captura (`research/run/reqs.out` por defecto), comprueba que Instagram la acepte y la guarda por usuario. |
| `list_accounts` | Cuentas con sesión importada y si Instagram todavía la acepta. |
| `search_music` | Busca canciones en el catálogo de música de Instagram: título, artista, duración, id y momentos destacados. |
| `upload_story` | Publica ya una imagen (`.png`/`.jpg`) o un video (`.mp4`/`.mov`, hasta 60 s), 1080×1920. `music`: `id` (de `search_music`), `start_ms` y, con foto, `duration_ms` (el MCP arma el video); la canción reemplaza el audio del video y dura lo que dura el video. `audience`: `public` o `besties` (Mejores amigos). Stickers (combinables): `question` (`text`), `poll` (`question`, `options`), `slider` (`question`, `emoji`), `countdown` (`text`, `end`), cada uno con `slot`: el hueco del diseño en px (left, top, ancho, alto, grados). `account` es opcional con una sola sesión o con `IG_MCP_ACCOUNT`. |
| `list_stories` | Historias activas: hora, público, foto o video, canción, id y preguntas de sus stickers. |
| `delete_story` | Borra una historia activa por id. |

Los stickers los dibuja Instagram: la imagen va limpia y el request lleva el
tipo y la posición. Cómo interpreta Instagram la posición (centro, ancho, alto
según el texto, rotación): [`docs/STICKERS.md`](docs/STICKERS.md).

## Una cuenta por proyecto

Para fijar la cuenta de un proyecto, agregar en su raíz un `.mcp.json` con el
mismo nombre de server; pisa al de usuario y las tools usan solo esa cuenta:

```json
{
  "mcpServers": {
    "ig-mcp": {
      "command": "node",
      "args": ["/ruta/a/ig-mcp/server.mjs"],
      "env": { "IG_MCP_ACCOUNT": "mi.cuenta" }
    }
  }
}
```

## Datos

`~/.local/share/ig-mcp/` (o `IG_MCP_HOME`):

- `sessions/<usuario>.json` (0600): headers de la app (incluido el token
  `authorization`), ids del dispositivo, foto de perfil y fecha de captura.

El MCP nunca devuelve tokens. Si Instagram cierra la sesión, las tools lo
dicen: capturar de nuevo e importar.

## Variables

| Variable | Por defecto |
| --- | --- |
| `IG_MCP_ACCOUNT` | sin fijar (cuenta del proyecto) |
| `IG_MCP_HOME` | `~/.local/share/ig-mcp` |

## Límites

- Se publica en el momento: la programación no está capturada todavía.
- Instagram no dibuja la tarjeta de la música: si se quiere, va dibujada en la
  imagen o el video (ver `docs/STICKERS.md`).
- La sesión es la de un dispositivo (el emulador): si Instagram la invalida o
  cambian los headers que exige, hay que volver a capturar.
