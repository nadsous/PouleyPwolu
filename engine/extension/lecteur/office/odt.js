// OpenDocument texte (.odt) → arbre d'affichage. Styles de content.xml et styles.xml, images internes.
import { parseXml, at, child, children, path, textOf } from '../xml.js';
import { el, color, imageType, plain } from '../vue.js';

const length = (v, max = 600) => { const m = /^(-?[\d.]+)(pt|cm|mm|in|px)$/.exec(v || ''); return m && Number(m[1]) ? Math.max(-max, Math.min(max, m[1] * { pt: 1, cm: 28.35, mm: 2.835, in: 72, px: .75 }[m[2]])) + 'pt' : null; };
const ALIGN = { start: 'left', left: 'left', end: 'right', right: 'right', center: 'center', justify: 'justify' };
const MAX_REPEAT = 1000;

export async function readOdt(zip) {
  const xml = await zip.text('content.xml');
  if (!xml) throw new Error('Ce document est abîmé ou incomplet.');
  const root = child(parseXml(xml), 'document-content');
  const styleText = await zip.text('styles.xml');
  const common = child(styleText ? parseXml(styleText) : null, 'document-styles');
  const ctx = { styles: new Map(), lists: new Map(), images: new Map(), notes: [], skipped: false };
  for (const group of [child(common, 'styles'), child(common, 'automatic-styles'), child(root, 'automatic-styles')]) {
    for (const s of group?.kids || []) {
      if (s.name === 'style') ctx.styles.set(at(s, 'family') + ' ' + at(s, 'name'), s);
      else if (s.name === 'list-style') ctx.lists.set(at(s, 'name'), s);
      else if (s.name === 'default-style') ctx.styles.set(at(s, 'family') + ' ', s);
    }
  }
  for (const name of zip.names) if (name.startsWith('Pictures/') && imageType(name)) ctx.images.set(name, { bytes: await zip.read(name), type: imageType(name) });
  const nodes = blocks(path(root, 'body', 'text'), ctx);
  if (ctx.notes.length) nodes.push(el('hr'), ...ctx.notes);
  return { nodes, note: ctx.skipped ? 'Certains éléments ne s’affichent pas : image distante, dessin ou objet incorporé.' : '' };
}

// Propriétés d'un style, parents compris.
function props(ctx, family, name) {
  const chain = [];
  for (let id = name, i = 0; id && i < 30; i++) { const s = ctx.styles.get(family + ' ' + id); if (!s) break; chain.unshift(s); id = at(s, 'parent-style-name'); }
  const out = {};
  for (const s of chain) for (const p of s.kids) if (/-properties$/.test(p.name || '')) for (const [k, v] of p.attrs) out[k.slice(k.indexOf(':') + 1)] = v;
  return out;
}
const hex = (v) => color((v || '').replace('#', ''));
function wrap(kids, p) {
  if (!kids.length || p.display === 'none') return [];
  let out = kids;
  if (/^(bold|[6-9]00)$/.test(p['font-weight'])) out = [el('b', {}, out)];
  if (/italic|oblique/.test(p['font-style'])) out = [el('i', {}, out)];
  if (p['text-underline-style'] && p['text-underline-style'] !== 'none') out = [el('u', {}, out)];
  if (p['text-line-through-style'] && p['text-line-through-style'] !== 'none') out = [el('s', {}, out)];
  if (/^super/.test(p['text-position'])) out = [el('sup', {}, out)]; else if (/^sub/.test(p['text-position'])) out = [el('sub', {}, out)];
  const style = { color: hex(p.color), 'background-color': hex(p['background-color']), 'font-size': /^-/.test(p['font-size']) ? null : length(p['font-size'], 150), 'text-transform': p['text-transform'] === 'uppercase' ? 'uppercase' : null };
  return Object.values(style).some(Boolean) ? [el('span', { style }, out)] : out;
}

function blocks(parent, ctx) {
  const out = [];
  for (const k of parent?.kids || []) {
    if (k.name === 'h' || k.name === 'p') out.push(...paragraph(k, ctx));
    else if (k.name === 'list') out.push(list(k, ctx, at(k, 'style-name'), 1));
    else if (k.name === 'table') out.push(table(k, ctx));
    else if (k.name === 'section' || k.name === 'index-body' || /^(table-of-content|illustration-index|alphabetical-index|bibliography|index-title)$/.test(k.name)) out.push(...blocks(k, ctx));
    else if (k.name === 'frame') out.push(el('p', {}, frame(k, ctx)));
  }
  return out;
}

function paragraph(node, ctx) {
  const p = props(ctx, 'paragraph', at(node, 'style-name'));
  const level = Math.min(6, Math.max(1, Number(at(node, 'outline-level')) || 1));
  const title = node.name === 'h' ? 'h' + level : at(node, 'style-name') === 'Title' ? 'h1' : 'p';
  const { color: c, 'font-size': size, 'background-color': back, ...rest } = p;
  const style = { 'text-align': ALIGN[p['text-align']], 'margin-left': length(p['margin-left'], 300), 'text-indent': length(p['text-indent'], 200), color: hex(c), 'font-size': length(size, 150), 'background-color': hex(back) };
  if (title !== 'p') delete rest['font-weight'];
  const out = p['break-before'] === 'page' ? [el('hr', { class: 'page' })] : [];
  const kids = inline(node, ctx);
  out.push(el(title, { style }, kids.length ? wrap(kids, rest) : [el('br')]));
  if (p['break-after'] === 'page') out.push(el('hr', { class: 'page' }));
  return out;
}

