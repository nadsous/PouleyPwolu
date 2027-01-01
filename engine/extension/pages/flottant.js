// Barre de la fenêtre flottante (reprise de src/renderer/float.js) : titre de la page,
// transparence de la fenêtre, précédent, recharger, ramener dans le navigateur, fermer.
(async () => {
  const I = self.PouleyIcons;
  const $ = (id) => document.getElementById(id);
  const win = await chrome.windows.getCurrent();
  const cmd = (name, arg) => chrome.runtime.sendMessage({ type: 'float.cmd', windowId: win.id, name, arg }).catch(() => null);

  $('logo').innerHTML = I.svg('poule');
  $('op-ic').innerHTML = I.svg('opacite');
  $('back').innerHTML = PouleyIcons.svg('precedent');
  $('reload').innerHTML = PouleyIcons.svg('rafraichir');
  $('dock').innerHTML = I.svg('ramener');
  $('close').innerHTML = I.svg('fermer');

  $('back').onclick = () => cmd('back');
  $('reload').onclick = () => cmd('reload');
  for (const [id, icon] of [['quiet', 'fantome'], ['through', 'selection'], ['simple', 'page'], ['size', 'superposition']]) $(id).innerHTML = I.svg(icon);
  for (const id of ['quiet', 'through', 'simple']) $(id).onclick = async () => { await cmd(id); show(await cmd('info')); };
  // Petite, moyenne, moitié d'écran : un seul bouton, qui annonce la taille suivante.
  const SIZES = [['petite', 'petite'], ['moyenne', 'moyenne'], ['moitie', 'moitié d’écran']];
  let size = 1;
  const nextSize = () => { $('size').title = 'Taille suivante : ' + SIZES[(size + 1) % 3][1]; $('size').setAttribute('aria-label', $('size').title); };
  $('size').onclick = () => { size = (size + 1) % 3; cmd('size', SIZES[size][0]); nextSize(); };
  nextSize();
  $('dock').onclick = () => cmd('dock');
  $('close').onclick = () => cmd('close');
  const opacity = $('opacity');
  const setOpacity = (v) => {
    opacity.value = v;
    opacity.setAttribute('aria-valuetext', `${Math.round(v * 100)} %`);
  };
  opacity.oninput = () => { setOpacity(Number(opacity.value)); cmd('opacity', Number(opacity.value)); };
  opacity.ondblclick = () => { setOpacity(1); cmd('opacity', 1); };

  // Au minimum, la barre serait aussi pâle que la page : les autres boutons repassent la
  // fenêtre à 100 %. Le curseur garde la valeur choisie pour qu'on voie le résultat. Le délai
  // à la sortie évite un clignotement en passant d'un bouton à l'autre.
  let peeking = false;
  let restoreTimer = 0;
  const peek = (on) => {
    clearTimeout(restoreTimer);
    if (on === peeking) return;
    peeking = on;
    cmd('peek', on);
  };
  const wantsPeek = () => !!document.querySelector('.bar button:hover, .bar button:focus-visible');
  const update = (e) => {
    if (e.target === opacity) { peek(false); return; }
    const entering = e.type === 'pointerover' || e.type === 'focusin';
    if (entering && wantsPeek()) { peek(true); return; }
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(() => peek(wantsPeek()), 300);
  };
  for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout']) {
    document.querySelector('.bar').addEventListener(type, update);
  }
  // Le titre est une zone de déplacement Windows : y entrer peut ne produire aucun pointerout,
  // et :hover peut rester sur le bouton quitté.
  const leave = () => { clearTimeout(restoreTimer); restoreTimer = setTimeout(() => peek(false), 300); };
  document.documentElement.addEventListener('pointerleave', leave);
  addEventListener('blur', leave);

  function show(info) {
    if (!info) return;
    for (const id of ['quiet', 'through', 'simple']) $(id).setAttribute('aria-pressed', String(!!info[id]));
    $('title').textContent = info.through ? 'Clics au travers · Ctrl+Maj+P pour reprendre' : info.title || info.url;
    $('title').title = info.url;
    document.title = (info.title || 'Superposition') + ' — PouleyPwolu';
    const fav = $('fav');
    if (info.favicon) { fav.src = info.favicon; fav.hidden = false; $('logo').hidden = true; }
    else { fav.hidden = true; $('logo').hidden = false; }
    if (typeof info.opacity === 'number') setOpacity(info.opacity);
    // Bouton qu'on vient d'utiliser désactivé : le focus passe à Recharger, pas à <body>.
    const held = document.hasFocus() && document.activeElement === $('back');
    $('back').disabled = !info.canGoBack;
    if (held && $('back').disabled) $('reload').focus({ preventScroll: true });
  }
  $('fav').onerror = () => { $('fav').hidden = true; $('logo').hidden = false; };
  // Titre et adresse suivent la page affichée dans la fenêtre.
  chrome.tabs.onUpdated.addListener((_id, _c, tab) => { if (tab.windowId === win.id) cmd('info').then(show); });
  show(await cmd('info'));

  // La petite barre sert de barre de titre : on indique au navigateur ses zones sans
  // bouton (titre compris) ; il y pose de vraies zones de déplacement Windows.
  const P = (globalThis.browser && browser.pouleyPrivate) || chrome.pouleyPrivate;
  // L'historique change aussi sans tabs.onUpdated (iframe, pushState à la même adresse).
  P?.onHistoryState?.addListener((id) => {
    chrome.tabs.get(id).then((tab) => { if (tab.windowId === win.id) cmd('info').then(show); }, () => {});
  });
  chrome.runtime.onMessage.addListener((msg) => { if (msg?.type === 'float.changed' && msg.windowId === win.id) cmd('info').then(show); });
  const bar = document.querySelector('.bar');
  function regions() {
    const b = bar.getBoundingClientRect();
    const blocks = [...bar.querySelectorAll('button, input, label')].map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && getComputedStyle(document.body).opacity !== '0').sort((a, c) => a.left - c.left);
    const out = [];
    let x = b.left;
    for (const r of blocks) {
      if (r.left - x > 6) out.push({ x, y: b.top, width: r.left - x, height: b.height });
      x = Math.max(x, r.right);
    }
    if (b.right - x > 6) out.push({ x, y: b.top, width: b.right - x, height: b.height });
    return out.map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }));
  }
  let last = '';
  const send = () => {
    const r = regions();
    const key = JSON.stringify(r);
    if (key === last || !P || !P.setDragRegions) return;
    last = key;
    P.setDragRegions(win.id, r, 'top').catch(() => { last = ''; });
  };
  new ResizeObserver(send).observe(bar);
  addEventListener('resize', send);
  setInterval(send, 1500);
  send();
})();
