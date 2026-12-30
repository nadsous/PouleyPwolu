import { nestFor, readNest } from '../engine/extension/lib/nids.js';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const { addressInput, keywordSearch } = require('../engine/extension/lib/config.js');
import { start, tick, field, gather } from '../engine/extension/lib/glace.js';
import assert from 'node:assert/strict';
import { pressure, idleMinutes, candidates } from '../engine/extension/core/memory.js';
import { parentChoices, pruneGroups } from '../engine/extension/core/folders.js';
import { buildRules } from '../engine/extension/lib/shield.js';
import { TRACKERS, STANDARD_CATEGORIES } from '../engine/extension/lib/trackers.js';
import { models, promptFor, nextDue } from '../engine/extension/lib/local-model.js';

test('Pression durable, mémoire disponible réelle et retour au calme', () => {
  const ram = (gb, free) => ({ capacity: gb * 1024 ** 3, availableCapacity: free * 1024 ** 3 });
  const balanced = { memoryMode: 'equilibre' };
  let samples = 0;
  for (const delay of [60, 60, 20]) {
    samples = pressure(samples, ram(16, 1));
    assert.equal(idleMinutes(balanced, samples), delay);
  }
  assert.equal(pressure(samples, ram(16, 1.5)), 3);
  assert.equal(pressure(samples, ram(16, 3)), 0);
  assert.equal(pressure(1, ram(64, 3)), 0);
  assert.equal(pressure(2, null), 0);
  assert.equal(idleMinutes({ memoryMode: 'perso', sleepAfterMinutes: 0 }, 3), 0);
  assert.equal(idleMinutes({ memoryMode: 'performance' }, 3), 45);
});

test('Les onglets récents et protégés restent ouverts, même au-delà de huit', () => {
  const now = Date.now();
  const tabs = Array.from({ length: 30 }, (_, id) => ({ id, last: now - (id + 1) * 60000 }));
  assert.deepEqual(candidates(tabs, now, 60), []);
  tabs[29].protected = true;
  assert.equal(candidates(tabs, now, 20)[0].id, 28);
  assert.deepEqual(candidates(tabs, now, 0), []);
});

test('Les dossiers conservent leurs parents vides et ne peuvent pas former de boucle', () => {
  const groups = [{ id: 'a' }, { id: 'b', parentId: 'a' }, { id: 'c', parentId: 'b' }, { id: 'd' }];
  assert.deepEqual(parentChoices(groups, 'a').map(g => g.id), ['d']);
  const kept = pruneGroups(groups, [{ groupId: 'c' }]);
  assert.deepEqual(kept.map(g => g.id), ['a', 'b', 'c']);
  kept[0].parentId = 'c';
  pruneGroups(kept, [{ groupId: 'c' }]);
  assert.equal(kept[0].parentId, undefined);
});

test('Routine hebdomadaire, rattrapage sans répétition et contenu limité à la fiche', () => {
  assert.equal(nextDue('2026-03-22T12:15', '7', Date.parse('2026-03-31T12:15')), '2026-04-05T12:15');
  assert.equal(nextDue('2026-03-22T12:15', '0'), '');
  assert.equal(promptFor({ name: 'Projet', notes: 'Note', task: 'Tâche', previous: 'secret' }), 'Projet\n\nNote\n\nTâche');
});

test('Ollama ne propose pas les modèles distants, ne suit pas les redirections', async t => {
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.credentials, 'omit');
    if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [
      { name: 'local', size: 10 }, { name: 'gpt:cloud', size: 1 }, { name: 'autre', remote_host: 'test', size: 9 },
    ] });
    assert.fail('Accès réseau inattendu');
  });
  assert.deepEqual((await models()).map(m => m.name), ['local']);
});

test('Patinoire, inertie, rebond, saut et protection à usage unique', () => {
  const s = start();
  const advance = (n, input = {}) => {
    for (let i=0; i<n; i++) tick(s, { x: 0, z: 0, ...input }, 1/120, () => .5);
  };
  advance(40, { x: 1 });
  const x = s.x;
  advance(10);
  assert.ok(s.x > x && s.vx > 0);
  s.x = 384;
  advance(1);
  assert.ok(s.vx < 0 && s.x <= 384);
  advance(1, { jump: true });
  advance(25);
  assert.ok(s.y > 32);
  s.foxes = [{ x: s.x, z: s.z, dir: 1, speed: 0, aim: 0 }];
  advance(1);
  assert.equal(s.caught, null);
  s.y = s.vy = 0;
  s.prizes = ['egg', 'ice'].map(kind => ({ kind, x: s.x, z: s.z }));
  const fox = s.foxes[0];
  advance(1);
  assert.equal(s.shield, false);
  assert.equal(s.slow, 4);
  assert.equal(s.foxes.length, 0);
  s.foxes = [{ ...fox, used: false }];
  advance(1);
  assert.equal(s.caught, s.foxes[0]);
  const frozen = s.t;
  advance(10);
  assert.equal(s.t, frozen);
});

