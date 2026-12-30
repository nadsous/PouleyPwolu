// Visionneuse JSON : une page qui renvoie du JSON (API, fichier .json) s'affiche en
// arbre coloré, repliable, avec recherche, chemins copiables, tableau, vue brute / formatée
// et comparaison avec une réponse gardée. JSON Lines (.jsonl, .ndjson) compris.
// Réglage « Visionneuse JSON » (Paramètres › Développeurs).
(async () => {
  if (window.top !== window) return;
  const ctype = document.contentType || '';
  const pre = document.body && document.body.children.length === 1 && document.body.firstElementChild.tagName === 'PRE' ? document.body.firstElementChild : null;
  if (!/json/i.test(ctype) && !(pre && /^text\/plain/i.test(ctype))) return;
  const raw = (pre || document.body).textContent;
  const named = /\.(jsonl|ndjson)$/i.test(location.pathname);
  if (!raw || (!named && !/^\s*[[{]/.test(raw))) return;
  try {
    const { state } = await chrome.storage.local.get('state');
    if (state && state.settings && state.settings.jsonViewer === false) return;
  } catch {}

  const J = self.PouleyJson;
  const MAX = 8 * 1024 * 1024;
  const weight = (n) => (n > 1024 * 1024 ? (n / 1048576).toFixed(1).replace('.', ',') + ' Mo' : n > 1024 ? Math.round(n / 1024) + ' Ko' : n + ' o');
  if (raw.length > MAX) {
    // Trop grand : la page reste telle quelle, avec la raison.
    if (!/json/i.test(ctype) && !/\.(json|jsonl|ndjson)$/i.test(location.pathname)) return;
    const note = document.createElement('div');
    const inner = note.attachShadow({ mode: 'closed' });
    const p = document.createElement('p');
    p.setAttribute('role', 'note');
    p.style.cssText = 'margin: 0 0 12px; padding: 10px 14px; border-radius: 8px; background: #1b1b1e; color: #f4f4f5; font: 13px/1.5 system-ui, sans-serif';
    p.textContent = `Réponse de ${weight(raw.length)} affichée telle quelle. La visionneuse JSON s’arrête à 8 Mo pour ne pas bloquer l’onglet.`;
    inner.append(p);
    document.body.prepend(note);
    return;
  }
  const doc = J.read(raw, { lines: named });
  if (!doc) return;
  const { data, lines, errors } = doc;
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  // Polices de PouleyPwolu (ressources accessibles aux pages, voir manifest.json).
  const font = (name, file, weight) => `@font-face { font-family: '${name}'; src: url('${chrome.runtime.getURL('sidebar/' + file)}'); font-weight: ${weight}; }`;
  const fonts = document.createElement('style');
  fonts.textContent = font('Onest', 'Onest-Regular.ttf', 400) + font('Onest', 'Onest-SemiBold.ttf', '600 700') + font('JetBrains Mono', 'JetBrainsMono-Regular.ttf', 400);
  (document.head || document.documentElement).append(fonts);
  style.textContent = J.CSS + `
    :host { all: initial; }
    .wrap { position: fixed; inset: 0; display: flex; flex-direction: column; background: #16161a; color: #c9c9d0; font: 13px 'Onest', system-ui, sans-serif; }
    .bar { display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,.08); background: #1b1b1e; flex-wrap: wrap; }
    .bar b { color: #ffe100; font-weight: 600; margin-right: 6px; }
    .bar .meta { color: #8b8b95; font: 12px 'JetBrains Mono', monospace; margin-right: auto; }
    .seg { display: inline-flex; background: #26262a; border-radius: 8px; padding: 2px; }
    button { all: unset; cursor: pointer; padding: 5px 10px; border-radius: 6px; color: #c9c9d0; font: 600 12px 'Onest', system-ui, sans-serif; transition: transform .14s cubic-bezier(.23,1,.32,1); }
    button:active { transform: scale(.97); }
    button:focus-visible { box-shadow: 0 0 0 2px rgba(255,225,0,.5); }
    @media (hover: hover) and (pointer: fine) { button:hover { background: rgba(255,255,255,.08); } }
    [hidden] { display: none !important; }
    .seg button.on { background: #ffe100; color: #17140a; }
    input { all: unset; width: 170px; padding: 5px 10px; border-radius: 6px; background: #26262a; color: #f4f4f5; font: 12px 'JetBrains Mono', monospace; }
    input:focus { box-shadow: 0 0 0 2px rgba(255,225,0,.5); }
    .n-hit { color: #8b8b95; font: 12px 'JetBrains Mono', monospace; }
    .n-hit:empty { display: none; }
    .acts { display: inline-flex; flex-wrap: wrap; }
    .acts button { padding: 5px 8px; }
    .body { flex: 1; overflow: auto; padding: 14px 22px 40px 30px; }
    pre.raw { margin: 0; font: 13px/1.7 'JetBrains Mono', monospace; white-space: pre-wrap; word-break: break-word; }
    .bad { margin: 0 0 14px -8px; padding: 10px 14px; border-radius: 8px; background: rgba(224,108,117,.12); font: 12px/1.7 'JetBrains Mono', monospace; word-break: break-word; }
    .bad b { color: #ff8a93; font-weight: 600; }
    table { border-collapse: separate; border-spacing: 0; font: 12px/1.6 'JetBrains Mono', monospace; }
    th, td { padding: 5px 12px; text-align: left; border-bottom: 1px solid rgba(255,255,255,.07); max-width: 420px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    th { position: sticky; top: -14px; background: #1b1b1e; color: #f4f4f5; font-weight: 600; }
    td.num { text-align: right; color: #d19a66; font-variant-numeric: tabular-nums; }
    tbody tr:hover td { background: rgba(255,255,255,.04); }
    .note { color: #8b8b95; font: 13px/1.6 'Onest', system-ui, sans-serif; margin: 0 0 14px; }
    .ref { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 14px; }
    .ref .note { margin: 0 auto 0 0; }
    .ref button { background: #26262a; }
    .chg { display: grid; grid-template-columns: 18px minmax(120px, 1fr) 2fr; gap: 0 10px; padding: 4px 8px; margin-left: -8px; border-radius: 6px; font: 12px/1.7 'JetBrains Mono', monospace; word-break: break-word; }
    .chg + .chg { margin-top: 2px; }
    .chg i { font-style: normal; font-weight: 700; text-align: center; }
    .chg .path { color: #c9c9d0; padding: 0; font: inherit; }
    .chg del { color: #ff8a93; text-decoration: none; }
    .chg ins { color: #98c379; text-decoration: none; }
    .add { background: rgba(152,195,121,.1); } .add i { color: #98c379; }
    .del { background: rgba(224,108,117,.1); } .del i { color: #ff8a93; }
    .mod { background: rgba(229,192,123,.08); } .mod i { color: #e5c07b; }
    @media (prefers-reduced-motion: reduce) { button { transition: none; } }
    .toast { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); background: #ffe100; color: #17140a; padding: 7px 14px; border-radius: 999px; font: 600 12px 'Onest', sans-serif; opacity: 0; transition: opacity .2s; pointer-events: none; }
    .toast.on { opacity: 1; }
  `;
  const s = (n) => (n > 1 ? 's' : '');
  const kind = lines ? `JSON Lines · ${data.length} ligne${s(data.length)}${errors.length ? ` · ${errors.length} invalide${s(errors.length)}` : ''}` : Array.isArray(data) ? `tableau · ${data.length} élément${data.length > 1 ? 's' : ''}` : data && typeof data === 'object' ? `objet · ${Object.keys(data).length} clé${Object.keys(data).length > 1 ? 's' : ''}` : typeof data;
  const wrap = document.createElement('div');
  wrap.className = 'wrap';
  wrap.innerHTML = `
    <div class="bar">
      <b>{ } JSON</b><span class="meta"></span>
      <input class="q" placeholder="Filtrer clés et valeurs…" spellcheck="false" /><span class="n-hit"></span>
      <span class="seg"><button data-v="tree">Arbre</button><button data-v="table" hidden>Tableau</button><button data-v="pretty">Formaté</button><button data-v="raw">Brut</button><button data-v="diff" hidden>Différences</button></span>
      <span class="acts"><button data-a="open" title="Tout déplier">Déplier</button><button data-a="shut" title="Tout replier">Replier</button><button data-a="copy">Copier</button><button data-a="ts" title="Copier les types TypeScript">TypeScript</button><button data-a="keep" title="Garder cette réponse, puis recharger ou ouvrir une autre adresse pour voir ce qui change">Comparer</button><button data-a="save">Enregistrer</button></span>
    </div>
    <div class="body"></div>
    <div class="toast" role="status"></div>`;
  root.append(style, wrap);
  wrap.querySelector('.meta').textContent = `${kind} · ${weight(raw.length)}`;
  const body = wrap.querySelector('.body');
  const toastEl = wrap.querySelector('.toast');
  const toast = (t) => { toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => toastEl.classList.remove('on'), 1600); };
  async function copy(t, msg) {
    try { await navigator.clipboard.writeText(t); return toast(msg); } catch {}
    // Site en http : pas de navigator.clipboard.
    const area = document.createElement('textarea');
    area.value = t;
    wrap.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    toast(ok ? msg : 'Copie impossible');
  }
  const pretty = JSON.stringify(data, null, 2);
  const table = J.table(data);
  let ref = null;      // réponse gardée pour comparer (mémoire de la session, core/json.js)
  let changes = null;
  const $ = (sel) => wrap.querySelector(sel);
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const short = (v) => { const t = JSON.stringify(v); return t.length > 300 ? t.slice(0, 300) + '…' : t; };
  const tree = J.render(data, { collapseAfter: raw.length > 300000 ? 1 : 3, onPath: (p) => copy(p, 'Chemin copié : ' + p) });
  let view = 'tree';
  $('[data-v=table]').hidden = !table;

  function drawErrors() {
    const box = make('div', 'bad');
    for (const e of errors.slice(0, 50)) {
      const row = make('div');
      row.append(make('b', '', 'Ligne ' + e.line + ' invalide'), ' ' + e.text);
      box.append(row);
    }
    if (errors.length > 50) box.append(make('div', '', `et ${errors.length - 50} autres`));
    return box;
  }

  function drawTable() {
    const LIMIT = 1000;
    const out = [];
    if (table.rows.length > LIMIT) out.push(make('p', 'note', `${LIMIT} premières lignes sur ${table.rows.length}. La copie en CSV les contient toutes.`));
    const t = make('table');
    const head = t.createTHead().insertRow();
    for (const c of table.columns) { const th = make('th', '', c); th.scope = 'col'; head.append(th); }
    const rows = t.createTBody();
    for (const o of table.rows.slice(0, LIMIT)) {
      const tr = rows.insertRow();
      for (const c of table.columns) {
        const text = J.cell(o, c);
        const td = make('td', (typeof o[c] === 'number' || JSON.isRawJSON(o[c])) ? 'num' : '', text.slice(0, 300));
        if (text.length > 40) td.title = text.slice(0, 1000);
        tr.append(td);
      }
    }
    return [...out, t];
  }

  function drawDiff() {
    const LIMIT = 1000;
    const bar = make('div', 'ref');
    bar.append(make('p', 'note', `Comparé à ${ref.from}, gardé à ${new Date(ref.at).toLocaleTimeString('fr', { hour: '2-digit', minute: '2-digit' })}`));
    const forget = make('button', '', 'Oublier la référence');
    forget.dataset.a = 'forget';
    const replace = make('button', '', 'Remplacer par cette réponse');
    replace.dataset.a = 'keep';
    bar.append(replace, forget);
    if (!changes.length) return [bar, make('p', 'note', 'Aucune différence.')];
    const kinds = { '+': ['add', 'Ajouté'], '−': ['del', 'Retiré'], '~': ['mod', 'Modifié'] };
    const list = changes.slice(0, LIMIT).map((c) => {
      const row = make('div', 'chg ' + kinds[c.sign][0]);
      const sign = make('i', '', c.sign);
      sign.setAttribute('role', 'img');
      sign.setAttribute('aria-label', kinds[c.sign][1]);
      const path = make('button', 'path', c.path);
      path.title = 'Copier le chemin';
      path.onclick = () => copy(c.path, 'Chemin copié : ' + c.path);
      const value = make('span');
      if (c.sign !== '+') value.append(make('del', '', short(c.before)));
      if (c.sign === '~') value.append(' → ');
      if (c.sign !== '−') value.append(make('ins', '', short(c.after)));
      row.append(sign, path, value);
      return row;
    });
    if (changes.length > LIMIT) list.push(make('p', 'note', `${LIMIT} premières différences sur ${changes.length}.`));
    return [bar, ...list];
  }

  function useRef(r) {
    const old = r && J.read(r.raw, { lines: r.lines });
    ref = old ? r : null;
    changes = old ? J.diff(old.data, data) : null;
    const tab = $('[data-v=diff]');
    tab.hidden = !ref;
    tab.textContent = 'Différences' + (changes ? ' · ' + changes.length : '');
    $('.bar [data-a=keep]').hidden = !!ref;
    if (view === 'diff') show(ref ? 'diff' : 'tree');
  }

  function show(v) {
    view = v;
    for (const b of wrap.querySelectorAll('.seg button')) {
      b.classList.toggle('on', b.dataset.v === v);
      b.setAttribute('aria-pressed', String(b.dataset.v === v));
    }
    for (const b of wrap.querySelectorAll('[data-a=open], [data-a=shut]')) b.hidden = v !== 'tree';
    $('[data-a=copy]').textContent = v === 'table' ? 'Copier en CSV' : 'Copier';
    body.replaceChildren();
    if (errors.length && v !== 'raw' && v !== 'diff') body.append(drawErrors());
    if (v === 'tree') body.append(tree);
    else if (v === 'table') body.append(...drawTable());
    else if (v === 'diff') body.append(...drawDiff());
    else {
      const p = document.createElement('pre');
      p.className = 'raw jv';
      if (v === 'pretty' && pretty.length < 2 * 1024 * 1024) p.innerHTML = J.highlight(pretty);
      else p.textContent = v === 'pretty' ? pretty : raw;
      body.append(p);
    }
  }
  wrap.querySelector('.seg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.v); });
  wrap.addEventListener('click', async (e) => {
    const a = e.target.closest('button[data-a]');
    if (!a) return;
    if (a.dataset.a === 'open') { show('tree'); J.setAll(tree, true); }
    if (a.dataset.a === 'shut') { show('tree'); J.setAll(tree, false); }
    if (a.dataset.a === 'copy') {
      if (view === 'table') copy(J.csv(table), 'CSV copié');
      else if (view === 'diff') copy(changes.map((c) => `${c.sign} ${c.path}: ${[c.before, c.after].filter((x) => x !== undefined).map((x) => JSON.stringify(x)).join(' → ')}`).join('\n'), 'Différences copiées');
      else copy(view === 'raw' ? raw : pretty, 'JSON copié');
    }
    if (a.dataset.a === 'ts') copy(J.typescript(data, lines ? 'Lignes' : 'Reponse'), 'Types TypeScript copiés');
    if (a.dataset.a === 'keep') {
      const r = { raw, lines, from: location.host + location.pathname, at: Date.now() };
      const ok = await chrome.runtime.sendMessage({ type: 'json.ref.set', ref: r }).catch(() => false);
      if (!ok) return toast('Réponse trop grande pour être gardée');
      useRef(r);
      toast('Réponse gardée. Recharge ou ouvre une autre adresse.');
    }
    if (a.dataset.a === 'forget') {
      await chrome.runtime.sendMessage({ type: 'json.ref.set', ref: null }).catch(() => {});
      useRef(null);
      toast('Référence oubliée');
    }
    if (a.dataset.a === 'save') {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([pretty], { type: 'application/json' }));
      link.download = (location.pathname.split('/').pop() || 'donnees').replace(/\.json$/i, '') + '.json';
      link.click();
    }
  });
  const q = wrap.querySelector('.q');
  q.addEventListener('input', () => {
    if (view !== 'tree') show('tree');
    const n = J.filter(tree, q.value);
    wrap.querySelector('.n-hit').textContent = q.value.trim() ? n + ' trouvé' + (n > 1 ? 's' : '') : '';
  });
  addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'f' && !e.shiftKey) { e.preventDefault(); q.focus(); q.select(); } }, true);
  document.body.replaceChildren(host);
  document.title = document.title || (location.pathname.split('/').pop() || location.host) + ' · JSON';
  show('tree');
  const kept = await chrome.runtime.sendMessage({ type: 'json.ref.get' }).catch(() => null);
  if (kept) useRef(kept);
})();
