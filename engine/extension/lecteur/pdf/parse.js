// Structure d'un PDF : objets, table xref (classique, en flux, mises à jour), flux d'objets,
// réparation si la table est abîmée, pages, sommaire et destinations.
// Types : nombre, booléen, null, Name, Uint8Array (chaîne), Array, Map (dictionnaire), Ref, Stream.
import { flate, lzw, ascii85, asciiHex, runLength, predict, MAX_STREAM } from './filters.js';
import { openCrypt } from './crypt.js';

export class Name { constructor(name) { this.name = name; } }
export class Ref { constructor(num, gen) { this.num = num; this.gen = gen; } }
export class Op { constructor(op) { this.op = op; } }
export class Stream { constructor(dict, raw, num = 0, gen = 0) { this.dict = dict; this.raw = raw; this.num = num; this.gen = gen; } }
export class PasswordNeeded extends Error { constructor(wrong) { super(wrong ? 'Mot de passe incorrect.' : 'Ce PDF est protégé par un mot de passe.'); this.password = true; this.wrong = wrong; } }

const MAX_DEPTH = 100;
const MAX_PAGES = 20000;
const PAGE_BUDGET = 400e6; // octets décompressés pour une page
export const END = Symbol('fin');
const SPACE = new Uint8Array(256); for (const c of [0, 9, 10, 12, 13, 32]) SPACE[c] = 1;
const DELIM = new Uint8Array(256); for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1;
const hexOf = (c) => (c >= 48 && c <= 57 ? c - 48 : (c | 32) >= 97 && (c | 32) <= 102 ? (c | 32) - 87 : -1);
export const latin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
export const nameOf = (x) => (x instanceof Name ? x.name : null);
export const isNum = (x) => typeof x === 'number';

export class Lexer {
  constructor(buf, pos = 0, refs = true) { this.buf = buf; this.pos = pos; this.refs = refs; }
  skip() {
    const b = this.buf;
    for (;;) {
      while (this.pos < b.length && SPACE[b[this.pos]]) this.pos++;
      if (b[this.pos] !== 37) return;
      while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
    }
  }
  word() { const from = this.pos; const b = this.buf; while (this.pos < b.length && !SPACE[b[this.pos]] && !DELIM[b[this.pos]]) this.pos++; return latin(b.subarray(from, this.pos)); }
  // Un entier positif, sinon null sans avancer.
  int() { this.skip(); const from = this.pos; let n = 0; const b = this.buf; while (b[this.pos] >= 48 && b[this.pos] <= 57) n = n * 10 + b[this.pos++] - 48; if (this.pos === from) return null; return n; }
  is(text) { for (let i = 0; i < text.length; i++) if (this.buf[this.pos + i] !== text.charCodeAt(i)) return false; return true; }

