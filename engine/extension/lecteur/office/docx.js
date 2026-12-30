// Word (.docx) → arbre d'affichage (vue.js). Lit le texte, les styles, les listes, les tableaux,
// les images internes et les notes. Ni macro, ni objet OLE, ni image distante.
import { parseXml, at, child, children, path, find, textOf } from '../xml.js';
import { el, color, imageType, plain } from '../vue.js';

const HIGHLIGHT = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080',
  darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000' };
const ALIGN = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify', left: 'left', start: 'left' };
const pt = (twips, min = -200, max = 600) => { const n = Number(twips) / 20; return Number.isFinite(n) && n ? Math.max(min, Math.min(max, n)) + 'pt' : null; };
const on = (node) => (node ? !/^(0|false|off|none)$/.test(at(node, 'val') ?? '1') : undefined);

export async function readDocx(zip) {
  const rootRels = await relations(zip, '_rels/.rels', '');
  const main = [...rootRels.values()].find((r) => /\/officeDocument$/.test(r.type))?.target || 'word/document.xml';
  const xml = await zip.text(main);
  if (!xml) throw new Error('Ce document Word est abîmé ou incomplet.');
  const dir = main.slice(0, main.lastIndexOf('/') + 1);
  const rels = await relations(zip, dir + '_rels/' + main.slice(dir.length) + '.rels', dir);
  const part = async (kind) => { const r = [...rels.values()].find((x) => x.type.endsWith('/' + kind)); const t = r && await zip.text(r.target); return t ? parseXml(t) : null; };
  const ctx = {
    rels, styles: readStyles(await part('styles')), lists: readNumbering(await part('numbering')), counters: new Map(),
    notes: [], noteText: new Map(), images: new Map(), skipped: false,
  };
  for (const kind of ['footnote', 'endnote']) {
    for (const n of children(child(await part(kind + 's'), kind + 's'), kind)) if (!at(n, 'type')) ctx.noteText.set(kind + at(n, 'id'), n);
  }
  const doc = parseXml(xml);
  for (const r of rels.values()) if (r.type.endsWith('/image') && imageType(r.target) && zip.has(r.target)) ctx.images.set(r.target, { bytes: await zip.read(r.target), type: imageType(r.target) });
  const nodes = blocks(path(doc, 'document', 'body'), ctx);
  if (ctx.notes.length) nodes.push(el('hr'), ...ctx.notes.flatMap(({ node, n }) => {
    const body = blocks(node, ctx);
    body[0]?.kids.unshift(el('sup', {}, [String(n)]), ' ');
    return [el('div', { class: 'note', id: 'note-' + n }, body)];
  }));
  return { nodes, note: ctx.skipped ? 'Certains éléments ne s’affichent pas : image distante, dessin ou objet incorporé.' : '' };
}

// Relations d'une partie. Une cible extérieure n'est gardée que pour les liens à cliquer.
async function relations(zip, name, dir) {
  const map = new Map();
  const text = await zip.text(name);
  for (const r of children(child(text ? parseXml(text) : null, 'Relationships'), 'Relationship')) {
    const type = at(r, 'Type') || '';
    const target = at(r, 'Target') || '';
    const external = at(r, 'TargetMode') === 'External';
    if (external && !type.endsWith('/hyperlink')) continue;
    map.set(at(r, 'Id'), { type, target: external ? target : resolve(dir, target) });
  }
  return map;
}
function resolve(dir, target) {
  if (target.startsWith('/')) return target.slice(1);
  const out = dir.split('/').filter(Boolean);
  for (const p of target.split('/')) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}

function readStyles(xml) {
  const root = child(xml, 'styles');
  const map = new Map();
  let normal = null;
  for (const s of children(root, 'style')) {
    const id = at(s, 'styleId');
    const style = { type: at(s, 'type'), name: (at(child(s, 'name'), 'val') || '').toLowerCase(), base: at(child(s, 'basedOn'), 'val'), pPr: child(s, 'pPr'), rPr: child(s, 'rPr'), tblPr: child(s, 'tblPr') };
    map.set(id, style);
    if (style.type === 'paragraph' && at(s, 'default') === '1') normal = id;
  }
  // Du plus général au plus précis, sans boucle possible.
  const chain = (id) => { const out = []; const seen = new Set(); while (id && map.has(id) && !seen.has(id)) { seen.add(id); out.unshift(map.get(id)); id = map.get(id).base; } return out; };
  const defaults = child(root, 'docDefaults');
  return { chain, normal, rPr: path(defaults, 'rPrDefault', 'rPr'), pPr: path(defaults, 'pPrDefault', 'pPr') };
}