test('Les renards arrivent alternativement des deux côtés et accélèrent', () => {
  const s = start();
  s.foxes = [];
  const spawn = t => {
    s.t = s.next = t;
    tick(s, { x: 0, z: 0 }, 1/120, () => .5);
    return s.foxes.at(-1);
  };
  const a = spawn(3);
  const b = spawn(30);
  assert.ok(a.x > 0 && b.x < 0 && a.speed < b.speed && b.dir !== a.dir);
  assert.equal(s.next - s.t, 5);
});

test('Glissade laisse le temps de sauter et accepte une pression anticipée', () => {
  const s = start();
  s.z = 95;
  const step = jump => tick(s, { x: 0, z: 0, jump }, 1/120, () => .5);
  step(true);
  for (let i=1; i<123; i++) step(false);
  assert.ok(s.y > 0 && s.vy < 0);
  step(true);
  for (let i=0; i<18; i++) step(false);
  assert.ok(s.y > 0 && s.vy > 0);
  while (s.t < 24.99) {
    // Changer de piste à chaque nouvelle traversée.
    s.z = s.wave % 2 ? 95 : -95;
    step(false);
    assert.ok(s.foxes.length <= 1);
    assert.equal(s.caught, null);
  }
  assert.equal(s.level, 1);
  while (s.t < 25.1) step(false);
  assert.equal(s.level, 2);
  assert.equal(s.wave, 3);
  assert.equal(s.foxes.length, 1);
  const directions = s.foxes.map(f => f.dir);
  s.prizes = ['feather', 'corn'].map(kind => ({kind, x: s.x, z: s.z}));
  step(false);
  assert.equal(s.feather, 7);
  assert.deepEqual(s.foxes.map(f => f.dir), directions.map(d => -d));
  step(true);
  assert.ok(s.vy > 400);
});

test('Au nid récompense un retour, Moisson distingue maïs et cailloux', () => {
  const spring = field('spring');
  const step = g => gather(g, { x: 0, z: 0 }, 1/60, () => .5);
  Object.assign(spring, spring.items[0]);
  step(spring);
  assert.equal(spring.carrying, true);
  assert.equal(spring.score, 0);
  Object.assign(spring, { x: 480, y: 192 });
  step(spring);
  assert.equal(spring.carrying, false);
  assert.equal(spring.items.length, 3);
  assert.equal(spring.score, 1);
  const summer = field('summer');
  for (const [stone, score] of [[false, 1], [true, 0], [true, 0]]) {
    summer.items = [{ x: summer.x, y: summer.y - 30, stone }];
    step(summer);
    assert.equal(summer.score, score);
    assert.deepEqual(summer.items, []);
  }
});

test('Les Nids reconnaissent uniquement les origines HTTPS prévues', () => {
  for (const url of ['http://mail.google.com/', 'https://mail.google.com.other.test/',
    'https://claude.ai:3000/', 'https://github.com@other.test/', 'https://a@github.com/', 'file:///github.com']) {
    assert.equal(nestFor(url), null);
  }
  for (const [type, hosts] of Object.entries({
    media: ['music.youtube.com','www.youtube.com','soundcloud.com','open.spotify.com'],
    chat: ['claude.ai','chatgpt.com','gemini.google.com'],
    work: ['www.notion.so','www.figma.com','docs.google.com'],
    repo: ['github.com','gitlab.com'], mail: ['mail.google.com'],
  })) {
    for (const host of hosts) assert.equal(nestFor('https://' + host + '/').type, type);
  }
});

function nestPage(t, url, rows) {
  const w = {};
  w.top = w;
  Object.assign(globalThis, { location: new URL(url), document: { title: 'Fil ouvert', querySelectorAll: () => rows }, window: w });
  t.after(() => { delete globalThis.location; delete globalThis.window; delete globalThis.document; });
  return location.origin;
}

