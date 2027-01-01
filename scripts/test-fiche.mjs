import test from 'node:test';
import assert from 'node:assert/strict';
import { html, css, markdown, forAI } from '../engine/extension/lib/fiche.js';

const fiche = () => ({
  width: 300, height: 120, behind: 'rgb(0, 0, 0)', fonts: ['Inter'], vars: { '--bleu': '#15f' }, missing: ['Un cadre'], keyframes: { p: '@keyframes p { }' },
  tree: { tag: 'div', style: { 'border-radius': '12px', color: 'rgb(1, 2, 3)', padding: '8px' }, children: [
    { tag: 'button', style: { color: 'rgb(1, 2, 3)' }, states: { active: { transform: 'scale(.97)' }, hover: { color: 'rgb(9, 9, 9)' } }, children: [{ text: 'Action <b>' }] },
    { tag: 'button', style: { color: 'rgb(1, 2, 3)' }, states: { active: { transform: 'scale(.97)' }, hover: { color: 'rgb(9, 9, 9)' } }, children: [{ text: 'Action' }] },
    { tag: 'div', media: 'Image', style: { width: '40px' }, children: [] },
    { tag: 'a', style: {}, small: { '(max-width: 600px)': { width: 'auto' } }, children: [{ text: 'Un lien' }] },
  ] },
});

test('deux éléments identiques partagent une classe, le texte est échappé', () => {
  const out = html(fiche());
  assert.equal(out.match(/class="bouton"/g).length, 2);
  assert.ok(out.includes('Action &lt;b&gt;') && out.includes('role="img"') && out.includes('href="#"'));
});
test('les états, les petits écrans et les animations sont dans le CSS', () => {
  const out = css(fiche());
  assert.equal(out.match(/\.bouton:hover/g).length, 1);
  assert.ok(out.indexOf(':hover') < out.indexOf(':active'));
  assert.match(out, /@media \(max-width: 600px\) {\n {2}\.lien/);
  assert.ok(out.includes('@keyframes p'));
});
test('les valeurs répétées deviennent une seule variable', () => {
  const out = css(fiche(), { variables: true });
  assert.equal(out.match(/rgb\(1, 2, 3\)/g).length, 1);
  assert.ok(out.includes('border-radius: var(--rayon-1)') && out.includes('padding: var(--espace-1)'));
});
test('la fiche dit ce qui manque et la consigne demande une création originale', () => {
  assert.ok(markdown(fiche()).includes('## Ce qui n’a pas pu être lu'));
  assert.ok(forAI(fiche()).includes('créer un élément original'));
});
