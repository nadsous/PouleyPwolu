import assert from 'node:assert/strict';
import test from 'node:test';
import { landing, springStep } from '../engine/extension/experiments/ressort.sys.mjs';
import { align, anchor, fit, freeSpot, LAYOUTS, nearest, overlaps, readingOrder, slots } from '../engine/extension/experiments/rangement.sys.mjs';

const work = { left: 0, top: 0, right: 1920, bottom: 1040 };
const at = (left, top, w = 500, h = 300) => ({ left, top, right: left + w, bottom: top + h });

test('Superposition : posée doucement au milieu, elle reste où on la laisse', () => {
  assert.deepEqual(landing(at(700, 400), { x: 0, y: 0 }, work), { x: 700, y: 400 });
});
test('Superposition : près d’un coin, elle s’aligne aux deux bords', () => {
  assert.deepEqual(landing(at(1380, 690), { x: 0, y: 0 }, work), { x: 1408, y: 728 });
});
test('Superposition : un lancer court l’envoie dans le coin visé', () => {
  assert.deepEqual(landing(at(900, 500), { x: 2.4, y: 1.8 }, work), { x: 1408, y: 728 });
  assert.deepEqual(landing(at(700, 400), { x: -2.4, y: -1.8 }, work), { x: 12, y: 12 });
});
test('Superposition : jamais hors de l’écran, même plus grande que lui', () => {
  assert.deepEqual(landing(at(1900, 1000), { x: 0, y: 0 }, work), { x: 1408, y: 728 });
  assert.deepEqual(landing(at(-300, -300, 2500, 1500), { x: 0, y: 0 }, work), { x: 0, y: 0 });
  // Écran de gauche, aux coordonnées négatives.
  const left = { left: -2560, top: -200, right: 0, bottom: 1240 };
  const goal = landing(at(-2700, -260), { x: -3, y: -3 }, left);
  assert.deepEqual(goal, { x: -2548, y: -188 });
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

// ── Plusieurs fenêtres
const screens = [work, { left: -2560, top: -200, right: 0, bottom: 1240 }, { left: 0, top: 0, right: 1280, bottom: 680 }, { left: 0, top: 0, right: 1080, bottom: 1880 }];
test('Dispositions : de une à huit fenêtres, jamais hors de l’écran ni l’une sur l’autre', () => {
  for (const screen of screens) for (const scale of [1, 1.5]) for (const layout of LAYOUTS.slice(1)) for (let n = 1; n <= 8; n++) {
    const all = slots(layout, n, screen, scale);
    const label = `${layout} × ${n} sur ${JSON.stringify(screen)} à ${scale}`;
    assert.equal(all.length, n, label);
    all.forEach((r, i) => {
      assert.ok(r.left >= screen.left && r.top >= screen.top && r.right <= screen.right + 0.01 && r.bottom <= screen.bottom + 0.01, 'dehors : ' + label);
      assert.ok(r.right - r.left > 150 && r.bottom - r.top > 90, 'trop petite : ' + label + JSON.stringify(r));
      assert.ok(!overlaps(r, all.slice(i + 1)), 'chevauchement : ' + label);
    });
  }
});
test('Dispositions : la rangée va de gauche à droite, les deux côtés laissent le milieu libre', () => {
  const row = slots('rangee', 4, work);
  assert.ok(row.every((r, i) => !i || r.left > row[i - 1].left));
  assert.ok(row.every((r) => r.bottom === work.bottom - 12), 'posée en bas');
  const sides = slots('cotes', 4, work);
  assert.ok(sides.slice(0, 2).every((r) => r.right < 620) && sides.slice(2).every((r) => r.left > 1300));
});
test('Dispositions : une vidéo garde ses proportions et s’appuie du bon côté', () => {
  const [slot] = slots('droite', 1, work);
  const size = fit(slot, 9 / 16);
  assert.ok(Math.abs(size.width / size.height - 9 / 16) < 0.001);
  assert.ok(Math.abs(align(slot, size).x + size.width - slot.right) < 0.01);
});
test('Dispositions : l’ordre suit l’écran, et un glissé vise la place la plus proche', () => {
  assert.deepEqual(readingOrder([at(900, 10), at(20, 500), at(30, 20)]), [2, 1, 0]);
  const row = slots('rangee', 3, work);
  assert.equal(nearest(row, { x: 950, y: 900 }), 1);
});
test('Une nouvelle fenêtre se pose à côté des autres', () => {
  const size = { width: 500, height: 300 };
  const placed = [];
  for (let i = 0; i < 6; i++) {
    const p = freeSpot(size, { x: 1408, y: 728 }, placed, work);
    const r = at(p.x, p.y);
    assert.ok(!overlaps(r, placed), 'cache une autre : ' + i);
    placed.push(r);
  }
  // Écran plein : celle qui cache le moins, toujours à l’écran.
  const full = [{ left: 0, top: 0, right: 1920, bottom: 1040 }];
  const p = freeSpot(size, { x: 1408, y: 728 }, full, work);
  assert.ok(p.x >= 0 && p.x + 500 <= 1920 && p.y >= 0 && p.y + 300 <= 1040);
});
test('Glissée près d’une autre, elle s’aligne dessus ; loin, elle reste libre', () => {
  const other = at(600, 300);
  assert.deepEqual(landing(at(1120, 290), { x: 0, y: 0 }, work, 1, [other]), { x: 1112, y: 300 });
  assert.deepEqual(landing(at(1200, 420), { x: 0, y: 0 }, work, 1, [other]), { x: 1200, y: 420 });
});
test('Les neuf places de l’écran', () => {
  const size = { width: 500, height: 300 };
  assert.deepEqual(anchor(0, size, work), { x: 12, y: 12 });
  assert.deepEqual(anchor(4, size, work), { x: 710, y: 370 });
  assert.deepEqual(anchor(8, size, work), { x: 1408, y: 728 });
});
