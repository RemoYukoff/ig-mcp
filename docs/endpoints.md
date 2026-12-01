# Endpoints

Los requests de la app de Instagram para Android (446.0.0.0.17) que replica
`lib/app-api.mjs`, en su versión mínima: lo que se probó que hace falta. Base:
`https://i.instagram.com`. Los headers comunes (sesión, dispositivo) salen de
la sesión importada; cada request agrega solo los suyos. Cómo capturar uno
nuevo: [`research/README.md`](../research/README.md).

Los bodies firmados son `signed_body=SIGNATURE.<json>` en urlencoded.

## Historia de foto

1. `POST /rupload_igphoto/<upload_id>_0_<n>`: los bytes de la imagen.
   Headers: `offset: 0`, `x-entity-name`, `x-entity-length`, `x-entity-type`
   (`image/jpeg` o `image/png`), `x-instagram-rupload-params` con
   `upload_id`, `media_type: "1"`, `share_type: "stories"` e
   `image_compression`.
2. `POST /api/v1/media/configure_to_story/` (firmado): `upload_id`, `_uid`,
   `_uuid`, `device_id`, `audience: "besties"` para Mejores amigos y los
   stickers ([`stickers/`](stickers/README.md)). Para la foto no se buscó el
   mínimo: `configureStory` manda todo lo que manda la app.

## Historia de video (con o sin música)

1. `POST /rupload_igvideo/<upload_id>_0_<n>`: los bytes del mp4.
   Headers: `offset: 0`, `x-entity-name`, `x-entity-length`,
   `x-entity-type: video/mp4`, `x-instagram-rupload-params`:

   | Param | Si falta |
   |---|---|
   | `upload_id`, `media_type: "2"`, `share_type: "stories"` | — |
   | `upload_media_width`, `upload_media_height`, `upload_media_duration_ms` | — |
   | `extract_cover_frame: "1"` | configure: `Missing media url` |
   | `for_album: "1"` | configure: `invalid product type` |
   | `music_burnin_params` (opcional) | sin música ([`stickers/music.md`](stickers/music.md)) |

2. `POST /api/v1/media/configure_to_story/?video=1` (firmado): `upload_id`,
   `_uid`, `_uuid`, `device_id`, `configure_mode: "1"` (sin él, HTTP 500),
   `audience` y los stickers. Mientras Instagram procesa el video responde
   202 `Transcode not finished yet.`: reintentar cada pocos segundos.

La app manda además `upload_settings`, un `GET` previo a `rupload_igvideo`,
`get_upload_status_REST`, `story_music_metadata`, `has_animated_sticker`,
`audio_muted`, `clips`, `length` y más; ninguno hace falta.

## Buscar canciones

`POST /api/v1/music/search_v2/` (urlencoded, sin firmar): `q`,
`product=story_camera_music_overlay_post_capture`, `search_session_id` y
`browse_session_id` (uuids), `from_typeahead=false`, `from_search=false`,
`_uuid`. Devuelve `items[].track` con `id` (el `audio_asset_id`),
`audio_cluster_id`, `title`, `display_artist`, `duration_in_ms`,
`highlight_start_times_in_ms`, `is_explicit`, portadas y URLs del audio.

Mientras se escribe, la app pide sugerencias a
`GET /api/v1/music/keyword_search/?q=<texto>&product=story_camera_music_overlay_post_capture&num_keywords=3&browse_session_id=<uuid>`.

## Historias activas

`GET /api/v1/feed/user/<uid>/story/` → `reel.items[]`: `pk`, `taken_at`,
`audience`, `media_type` (1 foto, 2 video), `video_duration`,
`story_questions`, `story_polls`, `story_sliders`, `story_countdowns`,
`story_music_stickers`, etc.

## Borrar una historia

`POST /api/v1/media/<pk>_<uid>/delete/?media_type=REEL` (firmado):
`media_id: "<pk>_<uid>"`, `_uid`, `_uuid` → `{"did_delete": true}`.

## Cuenta

`GET /api/v1/users/<uid>/info/`: usuario, foto de perfil. Sirve para
comprobar que la sesión sigue viva (`login_required` si no).
