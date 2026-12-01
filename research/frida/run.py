#!/usr/bin/env python3
# Carga un script de frida y DRENA por RPC lo que acumule (evita depender de la
# entrega async de console.log, que en este binding no llega). El script debe
# exponer rpc.exports.drain() -> lista de strings (se imprimen tal cual) o de
# registros TLS {d, c, t, h} (los rearma frida/h2.py: URL, headers y cuerpo).
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import frida
from h2 import Decoder

js = sys.argv[1] if len(sys.argv) > 1 else "frida/print_requests.js"
target = sys.argv[2] if len(sys.argv) > 2 else "Instagram"

def out(s):
    print(s, flush=True)

def on_message(m, data):
    if m.get("type") == "log":
        out(m["payload"])
    elif m.get("type") == "error":
        out("[error] " + m.get("stack", str(m)))

dec = Decoder(out)
dev = frida.get_usb_device()
session = dev.attach(target)
with open(js) as f:
    src = f.read()
script = session.create_script(src)
script.on("message", on_message)
script.load()
out("[run.py] cargado: " + js)
drain = getattr(script.exports_sync, "drain", None)
while True:
    time.sleep(0.5)
    if drain:
        try:
            items = drain()
        except Exception as e:
            out("[run.py] drain err: " + repr(e))
            time.sleep(1)
            continue
        for it in items:
            if isinstance(it, dict):
                try:
                    dec.record(it)
                except Exception as e:
                    out("[run.py] decode err %s: %r" % (it.get("c"), e))
            else:
                out(it)
