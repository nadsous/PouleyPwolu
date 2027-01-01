const KEY = 'sk-SECRET-9f8e7d6c5b4a';
const SEL = { card: (id, s) => `[data-id="${id}"] ${s}` };
await t.back(() => chrome.storage.local.set({ ecouteReglages: { volume: 0, rate: 3 } }));
const S = (task, data = {}) => t.back((a, b) => chrome.pouleyPrivate.services(a, b), task, data);
const server = (patch) => t.back(async (site, p) => p ? fetch(site + '/regler', { method: 'POST', body: JSON.stringify(p) }).then((r) => r.json()) : (await fetch(site + '/etat')).json(), t.site, patch || null);
const dialog = async (accept) => {
  await t.until('Question posée', () => win.gDialogBox?.isOpen && win.gDialogBox.dialog?.frameContentWindow?.document.getElementById('commonDialog'));
  await t.wait(300);
  const d = win.gDialogBox.dialog.frameContentWindow.document;
  const text = d.getElementById('infoBody').textContent;
  if (accept === null) return text;
  d.getElementById('commonDialog')[accept ? 'acceptDialog' : 'cancelDialog']();
  await t.until('Question fermée', () => !win.gDialogBox.isOpen);
  return text;
};

// Paramètres : une carte par service, avec son logo et son état.
await t.load(t.extension().baseURI.resolve('sidebar/index.html?page=settings'));
await t.until('Cartes des services', () => t.page(() => document.querySelectorAll('[data-service] svg').length === 4));
t.ok(await t.page(() => document.querySelector('[data-service="elevenlabs"] svg.brand') && document.querySelector('[data-service="elevenlabs"] small').textContent === 'Clé à ajouter'), 'Carte ElevenLabs');
await t.shot('parametres');
await t.page(() => document.querySelector('[data-service="elevenlabs"]').click());
await t.until('Bon service', () => t.main().currentURI.spec.endsWith('services.html#elevenlabs') && t.page(() => document.querySelector('.asked')?.dataset.id === 'elevenlabs'));
// La page, sans aucune clé : tout marche déjà.
await t.cmd('services.open');
await t.until('Page des services', () => t.main().currentURI.spec.includes('services.html') && t.page(() => document.documentElement.dataset.ready === '1'));
await t.wait(500);
await t.shot('services');
const text = (id, s) => t.page((q) => { const e = document.querySelector(q); return e.hidden ? '' : e.textContent.trim(); }, SEL.card(id, s));
t.ok(await text('ordinateur', '.state') === 'Toujours prêt' && await text('elevenlabs', '.state') === 'Clé à ajouter', 'États');
t.ok(await t.page(() => document.querySelectorAll('#defaults select')[0].value) === 'ordinateur', 'Voix gratuite par défaut');
const submit = (id, form, value) => t.page((q, v) => { const f = document.querySelector(q); f.querySelector('input').value = v; f.requestSubmit(); }, SEL.card(id, form), value);
const result = (id, re) => t.until('Résultat ' + id + ' ' + re, async () => re.test(await text(id, '.result')));
// Clé refusée, puis bonne clé.
await submit('elevenlabs', '.key', 'sk-mauvaise-cle');
await result('elevenlabs', /refusée/);
t.ok(!/mauvaise/.test(await t.page(() => document.body.innerText)), 'La réponse du service n’est pas recopiée');
await t.page((q) => document.querySelector(q).click(), SEL.card('elevenlabs', '.remove'));
await t.until('Clé supprimée', () => text('elevenlabs', '.key'));
await submit('elevenlabs', '.key', KEY);
await result('elevenlabs', /Il te reste 200 crédits sur 10.000/);
await t.until('Voix listées', () => t.page((q) => document.querySelectorAll(q).length === 2, SEL.card('elevenlabs', '.voice select option')));
t.ok(!JSON.stringify(await S('list')).includes('SECRET'), 'La clé ne revient jamais');
// Serveur compatible : adresse vérifiée, voix et modèle proposés.
await submit('compatible', '.address', 'http://exemple.fr/v1');
await result('compatible', /https:\/\//);
await submit('compatible', '.address', t.site + '/v1');
await result('compatible', /Connecté/);
await t.until('Voix du serveur', () => t.page((q) => document.querySelector(q).value === 'ff_siwis', SEL.card('compatible', '.voice select')));
await t.page(() => document.querySelector('[data-id="elevenlabs"]').scrollIntoView());
await t.shot('services-pret');
const chat = await S('call', { id: 'compatible', name: 'chat', params: { model: 'kokoro', messages: [{ role: 'user', content: 'Qui pond ?' }] } });
t.ok(chat.value?.text === 'Une poule.', 'Texte : ' + JSON.stringify(chat));

// Premier envoi : refusé, rien ne part ; accepté, il part sans origine ni cookie.
const speak = (params = {}) => S('call', { id: 'elevenlabs', name: 'speech', params: { voice: 'v1', model: 'eleven_flash_v2_5', text: 'Bonjour les poules', ...params } });
let job = speak();
const asked = await dialog(false);
t.ok(/127\.0\.0\.1/.test(asked) && /historique/.test(asked), 'Question : ' + asked);
t.ok((await job).error === 'refused' && !(await server()).appels.length, 'Refus : rien ne part');
job = speak();
await dialog(true);
t.ok((await job).value, 'Accord');
let seen = await server();
t.ok(seen.appels.length === 1 && seen.appels[0].cle && !seen.appels[0].cookie && !seen.appels[0].page && !/moz-extension/.test(seen.appels[0].origine || ''), 'Appel : ' + JSON.stringify(seen.appels[0]));
// Comptage (Flash : moitié prix), puis limite du mois.
const mine = async () => (await S('list')).value.services.find((s) => s.id === 'elevenlabs');
t.ok((await mine()).used === 9, 'Compté : ' + (await mine()).used);
await S('set', { id: 'elevenlabs', limit: 12 });
t.ok((await speak()).error === 'limit' && (await server()).appels.length === 1, 'Limite : rien ne part');
await S('set', { id: 'elevenlabs', limit: 0 });
// Réseau coupé, réponse lente, crédits épuisés : une raison claire, rien de compté.
await server({ mode: 'coupe' });
t.ok((await speak()).error === 'network', 'Réseau coupé');
await server({ mode: 'lent' });
t.ok((await speak()).error === 'slow', 'Réponse lente');
await server({ mode: 'normal', credits: 5 });
t.ok((await speak()).error === 'quota', 'Crédits épuisés');
t.ok((await mine()).used === 9, 'Un échec n’est pas compté');
// Changer l'adresse d'un serveur efface la clé donnée à l'ancien.
await S('key', { id: 'compatible', key: KEY });
await S('set', { id: 'compatible', address: 'https://autre.exemple.fr' });
t.ok(!(await S('list')).value.services.find((s) => s.id === 'compatible').hasKey, 'La clé ne suit pas vers une autre adresse');

// Lecteur avec une voix en ligne : le prix d'abord, puis une phrase et la suivante, pas plus.
await S('set', { id: 'elevenlabs', model: 'eleven_multilingual_v2' });
await S('default', { use: 'voix', id: 'elevenlabs' });
await server({ credits: 100000, appels: [] });
const P = (fn, ...args) => t.run(win.document.querySelector('#pouley-player > browser').browsingContext, fn, ...args);
const open = () => t.until('Lecteur', () => win.document.querySelector('#pouley-player[open]') && P(() => document.documentElement.dataset.ready === '1'));
const why = () => P(() => (document.getElementById('notice').hidden ? '' : document.getElementById('why').textContent));
const press = (label) => P((l) => [...document.querySelectorAll('#notice button')].find((b) => b.textContent.includes(l)).click(), label);
const index = () => P(() => +document.documentElement.dataset.index);
await t.load('/article');
await t.cmd('listen.page', { keyboard: true });
await open();
await t.until('Prix annoncé', async () => /caractères\. Il te reste 100.000 crédits/.test(await why()));
t.ok(!(await server()).appels.length, 'Rien avant l’accord');
await t.wait(200);
await t.shot('prix');
await press('Lire avec Rachel');
await t.until('Première phrase', async () => (await server()).appels.length >= 1);
await P(() => document.getElementById('play').click());
await t.wait(700);
seen = await server();
const at = await index();
t.ok(seen.appels.length <= at + 2, `Phrase ${at}, ${seen.appels.length} demandes`);
t.ok(seen.appels[0].chemin.startsWith('/v1/text-to-speech/v1/stream') && seen.appels[0].corps.next_text && !('previous_text' in seen.appels[0].corps), 'Contexte : ' + JSON.stringify(seen.appels[0].corps));
// Réécouter ne coûte rien.
await P(() => { const d = document.getElementById('play'); d.click(); });
await t.until('Troisième phrase', async () => await index() >= 2);
await P(() => document.getElementById('play').click());
await t.wait(600);
const paid = (await server()).appels.length;
await P(() => { document.getElementById('prev').click(); document.getElementById('prev').click(); document.getElementById('play').click(); });
await t.wait(500);
await P(() => document.getElementById('play').click());
await t.wait(400);
t.ok((await server()).appels.length === paid, 'Déjà payé : ' + paid + ' puis ' + (await server()).appels.length);
// Crédits épuisés en route : même phrase, avec Windows si on l'accepte.
await server({ credits: 1 });
const more = await index();
await P(() => { document.getElementById('next').click(); document.getElementById('next').click(); document.getElementById('next').click(); document.getElementById('play').click(); });
await t.until('Crédits épuisés', async () => /plus de crédits/.test(await why()));
const stuck = await index();
await t.shot('credits');
await press('Continuer avec Windows');
t.ok(await index() === stuck && await P(() => document.documentElement.dataset.voice) === 'windows', 'Reprise à la même phrase');
await P(() => document.getElementById('close').click());
await t.until('Fermé', () => !win.document.getElementById('pouley-player'));
// Page de mot de passe : la voix en ligne n'est pas proposée.
await server({ credits: 100000, appels: [] });
await t.load('/login');
await t.cmd('listen.page');
await open();
t.ok(await P(() => document.documentElement.dataset.voice === 'windows' && document.querySelector('option[value="service:elevenlabs"]').disabled), 'Page privée : Windows seulement');
t.ok(!(await server()).appels.length, 'Rien n’est parti');
// Serveur de l'ordinateur : gratuit, donc sans question.
await S('set', { id: 'compatible', address: t.site });
await S('set', { id: 'compatible', voice: { id: 'ff_siwis', label: 'Siwis' }, model: 'kokoro' });
await S('default', { use: 'voix', id: 'compatible' });
await t.load('/article');
await t.cmd('listen.page');
await open();
await t.until('Serveur local', async () => (await server()).appels.some((a) => a.compatible?.voice === 'ff_siwis' && a.compatible.model === 'kokoro' && a.compatible.input));
t.ok(!await why(), 'Aucune question pour un serveur local');

