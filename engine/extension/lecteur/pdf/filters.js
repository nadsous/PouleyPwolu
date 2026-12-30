// Filtres des flux PDF. Chaque sortie est bornée : un petit flux ne peut pas remplir la mémoire.
export const MAX_STREAM = 120e6;
const tooBig = () => new Error('Ce PDF contient un flux démesuré.');

export async function flate(data, max = MAX_STREAM) {
  // Certains PDF ont un en-tête zlib faux ou une fin coupée : on garde ce qui a pu être lu.
  const first = await inflateSome(data, 'deflate', max);
  if (first.length || data.length < 3) return first;
  return inflateSome(data.subarray(2), 'deflate-raw', max);
}
async function inflateSome(data, format, max) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const parts = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) { reader.cancel().catch(() => {}); throw tooBig(); }
      parts.push(value);
    }
  } catch (e) { if (size > max) throw e; }
  return join(parts, size);
}
function join(parts, size) { const out = new Uint8Array(size); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; }

class Sink {
  constructor(max) { this.max = max; this.buf = new Uint8Array(4096); this.n = 0; }
  room(k) { if (this.n + k > this.max) throw tooBig(); if (this.n + k > this.buf.length) { const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + k)); b.set(this.buf.subarray(0, this.n)); this.buf = b; } }
  byte(b) { this.room(1); this.buf[this.n++] = b; }
  bytes(b) { this.room(b.length); this.buf.set(b, this.n); this.n += b.length; }
  end() { return this.buf.subarray(0, this.n); }
}

export function lzw(data, early = 1, max = MAX_STREAM) {
  const out = new Sink(max);
  let table = []; let width = 9; let prev = null; let bits = 0; let have = 0;
  const reset = () => { table = Array.from({ length: 258 }, (_, i) => (i < 256 ? Uint8Array.of(i) : null)); width = 9; prev = null; };
  reset();
  for (const b of data) {
    bits = ((bits << 8) | b) & 0xffffff; have += 8;
    if (have < width) continue;
    have -= width;
    const code = (bits >> have) & ((1 << width) - 1);
    if (code === 256) { reset(); continue; }
    if (code === 257) break;
    let entry = table[code];
    if (!entry) { if (!prev || code !== table.length) break; entry = new Uint8Array(prev.length + 1); entry.set(prev); entry[prev.length] = prev[0]; }
    out.bytes(entry);
    if (prev && table.length < 4096) { const add = new Uint8Array(prev.length + 1); add.set(prev); add[prev.length] = entry[0]; table.push(add); }
    prev = entry;
    const size = table.length + early;
    width = size >= 2048 ? 12 : size >= 1024 ? 11 : size >= 512 ? 10 : 9;
  }
  return out.end();
}

export function ascii85(data) {
  const out = new Sink(MAX_STREAM); let group = [];
  const flush = () => { const n = group.length; if (n < 2) return; while (group.length < 5) group.push(84); const v = group.reduce((a, c) => a * 85 + c, 0); for (let i = 0; i < n - 1; i++) out.byte(Math.floor(v / 256 ** (3 - i)) & 255); group = []; };
  for (const c of data) {
    if (c === 0x7e) break;
    if (c === 0x7a && !group.length) { out.bytes(new Uint8Array(4)); continue; }
    if (c < 33 || c > 117) continue;
    group.push(c - 33);
    if (group.length === 5) flush();
  }
  flush();
  return out.end();
}

export function asciiHex(data) {
  const out = new Sink(MAX_STREAM); let high = -1;
  for (const c of data) {
    if (c === 0x3e) break;
    const v = c >= 48 && c <= 57 ? c - 48 : (c | 32) >= 97 && (c | 32) <= 102 ? (c | 32) - 87 : -1;
    if (v < 0) continue;
    if (high < 0) high = v; else { out.byte(high * 16 + v); high = -1; }
  }
  if (high >= 0) out.byte(high * 16);
  return out.end();
}

export function runLength(data, max = MAX_STREAM) {
  const out = new Sink(max);
  for (let i = 0; i < data.length;) {
    const n = data[i++];
    if (n === 128) break;
    if (n < 128) { out.bytes(data.subarray(i, i + n + 1)); i += n + 1; } else if (i < data.length) out.bytes(new Uint8Array(257 - n).fill(data[i++]));
  }
  return out.end();
}

// Prédicteurs PNG (10 à 15) et TIFF (2).
export function predict(data, { predictor = 1, colors = 1, bits = 8, columns = 1 }) {
  if (predictor < 2) return data;
  const bpp = Math.max(1, (colors * bits) >> 3);
  const len = Math.ceil((colors * bits * columns) / 8);
  if (!(len > 0 && len < 1e8)) return data;
  if (predictor === 2) {
    if (bits !== 8) return data;
    const out = data.slice();
    for (let row = 0; row < out.length; row += len) for (let i = bpp; i < len && row + i < out.length; i++) out[row + i] += out[row + i - bpp];
    return out;
  }
  const rows = Math.ceil(data.length / (len + 1));
  const out = new Uint8Array(rows * len);
  for (let y = 0; y < rows; y++) {
    const from = y * (len + 1); const type = data[from]; const to = y * len; const up = to - len;
    for (let i = 0; i < len; i++) {
      const x = data[from + 1 + i] || 0;
      const a = i >= bpp ? out[to + i - bpp] : 0; const b = y ? out[up + i] : 0; const c = y && i >= bpp ? out[up + i - bpp] : 0;
      let add = 0;
      if (type === 1) add = a; else if (type === 2) add = b; else if (type === 3) add = (a + b) >> 1;
      else if (type === 4) { const p = a + b - c; const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]; add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[to + i] = x + add;
    }
  }
  return out;
}
