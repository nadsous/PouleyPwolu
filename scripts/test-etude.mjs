import test from 'node:test';
import assert from 'node:assert/strict';
import { anki, linkTo, locate, markdown, readCards } from '../engine/extension/lib/etude.js';

const blocks = [{ text: 'La poule pond un œuf par jour.' }, { text: 'Le coq chante à  l’aube.' }];
const texts = blocks.map((b) => b.text);

test('le lien vise le passage exact', () => {
  assert.equal(linkTo('https://a.fr/p#x', 'porte-plume  neuf'), 'https://a.fr/p#:~:text=porte%2Dplume%20neuf');
  const long = Array.from({ length: 20 }, (_, i) => 'm' + i).join(' ');
  assert.equal(linkTo('https://a.fr/p', long), 'https://a.fr/p#:~:text=m0%20m1%20m2%20m3%20m4,m15%20m16%20m17%20m18%20m19');
});
test('un passage est retrouvé, même sur deux paragraphes', () => {
  assert.deepEqual(locate(blocks, 'un œuf'), { from: [0, 14], to: [0, 20] });
  assert.deepEqual(locate(blocks, 'par jour.\n\nLe coq'), { from: [0, 21], to: [1, 6] });
  assert.equal(locate(blocks, 'renard'), null);
  assert.equal(locate(blocks, ' '), null);
});
test('une fiche sans passage réel est à vérifier', () => {
  const cards = readCards('Voici :\n```json\n' + JSON.stringify([
    { question: 'Combien ?', reponse: 'Un par jour', passage: '« La poule pond un œuf par jour. »' },
    { question: 'Le coq ?', reponse: 'À l’aube', passage: "Le coq chante à l'aube" },
    { question: 'Le renard ?', reponse: 'Il dort', passage: 'Le renard dort toute la journée.' },
    { question: 'Sans passage', reponse: 'x' }, { question: '', reponse: 'x' }, 3, null, { question: {}, reponse: 'x' },
  ]) + '\n```', texts);
  assert.deepEqual(cards.map((c) => c.check), [false, false, true, true]);
  for (const bad of ['', 'désolé', '[', '{"question":"a"}', '[oups]']) assert.deepEqual(readCards(bad, texts), []);
});
test('exports', () => {
  const study = { title: 'Poules', url: 'https://a.fr/p', notes: [{ quote: 'un œuf', text: 'Ma note' }], cards: [{ q: 'A "b" ; c', a: 'd\ne', quote: 'un œuf par jour', check: false }, { q: 'x', a: 'y', quote: 'faux', check: true }] };
  const md = markdown(study);
  assert.match(md, /^# Poules\n\nhttps:\/\/a\.fr\/p\n\n> un œuf\n\nMa note\n\n\[Voir dans la page\]/);
  assert.match(md, /À vérifier/);
  const csv = anki(study);
  assert.ok(csv.includes('"A ""b"" ; c";"d\ne";"un œuf par jour";"https://a.fr/p#:~:text='));
  assert.ok(csv.includes('"y (à vérifier)";"faux";"https://a.fr/p"'));
});
