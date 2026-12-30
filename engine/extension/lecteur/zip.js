// Lecture d'un ZIP sans bibliothèque : table centrale, puis DecompressionStream. Les tailles
// écrites dans le fichier ne sont jamais crues : l'arrêt se fait sur les octets réels.
export const LIMITS = { files: 2000, total: 200e6, ratio: 300, small: 2e6 };
const bad = (text) => new Error(text);
const BOMB = 'Ce fichier est anormalement compressé : il pourrait bloquer le navigateur.';

export async function openZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const stop = Math.max(0, end - 65535);
  while (end >= stop && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < stop || end < 0) throw bad('Ce fichier est abîmé ou incomplet.');
  const count = v.getUint16(end + 10, true);
  if (count > LIMITS.files) throw bad('Ce document contient trop de fichiers.');
  const files = new Map();
  let at = v.getUint32(end + 16, true);
  let declared = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || v.getUint32(at, true) !== 0x02014b50) throw bad('Ce fichier est abîmé ou incomplet.');
    const [flags, method] = [v.getUint16(at + 8, true), v.getUint16(at + 10, true)];
    const [packed, size] = [v.getUint32(at + 20, true), v.getUint32(at + 24, true)];
    const [n, extra, comment] = [v.getUint16(at + 28, true), v.getUint16(at + 30, true), v.getUint16(at + 32, true)];
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + n)).replaceAll('\\', '/').replace(/^\/+/, '');
    declared += size;
    if (declared > LIMITS.total || (size > LIMITS.small && size > packed * LIMITS.ratio)) throw bad(BOMB);
    files.set(name, { flags, method, packed, offset: v.getUint32(at + 42, true) });
    at += 46 + n + extra + comment;
  }
  let spent = 0;
  async function read(name) {
    const f = files.get(name);
    if (!f) return null;
    if (f.flags & 1) throw bad('Ce document est protégé par un mot de passe.');
    if (f.offset + 30 > bytes.length || v.getUint32(f.offset, true) !== 0x04034b50) throw bad('Ce fichier est abîmé ou incomplet.');
    const start = f.offset + 30 + v.getUint16(f.offset + 26, true) + v.getUint16(f.offset + 28, true);
    const data = bytes.subarray(start, start + f.packed);
    if (f.method === 0) return data;
    if (f.method !== 8) throw bad('Ce document utilise une compression inconnue.');
    const out = await inflate(data, 'deflate-raw', Math.min(LIMITS.total - spent, Math.max(LIMITS.small, f.packed * LIMITS.ratio)));
    spent += out.length;
    return out;
  }
  return { names: [...files.keys()], has: (name) => files.has(name), read, text: async (name) => { const b = await read(name); return b && decodeXml(b); } };
}

// Décompresse en s'arrêtant à `max` octets.
export async function inflate(data, format, max) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    let step;
    try { step = await reader.read(); } catch { throw bad('Ce fichier est abîmé ou incomplet.'); }
    if (step.done) break;
    size += step.value.length;
    if (size > max) { reader.cancel().catch(() => {}); throw bad(BOMB); }
    parts.push(step.value);
  }
  const out = new Uint8Array(size);
  let pos = 0;
  for (const p of parts) { out.set(p, pos); pos += p.length; }
  return out;
}

const decodeXml = (b) => new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b);
