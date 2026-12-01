# ig-mcp

MCP que publica historias de Instagram replicando los requests de la app de
Android (`server.mjs` + `lib/app-api.mjs`). Qué hace y cómo se usa:
[`README.md`](README.md). Lo que falta: [`TODO.md`](TODO.md).

- **Para sumar un flujo nuevo**, seguir
  [`research/README.md`](research/README.md): el emulador con Frida, cómo leer
  la captura y cómo pasar un request al MCP.
- **La sesión sale de `authenticate`** (`lib/login.mjs`): abre una página
  local (`lib/login-page.mjs`) donde el usuario escribe usuario y contraseña.
  Si una tool no tiene sesión o venció, abre esa página sola y se repite al
  entrar. Nunca pedir ni pasar la contraseña por el chat, ni guardarla.
- **El MCP no usa el emulador.** El emulador de `research/` es solo para
  investigar y documentar (capturar endpoints, calibrar stickers). Publicar y
  verificar va por la API; lo que no se pueda hacer sin emulador, no se hace.
- **Probar siempre para Mejores amigos** (`audience: "besties"`) y confirmar
  con `list_stories`. Publicar para todos es visible: pedir OK antes.
- **Nunca mostrar ni devolver tokens**: `research/run/reqs.out` y
  `~/.local/share/ig-mcp/sessions/` tienen el `authorization` de la cuenta. Al
  mostrar headers, taparlos.
- **Los stickers interactivos los dibuja Instagram**: no dibujarlos en la
  imagen. Para ubicar uno nuevo, medirlo con una imagen de calibración
  ([`docs/stickers/`](docs/stickers/README.md), un `.md` por sticker). La tarjeta de la música no la
  dibuja nadie: es libre. En la web de escritorio el hueco del sticker queda
  vacío (la app hornea el sticker en la imagen; el MCP no): avisarlo, no
  "arreglarlo" dibujándolo.
- **La documentación es para agentes**: las descripciones de las tools, las
  `instructions` del servidor (`server.mjs`) y el `README.md` tienen que
  alcanzar para usar todo sin leer el código. Al sumar algo, actualizar la
  tabla "Qué se puede hacer" del README y la descripción de la tool.
