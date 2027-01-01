// Choisir un élément de la page (capture, inspiration). Injecté à la demande ; un calque
// fermé couvre la page : le site ne reçoit ni le clic ni le survol, et rien ne reste ensuite.
(() => {
  self.__pouleyCible?.(null);
  const NAMES = { img: 'Image', picture: 'Image', svg: 'Dessin', video: 'Vidéo', canvas: 'Dessin', table: 'Tableau', button: 'Bouton', a: 'Lien', nav: 'Menu', header: 'En-tête',
    footer: 'Pied de page', form: 'Formulaire', input: 'Champ', textarea: 'Champ', select: 'Liste', ul: 'Liste', ol: 'Liste', p: 'Paragraphe', article: 'Article', section: 'Section',
    aside: 'Encadré', pre: 'Code', code: 'Code', iframe: 'Cadre', figure: 'Figure', main: 'Contenu', body: 'Page', h1: 'Titre', h2: 'Titre', h3: 'Titre', h4: 'Titre', blockquote: 'Citation' };
  const nameOf = (e) => {
    if (NAMES[e.localName]) return NAMES[e.localName];
    if (e.getAttribute('role') === 'button') return 'Bouton';
    const s = getComputedStyle(e);
    return s.borderRadius !== '0px' && (s.boxShadow !== 'none' || s.borderTopWidth !== '0px' || s.backgroundColor !== 'rgba(0, 0, 0, 0)') ? 'Carte' : 'Bloc';
  };
  const inside = (e) => e.openOrClosedShadowRoot || e.shadowRoot;
  const parentOf = (e) => e.parentElement || e.getRootNode().host || null;
  const size = (r) => `${Math.round(r.width)} × ${Math.round(r.height)}`;

  self.__pouleyPick = ({ hint, options }) => new Promise((resolve) => {
    const host = document.createElement('div');
    host.setAttribute('style', 'all:initial;position:fixed;inset:0;z-index:2147483647;cursor:crosshair;');
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      .hint{position:fixed;top:14px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:7px 14px;border-radius:999px;background:rgba(18,18,22,.94);color:#f3f3f5;font:13px system-ui,sans-serif;white-space:nowrap;pointer-events:none;max-width:calc(100vw - 20px);overflow:hidden}
      .hint b{font-weight:600;color:#ffe100}
      .box{position:fixed;box-sizing:border-box;outline:2px solid #ffe100;outline-offset:1px;background:rgba(255,225,0,.1);display:none;pointer-events:none}
      .tag{position:fixed;padding:3px 8px;border-radius:7px;background:#ffe100;color:#111;font:600 11.5px system-ui,sans-serif;display:none;white-space:nowrap;pointer-events:none}
      .flash{background:#fff;opacity:0;transition:opacity 120ms cubic-bezier(.23,1,.32,1)}
      @media (prefers-reduced-motion: reduce){.flash{background:rgba(255,225,0,.1);opacity:1;transition:none;outline-color:#fff}}
    </style><div class="box"></div><div class="tag"></div><div class="hint"></div>`;
    const [box, tag, bar] = ['.box', '.tag', '.hint'].map((s) => root.querySelector(s));
    const choice = { margin: 0, clear: true };
    const say = () => {
      bar.textContent = hint;
      if (!options) return;
      const b = document.createElement('b');
      b.textContent = `M marge ${choice.margin} px · F fond ${choice.clear ? 'transparent' : 'de la page'}`;
      bar.append(b);
    };
    say();
    let target = null;
    let trail = []; // enfants quittés avec la molette, pour y redescendre
    let mouse = null;
    const draw = () => {
      if (!target?.isConnected) { box.style.display = tag.style.display = 'none'; return; }
      const r = target.getBoundingClientRect();
      Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      tag.textContent = `${nameOf(target)}, ${size(r)}`;
      tag.style.display = 'block';
      tag.style.left = Math.max(6, Math.min(r.left, innerWidth - tag.offsetWidth - 6)) + 'px';
      tag.style.top = (r.top > 30 ? r.top - 26 : Math.min(innerHeight - 28, Math.max(6, r.bottom + 6))) + 'px';
    };
    const aim = (x, y) => {
      let found = document.elementsFromPoint(x, y).find((e) => e !== host);
      for (let next; found && inside(found) && (next = inside(found).elementsFromPoint(x, y).find((e) => e !== found && inside(found).contains(e)));) found = next;
      if (!found || found === document.documentElement) return;
      if (found.closest('svg')) found = found.closest('svg');
      target = found; trail = []; draw();
    };
    const up = () => { const p = target && parentOf(target); if (p && p !== document.documentElement) { trail.push(target); target = p; draw(); } };
    const down = () => {
      const next = trail.pop() || (mouse && [...(target?.children || [])].find((c) => { const r = c.getBoundingClientRect(); return mouse.x >= r.left && mouse.x < r.right && mouse.y >= r.top && mouse.y < r.bottom; })) || target?.firstElementChild;
      if (next) { target = next; draw(); }
    };
    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const finish = (result) => {
      removeEventListener('keydown', key, true);
      removeEventListener('scroll', draw, true);
      self.__pouleyCible = null;
      if (!result) { host.remove(); return resolve(null); }
      // Le calque, vidé, reste jusqu'à la fin de la photo : l'élément n'est pas pris « survolé ».
      const clean = () => {
        root.replaceChildren();
        host.style.setProperty('visibility', 'visible', 'important');
        self.__pouleyShield = () => { host.remove(); self.__pouleyShield = null; };
        setTimeout(() => self.__pouleyShield?.(), 8000);
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(result)));
      };
      box.classList.add('flash');
      box.style.opacity = '.75';
      requestAnimationFrame(() => { box.style.opacity = '0'; });
      setTimeout(clean, 130);
    };
    self.__pouleyCible = finish;
    const accept = () => {
      if (!target) return;
      self.__pouleyTarget = target;
      const r = target.getBoundingClientRect();
      finish({ name: nameOf(target), ...choice, width: Math.round(r.width), height: Math.round(r.height) });
    };
    const key = (e) => {
      if (!['Escape', 'Enter', 'ArrowUp', 'ArrowDown', 'm', 'M', 'f', 'F'].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
      stop(e);
      if (e.key === 'Escape') finish(null);
      else if (e.key === 'Enter') accept();
      else if (e.key === 'ArrowUp') up();
      else if (e.key === 'ArrowDown') down();
      else if (options) { if (/m/i.test(e.key)) choice.margin = { 0: 16, 16: 32, 32: 0 }[choice.margin]; else choice.clear = !choice.clear; say(); }
    };
    host.addEventListener('pointermove', (e) => { if (mouse && mouse.x === e.clientX && mouse.y === e.clientY) return; mouse = { x: e.clientX, y: e.clientY }; aim(mouse.x, mouse.y); });
    let wheel = 0;
    host.addEventListener('wheel', (e) => { stop(e); if (Date.now() - wheel < 90) return; wheel = Date.now(); if (e.deltaY < 0) up(); else down(); }, { passive: false });
    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'pointerup', 'contextmenu', 'auxclick', 'dblclick']) host.addEventListener(type, stop);
    host.addEventListener('click', (e) => { stop(e); if (e.button === 0) { if (!target) aim(e.clientX, e.clientY); accept(); } });
    addEventListener('keydown', key, true);
    addEventListener('scroll', draw, true);
    document.documentElement.append(host);
    document.activeElement?.blur?.();
  });

  // Isole l'élément choisi le temps de la photo, puis remet tout. Gecko peint toujours un fond
  // sous la page : il est mis en blanc, puis en noir (`__pouleyBehind`), et la différence donne
  // la transparence exacte (core/tools.js). Sans isolement, seul son cadre est donné.
  self.__pouleyIsolate = ({ clear, margin }) => {
    const e = self.__pouleyTarget;
    if (!e?.isConnected) return null;
    const sheets = [];
    if (clear) {
      const css = `*, *::before, *::after { visibility: hidden !important; } *, *::before, *::after { transition: none !important; animation-play-state: paused !important; }
        html { background: var(--pouley-fond, #fff) !important; } body:not([data-pouley-photo]) { background: transparent !important; }
        [data-pouley-photo], [data-pouley-photo] *, [data-pouley-photo]::before, [data-pouley-photo]::after, [data-pouley-photo] *::before, [data-pouley-photo] *::after { visibility: visible !important; }`;
      // Ce qui était déjà invisible dans l'élément le reste.
      const hidden = [...e.querySelectorAll('*')].filter((c) => getComputedStyle(c).visibility !== 'visible');
      e.setAttribute('data-pouley-photo', '');
      for (const c of hidden) c.setAttribute('data-pouley-cache', '');
      const roots = new Set([document]);
      for (let r = e.getRootNode(); r !== document; r = r.host.getRootNode()) roots.add(r);
      for (const r of roots) {
        const style = document.createElement('style');
        style.textContent = css + ' [data-pouley-photo] [data-pouley-cache] { visibility: hidden !important; }';
        (r.head || r.documentElement || r).append(style);
        sheets.push(style);
      }
    }
    const html = document.documentElement;
    const styled = html.getAttribute('style');
    const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    self.__pouleyBehind = (color) => { html.style.setProperty('--pouley-fond', color); return frames(); };
    self.__pouleyRestore = () => {
      self.__pouleyShield?.();
      if (styled === null) html.removeAttribute('style'); else html.setAttribute('style', styled);
      for (const s of sheets) s.remove();
      for (const c of e.querySelectorAll('[data-pouley-cache]')) c.removeAttribute('data-pouley-cache');
      e.removeAttribute('data-pouley-photo');
    };
    // Une ombre dépasse du cadre : on lui laisse sa place.
    const shadow = clear && getComputedStyle(e).boxShadow !== 'none' ? Math.min(60, Math.max(...(getComputedStyle(e).boxShadow.replace(/rgba?\([^)]*\)/g, '').match(/-?\d+(\.\d+)?/g) || [0]).map((n) => Math.abs(n))) * 1.5) : 0;
    const m = Math.max(margin, Math.ceil(shadow));
    const r = e.getBoundingClientRect();
    return frames().then(() => ({ x: r.left + scrollX - m, y: r.top + scrollY - m, width: r.width + 2 * m, height: r.height + 2 * m, dpr: devicePixelRatio }));
  };
})();
