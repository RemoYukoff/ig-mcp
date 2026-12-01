# Stickers en configure_to_story

Referencia técnica: qué manda el MCP y cómo lo interpreta Instagram, medido.
Para usar los stickers alcanza con el `README.md` (sección "Stickers: el
`slot`") y la descripción de `upload_story`.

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
| Música | **la app, en el video** (la tarjeta es libre) | `tap_models` + `music_burnin_params` (ver abajo) |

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
  220×207 → 220×207; 360×339 con 4 opciones y 360×240 con 2 opciones llenan
  el recuadro justo (las opciones se acomodan al alto).
- `is_multi_option_poll` va siempre en `true`, también con 2 opciones: en
  `false` Instagram dibuja la encuesta vieja (dos mitades con los textos
  grandes, "PIZZA | SUSHI"), que ignora la caja y sale mucho más grande.
  Ese estilo ya no está en el editor de la app: solo se consigue por la API.
  No está medido ni expuesto en el MCP (ver `TODO.md`).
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

La música no es un sticker que dibuje Instagram: la app de Android pinta la
tarjeta de la canción **dentro del video** (`content_tags: has-overlay`) y
manda aparte el audio y los datos. Por eso la tarjeta es libre: cada uno puede
dibujar la que quiera en la imagen, o ninguna. Probado el 2026-12-01 quitando
campos de a uno, con historias para Mejores amigos (el audio, medido sobre el
video que sirve Instagram).

**El audio** lo mezcla Instagram con un solo campo en el upload del video:

```
rupload_igvideo · x-instagram-rupload-params:
  music_burnin_params: {"asset_fbid": "<id de la canción>", "offset_ms": <desde dónde>}
```

- **Reemplaza todo el audio del video**: el sonido original se pierde (un
  video con un tono de 1 kHz salió solo con la canción). No se mezclan.
- **Dura lo que dura el video**: con un video de 5 s y un tramo de 10 s la
  historia dura 5 s y la canción se corta ahí. El video no necesita pista de
  audio propia.
- **Sin tope de 45 s por la API**: un video de 55 s salió con la canción
  sonando los 55 s. El límite de 45 s es del editor de la app; el MCP lo
  respeta igual (`upload_story` rechaza música de más de 45 s) para no hacer
  nada que un usuario normal no pueda, por licencias o atribución.
- **Si el tramo se pasa del final de la canción**, la canción no vuelve a
  empezar: el resto del video queda mudo (Feel Good Inc. dura 3:42; desde
  3:36 con un video de 10 s sonó 6,6 s y después silencio).
- **Una foto no sirve**: subida como foto (`rupload_igphoto` con
  `music_burnin_params` y el modelo de abajo) no suena; solo muestra la
  canción arriba. Hay que convertirla en video del largo del tramo, como hace
  la app (`upload_story` lo hace solo con ffmpeg).

**La canción arriba** ("Gorillaz · Feel Good Inc." junto al nombre de la
cuenta) sale de este modelo en `tap_models` del configure. Sin `type` o sin
`display_type` no aparece; caja, tamaño, título, artista, portada y los ids de
sesión no hacen falta:

```json
{"type": "music", "display_type": "music_overlay_simple", "audio_asset_id": "<id>",
 "audio_asset_start_time_in_ms": 65000, "overlap_duration_in_ms": 8000}
```

Request mínimo de una historia con música (lo que usa `lib/app-api.mjs`):

| request | campos | si falta |
|---|---|---|
| `rupload_igvideo` (params) | `upload_id`, `media_type: "2"`, `share_type: "stories"`, `upload_media_width/height/duration_ms`, `music_burnin_params` | — |
| | `extract_cover_frame: "1"` | configure: `Missing media url` |
| | `for_album: "1"` | configure: `invalid product type` |
| `configure_to_story/?video=1` | `upload_id`, `_uid`, `_uuid`, `device_id`, `audience`, `tap_models` | — |
| | `configure_mode: "1"` | HTTP 500 |

Mientras Instagram procesa el video, el configure responde 202
`Transcode not finished yet.`: se reintenta cada pocos segundos. Los demás
stickers (encuesta, etc.) funcionan igual sobre un video.

Lo que la app manda y no hace falta: `story_music_metadata`,
`has_animated_sticker`, `story_sticker_ids`, `audio_muted`,
`has_original_sound`, `clips`, `length`, `source_type`, `upload_settings`, el
`GET` previo a `rupload_igvideo`, `get_upload_status_REST` y todos los demás
campos del modelo (`audio_cluster_id`, `title`, `display_artist`,
`attribution`, `color`, `product`, `dash_manifest`, URLs, ids de sesión...).

Estilos que manda la app en `display_type` (con su tarjeta en el video):
`music_overlay_simple` (con `color` `#ffffff` o `#000000`) y
`music_overlay_album_art`. Para la línea de arriba alcanza con el primero.

### Búsqueda de canciones

`POST /api/v1/music/search_v2/` (urlencoded, sin firmar) con `q`,
`product=story_camera_music_overlay_post_capture`, `search_session_id`,
`browse_session_id` (uuids), `from_typeahead=false`, `from_search=false` y
`_uuid`. Devuelve `items[].track` con `id` (el `audio_asset_id`),
`audio_cluster_id`, `title`, `display_artist`, `duration_in_ms`,
`highlight_start_times_in_ms` (los momentos que sugiere Instagram para
empezar), portadas y URLs del audio. Es la tool `search_music`.

Mientras se escribe, la app pide sugerencias a
`GET /api/v1/music/keyword_search/?q=<texto>&product=story_camera_music_overlay_post_capture&num_keywords=3&browse_session_id=<uuid>`.

## Borrar una historia

`POST /api/v1/media/<id>_<uid>/delete/?media_type=REEL` con
`signed_body=SIGNATURE.{"media_id": "<id>_<uid>", "_uid", "_uuid"}` →
`{"did_delete": true}`. Es la tool `delete_story`.
