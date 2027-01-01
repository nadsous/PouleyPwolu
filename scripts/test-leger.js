// Fichiers injectés par l'extension, notés au passage.
await t.back(() => {
  window.loaded = [];
  const run = chrome.scripting.executeScript.bind(chrome.scripting);
  chrome.scripting.executeScript = (o) => { if (o.files) window.loaded.push(...o.files); return run(o); };
});
const loaded = () => t.back(() => window.loaded.splice(0));
const tree = () => t.page(() => !!(document.body.firstElementChild?.shadowRoot?.querySelector('.wrap')));
const shown = () => t.page(() => getComputedStyle(document.querySelector('.pub')).display);

// Une page ordinaire ne charge ni la visionneuse JSON ni le masquage.
await t.load('/page');
await t.wait(400);
t.ok(!(await loaded()).length, 'Page ordinaire : rien à charger');
const web = await t.back(() => chrome.runtime.getManifest().content_scripts.filter((s) => s.matches.some((m) => m.startsWith('http'))).flatMap((s) => s.js));
t.ok(!web.some((f) => /json|masquer/.test(f)), 'Manifeste : ' + web);

// JSON servi avec trois types différents, puis fichier de l'ordinateur.
for (const url of ['/data', '/probleme', '/brut']) {
  await t.load(url);
  await t.until('Visionneuse ' + url, tree);
}
await t.shot('json');
const [file, notes] = await t.back(() => FICHIERS);
await t.load(file);
await t.until('Visionneuse fichier', tree);
await loaded();
for (const url of ['/texte', notes, '/cadre']) {
  await t.load(url);
  await t.wait(400);
  t.ok(!await t.page(() => !!document.querySelector('.wrap') || !!document.body.firstElementChild?.shadowRoot), 'Pas de visionneuse : ' + url);
}
t.ok(!await t.run(t.main().browsingContext.children[0], () => !!document.body.firstElementChild?.shadowRoot), 'Pas de visionneuse dans un cadre');
// Retour en arrière, puis réglage coupé.
await t.load('/data');
await t.until('Visionneuse', tree);
await t.load('/page');
t.main().goBack();
await t.until('Visionneuse au retour', async () => t.main().currentURI.spec.endsWith('/data') && await tree());
await t.cmd('settings.set', { jsonViewer: false });
await loaded();
await t.load('/brut');
await t.wait(500);
t.ok(!await tree() && !(await loaded()).length, 'Réglage coupé : rien n’est chargé');
await t.cmd('settings.set', { jsonViewer: true });

// Masquage : le site est enregistré, appliqué avant l'affichage, puis oublié.
await t.load('/page');
t.ok(await shown() === 'block', 'Visible au départ');
const scripts = () => t.back(async () => (await chrome.scripting.getRegisteredContentScripts()).flatMap((s) => s.matches));
t.ok(!(await scripts()).some((m) => m.startsWith('*')), 'Aucun site enregistré');
await t.back(() => chrome.storage.local.set({ hidden: { '127.0.0.1': ['.pub'] } }));
await t.until('Onglet ouvert mis à jour', async () => await shown() === 'none');
t.ok((await scripts()).includes('*://127.0.0.1/*'), 'Site enregistré');
await loaded();
await t.load('/autre');
t.ok(await shown() === 'none', 'Masqué sur une autre page');
t.ok(!(await loaded()).length, 'Masqué par le script enregistré');
await t.back(() => chrome.storage.local.set({ hidden: {} }));
await t.until('De nouveau visible', async () => await shown() === 'block');
await t.until('Site oublié', async () => !(await scripts()).some((m) => m.startsWith('*')));

// Rapport de vie privée : traqueurs en direct, le reste à l'ouverture.
await t.load('/suivi');
await t.until('API lue', () => t.page(() => document.getElementById('out').textContent === 'prêt'));
const blocked = () => t.back(() => T.runtime.get(T.current())?.blocked);
await t.until('Bouclier', async () => await blocked() === 4);
let r = await t.cmd('inspect');
const third = Object.fromEntries(r.privacy.thirdParties.map((x) => [x.site, x.n]));
t.ok(r.privacy.blocked.length === 4 && third['doubleclick.net'] === 2 && third['hotjar.com'] === 1, 'Traqueurs : ' + JSON.stringify(r.privacy.blocked) + JSON.stringify(third));
t.ok(third['exemple.test'] >= 1, 'Domaine tiers ordinaire : ' + JSON.stringify(third));
t.ok(r.privacy.securityHeaders.length && r.privacy.server, 'En-têtes de la page');
t.ok(r.tech.techs, 'Technos');
// En mode standard, la mesure d'audience passe et le rapport le dit.
await t.cmd('settings.set', { shieldLevel: 'standard' });
await t.load('/suivi');
await t.until('Bouclier standard', async () => await blocked() === 3);
r = await t.cmd('inspect');
t.ok(r.privacy.takes.some((x) => x.text.includes('google-analytics.com')), 'Mesure d’audience annoncée');

// Minuteur du compteur : présent seulement si la fonction est activée.
await t.cmd('settings.set', { focusEnabled: false });
await t.until('Minuteur arrêté', () => t.back(async () => !(await chrome.alarms.get('pouley-focus'))));
