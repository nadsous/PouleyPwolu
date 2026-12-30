// Contours des polices intégrées. TrueType (glyf) et CFF sont lus ici plutôt que confiés à
// FontFace : les sous-ensembles des PDF n'ont souvent ni cmap ni OS/2, et seraient refusés.
// Un contour est une liste plate : 0 x y (aller), 1 x y (ligne), 2 cx cy x y, 3 x1 y1 x2 y2 x y, 4 (fermer).
const MAX_PARTS = 60000;

export class TrueType {
  constructor(bytes) {
    const v = this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 0;
    if (v.getUint32(0) === 0x74746366) at = v.getUint32(12); // collection
    this.t = {};
    const n = v.getUint16(at + 4);
    for (let i = 0; i < n && at + 28 + i * 16 <= bytes.length; i++) {
      const p = at + 12 + i * 16;
      const tag = String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
      const off = v.getUint32(p + 8);
      if (off < bytes.length) this.t[tag] = [off, Math.min(v.getUint32(p + 12), bytes.length - off)];
    }
    const t = this.t;
    this.unit = (t.head && v.getUint16(t.head[0] + 18)) || 1000;
    this.count = t.maxp ? v.getUint16(t.maxp[0] + 4) : 0;
    if (t['CFF ']) this.cff = new Cff(bytes.subarray(t['CFF '][0], t['CFF '][0] + t['CFF '][1]));
    else if (!t.glyf || !t.loca || !t.head) throw new Error('police');
    this.long = t.head && v.getInt16(t.head[0] + 50) === 1;
    this.cmaps = this.readCmaps();
  }
  readCmaps() {
    const out = {}; const c = this.t.cmap; const v = this.v;
    if (!c) return out;
    const n = v.getUint16(c[0] + 2);
    for (let i = 0; i < n && i < 50; i++) {
      const p = c[0] + 4 + i * 8;
      const key = v.getUint16(p) + ',' + v.getUint16(p + 2);
      try { out[key] = this.readCmap(c[0] + v.getUint32(p + 4)); } catch {}
    }
    return out;
  }
  readCmap(p) {
    const v = this.v; const map = new Map(); const format = v.getUint16(p);
    if (format === 0) for (let i = 0; i < 256; i++) map.set(i, v.getUint8(p + 6 + i));
    else if (format === 4) {
      const seg = v.getUint16(p + 6);
      for (let i = 0; i < seg; i += 2) {
        const end = v.getUint16(p + 14 + i); const start = v.getUint16(p + 16 + seg + i); const delta = v.getUint16(p + 16 + 2 * seg + i); const rp = p + 16 + 3 * seg + i; const range = v.getUint16(rp);
        for (let c = start; c <= end && c < 0xffff; c++) { let g = c; if (range) { const q = rp + range + (c - start) * 2; if (q + 2 > v.byteLength) break; g = v.getUint16(q); if (!g) continue; } map.set(c, (g + delta) & 0xffff); }
      }
    } else if (format === 6) { const first = v.getUint16(p + 6); const n = v.getUint16(p + 8); for (let i = 0; i < n; i++) map.set(first + i, v.getUint16(p + 10 + i * 2)); } else if (format === 12) {
      const n = Math.min(v.getUint32(p + 12), 70000);
      for (let i = 0; i < n; i++) { const q = p + 16 + i * 12; const s = v.getUint32(q); const e = v.getUint32(q + 4); const g = v.getUint32(q + 8); for (let c = s; c <= e && c - s < 70000 && map.size < 2e5; c++) map.set(c, g + c - s); }
    }
    return map;
  }
  // Noms de glyphes (table post, format 2).
  get names() {
    if (this.post) return this.post;
    this.post = new Map(); const t = this.t.post; const v = this.v;
    try {
      if (t && v.getUint32(t[0]) === 0x20000) {
        const n = v.getUint16(t[0] + 32); const list = []; let p = t[0] + 34 + n * 2;
        while (p < t[0] + t[1]) { const len = v.getUint8(p); let s = ''; for (let i = 1; i <= len; i++) s += String.fromCharCode(v.getUint8(p + i)); list.push(s); p += len + 1; }
        for (let g = 0; g < n; g++) { const k = v.getUint16(t[0] + 34 + g * 2); if (k >= 258 && list[k - 258]) this.post.set(list[k - 258], g); }
      }
    } catch {}
    return this.post;
  }
  width(g) {
    const { hhea, hmtx } = this.t; if (!hhea || !hmtx) return null;
    const n = this.v.getUint16(hhea[0] + 34); const p = hmtx[0] + Math.min(g, n - 1) * 4;
    return n && p + 2 <= this.v.byteLength ? this.v.getUint16(p) / this.unit : null;
  }
  outline(g) {
    if (this.cff) return this.cff.outline(g);
    const out = [];
    try { this.glyf(g, [1, 0, 0, 1, 0, 0], out, 0); } catch {} // glyphe abîmé : on garde le début
    return out;
  }
  glyf(g, m, out, depth) {
    if (depth > 6 || g >= this.count || out.length > MAX_PARTS) return;
    const v = this.v; const { loca, glyf } = this.t;
    const a = this.long ? v.getUint32(loca[0] + g * 4) : v.getUint16(loca[0] + g * 2) * 2;
    const b = this.long ? v.getUint32(loca[0] + g * 4 + 4) : v.getUint16(loca[0] + g * 2 + 2) * 2;
    if (b <= a) return;
    let p = glyf[0] + a; const contours = v.getInt16(p); p += 10;
    if (contours < 0) {
      for (let flags = 0x20, i = 0; flags & 0x20 && i < 100; i++) {
        flags = v.getUint16(p); const child = v.getUint16(p + 2); p += 4;
        let [x, y] = [0, 0];
        if (flags & 1) { x = v.getInt16(p); y = v.getInt16(p + 2); p += 4; } else { x = v.getInt8(p); y = v.getInt8(p + 1); p += 2; }
        if (!(flags & 2)) x = y = 0;
        let [s, k, r, t] = [1, 0, 0, 1]; const f = () => { const n = v.getInt16(p) / 16384; p += 2; return n; };
        if (flags & 8) s = t = f(); else if (flags & 0x40) { s = f(); t = f(); } else if (flags & 0x80) { s = f(); k = f(); r = f(); t = f(); }
        this.glyf(child, [s * m[0] + k * m[2], s * m[1] + k * m[3], r * m[0] + t * m[2], r * m[1] + t * m[3], x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]], out, depth + 1);
      }
      return;
    }
    const ends = []; for (let i = 0; i < contours; i++, p += 2) ends.push(v.getUint16(p));
    p += 2 + v.getUint16(p);
    const n = contours ? ends[contours - 1] + 1 : 0; const flags = [];
    while (flags.length < n) { const f = v.getUint8(p++); flags.push(f); if (f & 8) for (let r = v.getUint8(p++); r > 0 && flags.length < n; r--) flags.push(f); }
    const read = (short, same) => { let c = 0; return flags.map((f) => { if (f & short) { const d = v.getUint8(p++); c += f & same ? d : -d; } else if (!(f & same)) { c += v.getInt16(p); p += 2; } return c; }); };
    const xs = read(2, 16); const ys = read(4, 32);
    const pt = (i) => [xs[i] * m[0] + ys[i] * m[2] + m[4], xs[i] * m[1] + ys[i] * m[3] + m[5], flags[i] & 1];
    const mid = (q, r) => [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2, 1];
    let first = 0;
    for (const end of ends) {
      const pts = []; for (let i = first; i <= end; i++) pts.push(pt(i));
      first = end + 1;
      if (pts.length < 2) continue;
      const start = pts[0][2] ? pts.shift() : pts[pts.length - 1][2] ? pts.pop() : mid(pts[0], pts[pts.length - 1]);
      out.push(0, start[0], start[1]);
      for (let i = 0; i < pts.length; i++) {
        const q = pts[i];
        if (q[2]) { out.push(1, q[0], q[1]); continue; }
        const next = pts[i + 1] || start; const to = next[2] ? next : mid(q, next);
        out.push(2, q[0], q[1], to[0], to[1]);
        if (next[2]) i++;
      }
      out.push(4);
    }
  }
}

