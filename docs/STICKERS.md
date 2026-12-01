# Stickers en configure_to_story

Los stickers van en el body de `configure_to_story` como listas JSON:

- `tap_models`: los stickers interactivos (la parte que se toca).
- `static_models`: la capa fija del sticker de pregunta.
- `story_sticker_ids`: los ids de todos, separados por coma
  (`polling_sticker_v2,emoji_slider_😍,expressive_question_sticker,...`).

Caja de cada sticker, en fracciones de 1080×1920: `x`, `y` (centro), `width`,
`height`, `rotation` (**fracción de vuelta**: grados / 360, horaria, alrededor
del centro), `z` (orden), y `scale_x`/`scale_y`, que se copian de la captura y
se escalan con el ancho.

En `upload_story` cada sticker se pide con `slot`: el hueco del diseño en px
de 1080×1920 (`[left, top, ancho, alto, grados]`, como un `div` con
`transform: rotate()`); `lib/app-api.mjs` lo pasa a la caja de cada tipo
según lo de abajo.

Las medidas salen de historias de calibración publicadas para Mejores amigos
sobre `research/calibracion/grid.html` (ver `research/README.md`) y
vistas en el iPhone y en el emulador (`research/run/calibracion/`, 2026-12-01).
Los modelos son los que manda la app de Android 446.0.0.0.17.

## Quién dibuja cada sticker

| sticker | lo dibuja | modelo |
|---|---|---|
| Pregunta | Instagram | `tap_models` + `static_models` |
| Encuesta | Instagram | `tap_models` |
| Deslizador con emoji | Instagram | `tap_models` |
| Cuenta regresiva | Instagram | `tap_models` |
| Mención | sin validar | `tap_models` |
| Música | sin validar | `tap_models` (ver abajo) |

Los ids tienen que ser los exactos de la app: con `polling_sticker_vibrant` (el
id que devuelve la historia, no el que manda la app) la encuesta no se dibujó,
aunque quedó guardada en `story_polls`, y con `emoji_slider_vibrant` el
deslizador salió con el texto espejado.

## Pregunta (`expressive_question_sticker`)

| campo | cómo lo usa Instagram | medido |
|---|---|---|
| `x`, `y` | centro del sticker **entero**, contando el círculo de la foto de perfil que sobresale arriba | pedido 540,960 → 540,962 |
| `width` | ancho de la tarjeta blanca, exacto | pedido 648 → 648; pedido 790 → 795 |
| `height` | **no manda**: el alto sale del contenido (líneas de la pregunta) a ese ancho | pedido 384 con 1 línea → 384; pedido 440 con 2 líneas → 550 |

- El círculo de la foto sobresale ~54 px por encima de la tarjeta, con anchos
  de 648 y 790. La tarjeta blanca va de `top + 54` a `bottom` del sticker.
- Alto de la tarjeta (sin el círculo): ~331 px con una línea a 648 de ancho;
  ~495 px con dos líneas a 790.
- Para que la tarjeta tape un hueco del diseño (`left, top, w, h, rot` en px,
  como un `div` con `transform: rotate()`): `x = (left + w/2) / 1080`,
  `width = w / 1080`, `y = (top + h/2 - 27) / 1920` (sube medio círculo, así
  el centro de la **tarjeta** cae en el centro del hueco), `rotation = rot / 360`.
  Es lo que hace `question.slot` en `upload_story`. Si la pregunta ocupa más
  líneas que las que entran en `h`, la tarjeta se pasa por arriba y por abajo
  por igual.
- Va también en `static_models`: `{x, y, z: 6000000+, width, height, rotation,
  scale_x, scale_y, str_id: "expressive_question", sticker_type: "question"}`.

## Encuesta (`polling_sticker_v2`)

