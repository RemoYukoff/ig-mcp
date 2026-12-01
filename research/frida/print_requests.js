'use strict';
// Captura el tráfico de Instagram EN CLARO, sin proxy ni CA.
// IG cifra con Fizz (TLS de Meta), que usa las primitivas AEAD de BoringSSL
// expuestas por libstartup.so:
//   mbedtls_gcm_crypt_and_tag  -> cifrar  (AES-GCM, salida / requests)
//   mbedtls_gcm_auth_decrypt   -> descifrar (AES-GCM, entrada / responses)
//   crypto_aead_chacha20poly1305_ietf_*  -> fallback si negocia ChaCha20
// Cada registro TLS en claro se manda entero (en hex) con el puntero de su
// contexto de cifrado, que identifica una dirección de una conexión. El
// lado Python (frida/h2.py) rearma el HTTP/2 por conexión, decodifica los
// headers HPACK (método, URL, headers) y junta el cuerpo de cada stream.
// Se acumula en un buffer y Python lo drena por RPC (la entrega async de
// console.log no llega en este binding).

var buf = [];
function push(x) { buf.push(x); if (buf.length > 50000) buf.shift(); }

var HEX = [];
for (var i = 0; i < 256; i++) HEX.push((i < 16 ? '0' : '') + i.toString(16));
function hex(b) { var s = new Array(b.length); for (var i = 0; i < b.length; i++) s[i] = HEX[b[i]]; return s.join(''); }

// dir: '>' sale (request), '<' entra (response). ctx: contexto AEAD de esa dirección.
function cap(dir, ctx, ptr, len) {
  if (len <= 0 || len > (1 << 20) || ptr.isNull()) return;
  push({ d: dir, c: ctx.toString(), t: Date.now(), h: hex(new Uint8Array(ptr.readByteArray(len))) });
}

var cnt = {};
var m = Process.findModuleByName('libstartup.so');
function H(name) { var p = m ? m.findExportByName(name) : null; if (!p) { push('(no export) ' + name); return null; } cnt[name] = 0; return p; }
var p;

// mbedtls_gcm_crypt_and_tag(ctx, mode, length, iv, ivlen, add, addlen, input, output, taglen, tag)
//   mode==1 (ENCRYPT): plano = input(arg7), len = length(arg2)
p = H('mbedtls_gcm_crypt_and_tag');
if (p) Interceptor.attach(p, { onEnter: function (a) { cnt['mbedtls_gcm_crypt_and_tag']++; if (a[1].toInt32() === 1) cap('>', a[0], a[7], a[2].toInt32()); } });

// mbedtls_gcm_auth_decrypt(ctx, length, iv, ivlen, add, addlen, tag, taglen, input, output)
//   plano = output(arg9), len = length(arg1), listo al salir
p = H('mbedtls_gcm_auth_decrypt');
if (p) Interceptor.attach(p, { onEnter: function (a) { this.ctx = a[0]; this.out = a[9]; this.len = a[1].toInt32(); }, onLeave: function () { cnt['mbedtls_gcm_auth_decrypt']++; cap('<', this.ctx, this.out, this.len); } });

// Fallback ChaCha20-Poly1305 (libsodium IETF); el contexto es el puntero a la clave (k, arg8)
p = H('crypto_aead_chacha20poly1305_ietf_encrypt');   // (c,*clen,m,mlen,ad,adlen,nsec,npub,k)
if (p) Interceptor.attach(p, { onEnter: function (a) { cnt['crypto_aead_chacha20poly1305_ietf_encrypt']++; cap('>', a[8], a[2], a[3].toInt32()); } });
p = H('crypto_aead_chacha20poly1305_ietf_decrypt');   // (m,*mlen,nsec,c,clen,ad,adlen,npub,k)
if (p) Interceptor.attach(p, { onEnter: function (a) { this.m = a[0]; this.lp = a[1]; this.k = a[8]; }, onLeave: function () { cnt['crypto_aead_chacha20poly1305_ietf_decrypt']++; if (this.lp && !this.lp.isNull()) cap('<', this.k, this.m, this.lp.readU64().toNumber()); } });

push('[+] capturador AEAD enganchado en libstartup.so');
var last = '';
setInterval(function () { var s = JSON.stringify(cnt); if (s !== last) { last = s; push('[stats] ' + s); } }, 10000);
rpc.exports = { drain: function () { var o = buf; buf = []; return o; } };