const LETTERS = (s) => s.split(' ');
const ACCENTED = 'Aacute Acircumflex Adieresis Agrave Aring Atilde Ccedilla Eacute Ecircumflex Edieresis Egrave Iacute Icircumflex Idieresis Igrave Ntilde Oacute Ocircumflex Odieresis Ograve Otilde Scaron Uacute Ucircumflex Udieresis Ugrave Yacute Ydieresis Zcaron';
// Chaînes standard de CFF, 0 à 228 (la suite est réservée aux polices « expert »).
export const STRINGS = LETTERS('.notdef space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde exclamdown cent sterling fraction yen florin section currency quotesingle quotedblleft guillemotleft guilsinglleft guilsinglright fi fl endash dagger daggerdbl periodcentered paragraph bullet quotesinglbase quotedblbase quotedblright guillemotright ellipsis perthousand questiondown grave acute circumflex tilde macron breve dotaccent dieresis ring cedilla hungarumlaut ogonek caron emdash AE ordfeminine Lslash Oslash OE ordmasculine ae dotlessi lslash oslash oe germandbls onesuperior logicalnot mu trademark Eth onehalf plusminus Thorn onequarter divide brokenbar degree thorn threequarters twosuperior registered minus eth multiply threesuperior copyright '
  + ACCENTED + ' ' + ACCENTED.toLowerCase());
