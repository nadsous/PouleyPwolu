// Polices des PDF : octets d'un texte → glyphes (contour, largeur, caractère Unicode).
// Sans police intégrée lisible, le caractère est dessiné avec une police du système.
import { Lexer, Name, Op, Stream, END, isNum, nameOf, latin } from './parse.js';
import { TrueType, Cff, STANDARD } from './glyphs.js';

const MAX_MAP = 140000;
const table = (label) => { const d = new TextDecoder(label); return Array.from({ length: 256 }, (_, i) => (i < 32 ? '' : d.decode(Uint8Array.of(i)))); };
const WIN = table('windows-1252'); const MAC = table('macintosh');

// Nom de glyphe → caractère. Les noms courants sont déduits de l'encodage standard.
const NAMES = new Map([['space', ' '], ['nbspace', '\u00a0'], ['Euro', '€'], ['quoteright', '’'], ['quoteleft', '‘'], ['quotesingle', '\''], ['grave', '`'], ['fraction', '⁄'], ['florin', 'ƒ'], ['fi', 'fi'], ['fl', 'fl'], ['ff', 'ff'], ['ffi', 'ffi'], ['ffl', 'ffl'],
  ['minus', '−'], ['mu', 'µ'], ['dotlessi', 'ı'], ['circumflex', 'ˆ'], ['tilde', '˜'], ['breve', '˘'], ['dotaccent', '˙'], ['ring', '˚'], ['hungarumlaut', '˝'], ['ogonek', '˛'], ['caron', 'ˇ'], ['Lslash', 'Ł'], ['lslash', 'ł'],
  ['bullet', '•'], ['infinity', '∞'], ['notequal', '≠'], ['lessequal', '≤'], ['greaterequal', '≥'], ['summation', '∑'], ['product', '∏'], ['pi', 'π'], ['integral', '∫'], ['radical', '√'], ['approxequal', '≈'], ['Delta', '∆'], ['Omega', 'Ω'], ['lozenge', '◊'], ['partialdiff', '∂'], ['arrowright', '→'], ['arrowleft', '←'], ['arrowup', '↑'], ['arrowdown', '↓'], ['checkmark', '✓'],
  ['Scaron', 'Š'], ['scaron', 'š'], ['Zcaron', 'Ž'], ['zcaron', 'ž'], ['Ydieresis', 'Ÿ'], ['OE', 'Œ'], ['oe', 'œ'], ['ellipsis', '…'], ['perthousand', '‰'], ['trademark', '™'], ['endash', '–'], ['emdash', '—'], ['quotesinglbase', '‚'], ['quotedblbase', '„'], ['quotedblleft', '“'], ['quotedblright', '”'], ['guilsinglleft', '‹'], ['guilsinglright', '›'], ['dagger', '†'], ['daggerdbl', '‡']]);
(() => {
  for (let c = 33; c < 127; c++) if (!NAMES.has(STANDARD[c])) NAMES.set(STANDARD[c], String.fromCharCode(c));
  const latin1 = 'exclamdown cent sterling currency yen brokenbar section dieresis copyright ordfeminine guillemotleft logicalnot hyphenminus registered macron degree plusminus twosuperior threesuperior acute mu paragraph periodcentered cedilla onesuperior ordmasculine guillemotright onequarter onehalf threequarters questiondown Agrave Aacute Acircumflex Atilde Adieresis Aring AE Ccedilla Egrave Eacute Ecircumflex Edieresis Igrave Iacute Icircumflex Idieresis Eth Ntilde Ograve Oacute Ocircumflex Otilde Odieresis multiply Oslash Ugrave Uacute Ucircumflex Udieresis Yacute Thorn germandbls agrave aacute acircumflex atilde adieresis aring ae ccedilla egrave eacute ecircumflex edieresis igrave iacute icircumflex idieresis eth ntilde ograve oacute ocircumflex otilde odieresis divide oslash ugrave uacute ucircumflex udieresis yacute thorn ydieresis'.split(' ');
  latin1.forEach((n, i) => { if (!NAMES.has(n)) NAMES.set(n, String.fromCharCode(161 + i)); });
  const greek = 'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho . Sigma Tau Upsilon Phi Chi Psi Omega'.split(' ');
  greek.forEach((n, i) => { if (!NAMES.has(n)) NAMES.set(n, String.fromCharCode(0x391 + i)); const low = n.toLowerCase(); if (!NAMES.has(low)) NAMES.set(low, String.fromCharCode(0x3b1 + i)); });
})();
const CHARS = new Map(); for (const [n, c] of NAMES) if (!CHARS.has(c)) CHARS.set(c, n);
export function charOf(name) {
  if (!name) return '';
  if (NAMES.has(name)) return NAMES.get(name);
  const base = name.split('.')[0];
  if (NAMES.has(base)) return NAMES.get(base);
  const m = /^uni((?:[\dA-F]{4})+)$/i.exec(base);
  if (m) return m[1].match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h, 16))).join('');
  const u = /^u([\dA-F]{4,6})$/i.exec(base); const code = u && parseInt(u[1], 16);
  return code && code <= 0x10ffff ? String.fromCodePoint(code) : '';
}

