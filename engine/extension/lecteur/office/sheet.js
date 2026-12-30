// Tableurs (.xlsx, .ods, .csv, .tsv) → { sheets: [{ name, rows, more }] }. Aucune formule n'est
// calculée : seules les valeurs enregistrées sont lues. rows : [[{ text, num, span, down }]].
import { parseXml, at, child, children, path, find, textOf } from '../xml.js';

export const MAX_ROWS = 10000;
const MAX_COLS = 500;
const MAX_CELLS = 200000;
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 10 });
const pad = (n) => String(n).padStart(2, '0');
const broken = () => new Error('Ce tableur est abîmé ou incomplet.');

// Numéro de série d'Excel → date. Le 29 février 1900 d'Excel n'existe pas.
export function serialDate(serial, format, base1904) {
  const days = Math.floor(serial);
  const secs = Math.round((serial - days) * 86400);
  const day = new Date(Date.UTC(base1904 ? 1904 : 1899, base1904 ? 0 : 11, base1904 ? 1 : serial < 60 ? 31 : 30) + days * 864e5 + secs * 1000);
  if (Number.isNaN(day.getTime())) return String(serial);
  const date = `${pad(day.getUTCDate())}/${pad(day.getUTCMonth() + 1)}/${day.getUTCFullYear()}`;
  const time = `${pad(day.getUTCHours())}:${pad(day.getUTCMinutes())}`;
  return format === 'time' ? time : format === 'both' ? date + ' ' + time : date;
}
// Genre d'un format de nombre : 'date', 'time', 'both', 'percent' ou ''.
export function formatKind(id, code) {
  if (!code) return id >= 14 && id <= 17 ? 'date' : id === 22 ? 'both' : (id >= 18 && id <= 21) || (id >= 45 && id <= 47) ? 'time' : id === 9 || id === 10 ? 'percent' : '';
  const c = code.replace(/"[^"]*"|\\.|\[(?!h|m|s)[^\]]*\]/gi, '').split(';')[0].toLowerCase();
  if (c.includes('%')) return 'percent';
  if (/general|standard/.test(c)) return '';
  const day = /[dy]|m{3,}/.test(c) || (/m/.test(c) && !/[hs]/.test(c));
  const time = /[hs]/.test(c);
  return day && time ? 'both' : day ? 'date' : time ? 'time' : '';
}
const show = (n, kind, old) => (kind === 'percent' ? number.format(Math.round(n * 1e6) / 1e4) + ' %' : kind ? serialDate(n, kind, old) : number.format(n));
const column = (ref) => { let n = 0; for (const c of /^[A-Z]+/i.exec(ref || '')?.[0].toUpperCase() || '') n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };

