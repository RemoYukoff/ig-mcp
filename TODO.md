# TODO

Cada flujo nuevo se captura con [`research/`](research/README.md) haciendo la
acción a mano en la app (para Mejores amigos), y se replica en
`lib/app-api.mjs`.

- [ ] **Verificación en dos pasos y checkpoint en el login.** `authenticate`
  solo hace usuario y contraseña. Capturar el login de una cuenta con 2FA y
  el de "¿Fuiste vos?" para sumar el paso del código.
- [ ] **Programar historias.** Ver si la app lo permite para historias; si no,
  programarlas del lado del MCP.
- [ ] **Sticker de link.** Capturar y medir como el de pregunta
  (`docs/stickers/`).
- [ ] **Leer respuestas del sticker de pregunta.**
- [ ] **Alto del sticker de pregunta.** Medir cuánto crece la tarjeta por cada
  línea de texto según el ancho, para poder avisar si no entra en el `slot`.
- [ ] **Encuesta clásica de 2 opciones.** Con `is_multi_option_poll: false`
  Instagram dibuja la encuesta vieja ("PIZZA | SUSHI", dos mitades con los
  textos grandes), que ya no está en el editor de la app. Medir cómo usa la
  caja (la ignoró: salió mucho más grande) y exponerla como estilo de `poll`.