const codeOf = (b) => { let v = 0; for (const x of b) v = v * 256 + x; return v; };
const utf16 = (b) => { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); return s; };

// CMap : codes d'un texte → CID, ou → Unicode (ToUnicode).
export function readCmap(bytes) {
  const map = new Map(); const lengths = new Set(); const lx = new Lexer(bytes, 0, false); let args = [];
  for (let t; (t = lx.next()) !== END;) {
    if (!(t instanceof Op)) { args.push(t); if (args.length > 1000) args = args.slice(-400); continue; }
    if (t.op === 'endcodespacerange') { for (const a of args) if (a instanceof Uint8Array) lengths.add(a.length); } else if (t.op === 'endbfchar' || t.op === 'endcidchar') {
      for (let i = 0; i + 1 < args.length && map.size < MAX_MAP; i += 2) if (args[i] instanceof Uint8Array) map.set(codeOf(args[i]), args[i + 1] instanceof Uint8Array ? utf16(args[i + 1]) : args[i + 1] instanceof Name ? charOf(args[i + 1].name) : args[i + 1]);
    } else if (t.op === 'endbfrange' || t.op === 'endcidrange') {
      for (let i = 0; i + 2 < args.length; i += 3) {
        const [a, b, to] = args.slice(i, i + 3);
        if (!(a instanceof Uint8Array && b instanceof Uint8Array)) continue;
        const from = codeOf(a); const last = Math.min(codeOf(b), from + 0xffff);
        for (let c = from; c <= last && map.size < MAX_MAP; c++) {
          if (Array.isArray(to)) { if (to[c - from] instanceof Uint8Array) map.set(c, utf16(to[c - from])); } else if (isNum(to)) map.set(c, to + c - from);
          else if (to instanceof Uint8Array) { const s = utf16(to); map.set(c, s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + c - from)); }
        }
      }
    }
    args = [];
  }
  return { map, lengths };
}

// Largeurs (en millièmes) des lettres d'Helvetica, pour les polices standard sans /Widths.
const HELVETICA = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'.split(' ').map(Number);
const TIMES = '250 333 408 500 500 833 778 180 333 333 500 564 250 333 250 278 500 500 500 500 500 500 500 500 500 500 278 278 564 564 564 444 921 722 667 667 722 611 556 722 722 333 389 722 611 889 722 722 556 722 667 556 611 722 722 944 722 722 611 333 278 333 469 500 333 444 500 444 500 444 333 500 500 278 278 500 278 778 500 500 500 500 333 389 278 500 500 722 500 500 444 480 200 480 541'.split(' ').map(Number);
const plainLetter = (c) => c.normalize('NFD')[0];