export async function readXlsx(zip) {
  const book = await zip.text('xl/workbook.xml');
  if (!book) throw broken();
  const workbook = child(parseXml(book), 'workbook');
  const old = /^(1|true)$/.test(at(child(workbook, 'workbookPr'), 'date1904'));
  const xml = async (name) => { const t = await zip.text(name); return t ? parseXml(t) : null; };
  const rels = new Map(children(child(await xml('xl/_rels/workbook.xml.rels'), 'Relationships'), 'Relationship')
    .filter((r) => at(r, 'TargetMode') !== 'External').map((r) => { const t = at(r, 'Target') || ''; return [at(r, 'Id'), t.startsWith('/') ? t.slice(1) : 'xl/' + t]; }));
  const strings = children(child(await xml('xl/sharedStrings.xml'), 'sst'), 'si').map(rich);
  const styles = child(await xml('xl/styles.xml'), 'styleSheet');
  const codes = new Map(children(child(styles, 'numFmts'), 'numFmt').map((f) => [at(f, 'numFmtId'), at(f, 'formatCode')]));
  const kinds = children(child(styles, 'cellXfs'), 'xf').map((x) => formatKind(Number(at(x, 'numFmtId')), codes.get(at(x, 'numFmtId'))));
  const budget = { cells: MAX_CELLS };
  const sheets = [];
  for (const s of children(child(workbook, 'sheets'), 'sheet')) {
    if (/hidden/i.test(at(s, 'state') || '')) continue;
    const root = child(await xml(rels.get(at(s, 'r:id') ?? at(s, 'id'))), 'worksheet');
    if (!root) continue; // feuille de graphique
    const grid = []; let more = false;
    for (const r of children(child(root, 'sheetData'), 'row')) {
      const y = at(r, 'r') ? Number(at(r, 'r')) - 1 : grid.length;
      if (!(y >= 0 && y < MAX_ROWS) || budget.cells <= 0) { more = true; continue; }
      const row = grid[y] = [];
      for (const c of children(r, 'c')) {
        const x = at(c, 'r') ? column(at(c, 'r')) : row.length;
        if (!(x >= 0 && x < MAX_COLS)) { more = true; continue; }
        const t = at(c, 't'); const v = textOf(child(c, 'v'));
        if (t === 's') row[x] = { text: strings[v] ?? '' };
        else if (t === 'inlineStr') row[x] = { text: rich(child(c, 'is')) };
        else if (t === 'b') row[x] = { text: v === '1' ? 'VRAI' : 'FAUX' };
        else if (t === 'str' || t === 'e' || t === 'd') row[x] = { text: v };
        else if (v !== '') row[x] = Number.isFinite(Number(v)) ? { text: show(Number(v), kinds[at(c, 's')] || '', old), num: true } : { text: v };
        budget.cells--;
      }
    }
    for (const m of children(child(root, 'mergeCells'), 'mergeCell')) {
      const [a, b] = (at(m, 'ref') || '').split(':'); if (!b) continue;
      merge(grid, Number(/\d+/.exec(a)?.[0]) - 1, column(a), Number(/\d+/.exec(b)?.[0]) - 1, column(b));
    }
    sheets.push(finish(at(s, 'name') || 'Feuille', grid, more));
  }
  if (!sheets.length) throw broken();
  return { sheets, note: '' };
}
const rich = (si) => (si ? si.kids.map((k) => (k.name === 't' ? textOf(k) : k.name === 'r' ? textOf(child(k, 't')) : '')).join('') : '');

function merge(grid, y1, x1, y2, x2) {
  if (!(y1 >= 0 && x1 >= 0 && y2 >= y1 && x2 >= x1) || y1 >= grid.length || x1 >= MAX_COLS) return;
  y2 = Math.min(y2, grid.length - 1); x2 = Math.min(x2, MAX_COLS - 1);
  const top = ((grid[y1] ||= [])[x1] ||= { text: '' });
  if (top.hidden) return;
  if (x2 > x1) top.span = x2 - x1 + 1;
  if (y2 > y1) top.down = y2 - y1 + 1;
  for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) if (y !== y1 || x !== x1) (grid[y] ||= [])[x] = { hidden: true };
}

// Retire les lignes et colonnes vides de la fin, et bouche les trous.
function finish(name, grid, more) {
  let height = 0; let width = 0;
  grid.forEach((row, y) => row.forEach((c, x) => { if (c && (c.text || c.hidden || c.span || c.down)) { height = Math.max(height, y + 1); width = Math.max(width, x + 1); } }));
  const full = width * height <= MAX_CELLS; // quadrillage complet, sauf pour une très grande feuille
  return { name, width, more, rows: Array.from({ length: height }, (_, y) => Array.from({ length: full ? width : Math.min(width, grid[y]?.length || 0) }, (_, x) => grid[y]?.[x] || { text: '' })) };
}