test('Nid Gmail limité aux lignes visibles, sans corps, avec nouvelle vérification au clic', t => {
  let clicked;
  const rows = Array.from({length: 12}, (_, i) => ({
    getClientRects: () => i ? [1] : [],
    classList: { contains: cls => cls === 'zE' && i === 1 },
    textContent: 'Contenu privé',
    querySelector: sel => sel === '.bog'
      ? { textContent: 'Sujet ' + i, getAttribute: () => String(i), click: () => { clicked = i; } }
      : { textContent: 'Expéditeur ' + i },
  }));
  const origin = nestPage(t, 'https://mail.google.com/mail/u/0/#inbox', rows);
  const { items } = readNest(origin, 'mail', 5);
  assert.equal(items.length, 5);
  assert.equal(items[0].unread, true);
  assert.equal(items[0].subtitle, 'Sujet 1');
  assert.equal(readNest(origin, 'mail', 10).items.length, 10);
  assert.ok(!JSON.stringify(items).includes('Contenu privé'));
  assert.equal(readNest(origin, 'mail', 5, items[1].key).opened, true);
  assert.equal(clicked, 2);
  rows.splice(1,1);
  assert.ok(readNest(origin, 'mail', 5, items[0].key).hint);
  assert.equal(clicked, 2);
  location.hash = '#inbox?compose=new';
  assert.equal(readNest(origin, 'mail', 5).items.length, 5);
  // Un message ouvert : la dernière liste reste lisible, sans rien relire de la page.
  location.hash = '#sent';
  const kept = readNest(origin, 'mail', 5);
  assert.equal(kept.stale, true);
  assert.equal(kept.items.length, 5);
  assert.equal(kept.act.name, 'home');
  assert.equal(kept.items[0].key, null);
  delete globalThis.pouleyNest;
  assert.ok(readNest(origin, 'mail', 5).hint);
  assert.equal(readNest(origin, 'mail', 5).items, undefined);
  assert.equal(readNest('https://claude.ai', 'mail', 5), null);
});

test('Un message de la liste gardée se rouvre par son identifiant', t => {
  const row = { getClientRects: () => [1], classList: { contains: () => false },
    querySelector: sel => ({ textContent: sel === '.bog' ? 'Sujet' : 'Léa', getAttribute: () => '18c0000000000001' }) };
  const origin = nestPage(t, 'https://mail.google.com/mail/u/0/#inbox', [row]);
  t.after(() => { delete globalThis.pouleyNest; });
  readNest(origin, 'mail', 5);
  location.hash = '#inbox/18c0000000000009';
  const { items } = readNest(origin, 'mail', 5);
  assert.equal(readNest(origin, 'mail', 5, items[0].key).opened, true);
  assert.equal(location.hash, '#inbox/18c0000000000001');
  // Un autre compte Gmail ne reprend jamais cette liste.
  location.href = 'https://mail.google.com/mail/u/1/#sent';
  assert.equal(readNest(origin, 'mail', 5).items, undefined);
});

test('Le Nid des discussions garde le fil ouvert et écarte doublons et liens externes', t => {
  const rows = ['https://claude.ai/chat/a', 'https://claude.ai/chat/b', 'https://other.test/chat/c',
    'https://claude.ai/settings', 'https://claude.ai/chat/b'].map(url => Object.assign(new URL(url), { textContent: 'Discussion' }));
  const origin = nestPage(t, 'https://claude.ai/chat/a', rows);
  const { items } = readNest(origin, 'chat', 5);
  assert.equal(items.length, 2);
  assert.equal(items[0].current, true);
  assert.equal(items[1].key, '/chat/b');
  let opened;
  location.assign = url => { opened = url; };
  readNest(origin, 'chat', 5, '/chat/b');
  assert.equal(opened, origin + '/chat/b');
  window.top = {};
  assert.equal(readNest(origin, 'chat', 5), null);
});


test('Les adresses reconnues sont partagées par la barre et le nouvel onglet', () => {
  for (const [input, expected] of [
    ['https://example.com/page', 'https://example.com/page'],
    ['http://example.com', 'http://example.com'],
    ['example.com', 'https://example.com'],
    ['fr.wikipedia.org/wiki/Poule', 'https://fr.wikipedia.org/wiki/Poule'],
    ['localhost:3000', 'http://localhost:3000'],
    ['192.168.1.1:8080', 'http://192.168.1.1:8080'],
    ['poule rousse', null], ["c'est quoi example.com", null],
    ['javascript:alert(1)', null], ['data:text/plain,x', null], ['vbscript:foo', null],
  ]) assert.equal(addressInput(input), expected, input);
  assert.equal(keywordSearch('gh poule').target, 'https://github.com/search?q=poule&type=repositories');
});


