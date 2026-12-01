# Deslizador con emoji (`slider`)

Tarjeta blanca con un texto y una barra con un emoji: los seguidores lo
deslizan para puntuar, y la cuenta ve el promedio.

![Deslizador con 🍕 en su slot](img/slider.png)

*Slot `[140, 1150, 560, 265, 0]`.*

## Propiedades

| Propiedad | Tipo | Obligatoria | Qué es |
|---|---|---|---|
| `question` | texto | sí | Texto arriba de la barra |
| `emoji` | un emoji | no (😍) | El emoji que se desliza |
| `slot` | `[left, top, ancho, alto, grados]` | sí | El hueco (ver [README](README.md#el-slot)) |

```json
"slider": { "question": "¿Cuánta hambre?", "emoji": "🍕", "slot": [140, 1150, 560, 265, 0] }
```

## Cómo ocupa el slot

- **Lo llena**: ancho y alto del slot, centrado (pedido 381×180 → 381×179).
- Forma natural ~2,1 : 1 (ancho : alto): con otra proporción el texto y la
  barra quedan con mucho aire o apretados.

## Detalle técnico

`story_sticker_ids`: `emoji_slider_<emoji>` (el emoji va en el id, ej.
`emoji_slider_🍕`). Modelo en `tap_models`:

```json
{"type": "slider", "question": "<texto>", "emoji": "🍕", "background_color": "#ffffff",
 "text_color": "#000000", "is_sticker": true, "tap_state": 0, "tap_state_str_id": "emoji_slider_🍕"}
```

La caja es el slot tal cual. Con `tap_state_str_id: "emoji_slider_vibrant"`
(el id que devuelve la historia) el texto sale espejado.
