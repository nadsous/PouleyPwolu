// Seuls les favoris reconnus proposent un aperçu. Pas de recherche dans l’historique.
const sites = new Map([
  ['mail.google.com', ['Gmail', 'mail']],
  ['claude.ai', ['Claude', 'chat']],
  ['chatgpt.com', ['ChatGPT', 'chat']],
  ['gemini.google.com', ['Gemini', 'chat']],
  ['github.com', ['GitHub', 'repo']],
  ['gitlab.com', ['GitLab', 'repo']],
  ['docs.google.com', ['Google Docs, Sheets et Slides', 'work']],
  ['www.notion.so', ['Notion', 'work']],
  ['www.figma.com', ['Figma', 'work']],
  ['open.spotify.com', ['Spotify', 'media']],
  ['www.youtube.com', ['YouTube', 'media']],
  ['music.youtube.com', ['YouTube Music', 'media']],
  ['soundcloud.com', ['SoundCloud', 'media']],
]);

export function nestFor(url) {
  try {
    const u = new URL(url);
    const site = sites.get(u.hostname);
    if (!site || u.protocol !== 'https:' || u.port || u.username || u.password) return null;
    return { name: site[0], type: site[1], origin: u.origin };
  } catch { return null; }
}

// Fonction autonome injectée au clic, dans le monde isolé de l’onglet favori.
// Aucun corps de message, pièce jointe, cookie ou champ de formulaire.
export function readNest(origin, type, limit, selected) {
  if (location.origin !== origin || window !== window.top) return null;
  const text = el => (el?.textContent || '').replace(/\s+/g,' ').trim().slice(0,120);
  const items = [];
  if (type === 'mail') {
    if (!/^\/mail\/u\/\d+\/?$/.test(location.pathname)) return { hint: 'Ouvre Gmail dans ce favori.' };
    if (!/^#inbox(?:\/p1)?(?:\?.*)?$/.test(location.hash)) {
      // Un message ou un autre dossier est affiché : la dernière liste vue, gardée dans
      // la page elle-même, disparaît avec elle.
      const act = { name: 'home', label: 'Afficher la boîte de réception' };
      const last = globalThis.pouleyNest?.path === location.pathname ? globalThis.pouleyNest.items.slice(0, limit) : [];
      const pick = selected && last.find(item => item.key === selected);
      if (pick) { location.hash = '#inbox/' + JSON.parse(pick.key)[1]; return { opened: true }; }
      const hint = 'Une autre page de Gmail est ouverte dans ce favori.';
      return last.length ? { items: last, stale: true, hint, act } : { hint, act };
    }
    for (const row of document.querySelectorAll('[role="main"] tr.zA')) {
      if (!row.getClientRects().length) continue;
      const subject = row.querySelector('.bog');
      if (!subject) continue;
      const sender = row.querySelector('.yX [email], .yW [email], .yW');
      const title = text(sender) || 'Expéditeur inconnu';
      const subtitle = text(subject) || '(Sans objet)';
      const id = subject.getAttribute('data-legacy-thread-id') || row.querySelector('[data-legacy-thread-id]')?.getAttribute('data-legacy-thread-id') ||
        row.querySelector('[data-thread-id]')?.getAttribute('data-thread-id');
      const key = JSON.stringify([location.pathname, id, title, subtitle]);
      if (selected === key && id) { subject.click(); return { opened: true }; }
      items.push({ title, subtitle, unread: row.classList.contains('zE'), key: id ? key : null });
      if (items.length >= limit) break;
    }
  } else if (type === 'chat') {
    const pattern = { 'claude.ai': /^\/chat\/[\w-]+$/, 'chatgpt.com': /^\/(?:g\/[\w-]+\/)?c\/[\w-]+$/, 'gemini.google.com': /^\/app\/[\w-]+$/ }[location.hostname];
    if (!pattern) return null;
    const seen = new Set();
    if (pattern.test(location.pathname)) {
      seen.add(location.pathname);
      items.push({ title: document.title.slice(0,120), subtitle: 'Conversation ouverte', current: true });
    }
    for (const link of document.querySelectorAll('nav a[href], aside a[href], [role="navigation"] a[href], mat-sidenav a[href], a[data-discover][href]')) {
      if (link.origin !== origin || !pattern.test(link.pathname) || seen.has(link.pathname) || !text(link)) continue;
      seen.add(link.pathname);
      if (selected === link.pathname) { location.assign(origin + link.pathname); return { opened: true }; }
      items.push({ title: text(link), key: link.pathname });
      if (items.length >= 5) break;
    }
  }
  if (type === 'mail' && items.length) {
    // Seuls les identifiants hexadécimaux de Gmail permettent de rouvrir un message par son adresse.
    globalThis.pouleyNest = { path: location.pathname, items: items.map(item => ({ ...item, key: item.key && /^[0-9a-f]{8,}$/i.test(JSON.parse(item.key)[1]) ? item.key : null })) };
  }
  if (selected) return { hint: 'La liste a changé. Actualise le Nid.' };
  return items.length ? { items } : { hint: type === 'mail' ? 'Aucun message affiché dans la boîte de réception.' : 'Ouvre la liste des discussions puis actualise le Nid.' };
}
