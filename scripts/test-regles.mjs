import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, toDnr, siteOf, importRules, exportRules, isSecurity, activeSites } from '../engine/extension/lib/regles.js';
import { buildRules } from '../engine/extension/lib/shield.js';
const wrong = (rule, field) => assert.throws(() => clean({ site: 'localhost', ...rule }), (e) => e.field === field, JSON.stringify(rule));

test('Site de départ obligatoire, jamais tous les sites', () => {
  assert.equal(siteOf('http://localhost:3000/x'), 'localhost');
  assert.equal(siteOf(' Exemple.FR '), 'exemple.fr');
  assert.equal(siteOf('[::1]:80'), '[::1]');
  for (const s of ['', '*', '*.fr', 'com', '<all_urls>', 'file:///c', 'a b.fr']) { assert.equal(siteOf(s), '', s); wrong({ site: s, action: 'block', url: 'https://a.fr/' }, 'site'); }
});

test('Règles refusées avec le champ à corriger', () => {
  for (const url of ['', '*', 'https://*/x', 'https://*.fr/', 'a.fr', 'ftp://a.fr/', 'https://u:p@a.fr/', 'https://a.fr/' + '*'.repeat(6)]) wrong({ action: 'block', url }, 'url');
  wrong({ action: 'redirect', url: 'https://a.fr/*', to: 'javascript:alert(1)' }, 'to');
  wrong({ action: 'redirect', url: 'https://a.fr/x', to: 'https://b.fr/*' }, 'to');
  wrong({ action: 'redirect', url: 'https://a.fr/*', to: 'https://a.fr/v2/*' }, 'to');
  for (const header of ['', 'X Y', 'Sec-GPC', 'Host']) wrong({ action: 'header', header, value: '1' }, 'header');
  wrong({ action: 'header', header: 'X', value: 'a\r\nB: c' }, 'value');
  wrong({ action: 'autre' }, 'action');
});

test('Traduction : étoiles, domaines, règles coupées', () => {
  const r = clean({ site: 'localhost', on: true, action: 'redirect', url: 'https://api.example/v2/*?k=*', to: 'http://localhost:8080/*/*' });
  const [sub, main] = toDnr([r]);
  const m = new RegExp(sub.condition.regexFilter).exec('https://api.example/v2/a/b?k=1');
  assert.deepEqual([m[1], m[2]], ['a/b', '1']);
  assert.equal(new RegExp(sub.condition.regexFilter).test('https://apixexample/v2/a?k=1'), false);
  assert.equal(sub.action.redirect.regexSubstitution, 'http://localhost:8080/\\1/\\2');
  assert.deepEqual(sub.condition.initiatorDomains, ['localhost']);
  assert.deepEqual([main.condition.requestDomains, main.condition.resourceTypes], [['localhost'], ['main_frame']]);
  assert.deepEqual(toDnr([{ ...r, on: false }]), []);
  assert.deepEqual(activeSites([r, r, { ...r, on: false }]), { localhost: 2 });
});

test('Le bouclier reste prioritaire', () => {
  const block = buildRules().filter((r) => r.action.type === 'block');
  const mine = toDnr([clean({ site: 'a.fr', on: true, action: 'block', url: 'https://b.fr/*' })]);
  assert.ok(Math.min(...block.map((r) => r.priority)) > Math.max(...mine.map((r) => r.priority)));
});

test('Import désactivé, export sans secret', () => {
  const rules = [clean({ site: 'a.fr', on: true, keep: true, action: 'header', header: 'Authorization', value: 'Bearer sentinelle' }), clean({ site: 'a.fr', action: 'header', header: 'X-Debug', value: '1' })];
  const text = exportRules(rules.map((r) => ({ ...r, id: 'x' })));
  assert.doesNotMatch(text, /sentinelle/);
  const back = importRules(text.replace('"site"', '"on": true, "keep": true, "site"'));
  assert.deepEqual(back.map((r) => [r.on, r.keep, r.header, r.value]), [[false, false, 'Authorization', ''], [false, false, 'X-Debug', '1']]);
  for (const bad of ['x', '[]', '{"pouley":"regles-reseau","regles":[{"site":"*"}]}']) assert.throws(() => importRules(bad));
});

test('En-têtes de sécurité signalés', () => {
  const h = (header, where) => isSecurity({ action: 'header', header, where });
  assert.ok(h('Content-Security-Policy', 'response') && h('access-control-allow-origin', 'response') && h('Strict-Transport-Security', 'response'));
  assert.ok(!h('X-Debug', 'response') && !h('Content-Security-Policy', 'request'));
});
