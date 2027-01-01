import test from 'node:test';
import assert from 'node:assert/strict';
import { pickVoice, voiceFor, minutes, duration } from '../engine/extension/lib/ecoute.js';

const voices = [{ id: 'a', lang: 'en-US', default: true }, { id: 'b', lang: 'fr-CA' }, { id: 'c', lang: 'fr-FR' }, { id: 'd', lang: 'fr-FR' }];
test('la voix suit le choix, puis le pays, puis la langue', () => {
  assert.equal(pickVoice(voices, 'fr-FR').id, 'c');
  assert.equal(pickVoice(voices, 'fr').id, 'b');
  assert.equal(pickVoice(voices, 'fr', { fr: 'd' }).id, 'd');
  assert.equal(pickVoice(voices, 'fr', { fr: 'disparue' }).id, 'b');
  assert.equal(pickVoice(voices, 'de'), null);
});
test('une citation change de voix seulement si Windows sait la lire', () => {
  const fr = voices[2];
  assert.equal(voiceFor(voices, { l: 'en' }, fr).id, 'a');
  assert.equal(voiceFor(voices, { l: 'de' }, fr), fr);
  assert.equal(voiceFor(voices, { l: '' }, fr), fr);
});
test('temps restant', () => {
  const list = [{ t: 'mot '.repeat(165) }, { t: 'mot '.repeat(330) }];
  assert.equal(minutes(list), 3);
  assert.equal(minutes(list, 1, 2), 1);
  assert.equal(duration(0.3), 'moins d’une minute');
  assert.equal(duration(75), '1 h 15');
});
