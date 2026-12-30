// Contrôle avant mise en ligne. Ces fonctions s'exécutent DANS la page (monde isolé), à la
// demande, et ne font aucune requête. Un contrôle automatique ne prouve pas qu'un site est
// accessible : ce qui dépend du contexte est « à vérifier », jamais « à corriger ».

// → { url, title, issues: [{ level: 'fix' | 'check', group, text, detail, el }], ok: [texte], share, links }
export function pouleyAudit(robotsHeader) {
  const MAX = 40; // éléments listés par problème
  const issues = [];
  const ok = [];
  const elements = (globalThis.pouleyAuditElements = []);
  const all = (sel) => [...document.querySelectorAll(sel)].filter((e) => !e.closest('[id^="pouley-"]'));
  const short = (s, n = 90) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
  const add = (level, group, text, detail, el) => issues.push({ level, group, text, detail: short(detail), el: el ? elements.push(el) - 1 : null });
  // Une liste d'éléments fautifs, ou une ligne « correct ».
  const report = (level, group, text, list, detail, good) => {
    list.slice(0, MAX).forEach((e) => add(level, group, text, detail(e), e));
    if (list.length > MAX) add(level, group, `${text} : ${list.length - MAX} autres`, '');
    if (!list.length && good) ok.push(good);
  };
  const hidden = (e) => !!e.closest('[aria-hidden="true"], [hidden], [inert]') || !e.checkVisibility({ visibilityProperty: true });
  const refs = (e, attr) => (e.getAttribute(attr) || '').split(/\s+/).map((id) => id && document.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ');
  const text = (e) => [...e.childNodes].map((n) => n.nodeType === 3 ? n.data : n.nodeType !== 1 || n.getAttribute('aria-hidden') === 'true' ? ''
    : n.localName === 'img' ? n.alt : n.localName === 'svg' ? n.getAttribute('aria-label') || n.querySelector('title')?.textContent || '' : n.shadowRoot ? 'x' : n.getAttribute('aria-label') || text(n)).join(' ').trim();
  const label = (e) => (refs(e, 'aria-labelledby') || e.getAttribute('aria-label') || '').trim();
  const code = (e) => { const c = e.cloneNode(false); return short(c.outerHTML.replace(/<\/[^>]+>$/, '')); };

  // ── Accessibilité
  const A = 'Accessibilité';
  if (document.documentElement.lang.trim()) ok.push('Langue de la page indiquée');
  else add('fix', A, 'Langue de la page absente', 'Ajoute lang="fr" sur <html>.');
  // alt="" est correct pour une image décorative.
  report('fix', A, 'Image sans attribut alt', all('img:not([alt]), input[type=image]:not([alt])').filter((e) => !hidden(e) && !label(e) && !e.title && !/^(none|presentation)$/.test(e.getAttribute('role'))),
    (e) => (e.currentSrc || e.src || '').startsWith('data:') ? 'image intégrée' : (e.currentSrc || e.src).split(/[?#]/)[0].split('/').pop() || code(e), 'Images avec un attribut alt');
  const fields = all('input:not([type=hidden], [type=submit], [type=button], [type=reset], [type=image]), select, textarea').filter((e) => !hidden(e));
  const unnamed = fields.filter((e) => !label(e) && ![...(e.labels || [])].some((l) => l.textContent.trim()) && !e.title.trim());
  report('fix', A, 'Champ sans nom', unnamed.filter((e) => !e.placeholder), code, unnamed.length ? '' : 'Champs de formulaire nommés');
  report('check', A, 'Champ nommé seulement par son texte d’exemple', unnamed.filter((e) => e.placeholder), (e) => e.placeholder, '');
  report('fix', A, 'Bouton vide', all('button, [role=button], input[type=button]').filter((e) => !hidden(e) && !label(e) && !e.title.trim() && !(e.localName === 'input' ? e.value : text(e))), code, 'Boutons nommés');
  report('fix', A, 'Lien vide', all('a[href]').filter((e) => !hidden(e) && !label(e) && !e.title.trim() && !text(e)), (e) => e.getAttribute('href') || code(e), 'Liens nommés');
  const heads = all('h1, h2, h3, h4, h5, h6').filter((e) => !hidden(e));
  if (!heads.some((e) => e.localName === 'h1')) add('check', A, 'Aucun titre principal (h1)', '');
  const jumps = heads.filter((e, i) => i && Number(e.localName[1]) > Number(heads[i - 1].localName[1]) + 1);
  report('check', A, 'Niveau de titre sauté', jumps, (e) => `${heads[heads.indexOf(e) - 1].localName} → ${e.localName} : ${e.textContent}`, heads.length ? 'Titres dans l’ordre' : '');

  // Contraste : couleurs calculées, fonds superposés, seuils de WCAG AA.
  let pen = null;
  const colors = new Map();
  const rgba = (c) => {
    if (colors.has(c)) return colors.get(c);
    const m = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(c);
    let v = m && [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    if (!v) { // oklch(), color()… : converti par le navigateur
      pen ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
      pen.clearRect(0, 0, 1, 1); pen.fillStyle = c; pen.fillRect(0, 0, 1, 1);
      const d = pen.getImageData(0, 0, 1, 1).data;
      v = [d[0], d[1], d[2], d[3] / 255];
    }
    colors.set(c, v);
    return v;
  };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const light = (c) => { const [r, g, b] = c.slice(0, 3).map((x) => { const s = x / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const hex = (c) => '#' + c.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
  const pairs = new Map();
  const unsure = [];
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  const done = new Set();
  let tested = 0;
  for (let n = walker.nextNode(); n && done.size < 4000; n = walker.nextNode()) {
    const e = n.parentElement;
    if (!/[\p{L}\p{N}]/u.test(n.data) || done.has(e)) continue;
    done.add(e);
    if (/^(script|style|noscript|template|option|title)$/.test(e.localName) || hidden(e) || e.closest('[id^="pouley-"], :disabled, [aria-disabled=true]')) continue;
    const s = getComputedStyle(e);
    const size = parseFloat(s.fontSize);
    const box = e.getBoundingClientRect();
    if (!size || box.width < 2 || box.height < 2) continue; // texte réservé aux lecteurs d'écran
    const layers = [];
    let doubt = s.webkitTextFillColor !== s.color || s.backgroundClip === 'text' || s.mixBlendMode !== 'normal';
    let alpha = 1;
    let solid = false;
    for (let p = e; p && !solid; p = p.parentElement) {
      const ps = p === e ? s : getComputedStyle(p);
      alpha *= Number(ps.opacity);
      if (ps.backgroundImage !== 'none') doubt = true;
      const bg = rgba(ps.backgroundColor);
      if (bg[3]) layers.push(bg);
      solid = bg[3] === 1;
      // Un bloc posé par-dessus la page peut recouvrir une image voisine.
      if (!solid && /absolute|fixed|sticky/.test(ps.position)) doubt = true;
    }
    let back = solid ? layers.pop() : rgba(getComputedStyle(document.documentElement).colorScheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches ? 'rgb(28, 27, 34)' : 'rgb(255, 255, 255)');
    while (layers.length) back = over(layers.pop(), back);
    const ink = [...rgba(s.color)];
    ink[3] *= alpha;
    const front = over(ink, back);
    const [hi, lo] = [light(front), light(back)].sort((x, y) => y - x);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    tested++;
    if (doubt) { unsure.push(e); continue; }
    if (ratio >= need) continue;
    const key = hex(front) + hex(back) + need;
    if (pairs.has(key)) pairs.get(key).count++;
    else pairs.set(key, { e, count: 1, text: `${ratio.toFixed(1).replace('.', ',')} pour ${String(need).replace('.', ',')} demandé : ${hex(front)} sur ${hex(back)}` });
  }
  for (const p of [...pairs.values()].slice(0, MAX)) add('fix', A, 'Contraste insuffisant', p.text + (p.count > 1 ? `, ${p.count} textes` : '') + ` · « ${short(p.e.textContent, 30)} »`, p.e);
  if (unsure.length) add('check', A, 'Contraste à juger à l’œil', `${unsure.length} texte${unsure.length > 1 ? 's' : ''} sur une image, un dégradé ou un bloc superposé`, unsure[0]);
  if (tested && !pairs.size && unsure.length < tested) ok.push('Contraste des textes sur fond uni');

  // ── Partage
  const P = 'Partage';
  const meta = (...names) => { for (const n of names) { const m = document.querySelector(`meta[property="${n}" i], meta[name="${n}" i]`)?.content.trim(); if (m) return m; } return ''; };
  const abs = (raw) => { try { return new URL(raw, document.baseURI); } catch { return null; } };
  const title = document.title.trim();
  const description = meta('description');
  const image = meta('og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src');
  if (title) ok.push('Titre de la page présent'); else add('fix', P, 'Titre de la page absent', 'Ajoute <title>.');
  if (description) ok.push('Description présente'); else add('fix', P, 'Description absente', 'Ajoute <meta name="description">.');
  if (!image) add('check', P, 'Aucune image de partage', 'Ajoute og:image pour illustrer le lien.');
  else if (!/^https?:\/\//i.test(image)) add('fix', P, 'Image de partage sans adresse complète', image);
  else ok.push('Image de partage indiquée');
  const share = { title: meta('og:title', 'twitter:title') || title, description: meta('og:description', 'twitter:description') || description, site: meta('og:site_name') || location.hostname, image: image && /^https?:$/.test(abs(image)?.protocol) ? abs(image).href : '' };

  // ── Technique
  const T = 'Technique';
  const robots = [meta('robots'), meta('googlebot'), robotsHeader].join(' ');
  if (/\b(noindex|none)\b/i.test(robots)) add('check', T, 'Page masquée des moteurs de recherche (noindex)', 'Normal en préprod, à retirer avant la mise en ligne.');
  else ok.push('Page visible des moteurs de recherche');
  const local = (u) => /^(localhost|.+\.localhost|127\.[\d.]+|0\.0\.0\.0|\[::1\])$/i.test(u.hostname);
  const canonical = document.querySelector('link[rel~=canonical i]');
  const to = canonical && abs(canonical.getAttribute('href'));
  if (to && to.origin !== location.origin) add('check', T, 'Adresse canonique vers un autre site', to.href);
  else if (to) ok.push('Adresse canonique du même site');
  if (location.protocol === 'https:') {
    report('fix', T, 'Contenu non chiffré (http)', all('img[src^="http:" i], script[src^="http:" i], iframe[src^="http:" i], video[src^="http:" i], audio[src^="http:" i], source[src^="http:" i], link[rel~=stylesheet i][href^="http:" i], form[action^="http:" i]').filter((e) => !local(abs(e.getAttribute('src') || e.getAttribute('href') || e.getAttribute('action')) || location)),
      (e) => e.getAttribute('src') || e.getAttribute('href') || e.getAttribute('action'), 'Aucun contenu non chiffré');
  }
  // Adresse locale écrite en entier : elle ne marchera pas une fois le site en ligne.
  report(local(location) ? 'check' : 'fix', T, 'Adresse localhost oubliée', all('a[href], [src], form[action], link[href]').filter((e) => {
    const raw = e.getAttribute('href') || e.getAttribute('src') || e.getAttribute('action') || '';
    const u = /^(https?:)?\/\//i.test(raw) && abs(raw);
    return u && local(u);
  }), (e) => e.getAttribute('href') || e.getAttribute('src') || e.getAttribute('action'), 'Aucune adresse localhost');

  // Liens du même site à tester. Jamais une adresse qui pourrait agir : déconnexion, suppression…
  const act = /(log|sign)[-_]?(out|off)|d[eé]connexion|d[eé]connect|delete|suppr|remove|destroy|effacer|unsubscribe|d[eé]sinscri|d[eé]sabonn|cancel|annul|logout|reset|purge|panier\/ajout|add[-_]to[-_]cart|[?&](action|do|cmd|token|nonce|_wpnonce)=/i;
  const links = new Map();
  for (const a of all('a[href]')) {
    const u = abs(a.getAttribute('href'));
    if (!u || u.origin !== location.origin || a.hasAttribute('download')) continue;
    u.hash = '';
    let plain = u.href;
    try { plain = decodeURIComponent(u.href); } catch {}
    if (u.href === location.href.split('#')[0] || act.test(plain) || act.test(a.textContent) || links.has(u.href)) continue;
    links.set(u.href, elements.push(a) - 1);
  }
  return { url: location.href, title, issues, ok, share, links: [...links].map(([url, el]) => ({ url, el })) };
}

// Montre un élément dans la page : défilement et contour pendant deux secondes.
export function pouleyAuditShow(index) {
  const e = globalThis.pouleyAuditElements?.[index];
  if (!e?.isConnected) return false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  document.getElementById('pouley-repere')?.remove();
  const r = e.getBoundingClientRect();
  const mark = document.createElement('div');
  mark.id = 'pouley-repere';
  mark.style.cssText = `all:initial;position:fixed;z-index:2147483646;pointer-events:none;left:${r.left - 6}px;top:${r.top - 6}px;width:${Math.max(r.width, 8) + 12}px;height:${Math.max(r.height, 8) + 12}px;border-radius:8px;box-sizing:border-box;border:3px solid #FFE100;box-shadow:0 0 0 2px #17140a,0 0 0 100vmax rgba(0,0,0,.28)`;
  document.documentElement.append(mark);
  mark.animate(calm ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'scale(1.04)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.23,1,.32,1)' });
  const drop = () => { mark.remove(); removeEventListener('scroll', drop, true); };
  setTimeout(() => addEventListener('scroll', drop, { capture: true, once: true }), 100);
  setTimeout(drop, 2200);
  return r.width > 0 || r.height > 0;
}