export async function readOds(zip) {
  const xml = await zip.text('content.xml');
  const book = path(parseXml(xml || ''), 'document-content', 'body', 'spreadsheet');
  if (!book) throw broken();
  const budget = { cells: MAX_CELLS };
  const sheets = children(book, 'table').map((t) => {
    const grid = []; const merges = []; let more = false; let y = 0;
    const walk = (node) => {
      for (const r of node.kids) {
        if (/^table-(header-rows|rows|row-group)$/.test(r.name)) { walk(r); continue; }
        if (r.name !== 'table-row') continue;
        const times = Math.max(1, Number(at(r, 'number-rows-repeated')) || 1);
        const row = []; let x = 0;
        for (const c of r.kids) {
          if (c.name !== 'table-cell' && c.name !== 'covered-table-cell') continue;
          const n = Math.max(1, Number(at(c, 'number-columns-repeated')) || 1);
          const cell = odsCell(c);
          const [across, down] = [Number(at(c, 'number-columns-spanned')) || 1, Number(at(c, 'number-rows-spanned')) || 1];
          if (cell.text || across > 1 || down > 1) {
            for (let i = 0; i < n && x + i < MAX_COLS; i++) row[x + i] = { ...cell };
            if (x + n > MAX_COLS) more = true;
            if (across > 1 || down > 1) merges.push([y, x, y + down - 1, x + across - 1]);
          }
          x += n;
        }
        if (row.length) {
          for (let i = 0; i < times; i++) { if (y + i >= MAX_ROWS || (budget.cells -= row.length) < 0) { more = true; break; } grid[y + i] = row.map((c) => ({ ...c })); }
        }
        y += times;
      }
    };
    walk(t);
    for (const m of merges) merge(grid, ...m);
    return finish(at(t, 'name') || 'Feuille', grid, more);
  });
  if (!sheets.length) throw broken();
  return { sheets, note: '' };
}
function odsCell(c) {
  const type = at(c, 'value-type');
  const text = children(c, 'p').map(spaced).join('\n');
  if (text) return { text, num: /^(float|percentage|currency|date|time)$/.test(type) };
  const v = at(c, 'value');
  return type === 'float' && v ? { text: number.format(Number(v)), num: true } : { text: at(c, 'date-value') || at(c, 'string-value') || '' };
}
const spaced = (n) => (typeof n === 'string' ? n : n.name === 's' ? ' '.repeat(Math.min(1000, Number(at(n, 'c')) || 1)) : n.name === 'annotation' ? '' : n.kids.map(spaced).join(''));

// CSV : séparateur deviné sur la première ligne, guillemets et retours à la ligne dans les cellules.
export function readCsv(text, name) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  let sep = /\.tsv$/i.test(name) ? '\t' : null;
  const told = /^sep=(.)\r?\n/i.exec(text);
  if (told) { sep = told[1]; text = text.slice(told[0].length); }
  if (!sep) {
    const count = { ';': 0, ',': 0, '\t': 0, '|': 0 }; let quoted = false;
    for (const c of text.slice(0, 20000)) { if (c === '"') quoted = !quoted; else if (!quoted && c === '\n') break; else if (!quoted && c in count) count[c]++; }
    sep = Object.keys(count).reduce((a, b) => (count[b] > count[a] ? b : a));
  }
  const grid = []; let row = []; let i = 0; let cells = 0;
  const cell = (t) => { t = t.replaceAll('\r\n', '\n'); if (row.length < MAX_COLS) { row.push({ text: t, num: /^-?[\d\s\u00a0\u202f]*[.,]?\d+\s?[%€$]?$/.test(t) }); cells++; } };
  const end = () => { grid.push(row); row = []; };
  while (i < text.length && grid.length < MAX_ROWS && cells < MAX_CELLS) {
    let value = '';
    if (text[i] === '"') {
      i++;
      for (;;) {
        const q = text.indexOf('"', i);
        if (q < 0) { value += text.slice(i); i = text.length; break; }
        value += text.slice(i, q); i = q + 1;
        if (text[i] !== '"') break;
        value += '"'; i++;
      }
    }
    const from = i;
    while (i < text.length && text[i] !== sep && text[i] !== '\n' && text[i] !== '\r') i++;
    cell(value + text.slice(from, i));
    if (text[i] === sep) { i++; if (i === text.length) cell(''); continue; }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    end();
  }
  if (row.length) end();
  return { sheets: [finish(name.replace(/\.\w+$/, ''), grid, i < text.length)], note: '' };
}
