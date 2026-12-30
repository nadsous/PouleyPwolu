// Fonctions et espaces de couleur des PDF, ramenés au RVB de l'écran.
import { Lexer, Name, Op, Stream, END, nameOf } from './parse.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Fonction PDF (types 0, 2, 3 et 4) → (entrées) => sorties.
export async function makeFunction(pdf, x, depth = 0) {
  x = await pdf.get(x);
  if (Array.isArray(x)) { const list = await Promise.all(x.slice(0, 32).map((f) => makeFunction(pdf, f, depth + 1))); return (input) => list.map((f) => f(input)[0]); }
  const d = x instanceof Stream ? x.dict : x;
  if (!(d instanceof Map) || depth > 8) return () => [0];
  const nums = async (k, or) => { const a = await pdf.get(d.get(k)); return Array.isArray(a) ? Promise.all(a.map((v) => pdf.get(v))) : or; };
  const domain = await nums('Domain', [0, 1]); const range = await nums('Range', null);
  const fit = (out) => (range ? out.slice(0, range.length / 2).map((v, i) => clamp(v || 0, range[2 * i], range[2 * i + 1])) : out);
  const enter = (input) => input.map((v, i) => clamp(v, domain[2 * i] ?? 0, domain[2 * i + 1] ?? 1));
  switch (await pdf.get(d.get('FunctionType'))) {
    case 2: {
      const a = await nums('C0', [0]); const b = await nums('C1', [1]); const n = await pdf.get(d.get('N')) ?? 1;
      return (input) => { const t = enter(input)[0] ** n; return fit(a.map((v, i) => v + t * (b[i] - v))); };
    }
    case 3: {
      const fns = await Promise.all((await pdf.get(d.get('Functions')) || []).slice(0, 256).map((f) => makeFunction(pdf, f, depth + 1)));
      const bounds = await nums('Bounds', []); const encode = await nums('Encode', []);
      return (input) => {
        const t = enter(input)[0]; let k = 0; while (k < bounds.length && t >= bounds[k]) k++;
        k = Math.min(k, fns.length - 1);
        const lo = k ? bounds[k - 1] : domain[0]; const hi = k < bounds.length ? bounds[k] : domain[1];
        const [e0, e1] = [encode[2 * k] ?? 0, encode[2 * k + 1] ?? 1];
        return fns[k] ? fit(fns[k]([hi === lo ? e0 : e0 + ((t - lo) / (hi - lo)) * (e1 - e0)])) : [0];
      };
    }
    case 0: {
      const size = await nums('Size', [2]); const bits = await pdf.get(d.get('BitsPerSample')) || 8; const outs = (range?.length || 2) / 2;
      const { data } = await pdf.decode(x); const max = 2 ** bits - 1;
      const encode = await nums('Encode', size.flatMap((s) => [0, s - 1])); const decode = await nums('Decode', range || [0, 1]);
      const sample = (i) => { let v = 0; let bit = i * bits; for (let left = bits; left > 0;) { const take = Math.min(left, 8 - (bit & 7)); v = v * 2 ** take + (((data[bit >> 3] || 0) >> (8 - (bit & 7) - take)) & ((1 << take) - 1)); bit += take; left -= take; } return v / max; };
      return (input) => {
        const e = enter(input).slice(0, size.length).map((v, i) => clamp(encode[2 * i] + ((v - domain[2 * i]) / ((domain[2 * i + 1] - domain[2 * i]) || 1)) * (encode[2 * i + 1] - encode[2 * i]), 0, size[i] - 1));
        // Interpolation linéaire pour une entrée, valeur la plus proche au-delà.
        const at = (p) => { let i = 0; for (let k = size.length - 1; k >= 0; k--) i = i * size[k] + p[k]; return i; };
        const one = size.length === 1; const lo = one ? Math.floor(e[0]) : 0; const f = one ? e[0] - lo : 0; const base = one ? lo : at(e.map(Math.round));
        return fit(Array.from({ length: outs }, (_, j) => { let v = sample(base * outs + j); if (f) v += f * (sample((lo + 1) * outs + j) - v); return decode[2 * j] + v * (decode[2 * j + 1] - decode[2 * j]); }));
      };
    }
    case 4: { const { data } = await pdf.decode(x); const code = calculator(new Lexer(data, 0, false)); return (input) => { const s = enter(input); const left = { steps: 10000 }; try { exec(code, s, left); } catch { return fit(new Array(range?.length / 2 || 1).fill(0)); } return fit(s.slice(-(range?.length || 2) / 2)); }; }
    default: return () => [0];
  }
}
function calculator(lx) {
  const block = (depth) => { const out = []; for (;;) { const t = lx.next(); if (t === END || (t instanceof Op && t.op === '}')) return out; if (t instanceof Op && t.op === '{') { if (depth > 20) return out; out.push(block(depth + 1)); } else out.push(t instanceof Op ? t.op : t); } };
  return block(0)[0] || [];
}
const RAD = Math.PI / 180;
const TWO = { add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => (b ? a / b : 0), idiv: (a, b) => Math.trunc(a / (b || 1)), mod: (a, b) => a % (b || 1), exp: (a, b) => a ** b, atan: (a, b) => (Math.atan2(a, b) / RAD + 360) % 360,
  eq: (a, b) => a === b, ne: (a, b) => a !== b, gt: (a, b) => a > b, ge: (a, b) => a >= b, lt: (a, b) => a < b, le: (a, b) => a <= b, and: (a, b) => (typeof a === 'boolean' ? a && b : a & b), or: (a, b) => (typeof a === 'boolean' ? a || b : a | b), xor: (a, b) => (typeof a === 'boolean' ? a !== b : a ^ b), bitshift: (a, b) => (b > 0 ? a << b : a >> -b) };
