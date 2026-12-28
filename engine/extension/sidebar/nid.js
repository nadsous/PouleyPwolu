// Contenu de la bulle d'un Nid (nid.html). La bulle elle-même, sa place, sa pointe et son
// animation sont dessinées par la fenêtre : openNest dans experiments/parent.js.
(() => {
  const api = window.pouley;
  const I = window.PouleyIcons;
  const query = new URLSearchParams(location.search);
  const id = query.get('id');
  const keyboard = query.has('clavier');
  const nestPanel = document.getElementById('nest');

  function h(tag, attrs, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'style') for (const [p, val] of Object.entries(v)) e.style.setProperty(p, val);
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'html') e.innerHTML = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }
  const icon = (name) => h('span', { class: 'icw', html: I.svg(name) });
  const button = (label, child, onclick) => h('button', { title: label, 'aria-label': label, onclick }, child);
  const PLAY_SVG = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
  const PAUSE_SVG = '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>';

  // Ce que montre chaque Nid, sous le nom du site.
  const KINDS = { mail: 'Boîte de réception', chat: 'Discussions', media: 'Lecture', repo: 'Dépôt', work: 'Onglets du site' };
  const ICONS = { chat: 'ia', repo: 'depot', work: 'page', media: 'musique' };
  const REPO_ICONS = { Fichiers: 'code', Issues: 'message', 'Mes issues': 'message', 'Pull requests': 'depot', 'Merge requests': 'depot',
    Versions: 'oeuf', Pipelines: 'rafraichir', 'Mes dépôts': 'travail', Notifications: 'son' };
  // Teinte stable par expéditeur : la même personne garde la même pastille.
  const hueOf = (text) => { let n = 0; for (const c of String(text)) n = (n * 31 + c.codePointAt(0)) >>> 0; return n % 360; };
  const initialOf = (text) => (String(text).match(/[\p{L}\p{N}]/u)?.[0] || '•').toUpperCase();

  let snap = null;
  let info = null;
  let url = '';
  let busy = false;
  let shown = false;
  let desktop = false;
  let player = false;
  let signature = null;
  let head, body, inner, refresh, badge, kind;
  const S = () => snap.state.settings;
  const recOf = () => snap.state.favorites.find((f) => f.id === id);
  const close = () => api.cmd('nest.close');

  function favicon(rec) {
    let letter = '•';
    try { letter = new URL(rec.url).hostname.replace(/^www\./, '')[0].toUpperCase(); } catch {}
    const fallback = () => h('span', { class: 'nest-fi letter' }, letter);
    if (!rec.favicon) return fallback();
    const img = h('img', { class: 'nest-fi', src: rec.favicon, draggable: 'false', referrerpolicy: 'no-referrer' });
    img.onerror = () => img.replaceWith(fallback());
    return img;
  }

  // Autant de lignes que la réponse attendue : la bulle ne change presque pas de taille.
  function skeleton() {
    const rows = { mail: Number(S().nestMailCount) || 5, chat: 5, repo: 4, work: 2, media: 1 }[info.type] || 3;
    return h('div', { class: 'nest-skeleton' + (info.type === 'media' ? ' media' : ''), 'aria-hidden': 'true' },
      Array.from({ length: rows }, (_, i) => h('div', { class: 'nest-sk-row', style: { '--i': i } },
        h('span', { class: 'nest-sk-lead' }), h('span', { class: 'nest-sk-lines' }, h('i'), h('i')))));
  }

  const actButton = (act) => act && h('button', { class: 'nest-source', onclick: () => load({ action: act.name }) }, act.label);

  function empty(text, act) {
    return h('div', { class: 'nest-empty' },
      h('span', { class: 'nest-empty-ic', html: window.PouleySprites.toSvg(window.PouleySprites.POULE) }), h('p', {}, text), actButton(act));
  }

  function build() {
    const rec = recOf();
    info = snap.nests[id];
    url = rec.url;
    refresh = button('Actualiser', icon('rafraichir'), () => load({ desktop }));
    refresh.classList.add('nest-refresh');
    badge = h('span', { class: 'nest-count hidden' });
    const open = h('button', {
      class: 'nest-title', 'aria-label': 'Ouvrir ' + info.name, title: 'Ouvrir le favori',
      onclick: () => { close(); api.cmd('tab.activate', id); },
    }, favicon(rec), h('span', { class: 'nest-name' }, h('strong', {}, info.name), h('small', {}, KINDS[info.type] || 'Aperçu')), badge);
    kind = open.querySelector('small');
    head = h('div', { class: 'nest-head' }, open, refresh, button('Fermer le Nid (Échap)', icon('x'), close));
    inner = h('div', { class: 'nest-in' });
    body = h('div', { class: 'nest-body', 'aria-live': 'polite' }, inner);
    nestPanel.dataset.type = info.type;
    nestPanel.setAttribute('aria-label', 'Nid · ' + info.name);
    nestPanel.replaceChildren(head, body);
    inner.replaceChildren(skeleton());
    // La fenêtre suit la hauteur du contenu ; au-delà du maximum, la liste défile.
    const size = () => api.cmd('nest.size', { id, height: Math.ceil(head.offsetHeight + inner.offsetHeight + 8) });
    new ResizeObserver(size).observe(inner);
    if (keyboard) open.focus();
  }

  function renderPlayer(p) {
    const playing = p.state === 'playing';
    const next = JSON.stringify([p.title, p.artist, p.art, playing, desktop]);
    if (next === signature) return;
    signature = next;
    const control = (key, label, content) => {
      const b = button(label, content, () => load({ action: key, desktop }));
      b.dataset.control = key;
      return b;
    };
    const focus = document.activeElement?.dataset.control;
    const art = h('span', { class: 'nest-art' + (playing ? ' playing' : '') },
      p.art ? h('img', { src: p.art, alt: '', referrerpolicy: 'no-referrer' }) : icon('musique'),
      h('span', { class: 'nest-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
    inner.replaceChildren(h('div', { class: 'nest-song' }, art,
      h('span', { class: 'nest-text' }, h('strong', {}, p.title || info.name),
        h('small', {}, [p.artist, desktop ? 'Spotify Windows' : 'Dans l’onglet'].filter(Boolean).join(' · ')))),
      h('div', { class: 'nest-controls' }, control('prev', 'Précédent', icon('piste-prec')),
        control('toggle', playing ? 'Pause' : 'Lecture', h('span', { html: playing ? PAUSE_SVG : PLAY_SVG })),
        control('next', 'Suivant', icon('piste-suiv'))));
    if (info.name === 'Spotify' && S().mediaSystem) {
      const other = !desktop;
      inner.append(h('button', { class: 'nest-source', onclick: () => load({ desktop: other, explicit: true }) },
        other ? 'Passer à Spotify Windows' : 'Passer au lecteur web'));
    }
    if (focus) inner.querySelector('[data-control="' + focus + '"]')?.focus();
  }

  function row(item, i, shared) {
    const type = info.type;
    const lead = type === 'mail'
      ? h('span', { class: 'nest-avatar', style: { '--h': hueOf(item.title) } }, initialOf(item.title))
      : h('span', { class: 'nest-lead' }, icon((type === 'repo' && REPO_ICONS[item.title]) || ICONS[type] || 'page'));
    const mark = item.unread ? h('span', { class: 'nest-dot', role: 'img', 'aria-label': 'Non lu' })
      : item.current ? h('span', { class: 'nest-pill' }, 'En cours') : null;
    return h('button', {
      class: 'nest-row' + (item.unread ? ' unread' : '') + (item.current ? ' current' : ''),
      style: { '--i': i },
      title: [item.title, item.subtitle].filter(Boolean).join(' · '),
      onclick: () => {
        if (item.key) return load({ key: item.key });
        close();
        if (item.url) api.cmd('tab.new', { url: item.url });
        else api.cmd('tab.activate', item.tab || id);
      },
    }, lead, h('span', { class: 'nest-text' }, h('strong', {}, item.title),
      item.subtitle && !item.current && !shared && h('small', {}, item.subtitle)), mark);
  }

  async function load(options = {}) {
    if (busy) return;
    busy = true;
    refresh.setAttribute('aria-disabled', 'true');
    nestPanel.classList.add('busy');
    // Un favori endormi met quelques secondes à revenir : le dire plutôt que faire attendre.
    const slow = setTimeout(() => { kind.textContent = 'Pouley réveille ' + info.name + '…'; }, 700);
    let result = null;
    try { result = await api.cmd('nest.read', { id, ...options }); } catch {}
    clearTimeout(slow);
    busy = false;
    nestPanel.classList.remove('busy');
    refresh.removeAttribute('aria-disabled');
    if (result?.opened) return close();
    desktop = !!result?.desktop;
    player = !!result?.player;
    kind.textContent = KINDS[info.type] || 'Aperçu';
    if (player) return renderPlayer(result.player);
    signature = null;
    const items = result?.items || [];
    const unread = items.filter((item) => item.unread).length;
    badge.textContent = unread ? String(unread) : '';
    badge.title = unread ? unread + (unread > 1 ? ' messages non lus' : ' message non lu') : '';
    badge.classList.toggle('hidden', !unread);
    if (!items.length) {
      inner.replaceChildren(empty(result?.hint || 'Aperçu indisponible. Clique sur le nom pour ouvrir le favori.', result?.act));
      return;
    }
    // Même sous-titre partout (chemin du dépôt) : il monte une fois dans l'en-tête.
    const subs = new Set(items.map((item) => item.subtitle || ''));
    const shared = items.length > 1 && subs.size === 1 ? [...subs][0] : '';
    if (result.stale) kind.textContent = 'Dernière liste affichée';
    else if (shared) kind.textContent = shared;
    // Les lignes n'arrivent en cascade qu'à l'ouverture, pas à chaque actualisation.
    body.classList.toggle('enter', !shown && !keyboard);
    shown = true;
    inner.replaceChildren(...items.map((item, i) => row(item, i, shared)), ...(result.act ? [actButton(result.act)] : []));
    body.scrollTop = 0;
  }

  // Le favori a changé de site, de réglage ou n'existe plus : la bulle n'a plus d'objet.
  function valid() {
    const rec = recOf();
    return rec && snap.nests?.[id] && snap.nests[id].origin === info.origin && (info.type !== 'repo' || rec.url === url);
  }

  api.on('state', (s) => {
    if (!s) return;
    snap = s;
    if (info && !busy && !valid()) close();
  });
  api.on('media', (m) => { if (player && !busy && !desktop && m?.tabId === id) renderPlayer(m); });

  api.getState().then((s) => {
    snap = s;
    if (!snap?.nests?.[id] || !recOf()) return close();
    document.documentElement.className = S().theme === 'light' ? 'theme-light' : 'theme-nads';
    const p = snap.state.poulaillers.find((x) => x.id === snap.state.activePoulailler);
    if (p?.color) document.documentElement.style.setProperty('--space', p.color);
    build();
    load();
  });
})();
