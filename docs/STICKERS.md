# Stickers en configure_to_story

Los stickers van en el body de `configure_to_story` como listas JSON:

- `tap_models`: los stickers interactivos (la parte que se toca).
- `static_models`: los que la app dibuja como capa fija (pregunta, hora).
- `story_sticker_ids`: los ids de todos, separados por coma
  (`polling_sticker_v2,emoji_slider_😍,expressive_question_sticker,...`).

Caja de cada sticker, en fracciones de 1080×1920: `x`, `y` (centro), `width`,
`height`, `rotation` (**fracción de vuelta**: grados / 360, horaria, alrededor
del centro), `z` (orden), y `scale_x`/`scale_y`, que se copian de la captura y
se escalan con el ancho.

Las medidas salen de historias de calibración publicadas para Mejores amigos
sobre `research/calibracion/grid.html` (caja pedida 648×384 en 540,960) y
vistas en el iPhone y en el emulador (`research/run/calibracion/`, 2026-12-01).
Los modelos son los que manda la app de Android 446.0.0.0.17.

## Quién dibuja cada sticker

| sticker | lo dibuja | modelo |
|---|---|---|
| Pregunta | Instagram | `tap_models` + `static_models` |
| Encuesta | Instagram | `tap_models` |
| Deslizador con emoji | Instagram | `tap_models` |
| Cuenta regresiva | Instagram | `tap_models` |
| "Agregá el tuyo" | Instagram | `tap_models` |
| Ubicación | **la app, en la imagen** | `tap_models` solo marca la zona tocable |
| Hora | **la app, en la imagen** | `static_models` |
| Mención | sin validar (probablemente la app, como la ubicación) | `tap_models` |
| Música | sin validar | `tap_models` (ver abajo) |

Publicados por la API con la imagen limpia, la ubicación y la hora **no se
ven**: Instagram guarda la ubicación (sale en `story_locations` de la
historia) pero no la dibuja. Para usarlos hay que dibujarlos en la imagen y
mandar el `tap_models` encima.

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
  220×207 → 220×207.

## Deslizador con emoji (`emoji_slider_<emoji>`)

```json
{"type": "slider", "question": "Bar", "emoji": "😍", "background_color": "#ffffff",
 "text_color": "#000000", "is_sticker": true, "tap_state": 0, "tap_state_str_id": "emoji_slider_😍"}
```

- El emoji va también en el id (`emoji_slider_😍`).
- `width` y `height` se respetan los dos, centrado: pedido 381×180 → 381×179.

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

## "Agregá el tuyo" (`prompt_sticker_bundle_id`)

```json
{"type": "prompt", "prompt_type": "0", "text": "Test", "background_color": "#ffffffff",
 "custom_text_color": "#ffffffff", "is_sticker": true, "tap_state": 0,
 "tap_state_str_id": "prompt_sticker_bundle_id"}
```

- `width` y `height` se respetan, centrado: pedido 578×330 → 577×329.

## Ubicación (`location_sticker`)

```json
{"type": "location", "meta_place_id": "586828136668334",
 "is_sticker": true, "tap_state": 0, "tap_state_str_id": "location_sticker_vibrant"}
```

Instagram la guarda (`story_locations`) pero no la dibuja (ver arriba).

## Hora (`time_sticker_digital`)

Solo `static_models`: `{x, y, z, width, height, rotation, scale_x, scale_y,
str_id: "time_sticker_digital", sticker_type: "time"}`. Publicado por la API
no se ve ni queda nada en la historia: la hora la dibuja la app en la imagen.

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