const ONE = { neg: (a) => -a, abs: Math.abs, sqrt: (a) => Math.sqrt(Math.max(0, a)), sin: (a) => Math.sin(a * RAD), cos: (a) => Math.cos(a * RAD), ln: Math.log, log: Math.log10, cvi: Math.trunc, cvr: (a) => a, truncate: Math.trunc, floor: Math.floor, ceiling: Math.ceil, round: Math.round, not: (a) => (typeof a === 'boolean' ? !a : ~a) };
function exec(code, s, left) {
  for (let i = 0; i < code.length; i++) {
    if (--left.steps < 0 || s.length > 200) throw new Error('fonction');
    const t = code[i];
    if (Array.isArray(t)) {
      if (code[i + 1] === 'if') { if (s.pop()) exec(t, s, left); i++; } else if (code[i + 2] === 'ifelse') { exec(s.pop() ? t : code[i + 1], s, left); i += 2; }
    } else if (typeof t !== 'string') s.push(t);
    else if (TWO[t]) { const b = s.pop(); s.push(TWO[t](s.pop(), b)); } else if (ONE[t]) s.push(ONE[t](s.pop()));
    else if (t === 'pop') s.pop(); else if (t === 'exch') { const b = s.pop(); const a = s.pop(); s.push(b, a); } else if (t === 'dup') s.push(s[s.length - 1]);
    else if (t === 'copy') { const n = s.pop(); if (n > 0) s.push(...s.slice(-n)); } else if (t === 'index') { const n = s.pop(); s.push(s[s.length - 1 - n]); }
    else if (t === 'roll') { let j = s.pop(); const n = s.pop(); if (n > 0 && n <= s.length) { const part = s.splice(-n); j = ((j % n) + n) % n; s.push(...part.slice(n - j), ...part.slice(0, n - j)); } }
  }
}

const cmyk = ([c, m, y, k]) => { const w = 1 - clamp(k || 0, 0, 1); return [255 * (1 - clamp(c || 0, 0, 1)) * w, 255 * (1 - clamp(m || 0, 0, 1)) * w, 255 * (1 - clamp(y || 0, 0, 1)) * w]; };
const gray = ([g]) => { const v = 255 * clamp(g || 0, 0, 1); return [v, v, v]; };
const GRAY = { n: 1, rgb: gray, start: [0], decode: [0, 1] };
const RGB = { n: 3, rgb: (c) => [255 * clamp(c[0] || 0, 0, 1), 255 * clamp(c[1] || 0, 0, 1), 255 * clamp(c[2] || 0, 0, 1)], start: [0, 0, 0], decode: [0, 1, 0, 1, 0, 1] };
const CMYK = { n: 4, rgb: cmyk, start: [0, 0, 0, 1], decode: [0, 1, 0, 1, 0, 1, 0, 1] };
export const DEVICE = { DeviceGray: GRAY, G: GRAY, CalGray: GRAY, DeviceRGB: RGB, RGB, CalRGB: RGB, DeviceCMYK: CMYK, CMYK };