  next(depth = 0) {
    if (depth > MAX_DEPTH) throw new Error('Ce PDF est trop imbriqué.');
    this.skip();
    const b = this.buf; const c = b[this.pos];
    if (c === undefined) return END;
    if ((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46) return this.number();
    if (c === 47) { this.pos++; return this.name(); }
    if (c === 40) return this.string();
    if (c === 60) {
      if (b[this.pos + 1] === 60) { this.pos += 2; return this.dict(depth); }
      this.pos++;
      const from = this.pos; while (this.pos < b.length && b[this.pos] !== 62) this.pos++;
      return asciiHex(b.subarray(from, this.pos++)).slice();
    }
    if (c === 91) {
      this.pos++;
      const out = [];
      for (;;) { this.skip(); if (this.pos >= b.length) return out; if (b[this.pos] === 93) { this.pos++; return out; } const v = this.next(depth + 1); if (v === END) return out; if (!(v instanceof Op)) out.push(v); else if (v.op === 'endobj') return out; }
    }
    if (DELIM[c]) { this.pos++; if (c === 62 && b[this.pos] === 62) this.pos++; return new Op(String.fromCharCode(c)); }
    const w = this.word();
    return w === 'true' ? true : w === 'false' ? false : w === 'null' ? null : new Op(w);
  }
  number() {
    const w = this.word();
    let n = Number(w);
    if (Number.isNaN(n)) n = parseFloat(w.replace(/^([+-])[+-]+/, '$1')) || 0;
    if (!this.refs || !Number.isInteger(n) || n < 0) return n;
    const back = this.pos;
    const gen = this.int();
    if (gen !== null) { this.skip(); const after = this.buf[this.pos + 1]; if (this.buf[this.pos] === 82 && (after === undefined || SPACE[after] || DELIM[after])) { this.pos++; return new Ref(n, gen); } }
    this.pos = back;
    return n;
  }
  name() { const w = this.word(); return new Name(w.includes('#') ? w.replace(/#([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : w); }
  string() {
    const b = this.buf; const out = []; let level = 1; this.pos++;
    while (this.pos < b.length) {
      let c = b[this.pos++];
      if (c === 40) level++;
      else if (c === 41) { if (--level === 0) break; } else if (c === 13) { if (b[this.pos] === 10) this.pos++; c = 10; } else if (c === 92) {
        c = b[this.pos++];
        const k = 'nrtbf'.indexOf(String.fromCharCode(c));
        if (k >= 0) c = [10, 13, 9, 8, 12][k];
        else if (c >= 48 && c <= 55) { let v = c - 48; for (let i = 0; i < 2 && b[this.pos] >= 48 && b[this.pos] <= 55; i++) v = v * 8 + b[this.pos++] - 48; c = v & 255; } else if (c === 13) { if (b[this.pos] === 10) this.pos++; continue; } else if (c === 10) continue;
      }
      out.push(c);
    }
    return Uint8Array.from(out);
  }
  dict(depth) {
    const map = new Map();
    for (;;) {
      this.skip();
      if (this.pos >= this.buf.length) return map;
      if (this.buf[this.pos] === 62) { this.pos += this.buf[this.pos + 1] === 62 ? 2 : 1; return map; }
      const key = this.next(depth + 1);
      if (key === END) return map;
      if (key instanceof Op && (key.op === 'endobj' || key.op === 'stream')) { this.pos -= key.op.length; return map; }
      if (!(key instanceof Name)) continue;
      const v = this.next(depth + 1);
      if (v === END) return map;
      if (!(v instanceof Op)) map.set(key.name, v);
    }
  }
}

function indexOf(buf, text, from, to = buf.length) {
  const first = text.charCodeAt(0);
  for (let i = buf.indexOf(first, from); i >= 0 && i < to; i = buf.indexOf(first, i + 1)) { let k = 1; while (k < text.length && buf[i + k] === text.charCodeAt(k)) k++; if (k === text.length) return i; }
  return -1;
}

export class Pdf {
  static async open(bytes, password = '') {
    const pdf = new Pdf();
    const start = indexOf(bytes, '%PDF-', 0, 1024);
    pdf.buf = start > 0 ? bytes.subarray(start) : bytes;
    pdf.budget = PAGE_BUDGET;
    await pdf.load();
    await pdf.unlock(password);
    try { await pdf.readPages(); } catch (e) { if (e.password) throw e; pdf.pages = []; }
    if (!pdf.pages.length && !pdf.repaired) { await pdf.repair(); await pdf.unlock(password); await pdf.readPages(); }
    if (!pdf.pages.length) throw new Error('Ce PDF est abîmé : aucune page lisible.');
    return pdf;
  }

  reset() { this.xref = new Map(); this.cache = new Map(); this.stms = new Map(); this.trailer = new Map(); this.crypt = null; }

  async load() {
    this.reset();
    try {
      const tail = latin(this.buf.subarray(Math.max(0, this.buf.length - 2048)));
      const m = [...tail.matchAll(/startxref\s+(\d+)/g)].pop();
      if (!m) throw new Error('startxref');
      const todo = [Number(m[1])]; const seen = new Set();
      while (todo.length) {
        const at = todo.shift();
        if (seen.has(at) || at < 0 || at >= this.buf.length) { if (seen.size) continue; throw new Error('xref'); }
        seen.add(at);
        const dict = await this.readXref(at);
        for (const [k, v] of dict) if (!this.trailer.has(k)) this.trailer.set(k, v);
        for (const k of ['XRefStm', 'Prev']) if (isNum(dict.get(k))) todo.push(dict.get(k));
      }
      if (!((await this.get(this.trailer.get('Root'))) instanceof Map) && !this.trailer.get('Encrypt')) throw new Error('Root');
    } catch { await this.repair(); }
  }

  async readXref(at) {
    const lx = new Lexer(this.buf, at);
    lx.skip();
    if (lx.is('xref')) {
      lx.pos += 4;
      for (;;) {
        lx.skip();
        if (lx.is('trailer')) { lx.pos += 7; const d = lx.next(); if (!(d instanceof Map)) throw new Error('trailer'); return d; }
        let first = lx.int(); const count = lx.int();
        if (first === null || count === null) throw new Error('xref');
        for (let i = 0; i < count; i++) {
          const offset = lx.int(); const gen = lx.int();
          if (offset === null || gen === null) throw new Error('xref');
          lx.skip(); const kind = lx.word();
          if (i === 0 && first === 1 && kind === 'f' && gen === 65535) first = 0; // table décalée d'un cran, défaut courant
          if (kind === 'n' && offset && !this.xref.has(first + i)) this.xref.set(first + i, { offset, gen });
          else if (kind === 'f' && !this.xref.has(first + i)) this.xref.set(first + i, null);
        }
      }
    }
    const s = this.parseAt(at);
    if (!(s instanceof Stream)) throw new Error('xref');
    await this.addXrefStream(s);
    return s.dict;
  }
  async addXrefStream(s) {
    const w = s.dict.get('W'); const size = s.dict.get('Size');
    if (!Array.isArray(w) || w.length < 3 || w.some((n) => !(n >= 0 && n <= 8))) throw new Error('xref');
    const { data } = await this.decode(s, true);
    const index = s.dict.get('Index') || [0, size];
    let p = 0; const step = w[0] + w[1] + w[2];
    if (!step) throw new Error('xref');
    const field = (n, or) => { if (!n) return or; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + data[p++]; return v; };
    for (let k = 0; k + 1 < index.length; k += 2) {
      for (let i = 0; i < index[k + 1] && p + step <= data.length; i++) {
        const type = field(w[0], 1); const a = field(w[1], 0); const b = field(w[2], 0); const num = index[k] + i;
        if (this.xref.has(num)) continue;
        this.xref.set(num, type === 1 ? { offset: a, gen: b } : type === 2 ? { stm: a, index: b } : null);
      }
    }
  }

  // Table absente ou fausse : on la refait en cherchant les « n g obj » dans tout le fichier.
  async repair() {
    this.reset();
    this.repaired = true;
    const STEP = 4e6; const streams = [];
    for (let base = 0; base < this.buf.length; base += STEP) {
      const text = latin(this.buf.subarray(base, base + STEP + 64));
      for (const m of text.matchAll(/(?:^|[^\d])(\d{1,8})\s{1,4}(\d{1,5})\s{1,4}obj\b|\btrailer\b/g)) {
        if (m.index >= STEP) break;
        if (m[1] === undefined) { const d = this.safe(() => new Lexer(this.buf, base + m.index + 7).next()); if (d instanceof Map) for (const [k, v] of d) this.trailer.set(k, v); continue; }
        this.xref.set(Number(m[1]), { offset: base + m.index + m[0].search(/\d/), gen: Number(m[2]) });
      }
    }
    for (const [num, e] of this.xref) {
      const head = latin(this.buf.subarray(e.offset, e.offset + 400));
      if (/\/(ObjStm|XRef|Catalog)\b/.test(head)) streams.push([num, e]);
    }
    for (const [num, e] of streams) {
      const s = this.safe(() => this.parseAt(e.offset));
      const d = s instanceof Stream ? s.dict : s;
      const type = d instanceof Map && nameOf(d.get('Type'));
      if (type === 'Catalog' && !this.trailer.has('Root')) this.trailer.set('Root', new Ref(num, e.gen));
      if (type === 'XRef') for (const k of ['Root', 'Encrypt', 'ID', 'Info']) if (d.has(k)) this.trailer.set(k, d.get(k));
      if (type === 'ObjStm') this.packed = [...(this.packed || []), num];
    }
  }
  safe(run) { try { return run(); } catch { return null; } }

  async unlock(password) {
    const ref = this.trailer.get('Encrypt');
    const e = await this.get(ref);
    if (e instanceof Map) {
      const v = async (k) => this.get(e.get(k));
      const filters = {};
      const cf = await v('CF');
      for (const [kind, key] of [['stream', 'StmF'], ['string', 'StrF']]) { const f = cf instanceof Map ? await this.get(cf.get(nameOf(await v(key)))) : null; filters[kind] = f instanceof Map ? nameOf(await this.get(f.get('CFM'))) : 'None'; }
      if (nameOf(await v('Filter')) !== 'Standard') throw new Error('Ce PDF utilise un chiffrement inconnu.');
      const id = await this.get(this.trailer.get('ID'));
      const opt = { V: await v('V'), R: await v('R'), O: await v('O'), U: await v('U'), P: await v('P'), OE: await v('OE'), UE: await v('UE'), length: await v('Length'), metadata: await v('EncryptMetadata'), filters };
      if (!(opt.O instanceof Uint8Array && opt.U instanceof Uint8Array)) throw new Error('Ce PDF utilise un chiffrement inconnu.');
      const crypt = await openCrypt(opt, (Array.isArray(id) && await this.get(id[0])) || new Uint8Array(), password);
      if (!crypt) throw new PasswordNeeded(!!password);
      this.cache.clear(); this.stms.clear();
      this.crypt = crypt;
      this.cryptRef = ref instanceof Ref ? ref.num : -1;
    }
    // Réparation : les objets rangés dans des flux ne se lisent qu'une fois le PDF déverrouillé.
    for (const num of this.packed || []) { const list = await this.objStm(num).catch(() => null); if (list) for (const [n, i] of list.index) if (!this.xref.has(n)) this.xref.set(n, { stm: num, index: i }); }
    if (this.packed && !this.trailer.has('Root')) for (const [n] of this.xref) { const o = await this.get(new Ref(n, 0)); if (o instanceof Map && nameOf(o.get('Type')) === 'Catalog') this.trailer.set('Root', new Ref(n, 0)); }
    this.packed = null;
  }

  // Objet « n g obj » à cette position, sans rien attendre : pas d'interblocage possible.
  parseAt(at, num) {
    const lx = new Lexer(this.buf, at);
    const n = lx.int(); const gen = lx.int(); lx.skip();
    if (n === null || gen === null || !lx.is('obj') || (num !== undefined && n !== num)) throw new Error('objet');
    lx.pos += 3;
    const v = lx.next();
    if (!(v instanceof Map)) return v instanceof Op || v === END ? null : v;
    lx.skip();
    if (!lx.is('stream')) return v;
    let from = lx.pos + 6;
    if (this.buf[from] === 13) from++;
    if (this.buf[from] === 10) from++;
    let len = v.get('Length');
    if (len instanceof Ref) { const e = this.xref.get(len.num); len = e?.offset !== undefined ? this.safe(() => { const l = new Lexer(this.buf, e.offset); l.int(); l.int(); l.skip(); l.pos += 3; return l.int(); }) : null; }
    let end = from + len;
    if (isNum(len) && end <= this.buf.length) { lx.pos = end; lx.skip(); if (!lx.is('endstream')) len = null; } else len = null;
    if (len === null) { end = indexOf(this.buf, 'endstream', from); if (end < 0) end = this.buf.length; else if (this.buf[end - 1] === 10) { end--; if (this.buf[end - 1] === 13) end--; } }
    return new Stream(v, this.buf.subarray(from, end), n, gen);
  }

  async get(x) {
    for (let i = 0; x instanceof Ref; i++) { if (i > 20) return null; x = await this.load1(x); }
    return x === undefined ? null : x;
  }
  load1(ref) {
    let p = this.cache.get(ref.num);
    if (!p) { p = this.fetch(ref.num).catch((e) => { if (e.password) throw e; return null; }); this.cache.set(ref.num, p); }
    return p;
  }
  async fetch(num) {
    const e = this.xref.get(num);
    if (!e) return null;
    if (e.stm !== undefined) { const list = await this.objStm(e.stm); return list ? list.read(num) : null; }
    const v = this.parseAt(e.offset, num);
    return this.crypt && num !== this.cryptRef ? this.decryptStrings(v, num, e.gen, 0) : v;
  }
  async decryptStrings(v, num, gen, depth) {
    if (depth > MAX_DEPTH) return null;
    if (v instanceof Uint8Array) return this.crypt.decrypt(v, num, gen, 'string');
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (typeof v[i] === 'object') v[i] = await this.decryptStrings(v[i], num, gen, depth + 1); } else if (v instanceof Map || v instanceof Stream) { const d = v instanceof Map ? v : v.dict; for (const [k, x] of d) if (x && typeof x === 'object') d.set(k, await this.decryptStrings(x, num, gen, depth + 1)); }
    return v;
  }
  objStm(num) {
    let p = this.stms.get(num);
    if (!p) this.stms.set(num, p = (async () => {
      const e = this.xref.get(num);
      if (e?.offset === undefined) return null; // un flux d'objets ne peut pas être dans un autre
      const s = this.parseAt(e.offset, num);
      if (!(s instanceof Stream)) return null;
      const { data } = await this.decode(s);
      const lx = new Lexer(data); const index = new Map(); const at = new Map(); const first = s.dict.get('First');
      const n = Math.min(s.dict.get('N') || 0, 1e6);
      for (let i = 0; i < n; i++) { const k = lx.int(); const o = lx.int(); if (k === null || o === null) break; index.set(k, i); at.set(k, first + o); }
      return { index, read: (k) => { if (!at.has(k)) return null; const v = new Lexer(data, at.get(k)).next(); return v instanceof Op || v === END ? null : v; } };
    })());
    return p;
  }

  // Octets décodés d'un flux. `image` : format laissé tel quel (DCTDecode, JPXDecode…).
  async decode(s, plain = false) {
    let data = s.raw;
    if (this.crypt && s.num && !plain && nameOf(s.dict.get('Type')) !== 'XRef') data = await this.crypt.decrypt(data, s.num, s.gen, 'stream');
    const list = async (x) => { x = await this.get(x); return Array.isArray(x) ? Promise.all(x.map((y) => this.get(y))) : x ? [x] : []; };
    const filters = await list(s.dict.get('Filter') ?? s.dict.get('F'));
    const parms = await list(s.dict.get('DecodeParms') ?? s.dict.get('DP'));
    if (filters.length > 8) throw new Error('Ce PDF contient un flux démesuré.');
    for (let i = 0; i < filters.length; i++) {
      const p = parms[i] instanceof Map ? parms[i] : new Map();
      const num = async (k, or) => { const v = await this.get(p.get(k)); return isNum(v) ? v : or; };
      const max = Math.min(MAX_STREAM, this.budget);
      switch (nameOf(filters[i])) {
        case 'FlateDecode': case 'Fl': data = await flate(data, max); break;
        case 'LZWDecode': case 'LZW': data = lzw(data, await num('EarlyChange', 1), max); break;
        case 'ASCII85Decode': case 'A85': data = ascii85(data); break;
        case 'ASCIIHexDecode': case 'AHx': data = asciiHex(data); break;
        case 'RunLengthDecode': case 'RL': data = runLength(data, max); break;
        case 'Crypt': break;
        default: return { data, image: nameOf(filters[i]), parms: p };
      }
      this.budget -= data.length;
      if (this.budget <= 0) throw new Error('Ce PDF contient un flux démesuré.');
      data = predict(data, { predictor: await num('Predictor', 1), colors: await num('Colors', 1), bits: await num('BitsPerComponent', 8), columns: await num('Columns', 1) });
    }
    return { data, image: null };
  }

  async readPages() {
    this.pages = []; this.pageIndex = new Map();
    this.root = await this.get(this.trailer.get('Root'));
    if (!(this.root instanceof Map)) return;
    const seen = new Set();
    const stack = [[this.root.get('Pages'), {}]];
    while (stack.length && this.pages.length < MAX_PAGES) {
      const [ref, above] = stack.pop();
      if (ref instanceof Ref) { if (seen.has(ref.num)) continue; seen.add(ref.num); }
      const node = await this.get(ref);
      if (!(node instanceof Map)) continue;
      const own = { ...above };
      for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (node.has(k)) own[k] = node.get(k);
      const kids = await this.get(node.get('Kids'));
      if (Array.isArray(kids) && nameOf(node.get('Type')) !== 'Page') { for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], own]); continue; }
      const box = await this.box(own.CropBox, await this.box(own.MediaBox, [0, 0, 612, 792]));
      const rotate = ((Math.round((await this.get(own.Rotate) || 0) / 90) * 90) % 360 + 360) % 360;
      if (ref instanceof Ref) this.pageIndex.set(ref.num, this.pages.length);
      const [w, h] = [box[2] - box[0], box[3] - box[1]];
      this.pages.push({ node, box, rotate, resources: own.Resources, width: rotate % 180 ? h : w, height: rotate % 180 ? w : h });
    }
  }
  async box(x, or) {
    const a = await this.get(x);
    if (!Array.isArray(a) || a.length < 4) return or;
    const n = await Promise.all(a.slice(0, 4).map((v) => this.get(v)));
    if (!n.every(isNum)) return or;
    const b = [Math.min(n[0], n[2]), Math.min(n[1], n[3]), Math.max(n[0], n[2]), Math.max(n[1], n[3])];
    return b[2] - b[0] >= 1 && b[3] - b[1] >= 1 && b[2] - b[0] < 20000 && b[3] - b[1] < 20000 ? b : or;
  }

