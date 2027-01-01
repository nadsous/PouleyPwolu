import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { amount, answerOf, explain, fill, isLocal, month } from '../engine/extension/experiments/services-outils.sys.mjs';

const brands = createRequire(import.meta.url)('../engine/extension/lib/brand-logos.js');
const dir = new URL('../engine/extension/data/services/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, dir), 'utf8'));

test('chaque service est décrit en entier, le gratuit en premier', () => {
  const ids = read('index.json');
  assert.ok(read(ids[0] + '.json').builtin);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f !== 'index.json').sort(), ids.map((i) => i + '.json').sort());
  for (const id of ids) {
    const s = read(id + '.json');
    assert.ok(s.label && s.about && s.uses.length, id);
    assert.ok(s.logo ? brands.LOGOS[s.logo] : s.icon, id + ' : logo ou icône');
    if (s.builtin) continue;
    assert.ok(s.calls.test && (s.address || s.example), id);
    if (s.address) assert.ok(s.address.startsWith('https://') || isLocal(s.address), id);
    if (s.uses.includes('voix')) assert.ok(s.calls.speech.counts && s.unit, id + ' : une voix doit compter ce qu’elle envoie');
    if (s.uses.includes('texte')) assert.ok(s.calls.chat.answer, id);
  }
});
test('« sur cet ordinateur » ne se laisse pas tromper', () => {
  for (const ok of ['http://127.0.0.1:8880', 'http://localhost', 'http://[::1]:5000', 'http://voix.localhost/x']) assert.ok(isLocal(ok), ok);
  for (const no of ['http://127.0.0.1.exemple.fr', 'http://localhost.exemple.fr', 'https://exemple.fr/127.0.0.1', 'http://192.168.1.4', 'rien']) assert.ok(!isLocal(no), no);
});
test('le corps est rempli sans transformer les valeurs', () => {
  const messages = [{ role: 'user', content: 'dit "{text}"' }];
  assert.deepEqual(fill({ a: '{text}', b: '{absent}', c: 1, d: { e: '{messages}' } }, { text: 'un "deux"', messages }), { a: 'un "deux"', c: 1, d: { e: messages } });
});
test('comptage, réponse et mois', () => {
  assert.equal(amount('œuf 🥚'), 5);
  assert.equal(amount([{ content: 'abc' }, { content: 'de' }]), 5);
  assert.equal(answerOf({ choices: [{ message: { content: ' oui ' } }] }, 'choices.0.message.content'), 'oui');
  assert.equal(answerOf({}, 'choices.0.message.content'), '');
  assert.equal(month(new Date(2027, 0, 3)), '2027-01');
});
test('les refus sont expliqués', () => {
  assert.equal(explain(401, '{"detail":{"code":"invalid_api_key"}}'), 'key');
  assert.equal(explain(401, '{"detail":{"status":"quota_exceeded"}}'), 'quota');
  assert.equal(explain(402), 'quota');
  assert.equal(explain(429, '{"error":{"code":"insufficient_quota"}}'), 'quota');
  assert.equal(explain(429), 'busy');
  assert.equal(explain(503), 'server');
});