// Encodage standard d'Adobe : code → nom.
export const STANDARD = (() => {
  const out = []; const put = (code, sid, n) => { for (let i = 0; i < n; i++) out[code + i] = STRINGS[sid + i]; };
  for (const r of [[32, 1, 95], [161, 96, 15], [177, 111, 4], [182, 115, 8], [191, 123, 1], [193, 124, 8], [202, 132, 2], [205, 134, 4], [225, 138, 1], [227, 139, 1], [232, 140, 4], [241, 144, 1], [245, 145, 1], [248, 146, 4]]) put(...r);
  return out;
})();

export class Cff {
  constructor(b) {
    this.b = b;
    let p = b[2];
    [, p] = this.index(p);
    const [tops, p2] = this.index(p);
    const [strings, p3] = this.index(p2);
    [this.gsubrs] = this.index(p3);
    const top = this.dict(tops[0][0], tops[0][1]);
    const name = (sid) => STRINGS[sid] ?? (strings[sid - 391] ? String.fromCharCode(...b.subarray(...strings[sid - 391])) : null);
    [this.chars] = this.index(top[17][0]);
    this.cid = !!top[1230];
    this.matrix = top[1207]?.length === 6 ? top[1207] : null;
    const n = this.chars.length;
    // Glyphe → nom (ou CID).
    this.sids = [0]; let q = top[15]?.[0] || 0;
    if (q > 2) {
      const format = b[q++]; const u16 = () => { const x = (b[q] << 8) | b[q + 1]; q += 2; return x; };
      while (this.sids.length < n && q < b.length) { let s = u16(); if (format === 0) this.sids.push(s); else for (let k = format === 1 ? b[q++] : u16(); k >= 0 && this.sids.length < n; k--) this.sids.push(s++); }
    } else for (let i = 1; i < n; i++) this.sids.push(i);
    this.byName = new Map(); this.byCid = new Map();
    this.sids.forEach((s, g) => { if (this.cid) this.byCid.set(s, g); else { const k = name(s); if (k && !this.byName.has(k)) this.byName.set(k, g); } });
    // Encodage propre à la police.
    this.codes = new Map(); q = top[16]?.[0] || 0;
    if (q > 1) {
      const format = b[q++]; let k = b[q++]; let g = 1;
      if ((format & 127) === 0) while (k-- > 0) this.codes.set(b[q++], g++);
      else while (k-- > 0) { let c = b[q++]; for (let left = b[q++]; left >= 0; left--) this.codes.set(c++, g++); }
      if (format & 128) for (k = b[q++]; k > 0; k--, q += 3) { const at = this.byName.get(name((b[q + 1] << 8) | b[q + 2])); if (at) this.codes.set(b[q], at); }
    } else if (!this.cid) STANDARD.forEach((k, c) => { if (this.byName.has(k)) this.codes.set(c, this.byName.get(k)); });
    const subrs = (d) => { const [size, at] = d[18] || []; if (!size) return []; const priv = this.dict(at, at + size); return priv[19] ? this.index(at + priv[19][0])[0] : []; };
    if (this.cid) {
      this.fonts = this.index(top[1236][0])[0].map(([s, e]) => { const d = this.dict(s, e); return { subrs: subrs(d), matrix: d[1207] }; });
      this.select = new Uint8Array(n); q = top[1237][0];
      if (b[q] === 0) this.select.set(b.subarray(q + 1, q + 1 + n));
      else { const k = (b[q + 1] << 8) | b[q + 2]; q += 3; for (let i = 0; i < k; i++, q += 3) this.select.fill(b[q + 2], (b[q] << 8) | b[q + 1], (b[q + 3] << 8) | b[q + 4]); }
      this.matrix ||= this.fonts[0]?.matrix;
    } else this.fonts = [{ subrs: subrs(top) }];
    this.unit = this.matrix?.[0] ? 1 / this.matrix[0] : 1000;
  }
  index(p) {
    const b = this.b; const n = (b[p] << 8) | b[p + 1]; if (!n) return [[], p + 2];
    const size = b[p + 2]; const off = (i) => { let v = 0; for (let k = 0; k < size; k++) v = v * 256 + b[p + 3 + i * size + k]; return v; };
    const base = p + 2 + (n + 1) * size; const out = [];
    if (!(size >= 1 && size <= 4) || base > b.length) throw new Error('police');
    for (let i = 0; i < n; i++) out.push([base + off(i), base + off(i + 1)]);
    return [out, base + off(n)];
  }
  dict(p, end) {
    const b = this.b; const out = {}; let args = [];
    while (p < end) {
      const c = b[p++];
      if (c <= 21) { out[c === 12 ? 1200 + b[p++] : c] = args; args = []; } else if (c === 28) { args.push(((b[p] << 24) >> 16) | b[p + 1]); p += 2; } else if (c === 29) { args.push((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]); p += 4; } else if (c === 30) {
        let s = ''; for (let done = false; !done && p < end;) { const x = b[p++]; for (const k of [x >> 4, x & 15]) { if (k === 15) { done = true; break; } s += '0123456789.EE -'[k]; if (k === 12) s += '-'; } }
        args.push(parseFloat(s.replace(' ', '')) || 0);
      } else if (c >= 251) args.push(-(c - 251) * 256 - b[p++] - 108); else if (c >= 247) args.push((c - 247) * 256 + b[p++] + 108); else if (c >= 32) args.push(c - 139);
    }
    return out;
  }
  outline(g) {
    const out = [];
    if (!this.chars[g]) return out;
    const { subrs } = this.fonts[this.cid ? this.select[g] : 0] || { subrs: [] };
    const st = { s: [], x: 0, y: 0, hints: 0, open: false, first: true, steps: 0 };
    try { this.run(this.chars[g], subrs, st, out, 0); } catch {}
    if (st.open) out.push(4);
    return out;
  }
  run([p, end], subrs, st, out, depth) {
    const b = this.b; const s = st.s;
    if (depth > 10) return true;
    const move = (x, y) => { if (st.open) out.push(4); st.open = true; st.x += x; st.y += y; out.push(0, st.x, st.y); };
    const line = (x, y) => { st.x += x; st.y += y; out.push(1, st.x, st.y); };
    const curve = (a, c, d, e, f, h) => { const x1 = st.x + a; const y1 = st.y + c; const x2 = x1 + d; const y2 = y1 + e; st.x = x2 + f; st.y = y2 + h; out.push(3, x1, y1, x2, y2, st.x, st.y); };
    // Le premier opérateur peut être précédé de la largeur : on la retire.
    const width = (n) => { if (st.first && s.length > n) s.shift(); st.first = false; };
    const stems = () => { if (st.first && s.length % 2) s.shift(); st.first = false; st.hints += s.length >> 1; s.length = 0; };
    while (p < end) {
      if (++st.steps > MAX_PARTS || out.length > MAX_PARTS || s.length > 200) return true;
      const c = b[p++];
      if (c >= 32 || c === 28) {
        if (c === 28) { s.push(((b[p] << 24) >> 16) | b[p + 1]); p += 2; } else if (c === 255) { s.push(((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) / 65536); p += 4; } else if (c >= 251) s.push(-(c - 251) * 256 - b[p++] - 108); else if (c >= 247) s.push((c - 247) * 256 + b[p++] + 108); else s.push(c - 139);
        continue;
      }
      let i = 0;
      switch (c) {
        case 1: case 3: case 18: case 23: stems(); break;
        case 19: case 20: stems(); p += (st.hints + 7) >> 3; break;
        case 21: width(2); move(s[0], s[1]); break;
        case 22: width(1); move(s[0], 0); break;
        case 4: width(1); move(0, s[0]); break;
        case 5: for (; i + 1 < s.length; i += 2) line(s[i], s[i + 1]); break;
        case 6: case 7: for (let h = c === 6; i < s.length; i++, h = !h) line(h ? s[i] : 0, h ? 0 : s[i]); break;
        case 8: for (; i + 5 < s.length; i += 6) curve(s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]); break;
        case 24: for (; i + 7 < s.length; i += 6) curve(s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]); line(s[i], s[i + 1]); break;
        case 25: for (; i + 7 < s.length; i += 2) line(s[i], s[i + 1]); curve(s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]); break;
        case 26: { let x = s.length % 4 ? s[i++] : 0; for (; i + 3 < s.length; i += 4) { curve(x, s[i], s[i + 1], s[i + 2], 0, s[i + 3]); x = 0; } break; }
        case 27: { let y = s.length % 4 ? s[i++] : 0; for (; i + 3 < s.length; i += 4) { curve(s[i], y, s[i + 1], s[i + 2], s[i + 3], 0); y = 0; } break; }
        case 30: case 31: for (let h = c === 31; i + 3 < s.length; i += 4, h = !h) { const last = s.length - i === 5 ? s[i + 4] : 0; if (h) curve(s[i], 0, s[i + 1], s[i + 2], last, s[i + 3]); else curve(0, s[i], s[i + 1], s[i + 2], s[i + 3], last); } break;
        case 10: case 29: { const list = c === 10 ? subrs : this.gsubrs; const at = list[s.pop() + (list.length < 1240 ? 107 : list.length < 33900 ? 1131 : 32768)]; if (at && this.run(at, subrs, st, out, depth + 1)) return true; continue; }
        case 11: return false;
        case 14: return true;
        case 12: {
          const e = b[p++];
          if (e === 35) { curve(...s.slice(0, 6)); curve(...s.slice(6, 12)); } else if (e === 34) { curve(s[0], 0, s[1], s[2], s[3], 0); curve(s[4], 0, s[5], -s[2], s[6], 0); } else if (e === 36) { curve(s[0], s[1], s[2], s[3], s[4], 0); curve(s[5], 0, s[6], s[7], s[8], -(s[1] + s[3] + s[7])); } else if (e === 37) { const dx = s[0] + s[2] + s[4] + s[6] + s[8]; const dy = s[1] + s[3] + s[5] + s[7] + s[9]; const h = Math.abs(dx) > Math.abs(dy); curve(...s.slice(0, 6)); curve(s[6], s[7], s[8], s[9], h ? s[10] : -dx, h ? -dy : s[10]); }
          break;
        }
        default:
      }
      s.length = 0;
    }
    return false;
  }
}