function readNumbering(xml) {
  const root = child(xml, 'numbering');
  const abstract = new Map(children(root, 'abstractNum').map((a) => [at(a, 'abstractNumId'), a]));
  const map = new Map();
  for (const num of children(root, 'num')) {
    const levels = new Map();
    const read = (lvl, i, start) => levels.set(i, { fmt: at(child(lvl, 'numFmt'), 'val') || 'decimal', text: at(child(lvl, 'lvlText'), 'val') ?? '', left: at(path(lvl, 'pPr', 'ind'), 'left') ?? at(path(lvl, 'pPr', 'ind'), 'start'), start: Number(start ?? at(child(lvl, 'start'), 'val') ?? 1) || 0 });
    for (const lvl of children(abstract.get(at(child(num, 'abstractNumId'), 'val')), 'lvl')) read(lvl, Number(at(lvl, 'ilvl')));
    for (const o of children(num, 'lvlOverride')) {
      const i = Number(at(o, 'ilvl'));
      const start = at(child(o, 'startOverride'), 'val');
      if (child(o, 'lvl')) read(child(o, 'lvl'), i, start); else if (start != null && levels.has(i)) levels.get(i).start = Number(start) || 0;
    }
    map.set(at(num, 'numId'), levels);
  }
  return map;
}

const roman = (n) => { let out = ''; for (const [v, s] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v && out.length < 30) { out += s; n -= v; } return out; };
const letter = (n) => (n > 0 ? String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.min(20, Math.ceil(n / 26))) : '');
const FORMATS = { lowerLetter: letter, upperLetter: (n) => letter(n).toUpperCase(), lowerRoman: roman, upperRoman: (n) => roman(n).toUpperCase(), decimalZero: (n) => String(n).padStart(2, '0'), none: () => '' };

// Étiquette d'un élément de liste (« 2.1. », « b) »), ou null pour une puce.
function label(ctx, numId, level) {
  const levels = ctx.lists.get(numId);
  const lvl = levels?.get(level);
  if (!lvl || lvl.fmt === 'bullet') return null;
  const count = ctx.counters.get(numId) || ctx.counters.set(numId, []).get(numId);
  count[level] = (count[level] ?? lvl.start - 1) + 1;
  count.length = level + 1;
  return lvl.text.replace(/%(\d)/g, (_, d) => { const i = d - 1; const l = levels.get(i); return l ? (FORMATS[l.fmt] || String)(count[i] ?? l.start) : ''; });
}

function blocks(parent, ctx) {
  const out = [];
  const lists = []; // listes ouvertes, de la plus large à la plus imbriquée
  const walk = (node) => {
    for (const k of node?.kids || []) {
      if (k.name === 'p') paragraph(k, ctx, out, lists);
      else if (k.name === 'tbl') { lists.length = 0; out.push(table(k, ctx)); }
      else if (k.name === 'sdt') walk(child(k, 'sdtContent'));
      else if (k.name === 'AlternateContent') walk(child(k, 'Choice') || child(k, 'Fallback'));
      else if (/^(ins|moveTo|customXml|smartTag)$/.test(k.name)) walk(k);
    }
  };
  walk(parent);
  return out;
}

