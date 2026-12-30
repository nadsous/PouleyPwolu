// RTF → arbre d'affichage : groupes, mots de contrôle, couleurs, paragraphes, tableaux simples.
// Images et objets incorporés sont sautés.
import { el } from '../vue.js';

const SKIP = new Set(['fonttbl', 'stylesheet', 'info', 'pict', 'object', 'objdata', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf',
  'fldinst', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'filetbl', 'revtbl', 'pntext', 'pn', 'bkmkstart', 'bkmkend', 'nonshppict', 'footnote', 'annotation', 'atnid', 'atnauthor', 'sp', 'mmathPr', 'nonesttables', 'listpicture']);
const CHARS = { tab: '\t', emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002' };
const PAGES = { 1250: 1, 1251: 1, 1252: 1, 1253: 1, 1254: 1, 1255: 1, 1256: 1, 1257: 1, 1258: 1, 874: 1 };
const NAMES = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 65001: 'utf-8', 10000: 'macintosh' };
const FRESH = { b: false, i: false, u: false, s: false, hidden: false, color: 0, back: 0, size: 24, vert: null };
const MAX_DEPTH = 1000;

export function readRtf(bytes) {
  const src = new TextDecoder('windows-1252').decode(bytes);
  const colors = [];
  const nodes = [];
  let decoder = new TextDecoder('windows-1252');
  let state = { ...FRESH, skip: false, uc: 1, align: null, left: 0, first: 0, table: false, level: 0, dest: '' };
  const stack = [];
  let runs = []; let text = ''; let raw = [];
  let cell = []; let row = []; let table = null;
  let rgb = [0, 0, 0]; let swallow = 0; let skipped = false; let link = null;

  const bytesOut = () => { if (raw.length) { text += decoder.decode(new Uint8Array(raw)); raw = []; } };
  const flush = () => {
    bytesOut();
    if (!text) return;
    const s = state; let kids = [text];
    text = '';
    if (s.hidden) return;
    for (const tag of ['b', 'i', 'u', 's']) if (s[tag]) kids = [el(tag, {}, kids)];
    if (s.vert) kids = [el(s.vert, {}, kids)];
    const style = { color: colors[s.color] || null, 'background-color': colors[s.back] || null, 'font-size': s.size !== 24 ? Math.max(4, Math.min(150, s.size / 2)) + 'pt' : null };
    if (Object.values(style).some(Boolean)) kids = [el('span', { style }, kids)];
    if (link) kids = [el('a', { href: link }, kids)];
    runs.push(...kids);
  };
  const paragraph = (force) => {
    flush();
    if (!runs.length && !force) return;
    const level = state.level >= 1 && state.level <= 6 && runs.length ? state.level : 0;
    const node = el(level ? 'h' + level : 'p', { style: { 'text-align': state.align, 'margin-left': state.left > 0 ? Math.min(300, state.left / 20) + 'pt' : null, 'text-indent': state.first ? Math.max(-200, Math.min(200, state.first / 20)) + 'pt' : null } }, runs.length ? runs : [el('br')]);
    runs = [];
    if (state.table) cell.push(node); else { table = null; nodes.push(node); }
  };
  const put = (c) => { if (swallow > 0) swallow--; else if (!state.skip) { bytesOut(); text += c; } };
  const set = (key, value) => { if (state[key] !== value) { flush(); state[key] = value; } };

  const word = (name, arg) => {
    const on = arg !== 0;
    if (SKIP.has(name)) { if (/^(pict|object)$/.test(name)) skipped = true; state.skip = true; state.dest = name; return; }
    if (name === 'colortbl') { state.dest = 'colors'; return; }
    if (state.dest === 'colors') { const i = ['red', 'green', 'blue'].indexOf(name); if (i >= 0) rgb[i] = Math.max(0, Math.min(255, arg || 0)); return; }
    if (state.skip) return;
    if (CHARS[name]) { put(CHARS[name]); return; }
    switch (name) {
      case 'par': case 'sect': paragraph(true); break;
      case 'line': flush(); runs.push(el('br')); break;
      case 'page': paragraph(false); if (!state.table) nodes.push(el('hr', { class: 'page' })); break;
      case 'pard': flush(); Object.assign(state, { align: null, left: 0, first: 0, table: false, level: 0 }); break;
      case 'plain': flush(); Object.assign(state, FRESH); break;
      case 'b': case 'i': set(name, on); break;
      case 'ul': case 'uldb': case 'uld': case 'ulw': case 'ulth': set('u', on); break;
      case 'ulnone': set('u', false); break;
      case 'strike': case 'striked': set('s', on); break;
      case 'v': set('hidden', on); break;
      case 'super': set('vert', on ? 'sup' : null); break;
      case 'sub': set('vert', on ? 'sub' : null); break;
      case 'nosupersub': set('vert', null); break;
      case 'cf': set('color', arg || 0); break;
      case 'highlight': case 'cb': case 'chcbpat': set('back', arg || 0); break;
      case 'fs': set('size', arg || 24); break;
      case 'ql': state.align = null; break;
      case 'qc': state.align = 'center'; break;
      case 'qr': state.align = 'right'; break;
      case 'qj': state.align = 'justify'; break;
      case 'li': state.left = arg || 0; break;
      case 'fi': state.first = arg || 0; break;
      case 'outlinelevel': state.level = (arg || 0) + 1; break;
      case 'intbl': state.table = true; break;
      case 'cell': state.table = true; paragraph(false); row.push(el('td', {}, cell)); cell = []; break;
      case 'row': {
        if (!table) { table = el('tbody'); nodes.push(el('div', { class: 'table lined' }, [el('table', {}, [table])])); }
        if (row.length) table.kids.push(el('tr', {}, row));
        row = []; cell = [];
        break;
      }
      case 'uc': state.uc = Math.max(0, Math.min(20, arg ?? 1)); break;
      case 'u': swallow = 0; put(String.fromCharCode((arg || 0) & 0xffff)); swallow = state.uc; break;
      case 'ansicpg': try { decoder = new TextDecoder(PAGES[arg] ? 'windows-' + arg : NAMES[arg] || 'windows-1252'); } catch {} break;
      case 'mac': decoder = new TextDecoder('macintosh'); break;
      default:
    }
  };

  const token = /\\([a-z]+)(-?\d+)? ?|\\'([\da-f]{2})|\\([^a-z])|([{}])|([\r\n]+)|([^\\{}\r\n]+)/gi;
  for (let m; (m = token.exec(src));) {
    const [, name, arg, hex, symbol, brace, , chunk] = m;
    if (brace === '{') {
      flush();
      if (stack.push([{ ...state }, link]) > MAX_DEPTH) throw new Error('Ce document est trop imbriqué.');
      swallow = 0;
    } else if (brace === '}') {
      flush();
      if (!stack.length) break;
      const before = state;
      [state, link] = stack.pop();
      // La mise en forme de paragraphe survit au groupe tant que le paragraphe n'est pas fini.
      if (!before.skip && !before.dest) for (const k of ['align', 'left', 'first', 'table', 'level']) state[k] = before[k];
      swallow = 0;
    } else if (name) {
      if (name === 'bin') { token.lastIndex += Math.max(0, Number(arg) || 0); continue; }
      if (name === 'fldinst') { const target = /HYPERLINK\s+"([^"\\]+)"/i.exec(src.slice(token.lastIndex, token.lastIndex + 2000).split('}')[0]); if (target && stack.length) { flush(); stack[stack.length - 1][1] = target[1]; } }
      word(name, arg === undefined ? undefined : Number(arg));
    } else if (hex) {
      if (swallow > 0) swallow--; else if (!state.skip) raw.push(parseInt(hex, 16));
    } else if (symbol) {
      if (symbol === '*') { const next = /^\\([a-z]+)/i.exec(src.slice(token.lastIndex, token.lastIndex + 40))?.[1]; if (next !== 'fldinst' && next !== 'shppict') { state.skip = true; state.dest = '*'; } }
      else if (symbol === '~') put('\u00a0'); else if (symbol === '_') put('\u2011'); else if (symbol === '-') put('\u00ad');
      else if (symbol === '\n' || symbol === '\r') word('par'); else put(symbol);
    } else if (chunk) {
      if (state.dest === 'colors') { for (const c of chunk) if (c === ';') { colors.push(colors.length ? '#' + rgb.map((x) => x.toString(16).padStart(2, '0')).join('') : null); rgb = [0, 0, 0]; } continue; }
      if (state.skip) continue;
      const rest = swallow ? chunk.slice(swallow) : chunk;
      swallow = Math.max(0, swallow - chunk.length);
      if (rest) { bytesOut(); text += rest; }
    }
  }
  state.table = false;
  paragraph(false);
  return { nodes, note: skipped ? 'Les images et les objets de ce document ne s’affichent pas.' : '' };
}
