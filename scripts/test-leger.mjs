// Filtres de traqueurs et rapport calculé à l'ouverture.  node --test scripts/test-leger.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { TRACKERS, classify, trackerPatterns } from '../engine/extension/lib/trackers.js';
import { readResources } from '../engine/extension/core/privacy.js';
import { jsonFile, maybeJson } from '../engine/extension/core/json.js';

// Filtre de Firefox « *://*.site/chemin* » → expression régulière équivalente.
const regexOf = (p) => new RegExp('^(https?|wss?)://([^/]+\\.)?' + p.slice('*://*.'.length).split('*').map((s) => s.replace(/[.?+^$()[\]{}|\\]/g, '\\$&')).join('.*') + '$');

test('chaque traqueur connu réveille l’extension', () => {
  const filters = trackerPatterns().map(regexOf);
  for (const entry of Object.values(TRACKERS).flat().filter((e) => e.includes('.'))) {
    const [host, ...path] = entry.split('/');
    for (const url of [`https://${host}/${path.join('/')}`, `https://cdn.${host}/${path.join('/')}?id=1`]) {
      assert.ok(classify(url), url);
      assert.ok(filters.some((f) => f.test(url)), 'aucun filtre pour ' + url);
    }
  }
  for (const url of ['https://exemple.fr/doubleclick.net', 'https://notdoubleclick.net/a', 'https://facebook.com/nadir']) assert.ok(!filters.some((f) => f.test(url)), url);
});

test('rapport : domaines tiers et appels d’API à partir des ressources', () => {
  const r = readResources([
    ['https://www.exemple.fr/app.js', 'script', 'text/javascript'],
    ['https://api.exemple.fr/v1/liste?jeton=1', 'fetch', 'application/json'],
    ['https://api.exemple.fr/v1/liste?jeton=2', 'xmlhttprequest', 'application/json'],
    ['https://cdn.autre.com/a.css', 'link', 'text/css'],
    ['https://cdn.autre.com/b.css', 'link', ''],
    ['https://ad.doubleclick.net/x', 'img', ''],
    ['data:image/png;base64,AAAA', 'img', ''], ['pas une adresse', 'img', ''],
  ], 'exemple.fr');
  assert.deepEqual(r, { thirdParties: { 'autre.com': 2 }, apiPaths: ['/v1/liste'] });
});

test('visionneuse JSON : pages et fichiers concernés', () => {
  for (const type of ['application/json', 'application/problem+json; charset=utf-8', 'text/plain']) assert.ok(maybeJson(type), type);
  for (const type of ['text/html', 'image/png', '', undefined]) assert.ok(!maybeJson(type), String(type));
  for (const url of ['file:///C:/a%20b/%C3%A9.json', 'file:///C:/a.JSONL#x']) assert.ok(jsonFile(url), url);
  for (const url of ['https://exemple.fr/a.json', 'file:///C:/a.html', 'file:///C:/json', 'file:///C:/a.html?x=.json']) assert.ok(!jsonFile(url), url);
});
