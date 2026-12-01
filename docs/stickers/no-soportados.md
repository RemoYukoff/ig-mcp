# Stickers no soportados

Capturados o vistos en la app, pero no disponibles en el MCP.

| Sticker | Por qué no | Qué se sabe |
|---|---|---|
| Ubicación | Instagram no lo dibuja: la app lo pinta en la imagen. Por la API se guarda (`story_locations`) pero no se ve | Modelo abajo |
| Hora | Igual que la ubicación; por la API no queda nada | Solo `static_models` |
| Mención | Capturada, falta validar cómo se ve. Menciona a una cuenta real | Modelo abajo |
| Link | No capturado | — |
| "Agregá el tuyo" | Descartado | Se dibuja bien por la API |
| Polaroid | Descartado | — |
| Encuesta clásica ("A \| B") | Ignora la caja, sin medir | [`poll.md`](poll.md#encuesta-clásica) |

## Modelos capturados

Ubicación (`location_sticker`):

```json
{"type": "location", "meta_place_id": "<id del lugar>",
 "is_sticker": true, "tap_state": 0, "tap_state_str_id": "location_sticker_vibrant"}
```

Hora (`time_sticker_digital`), solo en `static_models`:

```json
{"str_id": "time_sticker_digital", "sticker_type": "time"}
```

Mención:

```json
{"type": "mention", "user_id": "<pk del usuario>", "display_type": "mention_username",
 "is_sticker": true, "tap_state": 0, "tap_state_str_id": "mention_sticker_redesign_default"}
```

"Agregá el tuyo" (`prompt_sticker_bundle_id`), llena el slot (pedido 578×330 →
577×329):

```json
{"type": "prompt", "prompt_type": "0", "text": "<texto>", "background_color": "#ffffffff",
 "custom_text_color": "#ffffffff", "is_sticker": true, "tap_state": 0,
 "tap_state_str_id": "prompt_sticker_bundle_id"}
```

(más la caja en cada uno; ver [README](README.md#detalle-técnico-común).)
