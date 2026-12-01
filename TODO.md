# TODO

Cada flujo nuevo se captura con [`research/`](research/README.md) haciendo la
acción a mano en la app (para Mejores amigos), y se replica en
`lib/app-api.mjs`.

- [ ] **Login por la API.** El body del login de la app ya se vio en una
  captura vieja (sin URLs: era antes de decodificar HPACK), con la contraseña
  cifrada como `#PWD_INSTAGRAM:4:...`. Recapturarlo con URL y headers y
  replicarlo daría la sesión sin emulador. Falta ver cómo se cifra la
  contraseña (clave pública que manda el servidor) y si pide verificación.
- [ ] **Video en historias.** Capturar la subida (`rupload_igvideo` y
  `configure_to_story` con `?video=1` o similar).
- [ ] **Programar historias.** Ver si la app lo permite para historias; si no,
  programarlas del lado del MCP.
- [ ] **Sticker de link.** Capturar y medir como el de pregunta
  (`docs/STICKERS.md`).
- [ ] **Música.** Capturar el sticker de música con una canción del catálogo.
- [ ] **Encuesta, mención y ubicación.** Más tipos de `tap_models`.
- [ ] **Leer respuestas del sticker de pregunta.**
- [ ] **Alto del sticker de pregunta.** Medir cuánto crece la tarjeta por cada
  línea de texto según el ancho, para poder avisar si no entra en el `slot`.
