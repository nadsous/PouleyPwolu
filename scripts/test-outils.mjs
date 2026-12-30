import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { TOOLS, parse, results } = createRequire(import.meta.url)('../engine/extension/lib/outils.js');

const first = async (text) => (await results(text))[0];
const value = async (text) => (await first(text)).value;
const error = async (text) => { const r = await first(text); assert.equal(r.error, true, text); return r.value; };
const all = async (text) => Object.fromEntries((await results(text)).map((r) => [r.kind, r.value]));
const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

test('Une saisie d’outil est reconnue même fausse, le reste part en recherche', () => {
  for (const text of ['=jwt n’importe quoi', '=JWT x', '= jwt x', '=jwteyJhbGciOiJub25lIn0.e30.', '=jwt.a.b', '=b64d %%%', '=uuid', '=date\n12', ' =sha256 a ', '=', '=jw']) {
    assert.ok(parse(text), text);
  }
  for (const text of ['', 'jwt eyJ', '=2+2', '=somme A1', '=constructor', '=toString x', 'a =uuid', '=u x']) assert.equal(parse(text), null, text);
});

test('« = » liste tous les outils, et chaque exemple est reconnu', async () => {
  const list = await results('=');
  assert.equal(list.length, Object.keys(TOOLS).length);
  for (const r of list) assert.ok(parse(r.insert + 'x').name && parse(r.kind).name);
  assert.deepEqual((await results('=b')).map((r) => r.insert), ['=b64 ', '=b64d ']);
});

test('UUID et empreinte', async () => {
  assert.match(await value('=uuid'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(await value('=sha256 abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('Base64 : accents, émojis, variante des adresses, erreurs', async () => {
  assert.equal(await value('=b64 bonjour'), 'Ym9uam91cg==');
  for (const text of ['Été à Nîmes', '🐔 cot 👩‍💻', 'a'.repeat(200000)]) assert.equal(await value('=b64d ' + await value('=b64 ' + text)), text);
  assert.equal(await value('=b64d Pz8_'), '???');
  assert.equal(await value('=b64d Ym9uam91cg'), 'bonjour');
  for (const bad of ['é', 'abcde', '===']) assert.equal(await error('=b64d ' + bad), 'Ce texte n’est pas du Base64 valide.');
  assert.match(await error('=b64d /9j/4A=='), /pas du texte/);
});

test('Adresses', async () => {
  assert.equal(await value('=url a b&c'), 'a%20b%26c');
  assert.equal(await value('=urld a%20b%26c%C3%A9'), 'a b&cé');
  assert.match(await error('=urld 100%'), /mal formé/);
});

test('Dates en secondes, millisecondes, ISO et à la française', async () => {
  assert.equal((await all('=date 1798416000'))['ISO 8601'], '2026-12-28T00:00:00.000Z');
  assert.equal((await all('=date 1798416000123'))['ISO 8601'], '2026-12-28T00:00:00.123Z');
  assert.equal((await all('=date 2026-12-28T00:00:00Z'))['Unix (s)'], '1798416000');
  assert.equal((await all('=date 28/12/2026 14:30'))['ISO 8601'], new Date(2026, 11, 28, 14, 30).toISOString());
  assert.equal((await results('=date')).length, 4);
  for (const bad of ['31/02/2026', 'demain', '99999999999999999999', '2026-13-01']) assert.match(await error('=date ' + bad), /non reconnue/);
});

test('JWT : signature jamais présentée comme vérifiée', async () => {
  const token = (payload) => `${part({ alg: 'HS256' })}.${part(payload)}.c2ln`;
  const rows = await results('=jwt ' + token({ nom: 'Zoé 🐔', exp: 1000 }));
  assert.equal(rows[0].note, 'Signature non vérifiée');
  assert.equal(JSON.parse(rows[0].value).nom, 'Zoé 🐔');
  assert.equal(rows[2].kind, 'Expiré depuis');
  assert.equal((await results('=jwt Bearer ' + token({ exp: 9e9 })))[2].kind, 'Expire');
  assert.equal((await results('=jwt' + token({})))[2].info, true);
  assert.match(await error('=jwt abc'), /trois parties/);
  assert.match(await error('=jwt a.b.c.d.e'), /chiffré/);
  assert.match(await error('=jwt YWJj.YWJj.x'), /JSON/);
  assert.match(await error('=jwt é.é.é'), /en-tête n’est pas du Base64/);
});

test('Couleurs', async () => {
  assert.deepEqual(await all('=couleur #ffe100'), { HEX: '#FFE100', RGB: 'rgb(255 225 0)', HSL: 'hsl(53 100% 50%)', OKLCH: 'oklch(90.7% 0.188 99.5)' });
  assert.equal((await all('=couleur #f00')).OKLCH, 'oklch(62.8% 0.258 29.2)');
  assert.equal((await all('=couleur #ff0')).OKLCH, 'oklch(96.8% 0.211 109.8)');
  assert.equal((await all('=couleur #00f')).OKLCH, 'oklch(45.2% 0.313 264.1)');
  assert.equal((await all('=couleur #fff')).OKLCH, 'oklch(100% 0 0)');
  assert.equal((await all('=couleur rgba(255, 0, 0, 50%)')).HEX, '#FF000080');
  for (const bad of ['#ff', 'rgb(300,0,0)', 'poule']) assert.match(await error('=couleur ' + bad), /non reconnue/);
});

test('Entrée vide : un exemple plutôt qu’un résultat', async () => {
  for (const name of ['b64', 'b64d', 'url', 'urld', 'jwt', 'sha256', 'couleur']) assert.match(await error('=' + name), /par exemple/);
});
