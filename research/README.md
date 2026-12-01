# Entorno de investigación

Cómo se sacan los requests de la app de Instagram para Android que replica el
MCP: un emulador con root, Instagram instalado y Frida enganchado al cifrado
de la app. Sirve para dos cosas:

- **Sacar la sesión** que usa el MCP (`import_session`).
- **Encontrar endpoints nuevos** (sticker de link, música, encuesta, video...):
  se hace la acción a mano en la app y se lee el request.

No hay proxy ni certificado: Instagram cifra con Fizz (el TLS de Meta) y fija
sus certificados, así que en vez de interceptar la red se lee el texto en
claro justo antes de cifrarse y justo después de descifrarse.

## Cómo funciona

Fizz usa las primitivas AEAD que exporta `libstartup.so` (el `.so` grande que
IG carga al arrancar). `frida/print_requests.js` las engancha:

| función | rol | texto plano |
|---|---|---|
| `mbedtls_gcm_crypt_and_tag` | cifrar (AES-GCM) | `input` (arg7), largo `length` (arg2), cuando `mode` (arg1) == 1 |
| `mbedtls_gcm_auth_decrypt` | descifrar (AES-GCM) | `output` (arg9), largo `length` (arg1), al salir |
| `crypto_aead_chacha20poly1305_ietf_encrypt` | cifrar (ChaCha) | `m` (arg2), `mlen` (arg3) |
| `crypto_aead_chacha20poly1305_ietf_decrypt` | descifrar (ChaCha) | `m` (arg0), largo `*mlen` (arg1), al salir |

Cada registro TLS en claro sale entero, con el puntero de su contexto de
cifrado (una dirección de una conexión). `frida/h2.py` rearma el HTTP/2 de
cada conexión: junta los frames, decodifica los headers HPACK y junta el
cuerpo de cada stream (y lo descomprime si viene en gzip, zstd o br). Lo que no
es HTTP/2 (MQTT, etc.) sale como texto legible.

HPACK arma una tabla desde el principio de cada conexión: las conexiones
abiertas **antes** de enganchar no se pueden decodificar (sale
`[h2] ... HPACK no decodificable`). Por eso `capture.sh` pone el emulador en
modo avión unos segundos después de enganchar: IG reconecta y todo lo nuevo
sale completo.

## Armar el entorno (una vez)

Probado en Linux (CachyOS, Wayland) con el Android SDK en `~/Android/Sdk`.

### 1. Emulador con root

```bash
sdkmanager "system-images;android-30;google_apis;x86_64"
avdmanager create avd -n ig11 -k "system-images;android-30;google_apis;x86_64"
```

- **`google_apis`, no `google_apis_playstore`**: la imagen con Play Store no
  deja hacer `adb root`, y sin root frida-server no se engancha a IG.
