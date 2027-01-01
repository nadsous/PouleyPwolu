const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs');
const u = ctypes.open('user32.dll');
const getLong = u.declare('GetWindowLongPtrW', ctypes.winapi_abi, ctypes.intptr_t, ctypes.voidptr_t, ctypes.int);
const styleOf = (w) => Number(getLong(ctypes.voidptr_t(ctypes.UInt64(hwndOf(w))), -20).toString());
const TOP = 8, LAYER = 0x80000, THROUGH = 0x20;
await t.load('/article');
await t.cmd('tab.new', { url: t.site + '/autre', background: true });
const m = superpositions();
// Souris simulée : la vraie n'est pas déplacée.
let mouse = { x: 0, y: 0 };
const open = async (how = () => t.cmd('tab.float')) => {
  await how();
  const s = await t.until('Superposition', () => m.all()[0]);
  s.f.point = () => ({ ...mouse });
  await t.wait(600);
  return s;
};
const click = (title) => {
  const b = [...s.win.document.querySelectorAll('#pouley-barre button, #pouley-reglages button')].find((e) => e.title.startsWith(title));
  t.ok(b, 'Bouton introuvable : ' + title);
  b.click();
};
let s = await open();
let { f, win: w } = s;
const root = w.document.documentElement;
t.ok(styleOf(w) & TOP, 'La superposition doit être au premier plan');
t.ok(!(styleOf(w) & LAYER), 'Opaque : aucun calque');

// Le curseur de la barre.
const slide = (v) => { s.ui.op.value = v; for (const e of ['input', 'change']) s.ui.op.dispatchEvent(new w.Event(e, { bubbles: true })); };
slide(60);
t.ok(styleOf(w) & LAYER && Math.abs(f.alpha - 0.6) < 0.01, 'Calque à 60 %');
slide(100);
t.ok(!(styleOf(w) & LAYER), 'Opaque sans calque');

m.togglePanel(s);
await t.until('Panneau', () => s.panel.state === 'open');
click('Reste au-dessus');
t.ok(!(styleOf(w) & TOP), 'Plus toujours devant');
click('Reste au-dessus');
t.ok(styleOf(w) & TOP, 'De nouveau devant');
// Échap ferme le panneau et rend le clavier à son bouton.
s.parts.op.focus();
s.parts.op.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
await t.until('Panneau fermé', () => s.panel.state === 'closed' && w.document.activeElement === s.ui.more);

// Laisser passer les clics, et en sortir avec le raccourci.
click('La souris agit');
await t.until('Clics traversants', () => styleOf(w) & THROUGH && root.hasAttribute('pouley-traverse'));
await t.until('Connu du navigateur', () => t.back(() => [...T.runtime.values()].some((r) => r.float?.through)));
Services.obs.notifyObservers(win, COMMAND_TOPIC, 'float');
await t.until('Raccourci : clics rendus', () => !(styleOf(w) & THROUGH) && !root.hasAttribute('pouley-traverse'));

// Se faire oublier : transparente au repos, nette au survol.
win.focus();
click('Transparente au repos');
await t.until('Transparente au repos', () => f.alpha < 0.45, 60);
const r = f.shown();
mouse = { x: r.left + 50, y: r.top + 90 };
await t.until('Nette au survol', () => f.alpha === 1, 40);
mouse = { x: 0, y: 0 };
click('Transparente au repos');
slide(100);

// Barre fixe par défaut ; sinon elle s'efface, puis revient avec la souris.
const top = () => s.ui.bar.getBoundingClientRect().top;
await t.wait(2300);
t.ok(top() === 0, 'La barre fixe ne part jamais');
click('La barre reste');
await t.until('Barre effacée', () => top() < -30, 80);
mouse = { x: r.left + 60, y: r.top + 90 };
await t.until('Barre revenue', () => top() > -1, 20);
click('La barre reste');

// Lancer vers le coin en haut à gauche : même calcul que le vrai geste.
m.size(s, 'petite');
await t.wait(200);
const work = f.work(f.shown());
mouse = { x: (work.left + work.right) / 2, y: (work.top + work.bottom) / 2 };
f.move(mouse.x, mouse.y);
f.dropped({ x: -3, y: -3 });
await t.until('Rangée en haut à gauche', () => { const q = f.shown(); return !f.frame && Math.abs(q.left - work.left) < 40 && Math.abs(q.top - work.top) < 40; }, 60);
// Les neuf places : en bas à droite, puis retour.
m.put(s, 8);
await t.until('En bas à droite', () => { const q = f.shown(); return !f.frame && Math.abs(q.right - work.right) < 40 && Math.abs(q.bottom - work.bottom) < 40; }, 60);
m.put(s, 0);
await t.until('De retour', () => !f.frame && f.shown().left < work.left + 40, 60);
const kept = f.rect();

// Vue simplifiée, aller et retour.
const view = w.gBrowser.selectedBrowser.browsingContext;
const html = () => t.run(view, () => document.documentElement.outerHTML);
const before = await html();
click('Seulement');
await t.until('Menu caché', () => t.run(view, () => !document.querySelector('nav').checkVisibility() && !document.querySelector('aside').checkVisibility() && document.querySelector('article').checkVisibility()));
await t.until('Bouton à jour', () => s.simple);
click('Seulement');
await t.until('Page rendue', () => !s.simple);
t.ok(await html() === before, 'La page doit redevenir identique');

// Place et transparence retenues pour ce site.
slide(70);
click('Ramener dans');
await t.until('Revenue dans le navigateur', () => w.closed);
// Ctrl+Maj+P ouvre la superposition, pas une fenêtre privée.
win.focus();
s = await open(() => t.key('p', { ctrlKey: true, shiftKey: true }));
({ f, win: w } = s);
t.ok(!lazy.PrivateBrowsingUtils.isWindowPrivate(w), 'Fenêtre privée ouverte');
const again = f.rect();
t.ok(Math.abs(again.left - kept.left) < 4 && Math.abs(again.top - kept.top) < 4, `Place retenue : ${JSON.stringify([kept, again])}`);
t.ok(Math.abs(f.opacity - 0.7) < 0.01 && styleOf(w) & LAYER, 'Transparence retenue');
await t.shot('flottante', w);
w.close();
// Après un redémarrage : la fenêtre marquée rend son onglet au navigateur.
const lost = win.OpenBrowserWindow();
await whenReady(lost);
lazy.SessionStore.setCustomWindowValue(lost, FLOAT_MARK, '1');
const count = win.gBrowser.tabs.length;
adoptLostFloat(lost);
await t.until('Onglet rendu', () => lost.closed && win.gBrowser.tabs.length === count + 1);
u.close();