export async function colorSpace(pdf, x, res, depth = 0) {
  x = await pdf.get(x);
  if (depth > 8) return GRAY;
  if (x instanceof Name) {
    if (DEVICE[x.name]) return DEVICE[x.name];
    if (x.name === 'Pattern') return { pattern: true, n: 0, rgb: () => [0, 0, 0], start: [] };
    const named = res && await pdf.get((await pdf.get(res.get('ColorSpace')))?.get?.(x.name));
    return named ? colorSpace(pdf, named, null, depth + 1) : GRAY;
  }
  if (!Array.isArray(x)) return GRAY;
  const kind = nameOf(await pdf.get(x[0]));
  switch (kind) {
    case 'ICCBased': { const s = await pdf.get(x[1]); const n = s instanceof Stream ? await pdf.get(s.dict.get('N')) : 3; return n === 1 ? GRAY : n === 4 ? CMYK : RGB; }
    case 'Lab': {
      const d = await pdf.get(x[1]); const white = await pdf.get(d?.get?.('WhitePoint')) || [0.95, 1, 1.09]; const r = await pdf.get(d?.get?.('Range')) || [-100, 100, -100, 100];
      const g = (t) => (t >= 6 / 29 ? t ** 3 : (108 / 841) * (t - 4 / 29)); const s = (v) => 255 * clamp(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1);
      return { n: 3, start: [0, 0, 0], decode: [0, 100, ...r], rgb: ([l, a, b]) => { const m = (l + 16) / 116; const X = white[0] * g(m + a / 500); const Y = g(m); const Z = white[2] * g(m - b / 200); return [s(3.1339 * X - 1.6169 * Y - 0.4906 * Z), s(-0.9785 * X + 1.9160 * Y + 0.0333 * Z), s(0.0720 * X - 0.2290 * Y + 1.4057 * Z)]; } };
    }
    case 'Indexed': case 'I': {
      const base = await colorSpace(pdf, x[1], res, depth + 1); const hi = clamp(await pdf.get(x[2]) || 0, 0, 255);
      let table = await pdf.get(x[3]); if (table instanceof Stream) table = (await pdf.decode(table)).data;
      const colors = Array.from({ length: hi + 1 }, (_, i) => base.rgb(Array.from({ length: base.n }, (_, k) => { const [lo, up] = [base.decode[2 * k], base.decode[2 * k + 1]]; return lo + ((table?.[i * base.n + k] || 0) / 255) * (up - lo); })));
      return { n: 1, indexed: true, start: [0], rgb: ([i]) => colors[clamp(Math.round(i), 0, hi)] || [0, 0, 0] };
    }
    case 'Separation': case 'DeviceN': {
      const names = await pdf.get(x[1]); const n = Array.isArray(names) ? names.length : 1;
      const alt = await colorSpace(pdf, x[2], res, depth + 1); const f = await makeFunction(pdf, x[3]);
      const none = kind === 'Separation' && nameOf(names) === 'None';
      return { n, none, start: new Array(n).fill(1), decode: Array.from({ length: n * 2 }, (_, i) => i % 2), rgb: (c) => alt.rgb(f(c)) };
    }
    case 'Pattern': return { pattern: true, n: 0, base: x[1] ? await colorSpace(pdf, x[1], res, depth + 1) : null, rgb: () => [0, 0, 0], start: [] };
    default: return DEVICE[kind] || GRAY;
  }
}
export const css = (rgb) => '#' + rgb.map((v) => clamp(Math.round(v) || 0, 0, 255).toString(16).padStart(2, '0')).join('');
