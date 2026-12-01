# Stickers

Un archivo por sticker: qué es, cómo se ve, sus propiedades en
`upload_story`, cómo ocupa el `slot` y el detalle técnico de lo que manda el
MCP.

| Sticker | Parámetro de `upload_story` | Estado | Archivo |
|---|---|---|---|
| Pregunta | `question` | ✅ | [`question.md`](question.md) |
| Encuesta (2 a 4 opciones) | `poll` | ✅ | [`poll.md`](poll.md) |
| Deslizador con emoji | `slider` | ✅ | [`slider.md`](slider.md) |
| Cuenta regresiva | `countdown` | ✅ | [`countdown.md`](countdown.md) |
| Música | `music` | ✅ (sin tarjeta visible) | [`music.md`](music.md) |
| Encuesta clásica ("A \| B") | — | ❌ sin medir | [`poll.md`](poll.md#encuesta-clásica) |
| Mención | — | ❌ capturada, sin validar | [`no-soportados.md`](no-soportados.md) |
| Ubicación, hora | — | ❌ Instagram no los dibuja | [`no-soportados.md`](no-soportados.md) |
| Link, "Agregá el tuyo", polaroid | — | ❌ | [`no-soportados.md`](no-soportados.md) |

Se pueden combinar en una misma historia, uno de cada tipo, sobre foto o
video.

## El `slot`

Los stickers interactivos (pregunta, encuesta, deslizador, cuenta regresiva)
los **dibuja Instagram**: la imagen va limpia y cada sticker lleva un `slot`,
el hueco donde tiene que caer, en px de la historia (1080×1920):

```
slot: [left, top, ancho, alto, grados]
```

Es la caja de un `div` del diseño con `transform: rotate(grados)`: los grados
son horarios, alrededor del centro del hueco. Si el diseño es HTML, se copian
los valores del `div` que marca el hueco. Cada sticker ocupa el slot a su
manera (ver su archivo): algunos lo llenan, otros respetan solo el ancho o
mantienen su proporción.

La música es distinta: no tiene `slot` porque Instagram no dibuja nada (ver
[`music.md`](music.md)).

## Detalle técnico común

Los stickers van en el body de `POST /api/v1/media/configure_to_story/` como
listas JSON (los arma `stickerFields` en `lib/app-api.mjs`):

- `tap_models`: un modelo por sticker interactivo.
- `static_models`: la capa fija; solo la usa la pregunta.
- `story_sticker_ids`: los ids de todos, separados por coma.

Caja de cada modelo, en fracciones de 1080×1920: `x`, `y` (centro), `width`,
`height`, `rotation` (**fracción de vuelta**: grados / 360, horaria),
`z` (orden) y `scale_x`/`scale_y` (proporcionales al ancho; la app los manda,
Instagram no los usa para dibujar).

Los ids tienen que ser los exactos que manda la app (los de cada archivo).
Con los que devuelve la historia (`polling_sticker_vibrant`,
`emoji_slider_vibrant`) la encuesta no se dibujó y el deslizador salió con el
texto espejado.

Las medidas salen de historias de calibración publicadas para Mejores amigos
sobre una grilla con el hueco marcado en rojo (`research/calibracion/grid.html`,
ver [`research/README.md`](../../research/README.md)), vistas en el teléfono y
en el emulador. Las capturas de `img/` son de esas historias. Modelos de la app
de Android 446.0.0.0.17, medidos el 2026-12-01.
