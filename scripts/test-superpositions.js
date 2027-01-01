const m = superpositions();
const all = () => [...Services.wm.getEnumerator(null)];
const add = async (label, how) => {
  const n = m.all().length;
  await how();
  const s = await t.until(label, () => m.all().length > n && m.all().at(-1));
  s.f.point = () => ({ x: -9999, y: -9999 }); // souris simulée, hors des fenêtres
  await t.wait(700);
  return s;
};
const press = async (path) => {
  await t.cmd('tab.new', { url: t.site + path });
  await t.until(path, () => t.main().currentURI.spec.endsWith(path) && !t.main().webProgress.isLoadingDocument);
  await t.wait(500);
  win.focus();
  // Le clic n'arrive à la page qu'une fois l'onglet affiché.
  for (let i = 0; i < 4 && !/Détachée/.test(t.main().contentTitle); i++) { t.mouse(60, 40); await t.wait(700); }
  if (!/Détachée/.test(t.main().contentTitle)) t.note(path + ' : ' + t.main().contentTitle + JSON.stringify(await t.page(() => { const v = document.querySelector('video'); return [document.visibilityState, document.hasFocus(), v && [v.readyState, v.paused, v.currentTime, String(v.error && v.error.message)]]; })));
};
const k = () => m.all()[0].f.scale;
const area = (s) => s.f.work(s.f.shown());
const hides = () => { const r = m.all().map((s) => s.f.shown()); return r.some((a, i) => r.slice(i + 1).some((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2)); };
const calm = (label) => t.until(label, () => m.all().every((s) => !s.f.frame));
const click = (s, label) => {
  const b = [...s.win.document.querySelectorAll('#pouley-barre button, #pouley-reglages button')].find((e) => e.title.startsWith(label) || e.textContent === label);
  t.ok(b, 'Bouton introuvable : ' + label);
  b.click();
};
const open = async (s) => {
  m.togglePanel(s);
  await t.until('Panneau ouvert', () => s.panel.state === 'open');
};
// Toutes les commandes sont dans la fenêtre, à leur vraie taille.
const reachable = (s, label) => {
  for (const b of s.win.document.querySelectorAll('#pouley-barre button:not([hidden])')) {
    const r = b.getBoundingClientRect();
    t.ok(r.width > 20 && r.left >= 0 && r.right <= s.win.innerWidth, `${label} : « ${b.title} » hors de la fenêtre (${r.left}–${r.right} sur ${s.win.innerWidth})`);
  }
};
win.maximize();
await t.load('/page1');
const a = await add('page', () => t.cmd('tab.float'));
reachable(a, 'Page');
m.size(a, 'petite');
await t.wait(200);
t.ok(Math.abs((a.f.shown().right - a.f.shown().left) / k() - 320) < 4, 'Petite : ' + JSON.stringify(a.f.shown()));
reachable(a, 'Petite page');
await t.shot('page-petite', a.win);
m.size(a, 'moyenne');
await open(a);
const box = a.panel.firstElementChild;
t.ok(box.scrollHeight <= box.clientHeight + 1 && a.panel.getBoundingClientRect().height >= box.getBoundingClientRect().height - 1, 'Panneau coupé');
a.panel.hidePopup();

const v = await add('vidéo', () => press('/video'));
const d = await add('site', () => press('/fenetre'));
t.ok(!d.root.hasAttribute('pouley-bar') && Math.abs(d.win.gBrowser.selectedBrowser.getBoundingClientRect().width - d.win.innerWidth) < 2, `Fenêtre du site : barre vide encore là (${d.win.gBrowser.selectedBrowser.getBoundingClientRect().width} sur ${d.win.innerWidth})`);
for (const s of [v, d]) reachable(s, s.kind);
t.ok(d.win.mozInnerScreenY * k() - d.f.shown().top < 8, 'Barre de titre de Windows en double');
t.ok(!hides(), 'Une nouvelle fenêtre en cache une autre');
await t.shot('site', d.win);
t.ok(v.title() === 'Détachée' && d.title() === '127.0.0.1', 'Titres : ' + v.title() + ' ' + d.title());

await t.shot('video', v.win);

// Transparence et clics au travers de la vidéo ; sa barre reste cliquable.
await open(v);
v.parts.op.value = 50;
v.parts.op.dispatchEvent(new v.win.Event('input', { bubbles: true }));
t.ok(Math.abs(v.f.alpha - 0.5) < 0.01, 'Vidéo à 50 %');
click(v, 'La souris agit');
v.panel.hidePopup();
await t.until('Clics traversants', () => v.f.through && v.f.passing);
const r = v.f.shown();
v.f.point = () => ({ x: r.left + 40, y: r.top + 12 });
await t.until('Barre cliquable', () => !v.f.passing);
v.f.point = () => ({ x: r.left + 40, y: r.top + 120 });
await t.until('Page traversée', () => v.f.passing);
v.f.set({ through: false, opacity: 1 });

// Dispositions : rangées, à l'écran, et elles accueillent une nouvelle fenêtre.
await t.cmd('tab.new', { url: t.site + '/page3' });
await t.until('page3', () => t.main().currentURI.spec.endsWith('/page3'));
const b = await add('page 2', () => t.cmd('tab.float'));
t.ok(!hides(), 'La quatrième fenêtre en cache une autre');
for (const name of ['rangee', 'gauche', 'droite', 'cotes', 'grille']) {
  m.arrange(name, a);
  await calm(name);
  await t.wait(60);
  t.ok(!hides(), 'Chevauchement : ' + name + JSON.stringify(m.all().map((s) => [s.kind, s.f.shown()])));
  const w = area(a);
  for (const s of m.all()) { const q = s.f.shown(); t.ok(q.left >= w.left && q.top >= w.top && q.right <= w.right + 1 && q.bottom <= w.bottom + 1, `${name} : ${s.kind} hors de l’écran`); }
}
m.arrange('rangee', a);
await calm('rangée');
const before = m.all();
t.ok(before.every((s, i) => !i || s.f.shown().left > before[i - 1].f.shown().left), 'Ordre de gauche à droite');
// Glisser la première sur la dernière change l'ordre.
const end = before.at(-1).f.shown();
before[0].f.move(end.left, end.top);
before[0].f.dropped({ x: 0, y: 0 });
await calm('réordonnée');
t.ok(m.all().at(-1) === before[0] && !hides(), 'Ordre après glissé');
// Fermer la vidéo par sa barre : la rangée se resserre.
click(v, 'Fermer la vidéo');
await t.until('Vidéo fermée', () => v.win.closed && m.all().length === 3);
await calm('resserrée');
t.ok(!hides() && m.currentLayout() === 'rangee', 'Rangée resserrée');
// Réduire une fenêtre à la main : les autres se resserrent, et elle retrouve sa place.
b.win.minimize();
await t.until('Une réduite', () => b.f.minimized);
await calm('sans elle');
await t.until('Deux places', () => m.all().filter((s) => s !== b).every((s) => (s.f.shown().right - s.f.shown().left) / k() > 470));
b.win.restore();
await t.until('Trois places', () => !b.f.minimized && !b.f.frame && !hides());
m.minimizeAll();
await t.until('Réduites', () => m.all().every((s) => s.f.minimized));
await t.cmd('float.restore');
await t.until('Réaffichées', () => m.all().every((s) => !s.f.minimized));
// Ramener et fermer sont deux gestes différents.
const tabs = () => t.back(() => T.store.state.poulaillers.flatMap((p) => p.tabs).length);
const count = await tabs();
click(b, 'Ramener');
await t.until('Ramenée', () => b.win.closed);
t.ok(await tabs() === count, 'Ramener garde l’onglet');
click(a, 'Fermer l’onglet');
await t.until('Onglet fermé', async () => { if (a.win.closed && await tabs() === count - 1) return true; throw new Error(JSON.stringify([a.win.closed, count, await t.back(() => [T.store.state.poulaillers.flatMap((p) => p.tabs).map((x) => x.url), [...T.runtime.entries()].map(([i, r]) => [i, r.chromeId, r.floatWindowId])])])); }, 60);
click(d, 'Fermer la fenêtre');
await t.until('Plus rien', () => !m.all().length && m.currentLayout() === 'libre');

// Popup de connexion : l'adresse de Firefox, pas de barre vide.
await t.cmd('tab.new', { url: t.site + '/popup' });
await t.until('popup', () => t.main().currentURI.spec.endsWith('/popup'));
await t.wait(400);
win.focus();
t.mouse(60, 40);
const pop = await t.until('Popup ouvert', () => browserWindows().find((w) => w.document.documentElement.hasAttribute('popup-window') && w.gBrowserInit?.delayedStartupFinished));
await t.wait(200);
t.ok(!pop.document.getElementById('pouley-sidebox') && pop.gURLBar.getBoundingClientRect().width > 100, 'Popup sans adresse');
