await t.back(() => chrome.storage.local.set({ ecouteReglages: { volume: 0, rate: 3 } }));
const P = (fn, ...args) => t.run(win.document.querySelector('#pouley-player > browser').browsingContext, fn, ...args);
const open = () => t.until('Lecteur', () => win.document.querySelector('#pouley-player[open]') && P(() => document.documentElement.dataset.ready === '1'));
const list = () => t.back(async () => ((await chrome.storage.local.get('ecoute-file'))['ecoute-file'] || []).map(({ title, at, sentences, url }) => ({ title, at, n: sentences.length, url })));
const names = async () => (await list()).map((q) => q.title).join(' | ');
// Page, puis lien au clic droit : lu sans cookies, avec ses accents.
await t.load('/a');
await t.page(() => { document.cookie = 'compte=nadir'; });
await t.cmd('listen.add');
const at = await t.page(() => { const r = document.getElementById('lien').getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; });
const ctx = win.document.getElementById('contentAreaContextMenu');
const shown = new Promise((r) => ctx.addEventListener('popupshown', r, { once: true }));
t.mouse(at.x, at.y, { type: 'contextmenu', button: 2 });
await shown;
const item = [...ctx.querySelectorAll('menuitem')].find((m) => m.label === 'Ajouter le lien à la file d’écoute');
const sub = item.closest('menupopup');
if (sub !== ctx) { const opened = new Promise((r) => sub.addEventListener('popupshown', r, { once: true })); sub.parentElement.openMenu(true); await opened; }
sub.activateItem(item);
await t.until('Lien ajouté', async () => (await list()).length === 2);
t.ok(JSON.stringify(await t.back(async (s) => (await fetch(s + '/cookies')).json(), t.site)) === '[null]', 'Lien lu sans cookies');
await t.load('/c');
await t.cmd('listen.add');
await t.load('/vide');
await t.cmd('listen.add');
t.ok(await names() === 'Article A | Poulailler é | Article C', 'File : ' + await names());
t.ok((await list())[0].n === 4, 'Phrases');
// La file ouverte sans lecture, rangée au clavier puis à la souris.
await t.cmd('listen.queue', { keyboard: true });
await open();
t.ok(await P(() => !document.getElementById('queue').hidden && document.querySelectorAll('#items li').length === 3 && !document.documentElement.dataset.playing), 'Panneau de la file');
await t.wait(200);
await t.shot('file');
await P(() => document.querySelectorAll('#items li')[2].querySelector('.go').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true })));
await t.until('Monté au clavier', async () => await names() === 'Article A | Article C | Poulailler é');
await P(() => { const [a, , c] = document.querySelectorAll('#items li'); const d = new DataTransfer(); c.dispatchEvent(new DragEvent('dragstart', { dataTransfer: d })); d.setData('text/x-pouley', c.dataset.id); a.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true })); });
await t.until('Déposé à la souris', async () => await names() === 'Poulailler é | Article A | Article C');
// Lecture : l'article écouté s'efface, le suivant démarre.
await P(() => document.querySelector('#items li .go').click());
await t.until('Premier article fini', async () => await names() === 'Article A | Article C', 300);
await t.until('Suite automatique', () => P(() => document.getElementById('title').textContent === 'Article A' && document.documentElement.dataset.playing === '1'));
// Mini-lecteur de la barre et touches multimédia.
const bar = () => t.run(win.document.getElementById('pouley-sidebar').browsingContext, () => document.getElementById('mp-title').textContent + '/' + (document.querySelector('.playing #mp-title, .playing') ? 'joue' : 'pause'));
await t.until('Mini-lecteur', async () => await bar() === 'Article A/joue');
const keys = win.document.querySelector('#pouley-player > browser').browsingContext.mediaController;
await t.until('Touches multimédia', () => keys.isActive, 60);
keys.pause('user');
await t.until('Pause au clavier multimédia', () => P(() => !document.documentElement.dataset.playing));
await t.until('Pause dans la barre', async () => await bar() === 'Article A/pause');
await t.cmd('media.cmd', 'toggle');
await t.until('Reprise par la barre', () => P(() => document.documentElement.dataset.playing === '1'));
// Minuterie « fin de l'article » : le suivant attend.
await P(() => { const s = document.getElementById('timer'); s.value = 'article'; s.dispatchEvent(new Event('change')); });
await t.until('Arrêt à la fin', async () => await names() === 'Article C' && await P(() => document.getElementById('title').textContent === 'Article C' && !document.documentElement.dataset.playing), 300);
// Reprise à la même phrase, lecteur fermé entre-temps.
await P(() => { for (let k = 0; k < 5; k++) document.getElementById('next').click(); });
await t.until('Place retenue', async () => (await list())[0].at === 5);
await P(() => document.getElementById('close').click());
await t.until('Fermé', () => !win.document.getElementById('pouley-player'));
await t.cmd('listen.queue');
await open();
t.ok(await P(() => document.documentElement.dataset.index) === '5', 'Reprise à la phrase 6');
// Effacer les données du navigateur efface aussi la file.
t.cmd('data.clearAll').catch(() => {});
await t.until('Question', () => win.gDialogBox?.isOpen && win.gDialogBox.dialog?.frameContentWindow?.document.getElementById('commonDialog'));
await t.wait(300);
win.gDialogBox.dialog.frameContentWindow.document.getElementById('commonDialog').acceptDialog();
await t.until('File effacée', async () => !(await list()).length);
