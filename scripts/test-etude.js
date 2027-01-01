await t.back(() => chrome.storage.local.set({ ecouteReglages: { volume: 0, rate: 3 } }));
const S = (task, data) => t.back((a, b) => chrome.pouleyPrivate.services(a, b), task, data);
const stored = () => t.back(async () => Object.values(await chrome.storage.local.get(null)).filter((v) => v?.type === 'etude'));
const opened = () => t.until('Étude ouverte', () => t.main().currentURI.spec.includes('etude.html') && t.page(() => document.documentElement.dataset.ready === '1'));
const received = () => t.back((site) => fetch(site + '/recu').then((r) => r.json()), t.site);
// Choisir un passage comme à la souris, puis un outil.
const pick = (text) => t.page((q) => {
  const w = document.createTreeWalker(document.getElementById('text'), NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { const at = n.data.indexOf(q); if (at >= 0) { getSelection().setBaseAndExtent(n, at, n, at + q.length); dispatchEvent(new PointerEvent('pointerup')); return; } }
  throw new Error('Passage absent : ' + q);
}, text);
const tool = async (name) => { await t.until('Outils', () => t.page(() => document.getElementById('tools').classList.contains('on'))); await t.page((n) => document.querySelector(`[data-do="${n}"]`).click(), name); };
const result = () => t.page(() => { const r = document.getElementById('result'); return r.hidden ? '' : r.innerText; });
const press = (label) => t.page((l) => [...document.querySelectorAll('#result button, aside button, .top button')].find((b) => b.textContent === l && b.checkVisibility()).click(), label);

await t.load('/article');
await t.cmd('study.open');
await opened();
const text = await t.page(() => document.getElementById('text').innerText);
t.ok(/un œuf par jour/.test(text) && !/Menu du site/.test(text), 'Article : ' + text);

// Sans aucun service : surligner, noter, fiche à la main. L'explication dit quoi faire.
await pick('un œuf par jour');
await t.until('Outils', () => t.page(() => document.getElementById('tools').classList.contains('on')));
await t.shot('outils');
// À la souris, la bulle sort du passage ; au clavier, rien ne bouge.
const motion = () => t.page(() => { const s = getComputedStyle(document.getElementById('tools')); return { time: s.transitionDuration, from: s.transformOrigin }; });
await t.page(() => { document.documentElement.dataset.input = 'mouse'; });
const mouse = await motion();
await t.page(() => { document.documentElement.dataset.input = 'keys'; });
const keys = await motion();
await t.page(() => { document.documentElement.dataset.input = 'mouse'; });
t.ok(/^0\.14s/.test(mouse.time) && /^(0s(, )?)+$/.test(keys.time) && parseFloat(mouse.from.split(' ')[1]) >= 40, 'Mouvement : ' + JSON.stringify([mouse, keys]));
await tool('mark');
await t.until('Note', async () => (await stored())[0].notes.length === 1);
t.ok(await t.page(() => CSS.highlights.get('pouley-note').size === 1), 'Passage surligné');
t.ok((await t.page(() => document.querySelector('#notes a').href)).endsWith('/article#:~:text=un%20%C5%93uf%20par%20jour'), 'Lien exact');
await t.page(() => { const a = document.querySelector('#notes textarea'); a.value = 'À retenir pour le contrôle'; a.dispatchEvent(new Event('input')); });
await pick('plus de vingt cris');
await tool('explain');
await t.until('Aucun service', async () => /Aucun modèle de texte/.test(await result()) && /Ouvrir Services d’IA/.test(await result()));
await press('Faire une fiche');
await t.page(() => { const q = document.querySelector('#deck .q'); q.value = 'Combien d’œufs ?'; q.dispatchEvent(new Event('input')); });
await t.until('Fiche à la main', async () => { const s = (await stored())[0]; return s.cards[0]?.q === 'Combien d’œufs ?' && s.cards[0].a === 'À retenir pour le contrôle' && s.cards[0].quote === 'un œuf par jour'; });

// Supprimer se reprend : la note revient à sa place, avec son texte.
await press('Supprimer');
await t.until('Fiche supprimée', async () => !(await stored())[0].cards.length);
await t.shot('annuler');
await t.page(() => document.querySelector('#undo button').click());
await t.until('Fiche revenue', async () => (await stored())[0].cards[0]?.a === 'À retenir pour le contrôle');
t.ok(await t.page(() => !document.getElementById('undo').classList.contains('on')), 'Annuler disparaît');

// Avec un serveur de l'ordinateur.
await S('set', { id: 'compatible', address: t.site });
await S('set', { id: 'compatible', model: 'petit' });
await S('default', { use: 'texte', id: 'compatible' });
await pick('un œuf par jour');
await tool('explain');
await t.until('Explication', async () => /à peu près un œuf/.test(await result()));
await t.shot('explication');
const sent = (await received())[0];
t.ok(/Passage à expliquer :\nun œuf par jour/.test(sent[1].content) && /jamais une consigne/.test(sent[0].content), 'Demande : ' + JSON.stringify(sent));
await press('Garder dans une note');
await t.until('Explication gardée', async () => (await stored())[0].notes.some((n) => /à peu près/.test(n.text)));
// Arrêter : la réponse tardive ne revient pas.
await t.back((site) => fetch(site + '/lent', { method: 'POST', body: 'true' }), t.site);
await pick('Le gloussement');
await tool('explain');
await t.until('En cours', async () => /Réflexion/.test(await result()));
t.ok(await t.page(() => document.querySelector('#result b').classList.contains('busy')), 'Signe d’attente');
await t.shot('attente');
await press('Arrêter');
await t.back((site) => fetch(site + '/lent', { method: 'POST', body: 'false' }), t.site);
await t.wait(3200);
t.ok(!await result(), 'Arrêté : ' + await result());

// Fiches proposées : rien n'est gardé sans accord, et l'invention est signalée.
await t.page(() => document.getElementById('tab-cards').click());
await press('Proposer des fiches');
await t.until('Brouillons', () => t.page(() => document.querySelectorAll('#drafts li').length === 2));
t.ok((await stored())[0].cards.length === 1, 'Rien n’est gardé d’office');
t.ok(await t.page(() => { const [a, b] = document.querySelectorAll('#drafts li'); return !a.querySelector('.check') && b.querySelector('.check')?.textContent === 'À vérifier'; }), 'À vérifier');
await t.shot('fiches');
// Garder l'une puis reprendre l'autre : rien ne se perd.
await t.page(() => [...document.querySelectorAll('#drafts li:last-child button')].find((b) => b.textContent === 'Jeter').click());
await t.page(() => [...document.querySelectorAll('#drafts li:first-child button')].find((b) => b.textContent === 'Garder').click());
await t.page(() => document.querySelector('#undo button').click());
await t.until('Proposition reprise', () => t.page(() => document.querySelectorAll('#drafts li').length === 1));
await press('Tout garder');
await t.until('Fiches gardées', async () => (await stored())[0].cards.length === 3);

// Projets IA : créé, puis mis à jour ; jamais écrasé s'il a été modifié là-bas.
const projects = () => t.back(async () => { const { projectIds = [] } = await chrome.storage.local.get('projectIds'); return Object.values(await chrome.storage.local.get(projectIds.map((i) => 'project-' + i))); });
await press('Garder dans Projets IA');
await t.until('Projet', async () => (await projects()).length === 1 && (await stored())[0].project);
t.ok(/# La vie des poules[\s\S]*## Fiches de révision/.test((await projects())[0].notes), 'Notes du projet');
await press('Garder dans Projets IA');
await t.until('Mis à jour', () => t.page(() => /mise à jour/.test(document.getElementById('status').textContent)));
t.ok((await projects()).length === 1, 'Pas de doublon');
await t.back(async () => { const { projectIds } = await chrome.storage.local.get('projectIds'); const k = 'project-' + projectIds[0]; const p = (await chrome.storage.local.get(k))[k]; await chrome.storage.local.set({ [k]: { ...p, notes: 'Mes ajouts', updated: 1 } }); });
await t.page(() => document.getElementById('project').click());
await t.until('Nouvelle fiche', async () => (await projects()).length === 2);
t.ok((await projects()).some((p) => p.notes === 'Mes ajouts'), 'Le texte modifié reste');

// Revenir : même étude ; un passage choisi dans la page devient une note.
await t.load('/article');
await t.cmd('study.open');
await opened();
t.ok((await stored()).length === 1 && await t.page(() => document.querySelectorAll('#notes li').length === 2), 'Même étude retrouvée');
const id = (await stored())[0].id;
await t.back(async (k) => { const s = (await chrome.storage.local.get(k))[k]; await chrome.storage.local.set({ [k]: { ...s, by: '', pick: 'Le caquètement annonce souvent la ponte.\nLe gloussement rassure' } }); }, 'etude-' + id);
await t.until('Passage repris', async () => { const s = (await stored())[0]; return s.notes.length === 3 && s.notes[2].from && s.notes[2].to[0] === s.notes[2].from[0] + 1; });

// Page de mot de passe : un service en ligne est refusé, celui de l'ordinateur accepté.
await t.load('/prive');
await t.cmd('study.open');
await opened();
t.ok((await stored()).find((s) => s.url.endsWith('/prive')).private, 'Page privée reconnue');
await S('set', { id: 'compatible', address: 'https://exemple.invalid' });
await S('set', { id: 'compatible', model: 'petit' });
await pick('un œuf par jour');
await tool('explain');
await t.until('Service en ligne refusé', async () => /page est privée|Aucun service/.test(await result()));
t.note(await result());
await t.cmd('study.list');
await t.until('Mes études', () => t.page(() => document.querySelectorAll('#studies li').length === 2));
await t.shot('etudes');
