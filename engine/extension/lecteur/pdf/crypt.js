// Gestionnaire de sécurité standard des PDF : RC4, AES-128 et AES-256, mot de passe utilisateur
// ou propriétaire. MD5 et RC4 sont écrits ici, car le navigateur ne les fournit plus.
const PAD = Uint8Array.from([0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a]);
const cat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const same = (a, b, n) => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };

const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
const R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
export function md5(data) {
  const n = ((data.length + 8) >> 6) + 1;
  const buf = new Uint8Array(n * 64); buf.set(data); buf[data.length] = 0x80;
  const v = new DataView(buf.buffer);
  v.setUint32(n * 64 - 8, data.length * 8, true); v.setUint32(n * 64 - 4, Math.floor(data.length / 2 ** 29), true);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let at = 0; at < buf.length; at += 64) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const q = i >> 4;
      const f = q === 0 ? (b & c) | (~b & d) : q === 1 ? (d & b) | (~d & c) : q === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = q === 0 ? i : q === 1 ? (5 * i + 1) & 15 : q === 2 ? (3 * i + 5) & 15 : (7 * i) & 15;
      const x = (a + f + K[i] + v.getInt32(at + g * 4, true)) | 0;
      const r = R[q * 4 + (i & 3)];
      a = d; d = c; c = b; b = (b + ((x << r) | (x >>> (32 - r)))) | 0;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((x, i) => out.setInt32(i * 4, x, true));
  return new Uint8Array(out.buffer);
}

export function rc4(key, data) {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) { i = (i + 1) & 255; j = (j + s[i]) & 255; const t = s[i]; s[i] = s[j]; s[j] = t; out[k] = data[k] ^ s[(s[i] + s[j]) & 255]; }
  return out;
}

const aesKey = (key, use) => crypto.subtle.importKey('raw', key, 'AES-CBC', false, [use]);
async function aesEncrypt(key, iv, data) { // sans bourrage : le dernier bloc ajouté est retiré
  return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, await aesKey(key, 'encrypt'), data)).subarray(0, data.length);
}
async function aesDecryptRaw(key, iv, data) {
  // crypto.subtle exige un bourrage valide : on lui en fabrique un.
  const last = data.subarray(data.length - 16);
  const extra = await aesEncrypt(key, last, new Uint8Array(16).fill(16));
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, await aesKey(key, 'decrypt'), cat(data, extra)));
}
async function aes(key, data) {
  const size = (data.length - 16) & ~15;
  if (size <= 0) return new Uint8Array();
  const out = await aesDecryptRaw(key, data.subarray(0, 16), data.subarray(16, 16 + size));
  const pad = out[out.length - 1];
  return pad >= 1 && pad <= 16 ? out.subarray(0, out.length - pad) : out;
}
const sha = async (bits, data) => new Uint8Array(await crypto.subtle.digest('SHA-' + bits, data));

// Empreinte de la révision 6 (ISO 32000-2, algorithme 2.B).
async function hash6(password, salt, extra, revision) {
  let k = await sha(256, cat(password, salt, extra));
  if (revision < 6) return k;
  for (let i = 0; ; i++) {
    const one = cat(password, k, extra);
    const all = new Uint8Array(one.length * 64);
    for (let j = 0; j < 64; j++) all.set(one, j * one.length);
    const e = await aesEncrypt(k.subarray(0, 16), k.subarray(16, 32), all);
    let mod = 0; for (let j = 0; j < 16; j++) mod += e[j];
    k = await sha([256, 384, 512][mod % 3], e);
    if (i >= 63 && e[e.length - 1] <= i - 31) break;
  }
  return k.subarray(0, 32);
}

// `d` : dictionnaire /Encrypt déjà lu. Rend { decrypt(data, num, gen, kind) } ou null si le mot de passe est faux.
export async function openCrypt(d, id, password) {
  const { V, R: rev, O, U, P, OE, UE } = d;
  const metadata = d.metadata !== false;
  if (![1, 2, 4, 5].includes(V)) throw new Error('Ce PDF utilise un chiffrement inconnu.');
  const size = V === 1 ? 5 : V === 5 ? 32 : V === 4 ? 16 : Math.max(5, Math.min(16, (d.length || 40) / 8));
  let key = null;
  if (V === 5) {
    const pass = new TextEncoder().encode(password.normalize('NFKC')).subarray(0, 127);
    const none = new Uint8Array(); const zero = new Uint8Array(16); const user = U.subarray(0, 48);
    if (same(await hash6(pass, U.subarray(32, 40), none, rev), U, 32)) key = await aesDecryptRaw(await hash6(pass, U.subarray(40, 48), none, rev), zero, UE.subarray(0, 32));
    else if (same(await hash6(pass, O.subarray(32, 40), user, rev), O, 32)) key = await aesDecryptRaw(await hash6(pass, O.subarray(40, 48), user, rev), zero, OE.subarray(0, 32));
  } else {
    const pad = (p) => cat(p.subarray(0, 32), PAD).subarray(0, 32);
    const p4 = new Uint8Array(new Int32Array([P]).buffer);
    const make = (p) => {
      let k = md5(cat(pad(p), O.subarray(0, 32), p4, id, rev >= 4 && !metadata ? new Uint8Array(4).fill(255) : new Uint8Array()));
      if (rev >= 3) for (let i = 0; i < 50; i++) k = md5(k.subarray(0, size));
      return k.subarray(0, size);
    };
    const good = (k) => {
      if (rev === 2) return same(rc4(k, PAD), U, 32);
      let x = rc4(k, md5(cat(PAD, id)));
      for (let i = 1; i < 20; i++) x = rc4(k.map((b) => b ^ i), x);
      return same(x, U, 16);
    };
    const pass = Uint8Array.from(password, (c) => c.charCodeAt(0) & 255);
    key = make(pass);
    if (!good(key)) {
      // Mot de passe propriétaire : il redonne celui de l'utilisateur.
      let k = md5(pad(pass));
      if (rev >= 3) for (let i = 0; i < 50; i++) k = md5(k);
      k = k.subarray(0, size);
      let u = O.subarray(0, 32);
      if (rev === 2) u = rc4(k, u); else for (let i = 19; i >= 0; i--) u = rc4(k.map((b) => b ^ i), u);
      key = make(u);
      if (!good(key)) key = null;
    }
  }
  if (!key) return null;
  const method = (kind) => (V < 4 ? 'V2' : d.filters[kind] || 'None');
  return {
    async decrypt(data, num, gen, kind) {
      const m = method(kind);
      if (m === 'None') return data;
      if (m === 'AESV3') return aes(key, data);
      const salt = [num, num >> 8, num >> 16, gen, gen >> 8].map((x) => x & 255);
      const k = md5(cat(key, Uint8Array.from(m === 'AESV2' ? [...salt, 0x73, 0x41, 0x6c, 0x54] : salt))).subarray(0, Math.min(16, key.length + 5));
      return m === 'AESV2' ? aes(k, data) : rc4(k, data);
    },
  };
}
