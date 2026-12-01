#!/usr/bin/env bash
# Rutas y constantes del entorno de captura. Lo incluye research/bin/capture.sh.
export ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"   # research/
export RUN="$ROOT/run"                        # salidas (run/reqs.out): tienen tokens, no se commitean
export VENV="$ROOT/.venv-frida/bin"           # Python con frida y hpack
export SERIAL="${IG_EMULATOR_SERIAL:-emulator-5554}"
export PKG="com.instagram.android"
export FRIDA_SERVER_BIN="/data/local/tmp/frida-server"

ADB(){ adb -s "$SERIAL" "$@"; }
export -f ADB
