// Affichage du JSON pour les développeurs : arbre en couleurs (thème One Dark, comme
// le mode Code des réglages), nœuds repliables, liens cliquables, chemins copiables,
// et coloration d'un texte JSON brut (éditeur des réglages).
// Utilisé par content/json-viewer.js, les réglages (pouley.json) et pages/json.html.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PouleyJson = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const CSS = `
.jv { --jv-key: #e06c75; --jv-str: #98c379; --jv-num: #d19a66; --jv-kw: #c678dd; --jv-null: #56b6c2; --jv-pn: #abb2bf; --jv-cm: #7f848e;
  --jv-sel: rgba(254, 113, 70, 0.16); --jv-hit: rgba(255, 225, 0, 0.28); --jv-guide: rgba(171, 178, 191, 0.12);
  font: 13px/1.75 'JetBrains Mono', ui-monospace, Consolas, monospace; color: var(--jv-pn); }
.jv.light { --jv-key: #e45649; --jv-str: #50a14f; --jv-num: #986801; --jv-kw: #a626a4; --jv-null: #0184bc; --jv-pn: #383a42; --jv-cm: #a0a1a7; --jv-guide: rgba(56, 58, 66, 0.12); }
.jv ul { list-style: none; margin: 0; padding: 0 0 0 18px; border-left: 1px solid var(--jv-guide); }
.jv > ul { border: 0; padding: 0; }
.jv li { position: relative; white-space: pre-wrap; word-break: break-word; }
.jv .jr { border-radius: 4px; padding: 0 4px; margin-left: -4px; }
.jv .jr:hover { background: var(--jv-sel); }
.jv .tg { cursor: pointer; user-select: none; display: inline-block; width: 14px; margin-left: -16px; color: var(--jv-cm); text-align: center; }
.jv .tg::before { content: '▾'; }
.jv li.shut > .jr .tg::before { content: '▸'; }
.jv li.shut > ul { display: none; }
.jv li:not(.shut) > .jr .more { display: none; }
.jv li.shut > .end { display: none; }
.jv .k { color: var(--jv-key); cursor: pointer; }
.jv .s { color: var(--jv-str); }
.jv .n { color: var(--jv-num); }
.jv .b { color: var(--jv-kw); }
.jv .z { color: var(--jv-null); font-style: italic; }
.jv .p { color: var(--jv-pn); }
.jv .more { color: var(--jv-cm); font-style: italic; cursor: pointer; }
.jv .cnt { color: var(--jv-cm); font-size: 11px; margin-left: 8px; user-select: none; }
.jv a.s { text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--jv-str) 45%, transparent); text-underline-offset: 3px; }
.jv .hit { background: var(--jv-hit); border-radius: 3px; }
.jv .gone { display: none; }
`;

  // Un nombre que JavaScript arrondirait garde son texte d'origine (JSON.rawJSON) : il s'affiche
  // et se copie tel quel.
  const isRaw = (v) => !!JSON.isRawJSON && JSON.isRawJSON(v);
  const type = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : isRaw(v) ? 'number' : typeof v);
  const show = (v) => (isRaw(v) ? v.rawJSON : String(v));
  const isUrl = (s) => /^(https?:\/\/|pouley:\/\/|chrome-extension:\/\/)[^\s"]+$/.test(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const quote = (s) => JSON.stringify(s);

  // Arbre : chaque nœud garde son chemin (data-path), pour le copier d'un clic sur la clé.
  function render(value, { light = false, collapseAfter = 3, onPath } = {}) {
    const box = el('div', 'jv' + (light ? ' light' : ''));
    const top = el('ul');
    top.append(node(undefined, value, '$', 0, true));
    box.append(top);

    function scalar(v) {
      const t = type(v);
      if (t === 'string') {
        if (isUrl(v)) { const a = el('a', 's', quote(v)); a.href = v; a.target = '_blank'; a.rel = 'noreferrer'; return a; }
        return el('span', 's', quote(v));
      }
      if (t === 'number') return el('span', 'n', show(v));
      if (t === 'boolean') return el('span', 'b', String(v));
      return el('span', 'z', 'null');
    }

    function node(key, v, path, depth, last) {
      const li = el('li');
      li.dataset.path = path;
      const row = el('div', 'jr');
      const t = type(v);
      const comma = last ? '' : ',';
      if (key !== undefined) {
        const k = el('span', 'k', typeof key === 'number' ? '' : quote(key));
        if (typeof key === 'number') k.className = 'p';
        else {
          k.title = 'Copier le chemin ' + path;
          k.addEventListener('click', () => { if (onPath) onPath(path); });
          row.append(k, el('span', 'p', ': '));
        }
      }
      if (t !== 'object' && t !== 'array') {
        row.append(scalar(v), el('span', 'p', comma));
        li.append(row);
        return li;
      }
      const entries = t === 'array' ? v.map((x, i) => [i, x]) : Object.entries(v);
      const [open, close] = t === 'array' ? ['[', ']'] : ['{', '}'];
      if (!entries.length) {
        row.append(el('span', 'p', open + close + comma));
        li.append(row);
        return li;
      }
      const tg = el('span', 'tg');
      tg.addEventListener('click', () => li.classList.toggle('shut'));
      row.prepend(tg);
      const more = el('span', 'more', ' … ');
      more.addEventListener('click', () => li.classList.remove('shut'));
      row.append(el('span', 'p', open), more, el('span', 'cnt', t === 'array' ? entries.length + ' élément' + (entries.length > 1 ? 's' : '') : entries.length + ' clé' + (entries.length > 1 ? 's' : '')));
      // Replié : la fermeture s'affiche sur la même ligne.
      more.textContent = ' … ' + close + comma;
      const ul = el('ul');
      entries.forEach(([k, x], i) => ul.append(node(k, x, t === 'array' ? `${path}[${k}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}[${quote(k)}]`, depth + 1, i === entries.length - 1)));
      li.append(row, ul, el('div', 'p end', close + comma));
      if (depth >= collapseAfter) li.classList.add('shut');
      return li;
    }
    return box;
  }

  function setAll(box, open) {
    for (const li of box.querySelectorAll('li')) if (li.querySelector(':scope > ul')) li.classList.toggle('shut', !open);
  }

  // Filtre : garde les lignes dont la clé ou la valeur contient le texte, et leurs parents.
  function filter(box, text) {
    const q = String(text || '').trim().toLowerCase();
    for (const h of box.querySelectorAll('.hit')) h.classList.remove('hit');
    for (const li of box.querySelectorAll('li')) li.classList.remove('gone');
    if (!q) return 0;
    let n = 0;
    const lis = [...box.querySelectorAll('li')];
    const keep = new Set();
    for (const li of lis) {
      const row = li.querySelector(':scope > .jr');
      const hit = [...row.querySelectorAll('.k, .s, .n, .b, .z')].filter((x) => x.textContent.toLowerCase().includes(q));
      if (!hit.length) continue;
      n++;
      hit.forEach((x) => x.classList.add('hit'));
      for (let p = li; p && p.tagName === 'LI'; p = p.parentElement.closest('li')) { keep.add(p); p.classList.remove('shut'); }
      for (const d of li.querySelectorAll('li')) keep.add(d);
    }
    for (const li of lis) if (!keep.has(li)) li.classList.add('gone');
    return n;
  }

  // Coloration d'un texte JSON brut (HTML échappé) : pour l'éditeur des réglages.
  function highlight(text) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return String(text).replace(/("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b|([{}[\],:])|([^"\d{}[\],:tfn-]+|.)/g,
      (m, str, colon, num, bool, nul, pn, other) => {
        if (str) return colon ? `<span class="k">${esc(str)}</span><span class="p">${colon}</span>` : `<span class="s">${esc(str)}</span>`;
        if (num) return `<span class="n">${num}</span>`;
        if (bool) return `<span class="b">${bool}</span>`;
        if (nul) return `<span class="z">${nul}</span>`;
        if (pn) return `<span class="p">${pn}</span>`;
        return esc(other || m);
      });
  }

  // Erreur de JSON.parse avec sa ligne et sa colonne, en français.
  function parseError(text) {
    try { JSON.parse(text); return null; } catch (err) {
      const m = /position (\d+)/.exec(err.message);
      let line = null;
      let col = null;
      if (m) {
        const before = text.slice(0, Number(m[1]));
        line = before.split('\n').length;
        col = before.length - before.lastIndexOf('\n');
      }
      return { message: err.message, line, col };
    }
  }

  // JSON.parse sans perte sur les grands nombres. La fonction de relecture coûte cher : elle ne
  // sert que si le texte contient un nombre assez long pour être arrondi.
  function parse(text) {
    if (!JSON.rawJSON || !/\d[\d.]{15}|\d[eE]\+?\d{3}/.test(text)) return JSON.parse(text);
    return JSON.parse(text, (key, v, ctx) => {
      if (typeof v !== 'number' || !ctx || !ctx.source || String(v) === ctx.source) return v;
      const long = ctx.source.replace(/[eE].*/, '').replace(/\D/g, '').replace(/^0+/, '').length > 15;
      return long || !Number.isFinite(v) ? JSON.rawJSON(ctx.source) : v;
    });
  }

  // JSON Lines : une valeur par ligne. Les lignes fausses sont signalées, pas les autres masquées.
  function parseLines(text) {
    const values = [];
    const errors = [];
    text.replace(/^\uFEFF/, '').split('\n').forEach((line, i) => {
      if (!line.trim()) return;
      try { values.push(parse(line)); } catch { errors.push({ line: i + 1, text: line.trim().slice(0, 200) }); }
    });
    return { values, errors };
  }

  // Texte d'une page → { data, lines, errors }, ou null si ce n'est pas du JSON.
  function read(text, { lines = false } = {}) {
    if (!lines) {
      if (!/^\s*[[{]/.test(text)) return null;
      try { return { data: parse(text), lines: false, errors: [] }; } catch {}
      if (!/\n\s*\S/.test(text)) return null;
    }
    const { values, errors } = parseLines(text);
    // Sans l'extension .jsonl, il faut une majorité de lignes valides.
    if (!values.length || (!lines && (values.length < 2 || values.length <= errors.length))) return null;
    return { data: values, lines: true, errors };
  }

  const step = (path, k) => (typeof k === 'number' ? `${path}[${k}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}[${quote(k)}]`);
  const isObj = (v) => type(v) === 'object';
  const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

  // Différences entre deux valeurs : [{ sign: '+' | '−' | '~', path, before, after }].
  // Les listes d'objets sont rapprochées par « id » quand il est unique, sinon par position,
  // après avoir retiré le début et la fin identiques : un ajout ne décale pas tout le reste.
  function diff(before, after) {
    const out = [];
    const add = (sign, path, a, b) => out.push({ sign, path, before: a, after: b });
    const ids = (list) => {
      if (!list.length || !list.every((x) => isObj(x) && Object.hasOwn(x, 'id') && ['number', 'string'].includes(type(x.id)))) return null;
      const map = new Map(list.map((x, i) => [JSON.stringify(x.id), i]));
      return map.size === list.length ? map : null;
    };
    const walk = (a, b, path) => {
      const t = type(a);
      if (t !== type(b) || (t !== 'object' && t !== 'array')) { if (!same(a, b)) add('~', path, a, b); return; }
      if (t === 'object') {
        for (const k of Object.keys(a)) if (!Object.hasOwn(b, k)) add('−', step(path, k), a[k]);
        for (const k of Object.keys(b)) {
          if (Object.hasOwn(a, k)) walk(a[k], b[k], step(path, k));
          else add('+', step(path, k), undefined, b[k]);
        }
        return;
      }
      const from = ids(a);
      const to = from && ids(b);
      if (to) {
        for (const [id, i] of from) if (!to.has(id)) add('−', step(path, i), a[i]);
        for (const [id, i] of to) {
          if (from.has(id)) walk(a[from.get(id)], b[i], step(path, i));
          else add('+', step(path, i), undefined, b[i]);
        }
        return;
      }
      let start = 0;
      while (start < a.length && start < b.length && same(a[start], b[start])) start++;
      let end = 0;
      while (end < a.length - start && end < b.length - start && same(a[a.length - 1 - end], b[b.length - 1 - end])) end++;
      const common = Math.min(a.length, b.length) - end;
      for (let i = start; i < common; i++) walk(a[i], b[i], step(path, i));
      for (let i = Math.max(start, common); i < a.length - end; i++) add('−', step(path, i), a[i]);
      for (let i = Math.max(start, common); i < b.length - end; i++) add('+', step(path, i), undefined, b[i]);
    };
    walk(before, after, '$');
    return out;
  }

  // Type TypeScript déduit d'une valeur. Une clé absente de certains éléments est facultative.
  function typescript(value, name = 'Reponse') {
    const blank = () => ({ kinds: new Set(), objects: 0, keys: new Map(), item: null });
    const learn = (s, v) => {
      const t = type(v);
      if (t === 'object') {
        s.objects++;
        for (const [k, x] of Object.entries(v)) {
          if (!s.keys.has(k)) s.keys.set(k, { seen: 0, shape: blank() });
          const key = s.keys.get(k);
          key.seen++;
          learn(key.shape, x);
        }
      } else if (t === 'array') {
        s.item ||= blank();
        for (const x of v) learn(s.item, x);
      } else s.kinds.add(t);
      return s;
    };
    const kinds = (s, pad) => {
      const parts = [];
      if (s.objects) {
        const inner = pad + '  ';
        const lines = [...s.keys].map(([k, { seen, shape }]) =>
          `${inner}${/^[A-Za-z_$][\w$]*$/.test(k) ? k : quote(k)}${seen < s.objects ? '?' : ''}: ${write(shape, inner)};\n`);
        parts.push(lines.length ? `{\n${lines.join('')}${pad}}` : 'Record<string, never>');
      }
      if (s.item) {
        const item = kinds(s.item, pad);
        parts.push(item.length === 1 ? item[0] + '[]' : `Array<${item.join(' | ')}>`);
      }
      for (const k of ['string', 'number', 'boolean', 'null']) if (s.kinds.has(k)) parts.push(k);
      return parts.length ? parts : ['unknown'];
    };
    const write = (s, pad) => kinds(s, pad).join(' | ');
    return `export type ${name} = ${write(learn(blank(), value), '')};\n`;
  }

  // Liste d'objets → colonnes et lignes, ou null.
  function table(value) {
    if (!Array.isArray(value) || !value.length || !value.every(isObj)) return null;
    const columns = [...new Set(value.flatMap((o) => Object.keys(o)))];
    return columns.length ? { columns, rows: value } : null;
  }
  const cell = (o, k) => {
    if (!Object.hasOwn(o, k) || o[k] === null) return '';
    const t = type(o[k]);
    return t === 'object' || t === 'array' ? JSON.stringify(o[k]) : show(o[k]);
  };

  // CSV (RFC 4180). Un texte qui commence par = + - @ serait lu comme une formule par un
  // tableur : une apostrophe le neutralise. Les vrais nombres négatifs restent des nombres.
  function csv({ columns, rows }) {
    const field = (text, number) => {
      const safe = !number && /^\s*[=+\-@]|^[\t\r]/.test(text) ? "'" + text : text;
      return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
    };
    return [columns.map((c) => field(c)), ...rows.map((o) => columns.map((c) => field(cell(o, c), type(o[c]) === 'number')))]
      .map((line) => line.join(',')).join('\r\n') + '\r\n';
  }

  return { CSS, render, setAll, filter, highlight, parseError, parse, read, diff, typescript, table, cell, csv };
});
