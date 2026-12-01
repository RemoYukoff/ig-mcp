#!/usr/bin/env bash
# Captura requests de Instagram EN CLARO con Frida (sin proxy, sin CA, sin mitm).
# Engancha las primitivas AEAD de Fizz en libstartup.so. Ver research/README.md.
#
#   research/bin/capture.sh       # arranca la captura y la sigue por pantalla
#   research/bin/capture.sh -q    # arranca y vuelve (seguir con: tail -f research/run/reqs.out)
#
# Requisitos: emulador ig11 arriba con root (research/README.md).
set -u
cd "$(dirname "$0")/.." || exit 1
source bin/env.sh
JS="$ROOT/frida/print_requests.js"
OUT="$RUN/reqs.out"
mkdir -p "$RUN"

# frida-server vivo
if ! "$VENV/frida-ps" -U >/dev/null 2>&1; then
  echo "frida-server no responde; arrancando..."
  ADB shell "nohup $FRIDA_SERVER_BIN >/dev/null 2>&1 &"; sleep 2
  "$VENV/frida-ps" -U >/dev/null 2>&1 || { echo "sigue sin responder: ver research/README.md (emulador con adb root)"; exit 1; }
fi
# IG abierto (si no, lo abre)
ADB shell pgrep -f "$PKG\$" >/dev/null 2>&1 || ADB shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1

# matar captura previa (patron con corchete: no se auto-mata)
pkill -9 -f 'frida/[r]un.py' 2>/dev/null; sleep 1
: > "$OUT"
nohup "$VENV/python" -I "$ROOT/frida/run.py" "$JS" Instagram > "$OUT" 2>&1 &
sleep 3
grep -aq 'enganchado' "$OUT" && echo "capturando -> $OUT" || { echo "no enganchó:"; cat "$OUT"; exit 1; }

# Las conexiones abiertas antes de enganchar no se pueden decodificar (falta el
# principio de su tabla HPACK): se corta la red unos segundos y IG reconecta.
ADB shell cmd connectivity airplane-mode enable >/dev/null; sleep 4
ADB shell cmd connectivity airplane-mode disable >/dev/null
echo "red reiniciada: las conexiones nuevas salen con URL y headers"

[ "${1:-}" = "-q" ] && exit 0
echo "Ctrl-C para dejar de seguir (la captura sigue). Hacé acciones en la app."
tail -n +1 -f "$OUT"