export async function loadFont(pdf, dict) {
  const v = (d, k) => pdf.get(d.get(k));
  const type = nameOf(await v(dict, 'Subtype'));
  const composite = type === 'Type0';
  const kids = composite ? await v(dict, 'DescendantFonts') : null;
  const own = composite ? await pdf.get(kids?.[0]) : dict;
  if (!(own instanceof Map)) return null;
  const desc = await v(own, 'FontDescriptor');
  const base = (nameOf(await v(own, 'BaseFont')) || nameOf(await v(dict, 'BaseFont')) || '').replace(/^[A-Z]{6}\+/, '');
  const flags = (desc instanceof Map && await v(desc, 'Flags')) || 0;
  const mono = /courier|mono|consol/i.test(base) || !!(flags & 1);
  const serif = !mono && (/times|serif|roman|georgia|garamond|cambria|book|minion|palatino|cmr|cmb/i.test(base) && !/sans/i.test(base) || !!(flags & 2) && !/arial|helvetica|calibri|verdana/i.test(base));
  const font = {
    type3: type === 'Type3', missing: false,
    css: `${/ital|obliq/i.test(base) || flags & 64 ? 'italic ' : ''}${/bold|black|heavy|semibold|demi/i.test(base) || flags & 0x40000 ? 'bold ' : ''}100px ${mono ? "'Courier New', Cousine, monospace" : serif ? "'Times New Roman', Tinos, serif" : "Arial, Arimo, Helvetica, sans-serif"}`,
    family: mono ? 'monospace' : serif ? 'serif' : 'sans-serif', ascent: 0.9,
  };
  // Fichier de police intégré.
  let file = null;
  if (desc instanceof Map) {
    for (const k of ['FontFile2', 'FontFile3', 'FontFile']) {
      const s = await v(desc, k);
      if (!(s instanceof Stream)) continue;
      try {
        const { data } = await pdf.decode(s);
        const head = latin(data.subarray(0, 4));
        file = head === 'OTTO' || head === 'true' || head === 'ttcf' || head === '\0\x01\0\0' ? new TrueType(data) : data[0] === 1 && k !== 'FontFile' ? new Cff(data) : null;
      } catch {}
      if (!file) font.missing = true; // Type 1 ou police abîmée : le système prend le relais
      break;
    }
  }
  const cff = file instanceof Cff ? file : file?.cff; const tt = file instanceof TrueType ? file : null;
  const unit = cff ? cff.unit : tt ? tt.unit : 1000;
  const outlines = new Map();
  const outline = (g) => { let o = outlines.get(g); if (!o) outlines.set(g, o = { path: file.outline(g), unit }); return o; };
  const uni = await v(dict, 'ToUnicode');
  const toUnicode = uni instanceof Stream ? readCmap((await pdf.decode(uni)).data).map : new Map();
  const text = (code, or) => { const s = toUnicode.get(code); return typeof s === 'string' && s && s !== '\0' ? s : or; };
  const cache = new Map();

  if (composite) {
    const enc = await v(dict, 'Encoding'); let cmap = null; let two = true;
    if (enc instanceof Stream) { cmap = readCmap((await pdf.decode(enc)).data); two = !cmap.lengths.has(1); if (nameOf(await v(enc.dict, 'UseCMap')) && !cmap.map.size) cmap = null; } else if (!/^Identity-/.test(nameOf(enc) || '')) font.missing = true;
    const gids = await v(own, 'CIDToGIDMap'); const map = gids instanceof Stream ? (await pdf.decode(gids)).data : null;
    const dw = await v(own, 'DW') ?? 1000; const widths = new Map(); const w = await v(own, 'W');
    if (Array.isArray(w)) for (let i = 0; i < w.length;) {
      const a = await pdf.get(w[i]); const b = await pdf.get(w[i + 1]);
      if (Array.isArray(b)) { for (let k = 0; k < b.length; k++) widths.set(a + k, await pdf.get(b[k])); i += 2; } else { const c = await pdf.get(w[i + 2]); for (let k = a; k <= b && widths.size < MAX_MAP; k++) widths.set(k, c); i += 3; }
    }
    font.decode = (bytes) => {
      const out = [];
      for (let i = 0; i < bytes.length;) {
        let code = bytes[i++]; let size = 1;
        if ((two || (cmap && !cmap.map.has(code))) && i < bytes.length) { code = code * 256 + bytes[i++]; size = 2; }
        let g = cache.get(code * 4 + size);
        if (!g) {
          const cid = cmap ? cmap.map.get(code) ?? 0 : code;
          const gid = map ? (map[cid * 2] << 8) | map[cid * 2 + 1] : cff?.cid ? cff.byCid.get(cid) ?? 0 : cid;
          g = { code, width: (widths.get(cid) ?? dw) / 1000, text: text(code, ''), space: size === 1 && code === 32, ...(file ? outline(gid) : {}) };
          cache.set(code * 4 + size, g);
        }
        out.push(g);
      }
      return out;
    };
    return font;
  }

  // Police simple : un octet par caractère.
  const enc = await v(dict, 'Encoding'); const symbolic = !!(flags & 4) && !(flags & 32);
  const baseName = nameOf(enc) || (enc instanceof Map ? nameOf(await v(enc, 'BaseEncoding')) : null);
  const names = new Array(256); const chars = new Array(256).fill('');
  const from = baseName === 'WinAnsiEncoding' ? WIN : baseName === 'MacRomanEncoding' ? MAC : null;
  for (let c = 0; c < 256; c++) { if (from) { chars[c] = from[c]; names[c] = CHARS.get(from[c]); } else if (!(symbolic && file) || cff) { names[c] = STANDARD[c]; chars[c] = charOf(STANDARD[c]); } }
  const diff = enc instanceof Map ? await v(enc, 'Differences') : null; const changed = new Set();
  if (Array.isArray(diff)) { let c = 0; for (const raw of diff) { const x = await pdf.get(raw); if (isNum(x)) c = x; else if (x instanceof Name && c < 256) { names[c] = x.name; chars[c] = charOf(x.name); changed.add(c); c++; } } }
  const symbol = !file && /^(symbol|zapfdingbats|wingdings)/i.test(base); if (symbol) font.missing = true;
  const widths = await v(dict, 'Widths'); const first = await v(dict, 'FirstChar') || 0; const missing = (desc instanceof Map && await v(desc, 'MissingWidth')) || 0;
  const list = Array.isArray(widths) ? await Promise.all(widths.slice(0, 256).map((x) => pdf.get(x))) : null;
  const glyphOf = (c) => {
    if (cff) { const byName = cff.byName.get(names[c]); if ((from || changed.has(c)) && byName !== undefined) return byName; return cff.codes.get(c) ?? byName ?? 0; }
    const m = tt.cmaps; const win = m['3,1'] || m['0,3'] || m['0,4'] || m['3,10']; const sym = m['3,0']; const mac = m['1,0'];
    const viaSymbol = () => sym && (sym.get(c) || sym.get(0xf000 + c) || sym.get(0xf100 + c));
    const viaName = () => (chars[c] && win?.get(chars[c].codePointAt(0))) || (chars[c] && mac && mac.get(MAC.indexOf(chars[c]))) || tt.names.get(names[c]);
    return (symbolic && !changed.has(c) ? viaSymbol() || mac?.get(c) || viaName() : viaName() || viaSymbol() || mac?.get(c)) || win?.get(c) || (Object.keys(m).length ? 0 : c);
  };
  if (font.type3) { font.procs = await v(dict, 'CharProcs'); font.matrix = await v(dict, 'FontMatrix') || [0.001, 0, 0, 0.001, 0, 0]; font.resources = await v(dict, 'Resources'); }
  font.decode = (bytes) => {
    const out = [];
    for (const c of bytes) {
      let g = cache.get(c);
      if (!g) {
        const char = chars[c]; const o = file ? outline(glyphOf(c)) : {};
        let width = list && isNum(list[c - first]) ? list[c - first] / 1000 : null;
        if (width === null) width = list ? missing / 1000 : mono ? 0.6 : ((serif ? TIMES : HELVETICA)[plainLetter(char || ' ').charCodeAt(0) - 32] ?? 556) / 1000;
        g = { code: c, width, text: text(c, char || (file && c > 31 ? String.fromCharCode(c) : '')), space: c === 32, name: names[c], ...o };
        if (!file && char) g.char = char;
        cache.set(c, g);
      }
      out.push(g);
    }
    return out;
  };
  return font;
}
