import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const E = createRequire(import.meta.url)('../engine/extension/lib/environnements.js');
const shop = [
  { name: 'Local', origin: 'http://localhost:3000', color: '#3BB273' },
  { name: 'Préprod', origin: 'https://preprod.boutique.example', color: '#FE9A2E' },
  { name: 'Production', origin: 'https://boutique.example', color: '#EF3E36' },
];

test('Correspondance sur l’origine exacte', () => {
  const name = url => E.match(shop, url)?.name ?? null;
  assert.equal(name('https://boutique.example/panier?id=4#haut'), 'Production');
  assert.equal(name('https://BOUTIQUE.example:443/'), 'Production');
  assert.equal(name('http://localhost:3000'), 'Local');
  for (const url of ['https://boutique.example.pirate.test/', 'https://www.boutique.example/', 'http://boutique.example/', 'https://boutique.example:8443/',
    'https://boutique.example@pirate.test/', 'http://localhost:3001/', 'https://pirate.test/https://boutique.example/', 'pouley://newtab', 'about:blank', 'data:text/html,x', '', null]) assert.equal(name(url), null, url);
  assert.equal(E.match(undefined, 'https://a.example'), null);
});

test('Conversion : chemin, paramètres et fragment gardés, secrets signalés', () => {
  const to = url => E.convert(url, 'https://preprod.boutique.example');
  assert.deepEqual(to('http://localhost:3000/panier?id=4&q=a%20b#haut'), { url: 'https://preprod.boutique.example/panier?id=4&q=a%20b#haut', secrets: [] });
  assert.equal(to('http://moi:mdp@localhost:3000//x/../y').url, 'https://preprod.boutique.example//y');
  assert.deepEqual(to('http://localhost:3000/?access_token=1&code=2&API-KEY=3&key=4').secrets, ['access_token', 'code', 'API-KEY', 'key']);
  assert.deepEqual(to('http://localhost:3000/#/retour?id_token=1').secrets, ['id_token']);
  assert.deepEqual(to('http://localhost:3000/#token=1').secrets, ['token']);
  assert.deepEqual(to('http://localhost:3000/?postal_code=29200&keyword=thé&page=2#section').secrets, []);
});

test('Adresses saisies', () => {
  assert.equal(E.originOf('localhost:3000/panier'), 'http://localhost:3000');
  assert.equal(E.originOf(' boutique.localhost '), 'http://boutique.localhost');
  assert.equal(E.originOf('[::1]:80'), 'http://[::1]');
  assert.equal(E.originOf('localhost.pirate.test'), 'https://localhost.pirate.test');
  assert.equal(E.originOf('Boutique.example'), 'https://boutique.example');
  for (const bad of ['', 'file:///C:/', 'http://a:b@x.fr', 'java script', 'pouley://json']) assert.equal(E.originOf(bad), null, bad);
});

test('Liste vérifiée et pouley.json', () => {
  assert.deepEqual(E.check(shop), { list: shop, errors: [] });
  const bad = E.check([{ name: '', origin: 'x y', color: 'rouge' }, shop[0], { ...shop[0], name: 'Double' }]).errors.map(e => e.index + e.field);
  assert.deepEqual(bad, ['0name', '0origin', '0color', '2origin']);
  assert.equal(E.check(Array(9).fill(0).map((_, i) => ({ ...shop[0], origin: 'a' + i + '.fr' }))).errors[0].field, 'list');
  const list = [{ id: 1, name: 'Boutique', environments: shop }, { id: 2, name: 'Boutique' }, { id: 3, name: '__proto__' }];
  const json = JSON.parse(JSON.stringify(E.toJson(list)));
  assert.deepEqual(Object.keys(json), ['Boutique', 'Boutique (2)', '__proto__']);
  const back = E.fromJson(json, list);
  assert.deepEqual([back.errors, back.lists.map(([p, l]) => [p.id, l.length])], [[], [[1, 3], [2, 0], [3, 0]]]);
  assert.match(E.fromJson({ Inconnu: [] }, list).errors[0], /aucun poulailler/);
  assert.match(E.fromJson({ Boutique: [null] }, list).errors[0], /environnement 1/);
  assert.equal(E.fromJson([], list).errors.length, 1);
});
