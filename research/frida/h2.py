# Rearma el HTTP/2 de Instagram a partir de los registros TLS en claro que
# manda frida/print_requests.js ({d, c, t, h}: dirección, contexto AEAD,
# milisegundos, bytes en hex).
#
# Cada contexto AEAD es una dirección de una conexión. Para cada uno:
#   - saca el byte de tipo del final del registro TLS 1.3 (contenido || tipo || ceros)
#     y se queda con los de datos de aplicación (23);
#   - si arranca con el preface (requests) o con un frame SETTINGS (responses),
#     lo trata como HTTP/2: junta frames, decodifica los headers con HPACK
#     (con su tabla dinámica) y junta el cuerpo de cada stream;
#   - si no, imprime el texto legible del registro, como antes (MQTT, etc.).
# Una conexión abierta antes de enganchar no se puede decodificar (falta la
# tabla HPACK del principio): reabrir IG después de arrancar la captura.

import gzip
import os
import struct
import time
import zlib

import hpack

try:
    import zstandard
except ImportError:
    zstandard = None
try:
    import brotli
except ImportError:
    brotli = None

PREFACE = b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n"
DATA, HEADERS, SETTINGS, PUSH_PROMISE, CONTINUATION = 0x0, 0x1, 0x4, 0x5, 0x9
END_STREAM, END_HEADERS, PADDED, PRIORITY = 0x1, 0x4, 0x8, 0x20
# Corte de cuerpos de texto largos (H2_BODY_MAX); alto por defecto para que un
# configure_to_story con muchos stickers o una búsqueda salgan enteros.
BODY_MAX = int(os.environ.get("H2_BODY_MAX", 2_000_000))


def printable(b):
    return "".join(chr(c) if c in (9, 10, 13) or 32 <= c < 127 else "." for c in b)


def ratio(b):
    n = b[:64]
    return sum(1 for c in n if c in (9, 10, 13) or 32 <= c < 127) / len(n) if n else 0


def stamp(ms):
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(ms / 1000)) + ".%03dZ" % (ms % 1000)


def decompress(body, encoding):
    enc = (encoding or "").lower()
    try:
        if enc == "gzip":
            return gzip.decompress(body)
        if enc == "deflate":
            return zlib.decompress(body)
        if enc == "zstd" and zstandard:
            return zstandard.ZstdDecompressor().decompressobj().decompress(body)
        if enc == "br" and brotli:
            return brotli.decompress(body)
    except Exception:
        pass
    return None


def render_body(body, headers):
    if not body:
        return ""
    h = dict(headers)
    plain = decompress(body, h.get("content-encoding"))
    note = ""
    if plain is not None:
        note = "[%s: %d -> %d bytes]\n" % (h.get("content-encoding"), len(body), len(plain))
        body = plain
    if ratio(body) < 0.55:
        return note + "[binario, %d bytes]" % len(body)
    t = printable(body)
    if len(t) > BODY_MAX:
        t = t[:BODY_MAX] + "\n...[+%d bytes]" % (len(t) - BODY_MAX)
    return note + t


class Stream:
    def __init__(self):
        self.headers = []
        self.body = bytearray()
        self.t = 0