test('Le formulaire Nouvel onglet ouvre une adresse et garde les autres actions', async () => {
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { dataset: {}, classList: { remove() {}, add() {}, toggle() {} }, style: {}, addEventListener(type, cb) { this[type] = cb; }, focus() {}, add() {}, append() {}, replaceChildren() {}, querySelector: () => null });
    return nodes.get(id);
  };
  const config = require('../engine/extension/lib/config.js');
  const location = { href: '' };
  const context = {
    chrome: { extension: {}, runtime: { onMessage: { addListener() {} } }, storage: { local: { get: async () => ({ state: { settings: { searchEngine: 'comet', searchEngine2: 'duckduckgo' } } }) } } },
    PouleyConfig: config, PouleyOutils: require('../engine/extension/lib/outils.js'), PouleyBrands: { svg: () => '' }, PouleyIcons: { svg: () => '' },
    PouleySprites: { toSvg: () => '', POULE: {} }, location, Option: class {},
    document: { hidden: false, getElementById: node, createElement: tag => node('nouveau ' + tag), querySelectorAll: () => [], addEventListener() {} },
    setTimeout: () => 0, clearTimeout() {}, Date
  };
  vm.runInNewContext(readFileSync(new URL('../engine/extension/pages/newtab.js', import.meta.url), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  const submit = (q, go = 'search') => { node('q').value = q; node('f').submit({ preventDefault() {}, submitter: { dataset: { go } } }); return location.href; };
  assert.equal(submit('example.com'), 'https://example.com');
  assert.equal(submit('localhost:3000'), 'http://localhost:3000');
  assert.equal(submit('poule rousse'), config.fill(config.SEARCH_ENGINES.comet.url, 'poule rousse'));
  assert.equal(submit('gh poule'), config.keywordSearch('gh poule').target);
  assert.equal(submit('example.com', 'search2'), config.fill(config.SEARCH_ENGINES.duckduckgo.url, 'example.com'));
  // Un outil, même mal rempli, ne part ni vers un moteur ni vers une IA.
  const before = location.href;
  for (const go of ['search', 'search2', 'ask']) for (const q of ['=jwt secret', '=jwteyJ', '=b64d %%', '=']) assert.equal(submit(q, go), before);
  let submitted;
  node('f').requestSubmit = button => { submitted = button; };
  node('q').keydown({ key: 'Enter', shiftKey: true, preventDefault() {} });
  assert.equal(submitted, node('ask'));
  node('q').keydown({ key: 'Enter', ctrlKey: true, preventDefault() {} });
  assert.equal(submitted, node('b-engine2'));
  node('assistant').value = 'claude';
  assert.equal(submit('?poule'), config.fill(config.AI_PROVIDERS.claude.ask, 'poule'));
});

// Bouclier : règles de blocage, entrée par entrée (« domaine » ou « domaine/chemin »).
const blocked = (level) => {
  const rules = buildRules({ shieldLevel: level }).filter((r) => r.action.type === 'block');
  return { rules, entries: rules.flatMap((r) => r.condition.requestDomains || [r.condition.urlFilter.replace(/^\|\|/, '')]) };
};

test('Bouclier désactivé : seul l’en-tête Sec-GPC reste, sauf s’il est refusé', () => {
  const rules = buildRules({ shieldLevel: 'off' });
  assert.equal(rules.length, 1);
  assert.deepEqual(rules[0].action, { type: 'modifyHeaders', requestHeaders: [{ header: 'Sec-GPC', operation: 'set', value: '1' }] });
  assert.ok(rules[0].condition.resourceTypes.includes('main_frame'));
  assert.deepEqual(buildRules({ shieldLevel: 'off', sendGpc: false }), []);
  assert.ok(buildRules({ shieldLevel: 'strict', sendGpc: false }).every((r) => r.action.type === 'block'));
});

test('Bouclier strict : chaque traqueur est bloqué, une seule fois et sans rien d’autre', () => {
  assert.deepEqual(blocked('strict').entries.sort(), Object.values(TRACKERS).flat().sort());
  assert.deepEqual(buildRules(), buildRules({ shieldLevel: 'strict', sendGpc: true }));
});

test('Bouclier standard : la mesure d’audience passe, les autres catégories sont bloquées', () => {
  assert.ok(TRACKERS.analytics.length && !STANDARD_CATEGORIES.has('analytics'));
  for (const category of STANDARD_CATEGORIES) assert.ok(TRACKERS[category]?.length, category);
  const expected = Object.entries(TRACKERS).filter(([category]) => category !== 'analytics').flatMap(([, entries]) => entries);
  assert.deepEqual(blocked('standard').entries.sort(), expected.sort());
});

test('Bouclier : un site reste joignable directement et chaque règle a son identifiant', () => {
  for (const level of ['strict', 'standard']) {
    for (const { condition } of blocked(level).rules) {
      assert.equal(condition.domainType, 'thirdParty');
      assert.ok(!condition.resourceTypes.includes('main_frame'));
    }
    const ids = buildRules({ shieldLevel: level }).map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});
