# Música (`music`)

Una canción del catálogo de Instagram que suena en la historia. La historia
muestra "artista · canción" arriba, junto al nombre de la cuenta.

![La canción arriba, junto al nombre de la cuenta](img/music.png)

**No hay tarjeta visible.** En la app de Android la tarjeta de la canción
(portada, título, artista) va pintada dentro del video; Instagram no la
dibuja. Así que es libre: si se quiere una, se dibuja en la imagen con
cualquier diseño, o no se pone ninguna. No tiene `slot`.

## Propiedades

| Propiedad | Tipo | Obligatoria | Qué es |
|---|---|---|---|
| `id` | texto | sí | id de la canción, de `search_music` |
| `start_ms` | entero (ms) | no (0) | Desde qué momento de la canción suena. `search_music` da los destacados que sugiere Instagram |
| `duration_ms` | entero (ms), 1000 a 45000 | no (15000) | Solo con foto: cuánto dura la historia y la canción. Con video se usa el largo del video |

```json
"music": { "id": "1809233962706336", "start_ms": 65000, "duration_ms": 15000 }
```

## Cómo se usa

1. `search_music` con el nombre de la canción o del artista. Devuelve título,
   artista, duración, `id` y destacados (m:ss).
2. `upload_story` con `music: { id, start_ms }`, y `duration_ms` si es una
   foto. Pasar el destacado a ms (1:05 → 65000).

## Cómo suena

- **Reemplaza todo el audio** del video: el sonido original se pierde, no se
  mezcla.
- **Dura lo que dura la historia.** Con video, el largo del video: un video de
  5 s con la canción dura 5 s. Con foto, `duration_ms`: el MCP convierte la
  foto en un video de ese largo.
- **Máximo 45 s**, como en la app. La API acepta más (55 s sonaron enteros),
  pero el MCP lo rechaza para no salir de lo que puede hacer un usuario.
- **Si el tramo pasa el final de la canción**, no vuelve a empezar: el resto
  queda mudo (Feel Good Inc. dura 3:42; desde 3:36 con 10 s sonó 6,6 s).
- Se combina con los demás stickers en la misma historia.

## Detalle técnico

Con música, la historia siempre es un video. Dos partes:

**Audio**: un campo en los params del upload del video
(`rupload_igvideo`, header `x-instagram-rupload-params`). Instagram mezcla
la canción en el video:

```json
"music_burnin_params": "{\"asset_fbid\": \"<id>\", \"offset_ms\": 65000}"
```

**La canción arriba**: este modelo en `tap_models` del configure. Sin `type`
o sin `display_type` la línea no aparece; lo demás que manda la app (caja,
título, artista, portada, URLs, ids de sesión) no hace falta:

```json
{"type": "music", "display_type": "music_overlay_simple", "audio_asset_id": "<id>",
 "audio_asset_start_time_in_ms": 65000, "overlap_duration_in_ms": 15000}
```

Una foto subida como foto (`rupload_igphoto`) con esos dos campos no suena:
solo muestra la canción arriba.

Estilos de tarjeta que manda la app en `display_type`: `music_overlay_simple`
(blanca o negra, con `color`) y `music_overlay_album_art`; para la línea de
arriba alcanza con el primero. El request mínimo del video y la búsqueda de
canciones: [`../endpoints.md`](../endpoints.md).
