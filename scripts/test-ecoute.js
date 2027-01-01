// Sans son : même chemin que d'habitude, volume à zéro et vitesse triple.
await t.back(() => chrome.storage.local.set({ ecouteReglages: { volume: 0, rate: 3 } }));
const P = (fn, ...args) => t.run(win.document.querySelector('#pouley-player > browser').browsingContext, fn, ...args);
const index = () => P(() => +document.documentElement.dataset.index);
const ready = () => t.until('Lecteur prêt', () => win.document.querySelector('#pouley-player[open]') && P(() => document.documentElement.dataset.ready === '1'));
const closed = (why) => t.until('Lecteur fermé : ' + why, () => !win.document.getElementById('pouley-player'));
const lit = () => t.page(() => { const h = CSS.highlights.get('pouley-ecoute'); return h ? String([...h][0]) : ''; });
await t.load('/recit');
const clean = await t.page(() => document.documentElement.outerHTML);

await t.cmd('listen.page', { keyboard: true });
await ready();
const list = await t.back(async () => (await chrome.storage.session.get('ecoute')).ecoute);
const texts = list.sentences.map((s) => s.t);
t.ok(texts[0] === 'Le grand récit' && texts[1] === 'Oui.' && texts[2] === 'M. Dupont élève des poules.', 'Ordre : ' + JSON.stringify(texts.slice(0, 5)));
t.ok(!texts.some((x) => /cookies|Publicité|Accueil|Mentions/.test(x)), 'Menu, publicité et cookies exclus');
t.ok(list.lang === 'fr' && list.sentences.find((s) => /fox/.test(s.t)).l === 'en', 'Langues');
const voices = await P(() => speechSynthesis.getVoices().map((v) => v.lang + ' ' + v.name));
t.note('Voix : ' + voices.join(', '));
t.ok(await P(() => /hortense|julie|paul|french/i.test(document.querySelector('#voice').selectedOptions[0].textContent)) || !voices.some((v) => /^fr/.test(v)), 'Voix française choisie');
await t.until('La lecture avance seule', async () => await index() >= 2, 80);
await t.until('Phrase surlignée', async () => texts.includes((await lit()).replace(/\[1\]/, '')));
t.ok(await t.page(() => document.documentElement.outerHTML) === clean, 'La page doit rester intacte');
await t.shot('lecteur');

// Pause, puis reprise.
await P(() => document.getElementById('play').click());
await t.wait(300);
const held = await index();
await t.wait(1500);
t.ok(await index() === held && !await P(() => document.documentElement.dataset.playing), 'Pause');
await P(() => document.getElementById('play').click());
await t.until('Reprise', async () => await index() > held, 80);
await P(() => document.getElementById('play').click());
await P((n) => { while (+document.documentElement.dataset.index > n) document.getElementById('prev').click(); }, held);
// Suite, retour, et la page qui suit la phrase.
await P((n) => { for (let k = 0; k < n; k++) document.getElementById('next').click(); }, 7);
await t.wait(900);
t.ok(await index() === held + 7, 'Phrases suivantes');
const inView = () => t.page(() => { const r = [...CSS.highlights.get('pouley-ecoute')][0].getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
t.ok(await inView(), 'La page suit la phrase');
// Défiler soi-même arrête le suivi.
await t.page(() => { dispatchEvent(new WheelEvent('wheel', { deltaY: 200 })); scrollTo({ top: 0, behavior: 'instant' }); });
await t.until('Bouton de retour', () => P(() => !document.getElementById('back').hidden));
await P(() => document.getElementById('next').click());
await t.wait(600);
t.ok(await t.page(() => scrollY) === 0, 'Le suivi est arrêté');
await P(() => document.getElementById('back').click());
await t.wait(900);
t.ok(await inView(), 'Retour au texte');
// La lecture continue dans un autre onglet, et l'onglet lu ne s'endort pas.
await P(() => document.getElementById('play').click());
const from = await index();
await t.cmd('tab.new', { url: t.site + '/vide' });
await t.until('Continue ailleurs', async () => await index() > from, 80);
t.ok(win.document.getElementById('pouley-player'), 'Le lecteur reste là');
t.ok(await t.back(() => [...T.runtime.values()].filter((r) => r.listening).length) === 1, 'Onglet gardé éveillé');
await t.shot('autre-onglet');
// Cliquer sur le titre ramène à l'onglet ; une autre adresse arrête tout.
await P(() => document.getElementById('what').click());
await t.until('Retour à l’onglet', () => t.main().currentURI.spec.endsWith('/recit'));
await t.load('/vide');
await closed('adresse');
t.ok(await t.back(() => [...T.runtime.values()].every((r) => !r.listening)), 'Onglet libéré');
// Ni article ni sélection : rien ne s'ouvre. Un champ reste privé.
await t.cmd('listen.page');
await t.cmd('listen.selection');
t.ok(!win.document.getElementById('pouley-player'), 'Rien à lire');

// Sélection, coupée au milieu des phrases.
await t.load('/recit');
await t.page(() => { const p = document.getElementById('deux'); const r = document.createRange(); r.setStart(p.firstChild, 3); r.setEnd(p.querySelector('b').firstChild, 8); getSelection().removeAllRanges(); getSelection().addRange(r); });
await t.cmd('listen.selection');
await ready();
const some = await t.back(async () => (await chrome.storage.session.get('ecoute')).ecoute.sentences.map((s) => s.t));
t.ok(JSON.stringify(some) === JSON.stringify(['deuxième paragraphe raconte la suite.', 'Il parle du renar']), 'Sélection : ' + JSON.stringify(some));
await P(() => document.getElementById('close').click());
await closed('croix');
await t.until('Surlignage retiré', async () => await lit() === '');

// Clic droit › Écouter à partir d'ici, par le vrai menu.
await t.page(() => { getSelection().removeAllRanges(); document.getElementById('deux').scrollIntoView(); });
const at = await t.page(() => { const r = document.querySelector('#deux b').getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; });
const ctx = win.document.getElementById('contentAreaContextMenu');
const shown = new Promise((r) => ctx.addEventListener('popupshown', r, { once: true }));
t.mouse(at.x, at.y, { type: 'contextmenu', button: 2 });
await shown;
const item = [...ctx.querySelectorAll('menuitem')].find((m) => m.label === 'Écouter à partir d’ici');
t.ok(item, 'Entrée du clic droit');
const sub = item.closest('menupopup');
if (sub !== ctx) { const open = new Promise((r) => sub.addEventListener('popupshown', r, { once: true })); sub.parentElement.openMenu(true); await open; }
sub.activateItem(item);
await ready();
const begin = await t.back(async () => { const e = (await chrome.storage.session.get('ecoute')).ecoute; return e.sentences[e.start].t; });
t.ok(begin === 'Il parle du renard et de ses ruses.', 'Départ : ' + begin);
// Fermer l'onglet pendant la lecture.
win.gBrowser.removeTab(win.gBrowser.selectedTab);
await closed('onglet');

// Langue sans voix : expliquée, jamais lue au hasard.
await t.load('/islandais');
await t.cmd('listen.page');
await ready();
t.ok(await P(() => !document.getElementById('notice').hidden && /islandais/.test(document.getElementById('why').textContent) && !document.documentElement.dataset.playing), 'Voix manquante annoncée');
await t.wait(300);
await t.shot('voix-manquante');