  // Destination → { page, y } en points depuis le haut de la page.
  async dest(x) {
    x = await this.get(x);
    if (x instanceof Uint8Array || x instanceof Name) x = await this.named(x instanceof Name ? x.name : latin(x));
    if (x instanceof Map) x = await this.get(x.get('D'));
    if (!Array.isArray(x)) return null;
    const page = x[0] instanceof Ref ? this.pageIndex.get(x[0].num) : x[0];
    const p = this.pages[page];
    if (!p) return null;
    const kind = nameOf(x[1]);
    const top = await this.get(kind === 'XYZ' ? x[3] : /^Fit(B?H)$/.test(kind || '') ? x[2] : kind === 'FitR' ? x[5] : null);
    return { page, y: isNum(top) && !p.rotate ? Math.max(0, p.box[3] - top) : 0 };
  }
  async named(key) {
    const old = await this.get(this.root.get('Dests'));
    if (old instanceof Map && old.has(key)) return this.get(old.get(key));
    if (!this.names) {
      this.names = new Map();
      const names = await this.get(this.root.get('Names'));
      const todo = names instanceof Map ? [names.get('Dests')] : []; const seen = new Set();
      while (todo.length && this.names.size < 1e5) {
        const ref = todo.pop();
        if (ref instanceof Ref) { if (seen.has(ref.num)) continue; seen.add(ref.num); }
        const node = await this.get(ref);
        if (!(node instanceof Map)) continue;
        const list = await this.get(node.get('Names'));
        if (Array.isArray(list)) for (let i = 0; i + 1 < list.length; i += 2) { const k = await this.get(list[i]); if (k instanceof Uint8Array) this.names.set(latin(k), list[i + 1]); }
        const kids = await this.get(node.get('Kids'));
        if (Array.isArray(kids)) todo.push(...kids);
      }
    }
    return this.get(this.names.get(key));
  }