- La primera vez hay que deshabilitar verity para que `/system` sea escribible
  (ver [Pantalla gris](#pantalla-gris-al-arrancar)).

### 2. Instagram

Instagram se distribuye en APKs divididos (`base.apk` + `split_*.apk`). Bajar
todos los de una misma versión para `arm64-v8a` (el emulador x86_64 de Android
11 traduce ARM) e instalarlos juntos:

```bash
adb install-multiple base.apk split_config.*.apk split_*.apk
```

Probado con Instagram **446.0.0.0.17**. Abrir la app e iniciar sesión con la
cuenta a usar.

### 3. Frida

El cliente (Python) y el server (en el emulador) tienen que ser de la misma
versión. Probado con **17.29.0**.

```bash
cd research
python -m venv .venv-frida
.venv-frida/bin/pip install frida==17.29.0 frida-tools hpack zstandard brotli

curl -LO https://github.com/frida/frida/releases/download/17.29.0/frida-server-17.29.0-android-x86_64.xz
unxz frida-server-17.29.0-android-x86_64.xz
adb root
adb push frida-server-17.29.0-android-x86_64 /data/local/tmp/frida-server
adb shell chmod 755 /data/local/tmp/frida-server
```

`.venv-frida/`, los binarios de frida-server y `run/` están en `.gitignore`.

## Cada vez

```bash
~/Android/Sdk/emulator/emulator -avd ig11 -writable-system -no-snapshot \
    -no-audio -gpu swiftshader_indirect &
adb wait-for-device && adb root
adb shell 'nohup /data/local/tmp/frida-server >/dev/null 2>&1 &'

research/bin/capture.sh        # -q para que vuelva y seguir con: tail -f research/run/reqs.out
```

- Tarda unos 20–30 s hasta el home. `adb root` y frida-server hay que
  repetirlos tras **cada** arranque (frida-server no sobrevive al reinicio).
- **`-writable-system`**: el AVD ya no arranca sin este flag una vez
  modificado `/system`.
- **`-gpu swiftshader_indirect`**: render por software; `-gpu host` se cae en
  Wayland. La ventana abre por XWayland sola (aviso en el log, no es error).
- `capture.sh` arranca frida-server si no responde, abre IG si está cerrado,
  engancha, vacía `run/reqs.out` y reinicia la red del emulador.
- Matar la captura: `pkill -f 'frida/[r]un.py'` (corchetes, para no matarse a
  sí mismo).

## Leer la captura

Cada request y response en `run/reqs.out`:

```
===== >>> REQUEST (5330 bytes) 2026-12-01T03:49:59.272Z c13> s17 =====
POST https://i.instagram.com/api/v1/media/configure_to_story/
authorization: Bearer IGT:2:...
user-agent: Instagram 446.0.0.0.17 Android (...)
...

signed_body=SIGNATURE.%7B%22audience%22%3A%22besties%22...

===== <<< RESPONSE (3721 bytes) 2026-12-01T03:50:03.611Z c14< s17 =====
HTTP/2 200
content-encoding: zstd
...

[zstd: 3721 -> 8487 bytes]
{"posts":[...],"status":"ok"}
```

- `cN>` / `cN<` es la conexión, una por dirección: la response de `c13> s17`
  llega por otra conexión (`c14<`) con el **mismo número de stream** (`s17`),
  poco después.
- Los cuerpos binarios (imágenes, video) salen como `[binario, N bytes]`.

```bash
grep -a '^\(GET\|POST\) ' research/run/reqs.out | sed 's/?.*//' | sort | uniq -c | sort -rn   # qué endpoints hubo
grep -aB2 -A80 'configure_to_story' research/run/reqs.out                                  # un endpoint
```

El body de los POST a `/api/v1/` es `signed_body=SIGNATURE.<json>` en
urlencoded. Para leerlo:

```bash
python3 -c 'import sys,urllib.parse,json; s=urllib.parse.unquote_plus(sys.stdin.read()); print(json.dumps(json.loads(s.split("SIGNATURE.",1)[1]), indent=1, ensure_ascii=False))' <<< "$(grep -a -m1 -A200 'configure_to_story/$' research/run/reqs.out | grep -a -m1 '^signed_body')"
```

**`run/reqs.out` tiene el token de la sesión** (`authorization`) y los ids del
dispositivo: no commitearlo ni pegarlo en un chat. Al mostrar headers, tapar
`authorization`, `ig-u-*`, `x-mid`, `x-ig-*-id`, `x-meta-*` y
`x-pigeon-session-id`.

## Sumar un flujo nuevo al MCP

1. Arrancar la captura y hacer la acción **una vez** a mano en la app. Para
   probar sin que lo vea nadie, publicar para **Mejores amigos**.
2. Listar los endpoints que aparecieron en ese momento y quedarse con los de
   la acción (descartar `graph.instagram.com/logging_client_events`,
   `pigeon_nest`, `rmd` y otros de telemetría).
3. Para cada uno: URL, headers propios del request (los que no están en todos
   los demás) y body. Comparar dos capturas de la misma acción con valores
   distintos separa lo fijo de lo variable.
4. Replicarlo en `lib/app-api.mjs` con `call()`: la sesión ya pone los headers
   comunes; el request agrega solo los suyos.
5. Probarlo publicando para Mejores amigos y confirmarlo con `list_stories`.
6. Documentar lo aprendido (`docs/endpoints.md`, y un `.md` en `docs/stickers/` si es un sticker) y sacarlo de
   `TODO.md`.

### Calibrar la posición de un sticker

Se publica una grilla con el hueco donde tiene que caer el sticker dibujado en
rojo, con el sticker pedido en ese mismo hueco, y se compara con una captura
del teléfono. Así se midieron todos los de `docs/stickers/`.

`calibracion/grid.html` es la grilla base: 1080×1920, líneas cada 20 px y
números cada 100, sin ninguna caja. La caja se dibuja pasándole el hueco en la
URL, en px del diseño, igual que el `slot` de `upload_story`:

```
grid.html?box=left,top,ancho,alto,grados&label=texto
```

Sale un rectángulo rojo rotado alrededor de su centro (como un `div` con
`transform: rotate()`), con el texto arriba y el centro en verde. `box` y
`label` se pueden repetir para varias cajas. Se renderiza con cualquier
Chromium:

```bash
chromium --headless --hide-scrollbars --window-size=1080,1920 --screenshot=grid.png \
  "file://$PWD/research/calibracion/grid.html?box=120,260,600,307,-6&label=pregunta"
```

Después se publica `grid.png` para Mejores amigos con el sticker en
`slot: [120, 260, 600, 307, -6]` y se mide la captura del teléfono contra la
grilla (en el teléfono la historia ocupa todo el ancho: la escala es ancho de
pantalla / 1080).

## Sesión para el MCP

Con la sesión de la cuenta iniciada en el emulador, capturar cualquier cosa
(abrir el feed alcanza) y correr la tool `import_session`: toma los headers
del último request autenticado de `research/run/reqs.out`, comprueba que
Instagram los acepte y los guarda en
`~/.local/share/ig-mcp/sessions/<usuario>.json` (0600). Después el MCP no
necesita el emulador.

## Pantalla gris al arrancar

Si la ventana queda gris y `adb devices` muestra `emulator-5554 offline`, es un
bucle de arranque; con `-show-kernel` se ve cada ~7 s:

```
init: [libfs_avb]vbmeta digest mismatch
init: Failed to mount /system: No such file or directory
init: InitFatalReboot: signal 6
```

El emulador le pasa al kernel el digest del vbmeta **original** (de
`VerifiedBootParams.textproto` en la carpeta de la imagen), pero el vbmeta de
`system.img` fue modificado al deshabilitar verity y ya no coincide. Arreglo:
poner en ese archivo el digest del vbmeta modificado.

```
~/Android/Sdk/system-images/android-30/google_apis/x86_64/VerifiedBootParams.textproto
```

Primera vez (o si se recrea el AVD o se borra `system.img.qcow2`):

1. Guardar una copia del textproto original (`...textproto.orig`).
2. Arrancar con el comando de arriba (con `-writable-system`).
3. `adb root && adb remount`: dice `Disabling verity for /system`. **No** hacer
   `adb reboot` (entra en el bucle).
4. `adb emu kill`.
5. Poner en el textproto el digest del vbmeta modificado
   (`androidboot.vbmeta.digest`). En esta imagen:

   | Estado del vbmeta | `androidboot.vbmeta.digest` |
   |---|---|
   | Original | `fe75c2a5d8acc56679b9ff248d9bbb4830bcd72c5bca68461d9e9de20914a4e1` |
   | Modificado (el que va puesto) | `0aa1fd8137909f7e02d04914ebfbf5fc2b6f7b915c14dcc9c325de39fe202183` |

6. Arrancar de nuevo y `adb root`.

El textproto es de la imagen, no del AVD: si `sdkmanager` reinstala la imagen
lo pisa y hay que rehacerlo.
