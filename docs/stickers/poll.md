# Encuesta (`poll`)

Tarjeta con un título en una franja negra y de 2 a 4 opciones: los
seguidores votan una y ven el resultado.

![Encuesta de 4 opciones en su slot, rotada 8°](img/poll.png)

*4 opciones, slot `[600, 700, 360, 339, 8]`.*

![Encuesta de 2 opciones en su slot](img/poll-2.png)

*2 opciones, slot `[360, 700, 360, 240, 0]`.*

## Propiedades

| Propiedad | Tipo | Obligatoria | Qué es |
|---|---|---|---|
| `question` | texto | sí | Título de la encuesta |
| `options` | lista de 2 a 4 textos | sí | Las opciones |
| `slot` | `[left, top, ancho, alto, grados]` | sí | El hueco (ver [README](README.md#el-slot)) |

```json
"poll": { "question": "¿Qué pedimos?", "options": ["Pizza", "Sushi", "Tacos"], "slot": [600, 700, 360, 339, 8] }
```

## Cómo ocupa el slot

- **Lo llena**: ancho y alto del slot, centrada. Las opciones se acomodan al
  alto (más apretadas o más sueltas).
- Proporciones que quedan bien: ~1,06 : 1 con 3 opciones (220×207),
  ~1,06 : 1 con 4 (360×339), ~1,5 : 1 con 2 (360×240).

## Detalle técnico

`story_sticker_ids`: `polling_sticker_v2`. Además, en el body:
`internal_features: "poll_sticker_v2"`. Modelo en `tap_models`:

```json
{"type": "poll", "question": "<título>",
 "tallies": [{"text": "Pizza", "count": 0, "font_size": 37.0}, {"text": "Sushi", "count": 0, "font_size": 37.0}],
 "color": "black", "finished": false, "is_multi_option_poll": true, "is_shared_result": false,
 "poll_type": "", "viewer_can_vote": true, "viewer_vote": 0, "poll_id": "",
 "is_sticker": true, "tap_state": 0, "tap_state_str_id": "polling_sticker_v2"}
```

- La caja es el slot tal cual: `width` y `height` se respetan (pedido
  220×207 → 220×207).
- `is_multi_option_poll` va siempre en `true`, también con 2 opciones. En
  `false` sale la encuesta clásica (abajo).

## Encuesta clásica

![Encuesta clásica: dos mitades con los textos grandes](img/poll-clasica.png)

Con 2 opciones e `is_multi_option_poll: false` Instagram dibuja la encuesta
vieja: dos mitades lado a lado con los textos grandes ("PIZZA | SUSHI"). Ya
no está en el editor de la app: solo se consigue por la API. **No está
expuesta en el MCP**: ignora la caja (con un slot de 360×339 salió de casi
todo el ancho de la historia) y falta medir cómo ubicarla (`TODO.md`).