```json
{"type": "poll", "question": "POLL", "tallies": [{"text": "1", "count": 0, "font_size": 37.0}, ...],
 "color": "black", "finished": false, "is_multi_option_poll": true, "is_shared_result": false,
 "poll_type": "", "viewer_can_vote": true, "viewer_vote": 0, "poll_id": "",
 "is_sticker": true, "tap_state": 0, "tap_state_str_id": "polling_sticker_v2"}
```

- Además, en el body: `internal_features: "poll_sticker_v2"`.
- `width` y `height` se respetan los dos, centrado en (`x`, `y`): pedido
  220×207 → 220×207. Con 3 opciones la forma natural es ~1,06 : 1.
- `slot` → la caja es el hueco tal cual.

## Deslizador con emoji (`emoji_slider_<emoji>`)

```json
{"type": "slider", "question": "Bar", "emoji": "😍", "background_color": "#ffffff",
 "text_color": "#000000", "is_sticker": true, "tap_state": 0, "tap_state_str_id": "emoji_slider_😍"}
```

- El emoji va también en el id (`emoji_slider_😍`).
- `width` y `height` se respetan los dos, centrado: pedido 381×180 → 381×179.
  Forma natural ~2,1 : 1.
- `slot` → la caja es el hueco tal cual.

## Cuenta regresiva (`countdown_sticker_time`)

```json
{"type": "countdown", "text": "ERTERTE", "end_ts": 1798081200,
 "digit_card_color": "#efefefff", "digit_color": "#262626", "start_background_color": "#ffffff",
 "end_background_color": "#ffffff", "text_color": "#262626", "following_enabled": true,
 "is_owner": true, "viewer_is_following": true, "style": "",
 "is_sticker": true, "tap_state": 0, "tap_state_str_id": "countdown_sticker"}
```

- Sin `countdown_id` Instagram crea una cuenta regresiva nueva.
- **Manda el alto**: el ancho sale de una proporción fija (~1,70). Pedido
  354×259 → 440×259; pedido 709×413 → 697×413. Centrado en (`x`, `y`).
- `slot` → la caja más grande con proporción 1,695 que entra en el hueco,
  centrada (alto = mín(alto, ancho / 1,695)).

## Mención

```json
{"type": "mention", "user_id": "<pk del usuario>", "display_type": "mention_username",
 "is_sticker": true, "tap_state": 0, "tap_state_str_id": "mention_sticker_redesign_default"}
```

Instagram la guarda (sale en `reel_mentions` de la historia). Sin validar
cómo se ve.

## Música

Con la app, una foto con música se publica como video (`rupload_igvideo` +
`configure_to_story?video=1`). Publicado como foto con este modelo en
`tap_models`, Instagram guarda el sticker (`story_music_stickers`), pero no
está validado cómo se ve ni si suena:

```json
{"type": "music", "audio_asset_id": "<track.id>", "audio_cluster_id": "<track.audio_cluster_id>",
 "audio_asset_start_time_in_ms": 57404, "audio_asset_suggested_start_time_in_ms": 46500,
 "alacorn_session_id": "...", "browse_session_id": "...", "audio_apply_source": 18,
 "color": "#ffffff", "display_artist": "...", "title": "...", "dash_manifest": "...",
 "cover_artwork_uri": "...", "is_sticker": true, ...}
```

Búsqueda de canciones:

1. `GET /api/v1/music/keyword_search/?q=<texto>&product=story_camera_music_overlay_post_capture&num_keywords=3&browse_session_id=<uuid>`:
   sugerencias mientras se escribe.
2. `POST /api/v1/music/search_v2/` con `q`, `product=story_camera_music_overlay_post_capture`,
   `search_session_id`, `browse_session_id`, `from_typeahead=false`,
   `from_search=false`, `_uuid`: devuelve `items[].track` con `id` (el
   `audio_asset_id`), `audio_cluster_id`, `title`, `display_artist`,
   `duration_in_ms`, `highlight_start_times_in_ms`, `dash_manifest`, portadas
   y `progressive_download_url`.
