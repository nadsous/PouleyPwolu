const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs');
const u = ctypes.open('user32.dll');
const getLong = u.declare('GetWindowLongPtrW', ctypes.winapi_abi, ctypes.intptr_t, ctypes.voidptr_t, ctypes.int);
const styleOf = (w) => Number(getLong(ctypes.voidptr_t(ctypes.UInt64(hwndOf(w))), -20).toString());
const TOP = 8, LAYER = 0x80000, THROUGH = 0x20;
await t.load('/article');
await t.cmd('tab.new', { url: t.site + '/autre', background: true });
const open = async (how = () => t.cmd('tab.float')) => {
  const before = new Set(browserWindows());
  await how();
  const w = await t.until('Fenêtre flottante', () => browserWindows().find((x) => !before.has(x) && floats.has(x) && x.document.getElementById('pouley-topbar')));
  await t.wait(900);
  return w;
};
let w = await open();
let f = floats.get(w);
t.ok(styleOf(w) & TOP, 'La superposition doit être au premier plan');
t.ok(!(styleOf(w) & LAYER), 'Opaque : aucun calque');
const bar = () => w.document.getElementById('pouley-topbar').browsingContext;
// Souris simulée.
let mouse = { x: 0, y: 0 }, pressed = false;
f.point = () => ({ ...mouse });
const floatId = t.extension().windowManager.getWrapper(w).id;
const send = (name, arg) => t.run(bar(), (windowId, n, a) => chrome.runtime.sendMessage({ type: 'float.cmd', windowId, name: n, arg: a }), floatId, name, arg);

await send('opacity', 0.6);
await t.until('Calque à 60 %', () => styleOf(w) & LAYER && Math.abs(f.alpha - 0.6) < 0.01);
await send('opacity', 1);
await t.until('Opaque sans calque', () => !(styleOf(w) & LAYER));

// Laisser passer les clics, et en sortir avec le raccourci.
await send('through');
await t.until('Clics traversants', () => styleOf(w) & THROUGH && w.document.documentElement.hasAttribute('pouley-traverse'));
await t.until('Repère dans la barre', () => t.run(bar(), () => document.getElementById('title').textContent.includes('Ctrl+Maj+P')));
Services.obs.notifyObservers(win, COMMAND_TOPIC, 'float');
await t.until('Raccourci : clics rendus', () => !(styleOf(w) & THROUGH) && !w.document.documentElement.hasAttribute('pouley-traverse'));

// Se faire oublier : transparente au repos, nette au survol.
win.focus();
await send('quiet');
await t.until('Transparente au repos', () => f.alpha < 0.45, 60);
const r = f.rect();
mouse = { x: r.left + 50, y: r.top + 90 };
await t.until('Nette au survol', () => f.alpha === 1, 40);
mouse = { x: 0, y: 0 };
await send('quiet');
await send('opacity', 1);

// La barre s'efface, puis revient avec la souris.
await t.until('Barre effacée', () => w.document.documentElement.hasAttribute('pouley-discret'), 80);
mouse = { x: r.left + 60, y: r.top + 90 };
await t.until('Barre revenue', () => !w.document.documentElement.hasAttribute('pouley-discret'), 20);

// Lancer vers le coin en haut à gauche : même calcul que le vrai geste, sans toucher la souris.
await send('size', 'petite');
await t.wait(300);
const work = f.work(f.rect());
mouse = { x: (work.left + work.right) / 2, y: (work.top + work.bottom) / 2 };
f.move(mouse.x, mouse.y);
f.settle({ x: -3, y: -3 });
await t.until('Rangée en haut à gauche', () => { const q = f.rect(); return !f.frame && Math.abs(q.left - work.left) < 40 && Math.abs(q.top - work.top) < 40; }, 60);
const kept = f.rect();

// Vue simplifiée, aller et retour.
const view = w.gBrowser.selectedBrowser.browsingContext;
const html = () => t.run(view, () => document.documentElement.outerHTML);
const before = await html();
await send('simple');
await t.until('Menu caché', () => t.run(view, () => !document.querySelector('nav').checkVisibility() && !document.querySelector('aside').checkVisibility() && document.querySelector('article').checkVisibility()));
await send('simple');
t.ok(await html() === before, 'La page doit redevenir identique');

// Place et transparence retenues pour ce site.
await send('opacity', 0.7);
await send('dock').catch(() => {}); // la barre disparaît avec sa fenêtre
await t.until('Revenue dans le navigateur', () => w.closed);
// Ctrl+Maj+P ouvre la superposition, pas une fenêtre privée.
win.focus();
w = await open(() => t.key('p', { ctrlKey: true, shiftKey: true }));
t.ok(!lazy.PrivateBrowsingUtils.isWindowPrivate(w), 'Fenêtre privée ouverte');
f = floats.get(w);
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