function paragraph(p, ctx, out, lists) {
  const pPr = child(p, 'pPr');
  const chain = ctx.styles.chain(at(child(pPr, 'pStyle'), 'val') || ctx.styles.normal);
  const props = [ctx.styles.pPr, ...chain.map((s) => s.pPr), pPr];
  const last = (name) => { for (let i = props.length - 1; i >= 0; i--) { const n = child(props[i], name); if (n) return n; } return null; };
  const attr = (name, key) => { for (let i = props.length - 1; i >= 0; i--) { const v = at(child(props[i], name), key); if (v != null) return v; } return undefined; };
  const base = chain.reduce((r, s) => runProps(s.rPr, r), runProps(ctx.styles.rPr, {}));
  const kids = inline(p, ctx, base);
  const named = chain.map((s) => /^(?:heading|titre) (\d)$/.exec(s.name)?.[1]).filter(Boolean).pop() || (chain.some((s) => s.name === 'title') ? 1 : 0);
  const level = Number(named || (chain.length && last('outlineLvl') ? Number(at(last('outlineLvl'), 'val')) + 1 : 0));
  const heading = level >= 1 && level <= 6 && kids.length;
  const fill = color(at(last('shd'), 'fill'));
  const style = { 'text-align': ALIGN[at(last('jc'), 'val')] || null, 'margin-top': pt(attr('spacing', 'before'), 0, 100), 'margin-bottom': pt(attr('spacing', 'after'), 0, 100), 'background-color': fill };
  if (base.size) style['font-size'] = base.size + 'pt';
  if (base.color) style.color = base.color;
  if (heading) style['font-weight'] = base.b ? 'bold' : 'normal';
  if (on(last('pageBreakBefore'))) out.push(el('hr', { class: 'page' }));
  const dir = on(last('bidi')) ? 'rtl' : null;

  const numPr = props.map((x) => child(x, 'numPr')).filter(Boolean);
  const numId = numPr.map((n) => at(child(n, 'numId'), 'val')).filter((v) => v != null).pop();
  if (numId && numId !== '0' && ctx.lists.has(numId)) {
    const depth = Math.min(8, Number(numPr.map((n) => at(child(n, 'ilvl'), 'val')).filter((v) => v != null).pop() || 0));
    const mark = label(ctx, numId, depth);
    // Un titre numéroté reste un titre : son numéro fait partie du texte.
    if (heading) kids.unshift(mark ? mark + ' ' : '');
    else {
      const tag = mark == null ? 'ul' : 'ol';
      while (lists.length > depth + 1) lists.pop();
      if (lists.length === depth + 1 && lists[depth].tag !== tag) lists.pop();
      while (lists.length <= depth) {
        const list = el(lists.length === depth ? tag : 'ul', lists.length === depth ? {} : { class: 'gap' });
        const parent = lists[lists.length - 1];
        if (!parent) out.push(list);
        else { if (!parent.kids.length) parent.kids.push(el('li', { style: { 'list-style-type': 'none' } })); parent.kids[parent.kids.length - 1].kids.push(list); }
        lists.push(list);
      }
      delete style['margin-top'];
      if (on(last('contextualSpacing'))) style['margin-bottom'] = '0';
      // « Liste à puces 2 » : le décalage est dans la liste, pas dans le niveau.
      if (!depth) style['margin-left'] = pt((attr('ind', 'left') ?? attr('ind', 'start') ?? ctx.lists.get(numId).get(depth)?.left ?? 360) - 360, 0, 300);
      if (mark != null) style['list-style-type'] = '"' + mark.replace(/["\\\n]/g, '') + '\u00a0"';
      lists[depth].kids.push(el('li', { style, dir }, kids.length ? kids : [el('br')]));
      return;
    }
  }
  if (ctx.tight) delete style['margin-bottom'];
  lists.length = 0;
  style['margin-left'] = pt(attr('ind', 'left') ?? attr('ind', 'start'), 0, 300);
  style['text-indent'] = pt(attr('ind', 'firstLine'), 0, 200) || pt(-attr('ind', 'hanging'), -200, 0);
  // Un saut de page au milieu du paragraphe le coupe en deux.
  let piece = [];
  const push = (force) => { if (piece.length || force) out.push(el(heading ? 'h' + level : 'p', { style, dir }, piece.length ? piece : [el('br')])); piece = []; };
  for (const k of kids) if (k.tag === 'hr') { push(false); out.push(k); } else piece.push(k);
  push(!kids.length);
}

function runProps(rPr, base) {
  const r = { ...base };
  if (!rPr) return r;
  for (const [key, names] of [['b', ['b']], ['i', ['i']], ['s', ['strike', 'dstrike']], ['caps', ['caps']], ['small', ['smallCaps']], ['hidden', ['vanish']]]) {
    for (const name of names) { const v = on(child(rPr, name)); if (v !== undefined) r[key] = v; }
  }
  const u = child(rPr, 'u');
  if (u) r.u = !/^none$/.test(at(u, 'val') ?? 'single');
  const c = at(child(rPr, 'color'), 'val');
  if (c) r.color = color(c);
  const h = child(rPr, 'highlight');
  if (h) r.back = HIGHLIGHT[at(h, 'val')] || null;
  else if (child(rPr, 'shd')) r.back = color(at(child(rPr, 'shd'), 'fill'));
  const size = Number(at(child(rPr, 'sz'), 'val')) / 2;
  if (size > 0) r.size = Math.min(150, size);
  const v = at(child(rPr, 'vertAlign'), 'val');
  if (v) r.vert = v === 'superscript' ? 'sup' : v === 'subscript' ? 'sub' : null;
  return r;
}

// Contenu d'un paragraphe. `base` : mise en forme déjà posée sur le paragraphe.
function inline(parent, ctx, base) {
  const out = [];
  let field = 0; // 1 : dans le code d'un champ (non affiché), 0 : texte ou résultat
  const run = (r) => {
    const rPr = child(r, 'rPr');
    const style = at(child(rPr, 'rStyle'), 'val');
    const f = runProps(rPr, ctx.styles.chain(style).reduce((acc, s) => runProps(s.rPr, acc), base));
    const kids = [];
    const eat = (node) => {
      for (const k of node.kids) {
        switch (k.name) {
          case 'fldChar': { const t = at(k, 'fldCharType'); field = t === 'begin' ? 1 : 0; break; }
          case 't': if (!field) kids.push(textOf(k)); break;
          case 'tab': case 'ptab': kids.push('\t'); break;
          case 'br': case 'cr':
            if (at(k, 'type') === 'page') { flush(kids, f); out.push(el('hr', { class: 'page' })); } else kids.push(el('br'));
            break;
          case 'noBreakHyphen': kids.push('\u2011'); break;
          case 'softHyphen': kids.push('\u00ad'); break;
          case 'sym': { const code = parseInt(at(k, 'char'), 16); kids.push(code >= 0xf000 ? '•' : code ? String.fromCodePoint(code) : ''); break; }
          case 'footnoteReference': case 'endnoteReference': {
            const node = ctx.noteText.get(k.name.slice(0, -9) + at(k, 'id'));
            if (!node || ctx.notes.length > 2000) break;
            const n = ctx.notes.push({ node, n: ctx.notes.length + 1 });
            ctx.noteText.delete(k.name.slice(0, -9) + at(k, 'id'));
            kids.push(el('sup', {}, [el('a', { href: '#note-' + n }, [String(n)])]));
            break;
          }
          case 'drawing': case 'pict': case 'object': kids.push(...drawing(k, ctx)); break;
          case 'AlternateContent': eat(child(k, 'Choice') || child(k, 'Fallback') || { kids: [] }); break;
          default:
        }
      }
    };
    eat(r);
    flush(kids, f);
  };
  const flush = (kids, f) => {
    const list = kids.splice(0).filter((k) => k !== '');
    if (!list.length || f.hidden) return;
    const style = {};
    if (f.color && f.color !== base.color) style.color = f.color;
    if (f.back) style['background-color'] = f.back;
    if (f.size && f.size !== base.size) style['font-size'] = f.size + 'pt';
    if (f.caps) style['text-transform'] = 'uppercase';
    if (f.small) style['font-variant'] = 'small-caps';
    let nodes = list;
    for (const tag of ['b', 'i', 'u', 's']) if (f[tag]) nodes = [el(tag, {}, nodes)];
    if (f.vert) nodes = [el(f.vert, {}, nodes)];
    out.push(...(Object.keys(style).length ? [el('span', { style }, nodes)] : nodes));
  };
  const walk = (node) => {
    for (const k of node.kids) {
      if (k.name === 'r') run(k);
      else if (k.name === 'hyperlink') {
        const target = ctx.rels.get(at(k, 'r:id') ?? at(k, 'id'))?.target;
        const anchor = at(k, 'anchor');
        const kids = inline(k, ctx, base);
        if (kids.length) out.push(target || anchor ? el('a', { href: target || '#m-' + anchor }, kids) : el('span', {}, kids));
      } else if (k.name === 'bookmarkStart' && at(k, 'name') && at(k, 'name') !== '_GoBack') out.push(el('span', { id: 'm-' + at(k, 'name') }));
      else if (k.name === 'sdt') walk(child(k, 'sdtContent') || { kids: [] });
      else if (/^(ins|moveTo|smartTag|customXml|fldSimple|dir|bdo)$/.test(k.name)) walk(k);
      else if (/^oMath/.test(k.name)) out.push(textOf(k).trim());
    }
  };
  walk(parent);
  return out;
}

function drawing(node, ctx) {
  const blip = find(node, 'blip') || find(node, 'imagedata');
  if (blip) {
    const rel = ctx.rels.get(at(blip, 'embed') ?? at(blip, 'r:id'));
    const image = rel && ctx.images.get(rel.target);
    const info = find(node, 'docPr');
    const alt = at(info, 'descr') || at(info, 'title') || '';
    if (!image) { ctx.skipped = true; return [el('span', { class: 'missing' }, [alt || 'Image non affichée'])]; }
    const width = Number(at(find(node, 'extent'), 'cx')) / 9525;
    return [el('img', { image, alt, style: { width: width > 0 ? Math.round(Math.min(4000, width)) + 'px' : null } })];
  }
  const box = find(node, 'txbxContent');
  if (box) { const kids = blocks(box, ctx).flatMap((b, i) => [...(i ? [el('br')] : []), plain(b)]); return kids.length ? [el('span', { class: 'box' }, kids)] : []; }
  ctx.skipped = true;
  return [];
}

function table(tbl, ctx) {
  const rows = [];
  const pr = child(tbl, 'tblPr');
  const styles = ctx.styles.chain(at(child(pr, 'tblStyle'), 'val')).reverse();
  const outer = ctx.tight;
  ctx.tight = styles.some((s) => at(child(s.pPr, 'spacing'), 'after') === '0');
  const open = new Map(); // colonne → cellule fusionnée vers le bas
  const list = [];
  const collect = (node) => { for (const k of node?.kids || []) if (k.name === 'tr') list.push(k); else if (k.name === 'sdt') collect(child(k, 'sdtContent')); else if (k.name === 'ins') collect(k); };
  collect(tbl);
  for (const tr of list) {
    const row = el('tr');
    let col = Number(at(path(tr, 'trPr', 'gridBefore'), 'val')) || 0;
    if (col) row.kids.push(el('td', { colspan: Math.min(100, col), class: 'void' }));
    const cells = tr.kids.flatMap((k) => (k.name === 'tc' ? [k] : k.name === 'sdt' ? children(child(k, 'sdtContent'), 'tc') : []));
    for (const tc of cells) {
      const pr = child(tc, 'tcPr');
      const span = Math.min(100, Math.max(1, Number(at(child(pr, 'gridSpan'), 'val')) || 1));
      const merge = child(pr, 'vMerge');
      const above = open.get(col);
      if (merge && at(merge, 'val') !== 'restart' && above) above.props.rowspan = (above.props.rowspan || 1) + 1;
      else {
        const cell = el('td', { colspan: span > 1 ? span : null, style: { 'background-color': color(at(child(pr, 'shd'), 'fill')) } }, blocks(tc, ctx));
        row.kids.push(cell);
        if (merge) open.set(col, cell); else open.delete(col);
      }
      col += span;
    }
    rows.push(row);
  }
  ctx.tight = outer;
  const borders = [child(pr, 'tblBorders'), ...styles.map((s) => child(s.tblPr, 'tblBorders'))].find(Boolean);
  const lined = borders?.kids.some((b) => b.name && !/^(nil|none)$/.test(at(b, 'val') || 'none'));
  const indented = ALIGN[at(child(pr, 'jc'), 'val')];
  return el('div', { class: 'table' + (lined ? ' lined' : ''), style: { 'text-align': indented === 'center' ? 'center' : null } }, [el('table', {}, [el('tbody', {}, rows)])]);
}
