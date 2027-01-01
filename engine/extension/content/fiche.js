// Lit le style de l'élément choisi (content/cible.js). Aucun contenu ne sort de la page : les
// textes deviennent des exemples, les images et logos des cases vides, les valeurs saisies,
// liens et attributs privés ne sont pas lus.
(() => {
  const PROPS = ['display', 'position', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'align-self', 'flex-grow', 'flex-shrink', 'flex-basis', 'order',
    'grid-template-columns', 'grid-template-rows', 'grid-column', 'grid-row', 'gap', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'aspect-ratio', 'box-sizing',
    'margin', 'padding', 'top', 'right', 'bottom', 'left', 'z-index', 'overflow', 'color', 'background-color', 'background-image', 'background-size', 'background-position', 'background-clip',
    'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius', 'outline', 'outline-offset', 'box-shadow', 'text-shadow', 'opacity', 'filter', 'backdrop-filter', 'mix-blend-mode', 'clip-path',
    'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-numeric', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-decoration-line', 'text-decoration-color', 'text-underline-offset', 'text-wrap-mode', 'text-overflow', 'vertical-align', 'list-style-type',
    'transform', 'transform-origin', 'transition', 'animation', 'cursor', 'object-fit', 'fill', 'stroke', 'stroke-width'];
  const INHERITED = new Set(['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-numeric', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-wrap-mode', 'list-style-type', 'cursor', 'fill', 'stroke', 'stroke-width']);
  const MAX = 80;

  // Valeurs par défaut de chaque balise : mesurées dans un calque fermé, hors des styles du site.
  const host = document.createElement('div');
  host.setAttribute('style', 'all:initial;position:fixed;left:-9999px;top:0;width:800px;visibility:hidden;');
  const shadow = host.attachShadow({ mode: 'closed' });
  const defaults = new Map();
  const defaultOf = (tag) => {
    if (!defaults.has(tag)) {
      const e = document.createElement(/^[a-z][a-z0-9]*$/.test(tag) ? tag : 'div');
      shadow.append(e);
      const s = getComputedStyle(e);
      defaults.set(tag, Object.fromEntries(PROPS.map((p) => [p, s.getPropertyValue(p)])));
      e.remove();
    }
    return defaults.get(tag);
  };
  const tidy = (v) => v.replace(/url\((?!["']?#)[^)]*\)/g, 'none').replace(/(\d+\.\d{3})\d+/g, '$1').trim();

  function styleOf(e, parent, pseudo) {
    const s = getComputedStyle(e, pseudo);
    const base = pseudo ? defaultOf('span') : defaultOf(e.localName);
    const up = parent && getComputedStyle(parent);
    const out = {};
    // Le navigateur donne lui-même leur police et leur couleur aux champs et aux boutons.
    const own = !pseudo && /^(button|input|select|textarea)$/.test(e.localName);
    for (const p of PROPS) {
      const v = s.getPropertyValue(p);
      if (!v || v === (INHERITED.has(p) && up && !own ? up.getPropertyValue(p) : base[p])) continue;
      out[p] = tidy(v);
    }
    // Une taille calculée n'est pas un choix du site : gardée seulement si elle ne vient pas du contenu.
    const auto = (p) => { try { return e.computedStyleMap?.().get(p)?.toString() === 'auto'; } catch { return false; } };
    const replaced = /^(img|svg|video|canvas|picture|iframe|input)$/.test(e.localName);
    if (!pseudo && !replaced) {
      const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
      if (auto('width') || (text && !/^(block|flex|grid)$/.test(s.display))) delete out.width;
      if (auto('height') || e.childNodes.length) { if (!(parseFloat(s.height) === parseFloat(s.width) && parseFloat(s.height) <= 96)) delete out.height; }
      if (parent && out.width && Math.abs(e.getBoundingClientRect().width - (parent.clientWidth - parseFloat(getComputedStyle(parent).paddingLeft) - parseFloat(getComputedStyle(parent).paddingRight))) < 2) delete out.width;
    }
    if (s.position === 'static') for (const p of ['top', 'right', 'bottom', 'left', 'z-index']) delete out[p];
    if (/inline/.test(s.display) && s.display !== 'inline-flex' && s.display !== 'inline-block') { delete out.width; delete out.height; }
    for (const p of ['transform-origin', 'perspective-origin']) if (s.transform === 'none') delete out[p];
    if (/^(all|none)?\s*(0s)?( ease)?( 0s)?$/.test(out.transition || 'x')) delete out.transition;
    if (/^none\b|^0s/.test(out.animation || 'x') || s.animationName === 'none') delete out.animation;
    for (const side of ['top', 'right', 'bottom', 'left']) if (/^0px|none/.test(out['border-' + side] || '')) { if (/^0px|none/.test(base['border-' + side])) delete out['border-' + side]; else out['border-' + side] = '0'; }
    const b = ['top', 'right', 'bottom', 'left'].map((side) => out['border-' + side]);
    if (b[0] && b.every((v) => v === b[0])) { for (const side of ['top', 'right', 'bottom', 'left']) delete out['border-' + side]; out.border = b[0]; }
    for (const p of ['background-size', 'background-position', 'background-clip']) if (!out['background-image']) delete out[p];
    if (out['background-image'] === 'none') delete out['background-image'];
    if (s.outlineStyle === 'none') { delete out.outline; delete out['outline-offset']; }
    if (s.textDecorationLine === 'none') delete out['text-decoration-color'];
    if (replaced && e.localName !== 'input') for (const p of ['min-width', 'min-height', 'aspect-ratio']) delete out[p];
    if (/MS Shell|^-moz-|^Segoe UI$/.test(out['font-family'] || '')) out['font-family'] = 'system-ui';
    return out;
  }

  // « background-color », « background-repeat »… redeviennent « background ».
  const grouped = (style) => {
    const box = document.createElement('div').style;
    for (const [p, v] of Object.entries(style)) box.setProperty(p, v);
    const out = { ...style };
    for (const short of ['background', 'margin', 'padding', 'border', 'border-radius', 'inset', 'outline', 'transition', 'animation', 'flex', 'gap', 'overflow', 'text-decoration', 'font']) {
      const v = box.getPropertyValue(short);
      if (!v) continue;
      const one = document.createElement('div').style;
      one.setProperty(short, v);
      for (const p of one) delete out[p];
      out[short] = v;
    }
    return out;
  };

  const SAMPLES = { h: 'Titre de l’élément', a: 'Un lien', button: 'Action', label: 'Libellé', default: 'Texte d’exemple pour remplacer le contenu de la page sans le recopier, avec une longueur proche.' };
  const sample = (text, tag) => {
    const n = text.trim().length;
    if (/^[\d\s.,:%€$£+−-]+$/.test(text.trim())) return text.trim().replace(/\d/g, '0').slice(0, 12);
    const base = /^h\d$/.test(tag) ? SAMPLES.h : SAMPLES[tag] || SAMPLES.default;
    let out = base;
    while (out.length < n && out.length < 400) out += ' ' + SAMPLES.default;
    return n < base.length ? base.slice(0, Math.max(3, n)).replace(/\s+\S*$/, (w) => (n > 8 ? '' : w)) : out.slice(0, Math.min(n, 400)).replace(/\s+\S*$/, '');
  };

  self.__pouleyFiche = () => {
    const root = self.__pouleyTarget;
    if (!root?.isConnected) return null;
    document.documentElement.append(host);
    // Les mouvements en cours sont mis de côté le temps de lire, sans les relancer.
    const moving = root.getAnimations({ subtree: true }).map((a) => [a, a.effect]);
    for (const [a] of moving) a.effect = null;
    try {
      const missing = new Set();
      const nodes = [];
      const pairs = []; // [élément, nœud], pour relier les règles du site
      let count = 0;
      const read = (e, parent) => {
        if (count >= MAX) { missing.add('La fiche s’arrête à 80 éléments : choisis un bloc plus petit pour le reste.'); return null; }
        const s = getComputedStyle(e);
        if (/^(script|style|link|meta|noscript|template)$/.test(e.localName) || s.display === 'none') return null;
        count++;
        const node = { tag: e.localName.includes('-') ? 'div' : e.localName, style: styleOf(e, parent), children: [] };
        nodes.push(node); pairs.push([e, node]);
        if (e.localName === 'canvas') missing.add('Un dessin (canvas) n’a pas de CSS : il est remplacé par une case vide.');
        if (e.localName === 'iframe') missing.add('Un cadre d’un autre site n’est pas lu.');
        if (/^(img|svg|video|canvas|picture|iframe)$/.test(e.localName)) {
          const r = e.getBoundingClientRect();
          if (s.display === 'inline') node.style.display = 'inline-block';
          node.tag = 'div'; node.media = e.localName === 'svg' ? 'Icône' : e.localName === 'video' ? 'Vidéo' : 'Image';
          Object.assign(node.style, { width: Math.round(r.width) + 'px', height: Math.round(r.height) + 'px' });
          return node;
        }
        if (/^(input|textarea|select)$/.test(e.localName)) { node.tag = e.localName === 'select' ? 'div' : e.localName; node.type = e.type === 'checkbox' || e.type === 'radio' ? e.type : 'text'; if (e.placeholder) node.placeholder = 'Exemple'; return node; }
        for (const pseudo of ['::before', '::after']) {
          const content = getComputedStyle(e, pseudo).content;
          if (content && content !== 'none' && content !== 'normal') (node.pseudo ||= {})[pseudo] = { content: /^["']["']$/.test(content) ? '""' : '"•"', ...styleOf(e, e, pseudo) };
        }
        const inner = e.openOrClosedShadowRoot || e;
        for (const c of inner.childNodes) {
          if (c.nodeType === 3 && c.data.trim()) node.children.push({ text: sample(c.data, e.localName) });
          else if (c.nodeType === 1) for (const x of c.localName === 'slot' ? c.assignedNodes({ flatten: true }) : [c]) {
            if (x.nodeType === 3) { if (x.data.trim()) node.children.push({ text: sample(x.data, e.localName) }); } else { const n = read(x, e); if (n) node.children.push(n); }
          }
        }
        return node;
      };
      const tree = read(root, null);
      // Le fond derrière l'élément : sans lui, un texte blanc paraîtrait vide.
      let behind = '';
      for (let p = root.parentElement; p && !behind; p = p.parentElement) { const c = getComputedStyle(p).backgroundColor; if (!/rgba\(.*, 0\)|transparent/.test(c)) behind = c; }

      // États, petit écran et animations : lus dans les feuilles que le navigateur laisse lire.
      const keyframes = {};
      const names = new Set(nodes.flatMap((n) => [n, ...Object.values(n.pseudo || {}).map((style) => ({ style }))]).flatMap((n) => (n.style.animation || '').split(/[\s,]+/)));
      const vars = {};
      const STATE = /:(hover|focus-visible|focus-within|focus|active|disabled|checked)\b/g;
      const declared = (rule, e) => {
        const out = {};
        for (const p of rule.style) {
          if (p.startsWith('--')) continue;
          const raw = rule.style.getPropertyValue(p);
          out[p] = tidy(raw.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^)]*\))?[^()]*))?\)/g, (_, name, back) => getComputedStyle(e).getPropertyValue(name).trim() || back || ''));
        }
        return grouped(out);
      };
      const visit = (rules, media) => {
        for (const rule of rules) {
          if (rule.type === CSSRule.KEYFRAMES_RULE) { if (names.has(rule.name)) keyframes[rule.name] = tidy(rule.cssText); continue; }
          const inner = rule.media ? [media, rule.media.mediaText].filter(Boolean).join(' and ') : media;
          if (rule.cssRules?.length && !rule.selectorText) { visit(rule.cssRules, inner); continue; }
          if (!rule.selectorText) continue;
          const small = media && /max-width|width\s*<|min-width/.test(media) && !matchMedia(media).matches;
          for (const selector of rule.selectorText.split(/,(?![^(]*\))/)) {
            const states = [...selector.matchAll(STATE)].map((m) => m[1]);
            if (!states.length && !small) {
              if (/var\(/.test(rule.cssText)) for (const [e] of pairs) { let hit; try { hit = e.matches(selector); } catch {} if (hit) for (const [, v] of rule.cssText.matchAll(/var\(\s*(--[\w-]+)/g)) { const value = getComputedStyle(e).getPropertyValue(v).trim(); if (value) vars[v] = tidy(value); } }
              continue;
            }
            if (media && !small && !matchMedia(media).matches) continue;
            const plain = selector.replace(STATE, '').replace(/::(before|after)/, '').trim() || '*';
            for (const [e, node] of pairs) {
              let hit = false;
              try { hit = e.matches(plain); } catch {}
              if (!hit) continue;
              const style = declared(rule, e);
              if (!Object.keys(style).length) continue;
              if (small) Object.assign(((node.small ||= {})[media] ||= {}), style);
              else Object.assign(((node.states ||= {})[states[0]] ||= {}), style);
            }
          }
          if (rule.cssRules?.length) visit(rule.cssRules, inner);
        }
      };
      for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets || []), ...(root.getRootNode().styleSheets || [])]) {
        if (sheet.disabled || sheet.ownerNode?.id === 'pouley-simple') continue;
        try { visit(sheet.cssRules, sheet.media?.mediaText || ''); }
        catch { let from = ''; try { from = new URL(sheet.href).hostname; } catch {} missing.add(`La feuille de style de ${from || 'ce site'} ne peut pas être lue : des états au survol ou des animations peuvent manquer.`); }
      }
      const r = root.getBoundingClientRect();
      return { tree, behind, keyframes, vars, missing: [...missing], width: Math.round(r.width), height: Math.round(r.height), site: location.hostname,
        fonts: [...new Set(nodes.map((n) => n.style['font-family']).concat(getComputedStyle(root).fontFamily).filter(Boolean).map((f) => f.split(',')[0].replace(/["']/g, '').trim()))].filter((f) => f !== 'system-ui') };
    } finally { for (const [a, effect] of moving) a.effect = effect; host.remove(); }
  };
  // Une page de mot de passe ou de paiement ne donne rien.
  self.__pouleyPrivate = () => !!document.querySelector('input[type="password"], input[autocomplete^="cc-"], input[autocomplete="one-time-code"]');
})();
