// L'article d'une page : où il est, ses blocs et ses phrases. Partagé par la lecture à voix
// haute, la file d'écoute, le mode étude et la vue simplifiée. Rien n'est modifié dans la page.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PouleyArticle = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const SKIP = 'nav, aside, footer, form, button, script, style, noscript, template, iframe, select, textarea, input, svg, math, audio, video, canvas, ' +
    '[hidden], [aria-hidden="true"], [role="navigation"], [role="complementary"], [role="banner"], [role="contentinfo"], [role="dialog"], [role="alertdialog"], [role="search"], [role="toolbar"]';
  const NOISE = /(?:^|[-_\s])(?:ads?|advert\w*|pub|publicite|promo|sponsor\w*|cookies?|consent|rgpd|gdpr|newsletter|share|sharing|partage|social|related|recommend\w*|comments?|commentaires?|breadcrumbs?|menu|sidebar|outbrain|taboola|paywall)(?:$|[-_\s])/i;
  const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, dd, dt, td, th, figcaption';
  const noisy = (e) => e.matches(SKIP) || NOISE.test(`${e.id} ${typeof e.className === 'string' ? e.className : ''}`);
  const clean = (text) => text.replace(/\s+/g, ' ').trim();
  // Une page téléchargée sans être affichée n'a ni mise en page ni styles calculés.
  const visible = (e) => !e.ownerDocument.defaultView || e.checkVisibility({ visibilityProperty: true, opacityProperty: true });

  // Le conteneur qui porte le plus de vrai texte. Chaque paragraphe compte pour son parent, à
  // moitié pour son grand-parent ; les liens (menus, listes d'articles) ne comptent pas.
  function find(doc) {
    const scores = new Map();
    const add = (e, n) => { if (e && e !== doc.documentElement) scores.set(e, (scores.get(e) || 0) + n); };
    for (const p of (doc.body || doc).querySelectorAll('p, blockquote, pre, li, dd')) {
      let skip = false;
      for (let e = p; e && e !== doc.body; e = e.parentElement) if (noisy(e)) { skip = true; break; }
      if (skip || !visible(p)) continue;
      const length = clean(p.textContent).length;
      const links = [...p.querySelectorAll('a')].reduce((n, a) => n + clean(a.textContent).length, 0);
      if (length < 40 || links > length / 2) continue;
      add(p.parentElement, length - links);
      add(p.parentElement?.parentElement, (length - links) / 2);
    }
    let best = null;
    for (const [e, score] of scores) if (!best || score > best.score) best = { e, score };
    if (!best || best.score < 200) return null;
    // Les titres et l'introduction sont souvent juste au-dessus.
    const wrap = best.e.closest('article, [itemprop="articleBody"], main, [role="main"]');
    return wrap && clean(wrap.textContent).length < clean(best.e.textContent).length * 2.5 ? wrap : best.e;
  }

  // Blocs de texte dans l'ordre : { tag, text, lang, element, pieces: [{ node, at }] }.
  function blocks(root, { all = false } = {}) {
    const doc = root.ownerDocument;
    const out = [];
    let current = null;
    const walk = (node, lang) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          if (!child.data.trim() && !current) continue;
          const block = child.parentElement.closest(BLOCKS) || child.parentElement;
          const owner = root.contains(block) ? block : root;
          if (!current || current.element !== owner) { current = { tag: owner.localName, text: '', lang, element: owner, pieces: [] }; out.push(current); }
          current.pieces.push({ node: child, at: current.text.length });
          current.text += child.data;
        } else if (child.nodeType === 1) {
          if (child.localName === 'br') { if (current) current.text += '\n'; continue; }
          if ((!all && noisy(child)) || child.matches('script, style, noscript, template') || !visible(child)) continue;
          if (child.matches(BLOCKS + ', div, section, table, ul, ol, tr, figure, header')) current = null;
          walk(child, child.lang || child.getAttribute('xml:lang') || lang);
          if (child.matches(BLOCKS + ', div, section, table, ul, ol, tr, figure, header')) current = null;
        }
      }
    };
    walk(root, root.closest('[lang]')?.lang || doc.documentElement.lang || '');
    return out.filter((b) => /[\p{L}\p{N}]/u.test(b.text));
  }

  // Découpe un texte en phrases, avec leur place exacte : [{ start, end }].
  const ABBREV = /(?:^|[\s(«"'’])(?:M|MM|Mme|Mmes|Mlle|Dr|Pr|Me|St|Ste|cf|ex|env|p|pp|n|vol|art|chap|fig|Mr|Mrs|Ms|vs|No|z\.B|bzw|[A-Z])\.\s*$/;
  function sentences(text, lang) {
    let parts;
    try { parts = [...new Intl.Segmenter(lang || 'fr', { granularity: 'sentence' }).segment(text)]; }
    catch { parts = [...new Intl.Segmenter('fr', { granularity: 'sentence' }).segment(text)]; }
    const out = [];
    for (const { segment, index } of parts) {
      const last = out[out.length - 1];
      if (last && ABBREV.test(text.slice(last.start, last.end))) last.end = index + segment.length;
      else out.push({ start: index, end: index + segment.length });
    }
    return out.map(({ start, end }) => {
      const s = text.slice(start, end);
      return { start: start + (s.length - s.trimStart().length), end: end - (s.length - s.trimEnd().length) };
    }).filter((s) => /[\p{L}\p{N}]/u.test(text.slice(s.start, s.end)));
  }

  // Ce qui se lit à voix haute : sans les appels de note ([1], [a], [note 2]).
  const spoken = (t) => clean(t.replace(/\[\s*(?:\d+|[a-z]|note \d+|réf\.[^\]]*)\s*\]/gi, ''));
  // Toutes les phrases d'un document jamais affiché (lien ajouté à la file d'écoute).
  const phrases = (root) => blocks(root).flatMap((b) => sentences(b.text, b.lang).map((s) => ({ t: spoken(b.text.slice(s.start, s.end)), l: b.lang }))).filter((s) => s.t);

  // Position d'un caractère du bloc dans la page : { node, offset }.
  function locate(block, at) {
    let piece = block.pieces[0];
    for (const p of block.pieces) if (p.at <= at) piece = p; else break;
    return { node: piece.node, offset: Math.min(piece.node.data.length, at - piece.at) };
  }

  // Durée d'écoute en minutes, à environ 165 mots par minute.
  const minutes = (texts, rate = 1) => texts.join(' ').split(/\s+/).filter(Boolean).length / 165 / rate;

  return { find, blocks, sentences, locate, minutes, clean, noisy, spoken, phrases };
});
