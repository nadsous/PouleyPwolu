// Mes liens du nouvel onglet : des raccourcis choisis à la main, rangés dans
// chrome.storage.local (clé « newtabLinks », à part de l'état que réécrit le cœur).
// Aucune icône n'est demandée à un service tiers : on reprend celle d'un onglet ou
// d'un favori du même site, sinon une initiale colorée.
(async () => {
  const KEY = 'newtabLinks';
  const MAX = 12;
  const $ = (id) => document.getElementById(id);
  const box = $('links');
  const dialog = $('link-dialog');
  let links = [];
  let editing = -1;
  let icons = new Map();

  const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const hueOf = (text) => { let n = 0; for (const c of String(text)) n = (n * 31 + c.codePointAt(0)) >>> 0; return n % 360; };
  function normalize(raw) {
    let text = String(raw || '').trim();
    if (!text) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = 'https://' + text;
    try {
      const u = new URL(text);
      if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') && u.hostname !== 'localhost') return null;
      return u.href;
    } catch { return null; }
  }

  async function load() {
    const data = await chrome.storage.local.get([KEY, 'state']).catch(() => ({}));
    links = Array.isArray(data[KEY]) ? data[KEY].filter((l) => l && normalize(l.url)).slice(0, MAX) : [];
    icons = new Map();
    const st = data.state;
    const recs = st ? [...(st.favorites || []), ...(st.poulaillers || []).flatMap((p) => p.tabs || [])] : [];
    for (const r of recs) {
      const host = hostOf(r.url);
      if (host && !icons.has(host) && typeof r.favicon === 'string' && /^(https:|data:image\/)/.test(r.favicon)) icons.set(host, r.favicon);
    }
  }
  const save = () => chrome.storage.local.set({ [KEY]: links }).catch(() => {});

  function el(tag, attrs = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  }
  function letter(name, host) {
    const s = el('span', { class: 'lk-ic lk-letter' }, (name.match(/[\p{L}\p{N}]/u)?.[0] || '•').toUpperCase());
    s.style.setProperty('--h', hueOf(host || name));
    return s;
  }
  function iconFor(link) {
    const host = hostOf(link.url);
    const name = link.name || host;
    const src = icons.get(host);
    if (!src) return letter(name, host);
    const img = el('img', { class: 'lk-ic', src, alt: '', draggable: 'false', referrerpolicy: 'no-referrer' });
    img.onerror = () => img.replaceWith(letter(name, host));
    return img;
  }

  let dragFrom = -1;
  function render() {
    const tiles = links.map((link, i) => {
      const name = link.name || hostOf(link.url);
      const a = el('a', { class: 'lk', href: link.url, title: name + '\n' + link.url, draggable: 'true' },
        el('span', { class: 'lk-tile' }, iconFor(link)), el('span', { class: 'lk-name' }, name));
      const tools = el('span', { class: 'lk-tools' },
        el('button', { type: 'button', title: 'Modifier', 'aria-label': 'Modifier ' + name, onclick: (e) => { e.preventDefault(); openDialog(i); } }, pencil()),
        el('button', { type: 'button', title: 'Retirer', 'aria-label': 'Retirer ' + name, onclick: (e) => { e.preventDefault(); links.splice(i, 1); save(); render(); } }, cross()));
      const wrap = el('div', { class: 'lk-wrap' }, a, tools);
      a.addEventListener('dragstart', (e) => { dragFrom = i; e.dataTransfer.effectAllowed = 'move'; wrap.classList.add('dragging'); });
      a.addEventListener('dragend', () => { dragFrom = -1; wrap.classList.remove('dragging'); });
      wrap.addEventListener('dragover', (e) => { if (dragFrom >= 0) { e.preventDefault(); wrap.classList.add('over'); } });
      wrap.addEventListener('dragleave', () => wrap.classList.remove('over'));
      wrap.addEventListener('drop', (e) => {
        e.preventDefault();
        wrap.classList.remove('over');
        if (dragFrom < 0 || dragFrom === i) return;
        const [moved] = links.splice(dragFrom, 1);
        links.splice(i, 0, moved);
        save(); render();
      });
      return wrap;
    });
    if (links.length < MAX) {
      tiles.push(el('div', { class: 'lk-wrap' }, el('button', { type: 'button', class: 'lk lk-add', onclick: () => openDialog(-1) },
        el('span', { class: 'lk-tile' }, plus()), el('span', { class: 'lk-name' }, links.length ? 'Ajouter' : 'Ajouter un lien'))));
    }
    box.replaceChildren(...tiles);
    box.classList.toggle('empty', !links.length);
  }

  const svg = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = `<path d="${d}"/>`; return s; };
  const plus = () => svg('M12 5v14M5 12h14');
  const cross = () => svg('M6 6l12 12M18 6 6 18');
  const pencil = () => svg('M14.5 5.5l4 4M4 20l1-5L15.5 4.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L9 19z');

  function openDialog(i) {
    editing = i;
    const link = links[i];
    $('link-title').textContent = link ? 'Modifier le lien' : 'Ajouter un lien';
    $('link-save').textContent = link ? 'Enregistrer' : 'Ajouter';
    $('link-url').value = link ? link.url : '';
    $('link-name').value = link ? link.name || '' : '';
    $('link-error').textContent = '';
    dialog.showModal();
    $('link-url').focus();
    $('link-url').select();
  }
  $('link-cancel').onclick = () => dialog.close();
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => $('q').focus());
  $('link-form').addEventListener('submit', (e) => {
    const url = normalize($('link-url').value);
    if (!url) {
      e.preventDefault();
      $('link-error').textContent = 'Adresse invalide : saisis un site web (http ou https).';
      $('link-url').focus();
      return;
    }
    const link = { url, name: $('link-name').value.trim().slice(0, 40) };
    if (editing >= 0) links[editing] = link;
    else links.push(link);
    save();
    render();
  });

  // Un autre nouvel onglet a changé la liste : celle-ci suit.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY] && !dialog.open) load().then(render);
  });

  await load();
  render();
})();
