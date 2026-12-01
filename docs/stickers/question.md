# Pregunta (`question`)

Tarjeta blanca con una pregunta y un campo "Escribí algo…": los seguidores
responden con texto. Lleva arriba un círculo con la foto de perfil de la
cuenta.

![Pregunta en su slot, rotada −6°](img/question.png)

*Slot `[120, 260, 600, 307, -6]` (recuadro rojo).*

## Propiedades

| Propiedad | Tipo | Obligatoria | Qué es |
|---|---|---|---|
| `text` | texto | sí | La pregunta |
| `slot` | `[left, top, ancho, alto, grados]` | sí | El hueco (ver [README](README.md#el-slot)) |

```json
"question": { "text": "¿Dónde comemos hoy?", "slot": [120, 260, 600, 307, -6] }
```

## Cómo ocupa el slot

- **Ancho**: el del slot, exacto.
- **Alto**: lo decide Instagram según las líneas del texto a ese ancho; el
  alto del slot no cuenta. Con una línea la tarjeta mide ~0,51 × ancho
  (331 px a 648 de ancho); con dos líneas, ~0,63 × ancho (495 px a 790).
- **Centro**: la tarjeta queda centrada en el slot. Si el texto ocupa más
  líneas de las que entran, se pasa por arriba y por abajo por igual.
- **Círculo**: la foto de perfil sobresale ~54 px por encima de la tarjeta,
  fuera del slot.

Para que encaje justo: slot de alto ≈ 0,51 × ancho con preguntas de una línea.

## Detalle técnico

`story_sticker_ids`: `expressive_question_sticker`. Va en `tap_models` y en
`static_models`:

```json
{"type": "question", "question": "<texto>", "background_color": "#ffffff", "text_color": "#000000",
 "profile_pic_url": "<foto de perfil>", "question_type": "text", "response_types": ["text", "media"],
 "question_response_count": 0, "viewer_can_interact": false, "is_clips_v2_media": false,
 "is_sticker": true, "tap_state": 0, "tap_state_str_id": "expressive_question_sticker"}
```

```json
{"z": 6000030, "str_id": "expressive_question", "sticker_type": "question"}
```

(más la caja en los dos.)

| Campo | Cómo lo usa Instagram | Medido |
|---|---|---|
| `x`, `y` | Centro del sticker **entero**, con el círculo de arriba | pedido 540,960 → 540,962 |
| `width` | Ancho de la tarjeta, exacto | 648 → 648; 790 → 795 |
| `height` | No cuenta: el alto sale del texto | 384 con 1 línea → 384; 440 con 2 líneas → 550 |
| `rotation` | Grados / 360, horaria, alrededor de (`x`, `y`) | 10° → 10° |

Del slot a la caja: `x = (left + ancho/2) / 1080`, `width = ancho / 1080`,
`y = (top + alto/2 − 27) / 1920` (sube medio círculo para que el centro de la
**tarjeta** caiga en el centro del slot), `rotation = grados / 360`.
