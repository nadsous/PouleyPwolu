await t.back(() => chrome.storage.local.set({ ecouteReglages: { volume: 0, rate: 3 } }));
// La bulle est dans un calque fermé : la sonde passe par openOrClosedShadowRoot du navigateur.
const B = (fn, ...args) => t.run(t.main().browsingContext, `async (...a) => { const host = [...document.documentElement.children].find((e) => e.localName === 'div' && e.style.zIndex === '2147483647'); const root = host && __root(host); return (${fn})(root, ...a); }`, ...args);
const says = (r) => (r ? r.querySelector('p').textContent : null);
const bubble = (why, re, n = 60) => t.until(why, async () => re.test(await B(says) || ''), n);
const press = (label) => B((r, l) => { [...r.querySelectorAll('button')].find((b) => b.textContent.includes(l)).click(); }, label);
const dialog = async (accept) => {
  await t.until('Question posée', () => win.gDialogBox?.isOpen && win.gDialogBox.dialog?.frameContentWindow?.document.getElementById('commonDialog'));
  await t.wait(300);
  const d = win.gDialogBox.dialog.frameContentWindow.document;
  const text = d.getElementById('infoBody').textContent;
  d.getElementById('commonDialog')[accept ? 'acceptDialog' : 'cancelDialog']();
  return text;
};
const body = () => t.page(() => document.body.innerHTML);
await t.load('/en');
const clean = await body();
// Première fois : la taille est dite, refuser ne télécharge rien.
let job = t.cmd('translate.page');
t.ok(/\d+ Mo.*Aucun texte n’est envoyé/.test(await dialog(false)), 'Taille annoncée');
await job;
t.ok(await body() === clean, 'Refus : page intacte');
// Dans la bulle aussi ; accepté, la sélection est traduite.
const select = (id) => t.page((i) => { const r = document.createRange(); r.selectNodeContents(document.getElementById(i)); getSelection().removeAllRanges(); getSelection().addRange(r); }, id);
await select('un');
await t.cmd('translate.selection');
await bubble('Téléchargement proposé', /Mo à télécharger/);
await press('Télécharger');
// 23 Mo à télécharger chez Mozilla : jusqu'à 2 min 30 sur un réseau lent.
let heard = '';
await t.until('Fin du téléchargement', async () => { const now = await B(says) || ''; if (now !== heard) t.note('Bulle : ' + (heard = now)); return heard && !/…$|à télécharger/.test(heard); }, 3000);
t.ok(/^Chaque matin, les poules pondent des œufs frais/.test(heard), 'Sélection traduite : ' + heard);
await t.wait(250);
await t.shot('bulle');
const spot = await B((r) => { const b = r.querySelector('.b').getBoundingClientRect(), s = getSelection().getRangeAt(0).getBoundingClientRect(); return { covers: b.top < s.bottom && b.bottom > s.top, origin: getComputedStyle(r.querySelector('.b')).transformOrigin, names: [...r.querySelectorAll('select')].map((x) => x.selectedOptions[0].text) }; });
t.ok(!spot.covers && spot.names.join() === 'anglais,français', 'Bulle : ' + JSON.stringify(spot));
await press('Écouter');
await t.until('Traduction écoutée', () => win.document.querySelector('#pouley-player[open]'));
await t.cmd('listen.stop');
t.key('KEY_Escape');
await t.until('Échap ferme la bulle', async () => await B((r) => !r));
t.ok(await body() === clean, 'Page intacte après la bulle');
// Champ : remplacer, puis Ctrl+Z.
await t.page(() => { const e = document.getElementById('champ'); e.focus(); e.select(); });
await t.cmd('translate.selection');
await bubble('Champ traduit', /Le temps est|Il fait/);
await press('Remplacer');
t.ok(/temps|fait/.test(await t.page(() => document.getElementById('champ').value)), 'Remplacé : ' + await t.page(() => document.getElementById('champ').value));
await t.page(() => document.execCommand('undo'));
t.ok(await t.page(() => document.getElementById('champ').value) === 'The weather is nice today.', 'Annulé');
await t.page(() => { const e = document.getElementById('zone'); e.focus(); e.select(); });
await t.cmd('translate.selection');
await bubble('Deux lignes', /^Bon.*\n.*demain/);
// Un mot de passe choisi n'est jamais lu.
await t.page(() => { getSelection().removeAllRanges(); const e = document.getElementById('secret'); e.focus(); e.select(); });
await t.cmd('translate.selection');
t.ok(await B((r) => !r), 'Mot de passe : pas de bulle');
// Page entière : liens, mise en forme et champs gardés, puis retour à l'original.
await t.load('/en');
await t.cmd('translate.page');
await t.until('Page traduite', () => t.page(() => /poules/.test(document.getElementById('un').textContent)), 100);
t.ok(await t.page(() => document.querySelector('#un b') && document.getElementById('lien').getAttribute('href') === '/suite' && document.getElementById('champ').value === 'The weather is nice today.'), 'Mise en forme, lien et champ gardés');
await t.shot('page');
await t.cmd('translate.page');
await t.until('Retour à l’original', async () => await body() === clean, 60);
// Toujours cette langue : la page suivante se traduit seule. Jamais ce site : plus rien.
const X = (task, data = {}) => t.back(async (a, b) => chrome.pouleyPrivate.translation(a, b, (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id), task, data);
await t.back(() => chrome.storage.local.set({ traduireToujours: ['en'] }));
await t.load('/de');
await t.load('/en');
await t.until('Traduite toute seule', () => t.page(() => /poules/.test(document.getElementById('un').textContent)), 100);
await X('never', { on: true });
await t.load('/de');
await t.load('/en');
await t.wait(1500);
t.ok(await body() === clean, 'Jamais ce site');
t.ok((await X('info')).value.never, 'Réglage lu');
await X('never', { on: false });
// « Revenir à l'original » est respecté même avec « toujours ».
await t.load('/de');
await t.load('/en');
await t.until('Traduite encore', () => t.page(() => /poules/.test(document.getElementById('un').textContent)), 100);
await t.cmd('translate.page');
await t.until('Original gardé', async () => await body() === clean, 60);
await t.wait(1200);
t.ok(await body() === clean, 'L’original reste');
// Langue que Firefox ne connaît pas : dit clairement.
const none = await t.back(() => chrome.pouleyPrivate.translation('size', { from: 'la', to: 'fr' }));
t.ok(none.error === 'language', 'Langue absente : ' + JSON.stringify(none));
