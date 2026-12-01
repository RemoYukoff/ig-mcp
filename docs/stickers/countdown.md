# Cuenta regresiva (`countdown`)

Tarjeta con un título y días : horas : minutos hasta una fecha. Los
seguidores pueden activar un recordatorio.

![Cuenta regresiva en su slot, rotada −5°](img/countdown.png)

*Slot `[380, 1500, 560, 330, -5]`.*

## Propiedades

| Propiedad | Tipo | Obligatoria | Qué es |
|---|---|---|---|
| `text` | texto | sí | Título |
| `end` | fecha ISO 8601 con zona | sí | Cuándo termina; tiene que ser futura (ej. `2026-12-24T21:00:00-03:00`) |
| `slot` | `[left, top, ancho, alto, grados]` | sí | El hueco (ver [README](README.md#el-slot)) |

```json
"countdown": { "text": "Nochebuena", "end": "2026-12-24T21:00:00-03:00", "slot": [380, 1500, 560, 330, -5] }
```

## Cómo ocupa el slot

- **Proporción fija ~1,695 : 1** (ancho : alto). Instagram respeta el alto y
  saca el ancho de esa proporción.
- El MCP la encaja en el slot sin pasarse: queda lo más grande posible con esa
  proporción, centrada (alto = mín(alto, ancho / 1,695)).
- Para que llene el slot justo: alto = ancho / 1,695 (560 × 330).

## Detalle técnico

`story_sticker_ids`: `countdown_sticker_time`. Modelo en `tap_models`:

```json
{"type": "countdown", "text": "<título>", "end_ts": 1798081200,
 "digit_card_color": "#efefefff", "digit_color": "#262626", "start_background_color": "#ffffff",
 "end_background_color": "#ffffff", "text_color": "#262626", "following_enabled": true,
 "is_owner": true, "viewer_is_following": true, "style": "",
 "is_sticker": true, "tap_state": 0, "tap_state_str_id": "countdown_sticker"}
```

- `end_ts`: segundos Unix.
- Sin `countdown_id`, Instagram crea una cuenta regresiva nueva.
- Medido: pedido 354×259 → 440×259; pedido 709×413 → 697×413 (manda el alto).
