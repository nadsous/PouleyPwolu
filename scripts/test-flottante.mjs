import assert from 'node:assert/strict';
import test from 'node:test';
import { landing, springStep } from '../engine/extension/experiments/ressort.sys.mjs';

const work = { left: 0, top: 0, right: 1920, bottom: 1040 };
const at = (left, top, w = 500, h = 300) => ({ left, top, right: left + w, bottom: top + h });

test('Superposition : posée doucement au milieu, elle reste où on la laisse', () => {
  assert.deepEqual(landing(at(700, 400), { x: 0, y: 0 }, work), { x: 700, y: 400 });
});
test('Superposition : près d’un coin, elle s’aligne aux deux bords', () => {
  assert.deepEqual(landing(at(1380, 690), { x: 0, y: 0 }, work), { x: 1404, y: 724 });
});
test('Superposition : un lancer court l’envoie dans le coin visé', () => {
  assert.deepEqual(landing(at(900, 500), { x: 2.4, y: 1.8 }, work), { x: 1404, y: 724 });
  assert.deepEqual(landing(at(700, 400), { x: -2.4, y: -1.8 }, work), { x: 16, y: 16 });
});
test('Superposition : jamais hors de l’écran, même plus grande que lui', () => {
  assert.deepEqual(landing(at(1900, 1000), { x: 0, y: 0 }, work), { x: 1404, y: 724 });
  assert.deepEqual(landing(at(-300, -300, 2500, 1500), { x: 0, y: 0 }, work), { x: 0, y: 0 });
  // Écran de gauche, aux coordonnées négatives.
  const left = { left: -2560, top: -200, right: 0, bottom: 1240 };
  const goal = landing(at(-2700, -260), { x: -3, y: -3 }, left);
  assert.deepEqual(goal, { x: -2544, y: -184 });
});
test('Superposition : le ressort arrive sans dépasser et garde la vitesse du geste', () => {
  let s = { pos: 0, speed: 1 };
  const first = springStep(s, 400, 16);
  assert.ok(first.pos > 16 * 0.8, 'la vitesse du geste est gardée');
  let max = 0, ms = 0;
  while (Math.abs(s.pos - 400) > 0.5 && ms < 2000) { s = springStep(s, 400, 16); max = Math.max(max, s.pos); ms += 16; }
  assert.ok(max <= 400.5, 'pas de rebond : ' + max);
  assert.ok(ms < 700, 'assez court : ' + ms);
});