function inline(node, ctx) {
  const out = [];
  for (const k of node.kids) {
    // Comme en HTML, les blancs du fichier valent une seule espace : les vraies sont des <text:s>.
    if (typeof k === 'string') { const t = k.replace(/[ \t\r\n]+/g, ' '); if (t) out.push(t); continue; }
    switch (k.name) {
      case 'span': out.push(...wrap(inline(k, ctx), props(ctx, 'text', at(k, 'style-name')))); break;
      case 'a': out.push(el('a', { href: at(k, 'href') || '' }, inline(k, ctx))); break;
      case 's': out.push(' '.repeat(Math.min(MAX_REPEAT, Number(at(k, 'c')) || 1))); break;
      case 'tab': out.push('\t'); break;
      case 'line-break': out.push(el('br')); break;
      case 'bookmark': case 'bookmark-start': out.push(el('span', { id: 'm-' + at(k, 'name') })); break;
      case 'frame': out.push(...frame(k, ctx)); break;
      case 'note': {
        const n = ctx.notes.length + 1;
        const slot = el('div', { class: 'note', id: 'note-' + n });
        ctx.notes.push(slot);
        slot.kids = blocks(child(k, 'note-body'), ctx);
        slot.kids[0]?.kids.unshift(el('sup', {}, [String(n)]), ' ');
        out.push(el('sup', {}, [el('a', { href: '#note-' + n }, [String(n)])]));
        break;
      }
      case 'annotation': case 'annotation-end': case 'tracked-changes': case 'change': break;
      default: out.push(...inline(k, ctx)); // champs : date, numéro de page…
    }
  }
  return out;
}

function frame(node, ctx) {
  const image = child(node, 'image');
  const box = child(node, 'text-box');
  if (image) {
    const data = ctx.images.get((at(image, 'href') || '').replace(/^\.\//, ''));
    const alt = textOf(child(node, 'desc')) || textOf(child(node, 'title'));
    if (data) return [el('img', { image: data, alt, style: { width: length(at(node, 'width'), 3000) } })];
    ctx.skipped = true;
    return [el('span', { class: 'missing' }, [alt || 'Image non affichée'])];
  }
  if (box) return [el('span', { class: 'box' }, blocks(box, ctx).flatMap((b, i) => [...(i ? [el('br')] : []), plain(b)]))];
  ctx.skipped = true;
  return [];
}

function list(node, ctx, styleName, level) {
  const def = ctx.lists.get(at(node, 'style-name') || styleName)?.kids.find((k) => at(k, 'level') === String(level));
  const ordered = def?.name === 'list-level-style-number';
  const type = { a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' }[at(def, 'num-format')];
  const items = [];
  for (const item of node.kids) {
    if (item.name !== 'list-item' && item.name !== 'list-header') continue;
    const kids = [];
    for (const k of item.kids) {
      if (k.name === 'list') kids.push(list(k, ctx, at(node, 'style-name') || styleName, Math.min(10, level + 1)));
      else if (k.name === 'p' || k.name === 'h') { if (kids.length) kids.push(el('br')); kids.push(...paragraph(k, ctx).flatMap((b) => b.kids)); }
    }
    items.push(el('li', { style: item.name === 'list-header' ? { 'list-style-type': 'none' } : {} }, kids));
  }
  return el(ordered ? 'ol' : 'ul', { style: { 'list-style-type': type } }, items);
}

function table(node, ctx) {
  const rows = [];
  let lined = false;
  const walk = (n) => {
    for (const k of n.kids) {
      if (/^table-(header-rows|rows|row-group)$/.test(k.name)) walk(k);
      else if (k.name === 'table-row') {
        const cells = [];
        for (const c of k.kids) {
          if (c.name !== 'table-cell') continue; // covered-table-cell : sous une fusion
          const p = props(ctx, 'table-cell', at(c, 'style-name'));
          if ([p.border, p['border-top'], p['border-left'], p['border-bottom']].some((b) => b && b !== 'none')) lined = true;
          const cell = () => el('td', { colspan: span(c, 'number-columns-spanned'), rowspan: span(c, 'number-rows-spanned'), style: { 'background-color': hex(p['background-color']) } }, blocks(c, ctx));
          for (let i = Math.min(100, Number(at(c, 'number-columns-repeated')) || 1); i > 0; i--) cells.push(cell());
        }
        rows.push(el('tr', {}, cells));
      }
    }
  };
  walk(node);
  return el('div', { class: 'table' + (lined ? ' lined' : '') }, [el('table', {}, [el('tbody', {}, rows)])]);
}
const span = (c, name) => { const n = Number(at(c, name)); return n > 1 ? Math.min(1000, n) : null; };
