// Contenu d'une page PDF → Canvas 2D, et texte positionné pour la sélection et la recherche.
// Avec ctx = null, seul le texte est lu (index de recherche).
import { Lexer, Name, Op, Stream, END, isNum, nameOf, latin } from './parse.js';
import { colorSpace, makeFunction, css, DEVICE } from './color.js';
import { readImage } from './image.js';
import { loadFont } from './fonts.js';

const MAX_OPS = 3e6; // opérations d'une page, formulaires compris
const MAX_TEXT = 200000; // glyphes gardés pour le calque de texte
const MAX_FORMS = 20;
export const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const scaleOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1e-6;
const BLEND = { Multiply: 'multiply', Screen: 'screen', Overlay: 'overlay', Darken: 'darken', Lighten: 'lighten', ColorDodge: 'color-dodge', ColorBurn: 'color-burn', HardLight: 'hard-light', SoftLight: 'soft-light', Difference: 'difference', Exclusion: 'exclusion', Hue: 'hue', Saturation: 'saturation', Color: 'color', Luminosity: 'luminosity' };
const BLACK = { cs: DEVICE.G, css: '#000000', rgb: [0, 0, 0], pattern: null };
const start = () => ({ ctm: [1, 0, 0, 1, 0, 0], fill: BLACK, stroke: BLACK, lw: 1, cap: 0, join: 0, miter: 10, dash: [[], 0], fa: 1, sa: 1, blend: 'source-over', font: null, size: 1, cspace: 0, wspace: 0, hscale: 1, lead: 0, rise: 0, mode: 0 });

export function pathOf(outline) {
  const p = new Path2D(); const o = outline;
  for (let i = 0; i < o.length;) {
    switch (o[i]) {
      case 0: p.moveTo(o[i + 1], o[i + 2]); i += 3; break;
      case 1: p.lineTo(o[i + 1], o[i + 2]); i += 3; break;
      case 2: p.quadraticCurveTo(o[i + 1], o[i + 2], o[i + 3], o[i + 4]); i += 5; break;
      case 3: p.bezierCurveTo(o[i + 1], o[i + 2], o[i + 3], o[i + 4], o[i + 5], o[i + 6]); i += 7; break;
      default: p.closePath(); i++;
    }
  }
  return p;
}

// Matrice de la page : points PDF (origine en bas) → pixels (origine en haut), rotation comprise.
export function pageMatrix(page, scale) {
  const [x0, y0, x1, y1] = page.box; const s = scale;
  switch (page.rotate) {
    case 90: return [0, s, s, 0, -y0 * s, -x0 * s];
    case 180: return [-s, 0, 0, s, x1 * s, -y0 * s];
    case 270: return [0, -s, -s, 0, y1 * s, x1 * s];
    default: return [s, 0, 0, -s, -x0 * s, y1 * s];
  }
}

export class Painter {
  constructor(pdf, ctx) { this.pdf = pdf; this.ctx = ctx; this.items = []; this.missing = new Set(); this.ops = 0; this.glyphs = 0; this.depth = 0; this.active = new Set(); }