class Conn:
    """Una dirección de una conexión (un contexto AEAD)."""

    def __init__(self, label, direction):
        self.label = label
        self.dir = direction
        self.mode = None  # 'h2' | 'raw'
        self.buf = bytearray()
        self.decoder = hpack.Decoder()
        self.decoder.max_allowed_table_size = 1 << 20
        self.streams = {}
        self.hblock = None  # (stream_id, flags, bytearray) mientras llegan CONTINUATION

    def feed(self, data, ms, out):
        if self.mode is None or data.startswith(PREFACE):
            if data.startswith(PREFACE):
                self.__init__(self.label, self.dir)
                self.mode = "h2"
                data = data[len(PREFACE):]
            elif len(data) >= 9 and data[3] == SETTINGS and struct.unpack(">I", data[5:9])[0] & 0x7FFFFFFF == 0:
                self.mode = "h2"
            else:
                self.mode = "raw"
        if self.mode == "raw":
            if len(data) > 8 and ratio(data) >= 0.55:
                tag = ">>> REQUEST" if self.dir == ">" else "<<< RESPONSE"
                t = printable(data)
                out("\n===== %s (%d bytes) %s %s =====\n%s" % (tag, len(data), stamp(ms), self.label,
                    t if len(t) <= BODY_MAX else t[:BODY_MAX] + "\n...[+%d bytes]" % (len(t) - BODY_MAX)))
            return
        self.buf += data
        while len(self.buf) >= 9:
            length = int.from_bytes(self.buf[0:3], "big")
            if len(self.buf) < 9 + length:
                break
            ftype, flags = self.buf[3], self.buf[4]
            sid = struct.unpack(">I", self.buf[5:9])[0] & 0x7FFFFFFF
            payload = bytes(self.buf[9:9 + length])
            del self.buf[:9 + length]
            try:
                self.frame(ftype, flags, sid, payload, ms, out)
            except hpack.HPACKError as e:
                out("\n[h2] %s: HPACK no decodificable (%s); conexión abierta antes de enganchar?" % (self.label, e))
                self.mode = "raw"
                self.buf.clear()
                return

    def frame(self, ftype, flags, sid, p, ms, out):
        if ftype in (HEADERS, PUSH_PROMISE):
            pad = 0
            if flags & PADDED:
                pad, p = p[0], p[1:]
            if ftype == HEADERS and flags & PRIORITY:
                p = p[5:]
            if ftype == PUSH_PROMISE:
                p = p[4:]
            if pad:
                p = p[:-pad]
            self.hblock = (sid, flags, bytearray(p), ftype)
            if flags & END_HEADERS:
                self.headers_done(ms, out)
        elif ftype == CONTINUATION and self.hblock:
            self.hblock[2].extend(p)
            if flags & END_HEADERS:
                self.headers_done(ms, out)
        elif ftype == DATA:
            if flags & PADDED:
                p = p[1:len(p) - p[0]]
            s = self.streams.setdefault(sid, Stream())
            s.body += p
            if flags & END_STREAM:
                self.finish(sid, out)

    def headers_done(self, ms, out):
        sid, flags, block, ftype = self.hblock
        self.hblock = None
        hs = [(k.decode() if isinstance(k, bytes) else k, v.decode("utf-8", "replace") if isinstance(v, bytes) else v)
              for k, v in self.decoder.decode(bytes(block), raw=True)]
        if ftype == PUSH_PROMISE:
            return
        s = self.streams.get(sid)
        if s is None or not s.headers:
            s = self.streams[sid] = s or Stream()
            s.headers, s.t = hs, ms
        else:
            s.headers += hs  # trailers
        if flags & END_STREAM:
            self.finish(sid, out)

    def finish(self, sid, out):
        s = self.streams.pop(sid, None)
        if not s:
            return
        h = dict(s.headers)
        if self.dir == ">":
            first = "%s https://%s%s" % (h.get(":method", "?"), h.get(":authority", "?"), h.get(":path", "?"))
            tag = ">>> REQUEST"
        else:
            first = "HTTP/2 %s" % h.get(":status", "?")
            tag = "<<< RESPONSE"
        lines = [first] + ["%s: %s" % (k, v) for k, v in s.headers if not k.startswith(":")]
        body = render_body(bytes(s.body), s.headers)
        out("\n===== %s (%d bytes) %s %s s%d =====\n%s%s" % (
            tag, len(s.body), stamp(s.t), self.label, sid, "\n".join(lines), "\n\n" + body if body else ""))


class Decoder:
    def __init__(self, out):
        self.out = out
        self.conns = {}
        self.n = 0

    def record(self, rec):
        data = bytes.fromhex(rec["h"])
        # TLS 1.3: contenido || tipo || ceros. Se descartan alertas y handshake;
        # si el último byte no es un tipo TLS, el registro va entero.
        end = len(data)
        while end and data[end - 1] == 0:
            end -= 1
        if not end:
            return
        ctype = data[end - 1]
        if ctype in (21, 22):  # alert / handshake
            return
        if ctype == 23:
            data = data[:end - 1]
        if not data:
            return
        key = (rec["d"], rec["c"])
        c = self.conns.get(key)
        if c is None:
            self.n += 1
            c = self.conns[key] = Conn("c%d%s" % (self.n, rec["d"]), rec["d"])
        c.feed(data, rec["t"], self.out)