  // Cible d'un lien ou d'une entrée du sommaire. Seules /GoTo et /URI comptent : les actions
  // JavaScript, Launch, SubmitForm… sont ignorées.
  async target(node) {
    if (node.has('Dest')) return this.dest(node.get('Dest'));
    const a = await this.get(node.get('A'));
    if (!(a instanceof Map)) return null;
    const kind = nameOf(await this.get(a.get('S')));
    if (kind === 'GoTo') return this.dest(a.get('D'));
    if (kind === 'URI') { const u = await this.get(a.get('URI')); return u instanceof Uint8Array ? { url: textString(u) } : null; }
    return null;
  }
  async outline() {
    const root = await this.get(this.root.get('Outlines'));
    if (!(root instanceof Map)) return [];
    const out = []; const seen = new Set(); const stack = [[root.get('First'), 0]];
    while (stack.length && out.length < 5000) {
      const [ref, level] = stack.pop();
      if (!(ref instanceof Ref) || seen.has(ref.num) || level > 20) continue;
      seen.add(ref.num);
      const n = await this.get(ref);
      if (!(n instanceof Map)) continue;
      const title = await this.get(n.get('Title'));
      const to = await this.target(n);
      if (title instanceof Uint8Array) out.push({ title: textString(title).trim(), level, ...(to && to.page !== undefined ? to : {}) });
      stack.push([n.get('Next'), level], [n.get('First'), level + 1]);
    }
    return out;
  }
}

// Chaîne de texte PDF : UTF-16 ou UTF-8 avec marque, sinon proche de Latin-1.
export function textString(b) {
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder().decode(b);
  return new TextDecoder('windows-1252').decode(b);
}