  async page(page, scale) {
    const { pdf, ctx } = this; pdf.budget = 400e6;
    this.base = pageMatrix(page, scale); this.scale = scale;
    this.g = start(); this.g.ctm = this.base; this.stack = [];
    if (ctx) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height); }
    const contents = await pdf.get(page.node.get('Contents'));
    const list = Array.isArray(contents) ? contents : [contents]; const parts = [];
    for (const c of list) { const s = await pdf.get(c); if (s instanceof Stream) try { const { data, image } = await pdf.decode(s); if (image) this.missing.add('contenu'); else parts.push(data, Uint8Array.of(10)); } catch (e) { this.note('contenu', e); } }
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
    await this.run(all, await pdf.get(page.resources) || new Map());
    while (this.stack.length) this.restore();
    await this.annotations(page);
    return { items: this.lines(), missing: [...this.missing] };
  }
  note(what, error) { if (error && /démesuré|trop/.test(error.message)) throw error; this.missing.add(what); }

  // Cases, champs et tampons : leur apparence enregistrée, sans aucune action.
  async annotations(page) {
    const { pdf } = this; const list = await pdf.get(page.node.get('Annots'));
    if (!Array.isArray(list)) return;
    for (const ref of list.slice(0, 5000)) {
      try {
        const a = await pdf.get(ref); if (!(a instanceof Map) || nameOf(a.get('Subtype')) === 'Popup' || (await pdf.get(a.get('F')) || 0) & 34) continue;
        let look = await pdf.get((await pdf.get(a.get('AP')))?.get?.('N'));
        if (look instanceof Map) look = await pdf.get(look.get(nameOf(await pdf.get(a.get('AS'))) || 'Off'));
        const rect = await pdf.box(a.get('Rect'), null); if (!(look instanceof Stream) || !rect) continue;
        const box = await pdf.box(look.dict.get('BBox'), null); if (!box) continue;
        const m = await this.matrix(look.dict.get('Matrix'));
        const xs = []; const ys = []; for (const [x, y] of [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]]) { xs.push(x * m[0] + y * m[2] + m[4]); ys.push(x * m[1] + y * m[3] + m[5]); }
        const [l, b, r, t] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const [sx, sy] = [(rect[2] - rect[0]) / (r - l || 1), (rect[3] - rect[1]) / (t - b || 1)];
        this.g = start(); this.g.ctm = mul([sx, 0, 0, sy, rect[0] - l * sx, rect[1] - b * sy], this.base);
        await this.form(look, new Map());
      } catch (e) { this.note('annotation', e); }
    }
  }
  async matrix(x) { const m = await this.pdf.get(x); return Array.isArray(m) && m.length === 6 && m.every(isNum) ? m : [1, 0, 0, 1, 0, 0]; }

  save() { if (this.stack.length > 500) throw new Error('Cette page est trop complexe.'); this.stack.push({ ...this.g }); this.ctx?.save(); }
  restore() { if (this.stack.length) { this.g = this.stack.pop(); this.ctx?.restore(); } }

  async form(s, res) {
    // Un formulaire ne se dessine pas lui-même, et chacun coûte cher : une cascade s'arrête vite.
    this.ops += 200;
    if (this.depth >= MAX_FORMS || this.active.has(s)) return;
    const { pdf, ctx } = this; const d = s.dict; this.depth++; this.active.add(s);
    const level = this.stack.length; this.save();
    try {
      this.g.ctm = mul(await this.matrix(d.get('Matrix')), this.g.ctm);
      const box = await pdf.box(d.get('BBox'), null);
      if (box && ctx) { ctx.setTransform(...this.g.ctm); ctx.beginPath(); ctx.rect(box[0], box[1], box[2] - box[0], box[3] - box[1]); ctx.clip(); }
      await this.run((await pdf.decode(s)).data, await pdf.get(d.get('Resources')) || res);
    } finally { while (this.stack.length > level) this.restore(); this.depth--; this.active.delete(s); }
  }
  async resource(res, kind, name) { const d = await this.pdf.get(res.get(kind)); return d instanceof Map ? this.pdf.get(d.get(name)) : null; }

  async run(bytes, res) {
    const { pdf, ctx } = this; const lx = new Lexer(bytes, 0, false); const floor = this.stack.length;
    let a = []; let path = null; let clip = null; let [x, y] = [0, 0]; let [tm, tlm] = [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0]]; let textClip = null;
    const P = () => path || (path = ctx ? new Path2D() : NONE);
    const paint = async (fill, stroke, rule) => {
      if (path && ctx) {
        ctx.setTransform(...this.g.ctm);
        if (fill) await this.fill(path, rule, res);
        if (stroke) await this.strokePath(path, res);
        if (clip) { ctx.setTransform(...this.g.ctm); ctx.clip(path, clip); }
      }
      path = null; clip = null;
    };
    const show = async (s) => { tm = await this.text(s, tm, res, (p, m) => { textClip ||= new Path2D(); textClip.addPath(p, new DOMMatrix(m)); }); };
    const next = (dx, dy) => { tlm = mul([1, 0, 0, 1, dx, dy], tlm); tm = tlm; };
    const color = async (key, cs, values) => { this.g[key] = { cs, pattern: null, rgb: cs.rgb(values), css: css(cs.rgb(values)), none: cs.none }; };
    const setColor = async (key) => {
      const cs = this.g[key].cs;
      if (cs.pattern) { const n = a[a.length - 1]; if (!(n instanceof Name)) return; const base = cs.base && a.length > 1 ? cs.base.rgb(a.slice(0, -1)) : [0, 0, 0]; this.g[key] = { cs, pattern: await this.resource(res, 'Pattern', n.name), rgb: base, css: css(base) }; } else await color(key, cs, a.filter(isNum));
    };

    for (;;) {
      const t = lx.next();
      if (t === END) break;
      if (!(t instanceof Op)) { a.push(t); if (a.length > 100) a.shift(); continue; }
      if (++this.ops > MAX_OPS) throw new Error('Cette page est trop complexe.');
      const g = this.g; const n = a;
      try {
        switch (t.op) {
          case 'q': this.save(); break;
          case 'Q': if (this.stack.length > floor) this.restore(); break;
          case 'cm': if (a.length >= 6) g.ctm = mul(a.slice(-6), g.ctm); break;
          case 'w': g.lw = Math.abs(a[0]) || 0; break;
          case 'J': g.cap = a[0]; break;
          case 'j': g.join = a[0]; break;
          case 'M': g.miter = a[0]; break;
          case 'd': g.dash = [Array.isArray(a[0]) ? a[0].filter((v) => isNum(v) && v >= 0) : [], a[1] || 0]; break;
          case 'gs': await this.state(await this.resource(res, 'ExtGState', a[0]?.name)); break;

          case 'm': P().moveTo(x = n[0], y = n[1]); break;
          case 'l': P().lineTo(x = n[0], y = n[1]); break;
          case 'c': P().bezierCurveTo(n[0], n[1], n[2], n[3], x = n[4], y = n[5]); break;
          case 'v': P().bezierCurveTo(x, y, n[0], n[1], n[2], n[3]); x = n[2]; y = n[3]; break;
          case 'y': P().bezierCurveTo(n[0], n[1], n[2], n[3], x = n[2], y = n[3]); break;
          case 'h': P().closePath(); break;
          case 're': P().rect(x = n[0], y = n[1], n[2], n[3]); break;
          case 'S': await paint(false, true); break;
          case 's': P().closePath(); await paint(false, true); break;
          case 'f': case 'F': await paint(true, false, 'nonzero'); break;
          case 'f*': await paint(true, false, 'evenodd'); break;
          case 'B': await paint(true, true, 'nonzero'); break;
          case 'B*': await paint(true, true, 'evenodd'); break;
          case 'b': P().closePath(); await paint(true, true, 'nonzero'); break;
          case 'b*': P().closePath(); await paint(true, true, 'evenodd'); break;
          case 'n': await paint(false, false); break;
          case 'W': clip = 'nonzero'; break;
          case 'W*': clip = 'evenodd'; break;

          case 'g': await color('fill', DEVICE.G, a); break;
          case 'G': await color('stroke', DEVICE.G, a); break;
          case 'rg': await color('fill', DEVICE.RGB, a); break;
          case 'RG': await color('stroke', DEVICE.RGB, a); break;
          case 'k': await color('fill', DEVICE.CMYK, a); break;
          case 'K': await color('stroke', DEVICE.CMYK, a); break;
          case 'cs': case 'CS': { const cs = await colorSpace(pdf, a[0], res); await color(t.op === 'cs' ? 'fill' : 'stroke', cs, cs.start); break; }
          case 'sc': case 'scn': await setColor('fill'); break;
          case 'SC': case 'SCN': await setColor('stroke'); break;
          case 'sh': if (ctx) await this.shade(await this.resource(res, 'Shading', a[0]?.name), res); break;

          case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break;
          case 'ET': if (textClip && ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clip(textClip); textClip = null; } break;
          case 'Tf': g.font = await this.font(res, a[0]?.name); g.size = a[1] || 0; break;
          case 'Tc': g.cspace = a[0] || 0; break;
          case 'Tw': g.wspace = a[0] || 0; break;
          case 'Tz': g.hscale = (a[0] || 100) / 100; break;
          case 'TL': g.lead = a[0] || 0; break;
          case 'Ts': g.rise = a[0] || 0; break;
          case 'Tr': g.mode = a[0] || 0; break;
          case 'Td': next(a[0] || 0, a[1] || 0); break;
          case 'TD': g.lead = -a[1] || 0; next(a[0] || 0, a[1] || 0); break;
          case 'Tm': if (a.length >= 6) tm = tlm = a.slice(-6); break;
          case 'T*': next(0, -g.lead); break;
          case 'Tj': await show(a[0]); break;
          case "'": next(0, -g.lead); await show(a[0]); break;
          case '"': g.wspace = a[0] || 0; g.cspace = a[1] || 0; next(0, -g.lead); await show(a[2]); break;
          case 'TJ': if (Array.isArray(a[0])) for (const v of a[0]) { if (isNum(v)) tm = mul([1, 0, 0, 1, (-v / 1000) * g.size * g.hscale, 0], tm); else await show(v); } break;

          case 'Do': {
            const s = await this.resource(res, 'XObject', a[0]?.name); if (!(s instanceof Stream)) break;
            if (await this.hidden(s.dict.get('OC'))) break;
            const kind = nameOf(await pdf.get(s.dict.get('Subtype')));
            if (kind === 'Form') await this.form(s, res); else if (kind === 'Image' && ctx) await this.image(s, res);
            break;
          }
          case 'BI': { const s = this.inline(lx, bytes); if (s && ctx) await this.image(s, res); break; }
          default:
        }
      } catch (e) { this.note(t.op, e); }
      a = [];
    }
    while (this.stack.length > floor) this.restore();
  }

  // Calque facultatif masqué par défaut.
  async hidden(ref) {
    if (!ref) return false;
    if (!this.pdf.off) { const oc = await this.pdf.get(this.pdf.root.get('OCProperties')); const d = await this.pdf.get(oc?.get?.('D')); const off = await this.pdf.get(d?.get?.('OFF')); this.pdf.off = new Set((Array.isArray(off) ? off : []).map((r) => r?.num)); }
    return this.pdf.off.has(ref.num);
  }
  async font(res, name) {
    const d = await this.resource(res, 'Font', name); if (!(d instanceof Map)) return null;
    this.pdf.fonts ||= new Map(); let f = this.pdf.fonts.get(d);
    if (!f) { f = await loadFont(this.pdf, d); this.pdf.fonts.set(d, f); }
    if (f?.missing) this.missing.add('police');
    return f;
  }
  async state(d) {
    if (!(d instanceof Map)) return;
    const g = this.g; const v = (k) => this.pdf.get(d.get(k));
    if (d.has('LW')) g.lw = await v('LW'); if (d.has('ca')) g.fa = await v('ca'); if (d.has('CA')) g.sa = await v('CA');
    if (d.has('BM')) { let b = await v('BM'); if (Array.isArray(b)) b = b[0]; g.blend = BLEND[nameOf(b)] || 'source-over'; }
    if (d.has('Font')) { const f = await v('Font'); const dict = await this.pdf.get(f?.[0]); if (dict instanceof Map) { g.font = await loadFont(this.pdf, dict); g.size = f[1]; } }
    if (d.has('SMask') && !((await v('SMask')) instanceof Name)) this.missing.add('transparence');
  }

  // Couleur ou motif en cours → style du canvas. null : rien à peindre.
  async style(c, res) {
    if (c.none) return null;
    if (!c.cs.pattern) return c.css;
    const p = c.pattern; const d = p instanceof Stream ? p.dict : p;
    if (!(d instanceof Map)) return null;
    if (await this.pdf.get(d.get('PatternType')) === 2) return this.gradient(await this.pdf.get(d.get('Shading')), await this.matrix(d.get('Matrix')), res);
    return p instanceof Stream && this.depth < 4 ? this.tile(p, c) : null;
  }
  async fill(path, rule, res) {
    const { ctx, g } = this; const style = await this.style(g.fill, res); if (!style) return;
    ctx.setTransform(...g.ctm); ctx.globalAlpha = g.fa; ctx.globalCompositeOperation = g.blend; ctx.fillStyle = style; ctx.fill(path, rule || 'nonzero');
  }
  async strokePath(path, res) {
    const { ctx, g } = this; const style = await this.style(g.stroke, res); if (!style) return;
    this.pen(style, 1); ctx.setTransform(...g.ctm); ctx.stroke(path);
  }
  pen(style, unit) {
    const { ctx, g } = this;
    ctx.globalAlpha = g.sa; ctx.globalCompositeOperation = g.blend; ctx.strokeStyle = style;
    ctx.lineWidth = Math.max(g.lw, 1 / scaleOf(g.ctm)) / unit; // un trait reste visible à toute taille
    ctx.lineCap = ['butt', 'round', 'square'][g.cap] || 'butt'; ctx.lineJoin = ['miter', 'round', 'bevel'][g.join] || 'miter'; ctx.miterLimit = Math.max(1, g.miter || 10);
    ctx.setLineDash(g.dash[0].some((v) => v > 0) ? g.dash[0].map((v) => v / unit) : []); ctx.lineDashOffset = g.dash[1] / unit;
  }

  // Dégradés droits et circulaires ; les autres sont signalés.
  async gradient(s, m, res) {
    const d = s instanceof Stream ? s.dict : s; const { pdf } = this;
    if (!(d instanceof Map)) return null;
    const type = await pdf.get(d.get('ShadingType')); const c = await pdf.get(d.get('Coords'));
    if ((type !== 2 && type !== 3) || !Array.isArray(c) || !c.every(isNum)) { this.missing.add('dégradé'); return null; }
    const cs = await colorSpace(pdf, d.get('ColorSpace'), res); const f = await makeFunction(pdf, d.get('Function')); const [t0, t1] = await pdf.get(d.get('Domain')) || [0, 1];
    const full = m && mul(m, this.base); const inv = full && this.inverse(this.g.ctm); if (full && !inv) return null;
    // Les coordonnées du motif sont ramenées dans le repère en cours.
    const to = full ? mul(full, inv) : [1, 0, 0, 1, 0, 0]; const at = (x, y) => [x * to[0] + y * to[2] + to[4], x * to[1] + y * to[3] + to[5]]; const k = scaleOf(to);
    const grad = type === 2 ? this.ctx.createLinearGradient(...at(c[0], c[1]), ...at(c[2], c[3])) : this.ctx.createRadialGradient(...at(c[0], c[1]), Math.abs(c[2] * k), ...at(c[3], c[4]), Math.abs(c[5] * k));
    // Sans prolongement, rien n'est peint au-delà des bords.
    const extend = await pdf.get(d.get('Extend')) || []; const clear = 'rgba(0,0,0,0)';
    if (extend[0] !== true) grad.addColorStop(0, clear);
    for (let i = 0; i <= 32; i++) grad.addColorStop(i / 32, css(cs.rgb(f([t0 + (i / 32) * (t1 - t0)]))));
    if (extend[1] !== true) grad.addColorStop(1, clear);
    return grad;
  }
  inverse(m) { const d = m[0] * m[3] - m[1] * m[2]; return Math.abs(d) < 1e-12 ? null : [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; }
  async shade(s, res) {
    const { ctx, g } = this; const style = await this.gradient(s, null, res); const inv = this.inverse(g.ctm); if (!style || !inv) return;
    ctx.setTransform(...g.ctm); ctx.globalAlpha = g.fa; ctx.globalCompositeOperation = g.blend; ctx.fillStyle = style;
    const pts = [[0, 0], [ctx.canvas.width, 0], [0, ctx.canvas.height], [ctx.canvas.width, ctx.canvas.height]].map(([x, y]) => [x * inv[0] + y * inv[2] + inv[4], x * inv[1] + y * inv[3] + inv[5]]);
    const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]); const [l, t] = [Math.min(...xs), Math.min(...ys)];
    ctx.fillRect(l, t, Math.max(...xs) - l, Math.max(...ys) - t);
  }
  // Motif répété : une case dessinée à part.
  async tile(p, c) {
    const { pdf } = this; const d = p.dict; const box = await pdf.box(d.get('BBox'), null); if (!box) return null;
    const xs = Math.abs(await pdf.get(d.get('XStep'))) || box[2] - box[0]; const ys = Math.abs(await pdf.get(d.get('YStep'))) || box[3] - box[1];
    const m = mul(await this.matrix(d.get('Matrix')), this.base); const k = scaleOf(m); const inv = this.inverse(this.g.ctm);
    const w = Math.max(1, Math.min(2000, Math.round(xs * k))); const h = Math.max(1, Math.min(2000, Math.round(ys * k))); if (!inv) return null;
    const canvas = new OffscreenCanvas(w, h); const sub = new Painter(pdf, canvas.getContext('2d'));
    sub.depth = this.depth + 4; sub.scale = k; sub.stack = []; sub.g = start(); sub.g.ctm = sub.base = [w / xs, 0, 0, -h / ys, (-box[0] * w) / xs, h + (box[1] * h) / ys];
    if (await pdf.get(d.get('PaintType')) === 2) sub.g.fill = sub.g.stroke = { ...BLACK, css: c.css, rgb: c.rgb };
    sub.ops = this.ops; await sub.run((await pdf.decode(p)).data, await pdf.get(d.get('Resources')) || new Map()); this.ops = sub.ops;
    const pattern = this.ctx.createPattern(canvas, 'repeat');
    pattern.setTransform(new DOMMatrix(mul([xs / w, 0, 0, -ys / h, box[0], box[1] + ys], mul(m, inv))));
    return pattern;
  }

  async image(s, res) {
    const { ctx, g } = this; const stencil = await this.pdf.get(s.dict.get('ImageMask') ?? s.dict.get('IM')) === true;
    if (stencil && g.fill.none) return;
    const key = !stencil && s.num ? s : null; this.pdf.images ||= new Map();
    let img = key && this.pdf.images.get(key);
    if (!img) {
      img = await readImage(this.pdf, s, res, g.fill.rgb);
      if (key && img && img.width * img.height < 1e6) { this.pdf.images.set(key, img); if (this.pdf.images.size > 20) this.pdf.images.delete(this.pdf.images.keys().next().value); }
    }
    if (!img) { this.missing.add('image'); return; }
    ctx.setTransform(...mul([1 / img.width, 0, 0, -1 / img.height, 0, 1], g.ctm)); ctx.globalAlpha = g.fa; ctx.globalCompositeOperation = g.blend;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0);
  }
  inline(lx, bytes) {
    const d = new Map();
    for (;;) { const k = lx.next(); if (k === END) return null; if (k instanceof Op) { if (k.op === 'ID') break; continue; } if (k instanceof Name) d.set(k.name, lx.next()); }
    const from = lx.pos + 1; let end = from;
    for (;; end++) { // « EI » entre deux blancs, suivi de contenu lisible
      end = bytes.indexOf(69, end); if (end < 0) { end = bytes.length; break; }
      if (bytes[end + 1] === 73 && bytes[end - 1] <= 32 && (end + 2 >= bytes.length || bytes[end + 2] <= 32) && /^[\s\x20-\x7e]*$/.test(latin(bytes.subarray(end + 2, end + 12)))) break;
    }
    lx.pos = end + 2;
    return new Stream(d, bytes.subarray(from, end));
  }

  async text(bytes, tm, res, addClip) {
    const { ctx, g } = this; const f = g.font; if (!(bytes instanceof Uint8Array) || !f) return tm;
    const clip = g.mode >= 4; const mode = g.mode & 3; const visible = ctx && mode !== 3;
    const fill = visible && (mode === 0 || mode === 2) ? await this.style(g.fill, res) : null; const stroke = visible && (mode === 1 || mode === 2) ? await this.style(g.stroke, res) : null;
    for (const c of f.decode(bytes)) {
      if (++this.ops > MAX_OPS) throw new Error('Cette page est trop complexe.');
      const width = f.type3 ? c.width * 1000 * f.matrix[0] : c.width;
      const m = mul([g.size * g.hscale, 0, 0, g.size, 0, g.rise], mul(tm, g.ctm));
      if (c.path && (fill || stroke || (clip && ctx))) {
        c.shape ||= pathOf(c.path); const u = 1 / c.unit; const at = mul([u, 0, 0, u, 0, 0], m);
        if (fill || stroke) ctx.setTransform(...at);
        if (fill) { ctx.globalAlpha = g.fa; ctx.globalCompositeOperation = g.blend; ctx.fillStyle = fill; ctx.fill(c.shape); }
        if (stroke) { this.pen(stroke, Math.abs(g.size) * u || 1); ctx.stroke(c.shape); }
        if (clip) addClip(c.shape, at);
      } else if (f.type3 && visible) await this.type3(f, c, m, res);
      else if (!c.path && (fill || stroke)) {
        const s = c.char || c.text;
        if (s && s.trim()) {
          ctx.font = f.css; const own = ctx.measureText(s).width / 100; const fit = own && c.width ? c.width / own : 1;
          ctx.setTransform(...mul([0.01 * fit, 0, 0, -0.01, 0, 0], m));
          if (fill) { ctx.globalAlpha = g.fa; ctx.globalCompositeOperation = g.blend; ctx.fillStyle = fill; ctx.fillText(s, 0, 0); }
          if (stroke) { this.pen(stroke, Math.abs(g.size) * 0.01 || 1); ctx.strokeText(s, 0, 0); }
        }
      }
      if (c.text && this.glyphs++ < MAX_TEXT) this.place(c.text, m, width, f.family);
      tm = mul([1, 0, 0, 1, (width * g.size + g.cspace + (c.space ? g.wspace : 0)) * g.hscale, 0], tm);
    }
    return tm;
  }
  async type3(f, c, m, res) {
    if (this.depth >= MAX_FORMS) return;
    const s = await this.pdf.get(f.procs?.get?.(c.name)); if (!(s instanceof Stream)) return;
    const level = this.stack.length; this.save(); this.depth++;
    try { this.g.ctm = mul(f.matrix, m); await this.run((await this.pdf.decode(s)).data, f.resources || res); } finally { while (this.stack.length > level) this.restore(); this.depth--; }
  }

  // Calque de texte : les glyphes voisins d'une même ligne sont réunis en un seul morceau.
  place(text, m, width, family) {
    const k = this.scale; const size = Math.hypot(m[2], m[3]) / k; const angle = Math.atan2(m[1], m[0]); const w = width * Math.hypot(m[0], m[1]) / k; const x = m[4] / k; const y = m[5] / k;
    if (!(size > 0.5) || !Number.isFinite(x + y + w)) return;
    const last = this.items[this.items.length - 1];
    if (last && Math.abs(last.angle - angle) < 0.01 && Math.abs(last.size - size) < size * 0.3) {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]; const dx = x - last.x; const dy = y - last.y; const along = dx * cos + dy * sin; const off = Math.abs(dy * cos - dx * sin); const gap = along - last.w;
      if (off < size * 0.3 && gap > -size * 0.5 && gap < size * 1.2) {
        // Un glyphe peint deux fois au même endroit (faux gras) ne compte qu'une fois.
        if (gap < -w * 0.5 && last.s.endsWith(text)) return;
        last.s += (gap > size * 0.18 && !/\s$/.test(last.s) && !/^\s/.test(text) ? ' ' : '') + text; last.w = along + w; return;
      }
    }
    this.items.push({ s: text, x, y, w, size, angle, family });
  }
  lines() { return this.items.filter((i) => i.s.trim()).map((i) => ({ ...i, s: i.s.replace(/[\0-\x1f]/g, ' ').normalize('NFC') })); }
}
const NONE = { moveTo() {}, lineTo() {}, bezierCurveTo() {}, closePath() {}, rect() {} };

// Zones cliquables d'une page, en points depuis le haut à gauche.
export async function pageLinks(pdf, page) {
  const list = await pdf.get(page.node.get('Annots')); const out = []; if (!Array.isArray(list)) return out;
  const m = pageMatrix(page, 1);
  for (const ref of list.slice(0, 5000)) {
    const a = await pdf.get(ref); if (!(a instanceof Map) || nameOf(await pdf.get(a.get('Subtype'))) !== 'Link') continue;
    const r = await pdf.box(a.get('Rect'), null); const to = r && await pdf.target(a); if (!to) continue;
    const [x0, y0] = [r[0] * m[0] + r[1] * m[2] + m[4], r[0] * m[1] + r[1] * m[3] + m[5]]; const [x1, y1] = [r[2] * m[0] + r[3] * m[2] + m[4], r[2] * m[1] + r[3] * m[3] + m[5]];
    out.push({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0), ...to });
  }
  return out;
}
