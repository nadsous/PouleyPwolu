import test from 'node:test';
import { start, tick } from '../engine/extension/lib/glace.js';
import assert from 'node:assert/strict';
import { pressure, idleMinutes, candidates } from '../engine/extension/core/memory.js';
import { parentChoices, pruneGroups } from '../engine/extension/core/folders.js';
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
  assert.ok(a.x < 0 && b.x > 0 && a.speed < b.speed && b.dir !== a.dir);
  assert.ok(s.next - s.t < 1);
});
