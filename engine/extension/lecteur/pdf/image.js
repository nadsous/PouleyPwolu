// Images des PDF → surface à dessiner. Les JPEG sont lus par le navigateur, le reste ici.
import { Stream, isNum, nameOf } from './parse.js';
import { colorSpace, DEVICE } from './color.js';

const MAX_PIXELS = 60e6;
const surface = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d')]; };
const get = async (pdf, d, long, short) => pdf.get(d.get(long) ?? d.get(short));

// Rend une surface, ou null si le format n'est pas pris en charge. `fill` : couleur d'un pochoir.
export async function readImage(pdf, s, res, fill, depth = 0) {
  const d = s.dict;
  const w = await get(pdf, d, 'Width', 'W'); const h = await get(pdf, d, 'Height', 'H');
  if (!(w > 0 && h > 0) || w * h > MAX_PIXELS) return null;
  const stencil = await get(pdf, d, 'ImageMask', 'IM') === true;
  const { data, image } = await pdf.decode(s);
  let out;
  if (image === 'DCTDecode' || image === 'DCT') {
    const bitmap = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
    if (bitmap.width * bitmap.height > MAX_PIXELS) { bitmap.close(); return null; }
    const [c, x] = surface(bitmap.width, bitmap.height); x.drawImage(bitmap, 0, 0); bitmap.close(); out = c;
  } else if (image) return null;
  else {
    const pixels = await samples(pdf, d, data, w, h, res, stencil ? fill : null);
    const [c, x] = surface(w, h); x.putImageData(new ImageData(pixels, w, h), 0, 0); out = c;
  }
  if (stencil || depth) return out;
  const soft = await pdf.get(d.get('SMask')); const mask = await pdf.get(d.get('Mask'));
  const from = soft instanceof Stream ? soft : mask instanceof Stream ? mask : null;
  if (from) {
    const alpha = await alphaOf(pdf, from, from === mask);
    if (alpha) {
      // Le masque peut être plus fin que l'image : on garde la plus grande taille.
      const [c, x] = surface(Math.max(out.width, alpha.width), Math.max(out.height, alpha.height));
      x.drawImage(out, 0, 0, c.width, c.height); x.globalCompositeOperation = 'destination-in'; x.drawImage(alpha, 0, 0, c.width, c.height);
      return c;
    }
  }
  return out;
}

export async function samples(pdf, d, data, w, h, res, fill) {
  const pixels = new Uint8ClampedArray(w * h * 4);
  const decode = await get(pdf, d, 'Decode', 'D');
  if (fill) {
    const on = Array.isArray(decode) && decode[0] === 1 ? 1 : 0; const row = (w + 7) >> 3;
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) if (((data[y * row + (x >> 3)] ?? (on ? 0 : 255)) >> (7 - (x & 7)) & 1) === on) { pixels[o] = fill[0]; pixels[o + 1] = fill[1]; pixels[o + 2] = fill[2]; pixels[o + 3] = 255; }
    return pixels;
  }
  const raw = d.get('ColorSpace') ?? d.get('CS');
  const cs = await colorSpace(pdf, raw, res); const n = cs.n || 1;
  const bits = await get(pdf, d, 'BitsPerComponent', 'BPC') || 8; const max = 2 ** bits - 1; const row = Math.ceil((w * n * bits) / 8);
  const range = Array.isArray(decode) && decode.length >= 2 * n && decode.every(isNum) ? decode : cs.indexed ? [0, max] : cs.decode;
  const key = await pdf.get(d.get('Mask')); const hide = Array.isArray(key) && key.length >= 2 * n ? key : null;
  const plain = bits === 8 && !hide && range === cs.decode;
  const c = new Array(n); const v = new Array(n); const memo = new Map();
  for (let y = 0, o = 0; y < h; y++) {
    let p = y * row; let bit = 0;
    for (let x = 0; x < w; x++, o += 4) {
      if (plain && cs === DEVICE.RGB) { pixels[o] = data[p++]; pixels[o + 1] = data[p++]; pixels[o + 2] = data[p++]; pixels[o + 3] = 255; continue; }
      if (plain && cs === DEVICE.G) { pixels[o] = pixels[o + 1] = pixels[o + 2] = data[p++]; pixels[o + 3] = 255; continue; }
      let id = 0;
      for (let k = 0; k < n; k++) {
        if (bits === 8) v[k] = data[p++] || 0; else if (bits === 16) { v[k] = (data[p] << 8) | data[p + 1]; p += 2; } else { v[k] = (data[p + (bit >> 3)] >> (8 - bits - (bit & 7))) & max; bit += bits; }
        id = id * 256 + (bits === 16 ? v[k] >> 8 : v[k]);
      }
      let rgb = n <= 4 ? memo.get(id) : null;
      if (!rgb) { for (let k = 0; k < n; k++) c[k] = range[2 * k] + (v[k] / max) * (range[2 * k + 1] - range[2 * k]); rgb = cs.rgb(c); if (n <= 4 && memo.size < 70000) memo.set(id, rgb); }
      pixels[o] = rgb[0]; pixels[o + 1] = rgb[1]; pixels[o + 2] = rgb[2];
      pixels[o + 3] = hide && v.every((q, k) => q >= hide[2 * k] && q <= hide[2 * k + 1]) ? 0 : 255;
    }
  }
  return pixels;
}

// Masque → surface dont seule l'opacité compte.
async function alphaOf(pdf, s, stencil) {
  if (stencil) return readImage(pdf, s, null, [0, 0, 0], 1);
  const w = await pdf.get(s.dict.get('Width')); const h = await pdf.get(s.dict.get('Height'));
  if (!(w > 0 && h > 0) || w * h > MAX_PIXELS) return null;
  const { data, image } = await pdf.decode(s);
  let pixels;
  if (image) {
    const gray = await readImage(pdf, s, null, null, 1); if (!gray) return null;
    pixels = gray.getContext('2d').getImageData(0, 0, gray.width, gray.height).data;
    if (gray.width !== w || gray.height !== h) return null;
  } else pixels = await samples(pdf, s.dict, data, w, h, null, null);
  for (let i = 0; i < pixels.length; i += 4) pixels[i + 3] = pixels[i];
  const [c, x] = surface(w, h); x.putImageData(new ImageData(pixels, w, h), 0, 0);
  return c;
}
