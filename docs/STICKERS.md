# Stickers en configure_to_story

Instagram dibuja el sticker: la imagen va limpia y el request solo lleva el
tipo y la caja en `tap_models` (interactivo) y `static_models`. Las medidas de
abajo salen de historias de calibración (una grilla de 1080×1920 con la caja
pedida marcada, capturas del iPhone del 2026-12-01).

## Sticker de pregunta (`expressive_question_sticker`)

Campos de la caja (fracciones de 1080×1920): `x`, `y` (centro), `width`,
`height`, `rotation`.

| campo | cómo lo usa Instagram | medido |
|---|---|---|
| `x`, `y` | centro del sticker **entero**, contando el círculo de la foto de perfil que sobresale arriba | pedido 540,960 → 540,962 |
| `width` | ancho de la tarjeta blanca, exacto | pedido 648 → 648; pedido 790 → 795 |
| `height` | **no manda**: el alto sale del contenido (líneas de la pregunta) a ese ancho | pedido 384 con 1 línea → 384; pedido 440 con 2 líneas → 550 |
| `rotation` | fracción de vuelta (grados / 360), horaria, alrededor del centro (`x`, `y`) | pedido 10° → 10° horario |

- El círculo de la foto sobresale ~54 px (en 1080×1920) por encima de la
  tarjeta, con anchos de 648 y 790. La tarjeta blanca va de `top + 54` a
  `bottom` del sticker entero.
- Alto de la tarjeta (sin el círculo): ~331 px con una línea a 648 de ancho;
  ~495 px con dos líneas a 790.
- Para que la tarjeta tape un hueco del diseño (`left, top, w, h, rot` en px,
  como un `div` con `transform: rotate()`): `x = (left + w/2) / 1080`,
  `width = w / 1080`, `y = (top + h/2 - 27) / 1920` (sube medio círculo, así
  el centro de la **tarjeta** cae en el centro del hueco), `rotation = rot / 360`.
  Es lo que hace `question.slot` en `upload_story`. Si la pregunta ocupa más líneas
  que las que entran en `h`, la tarjeta se pasa por arriba y por abajo por igual.
