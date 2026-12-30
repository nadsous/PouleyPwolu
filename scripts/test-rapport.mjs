import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { maskUrl, maskText, markdown, issueUrl, zip } from '../engine/extension/lib/rapport.js';
const SECRET = 'sentinelle';

test('Adresses et messages : aucune valeur secrète', () => {
  assert.equal(maskUrl(`https://moi:${SECRET}@a.example/panier?id=4&token=${SECRET}#${SECRET}`), 'https://a.example/panier?id=…&token=…#…');
  assert.equal(maskUrl('https://a.example/reset/abcdefghijklmnopqrstuvwxyz/fin'), 'https://a.example/reset/…/fin');
  assert.equal(maskUrl('https://a.example/u/moi%40a.fr'), 'https://a.example/u/…');
  assert.equal(maskUrl('data:text/html,' + SECRET), 'data:…');
  assert.equal(maskUrl(SECRET), '');
  for (const text of [`token=${SECRET}`, `{"password":"${SECRET} suite"}`, `Authorization: Bearer ${SECRET}`, `échec https://a.example/x?q=${SECRET}`, `cookie: ${SECRET}; x`, `api_key='${SECRET}'`])
    assert.doesNotMatch(maskText(text), new RegExp(SECRET), text);
  assert.equal(maskText('Écrit à moi@exemple.fr'), 'Écrit à [e-mail]');
  assert.equal(maskText('TypeError: menu is undefined'), 'TypeError: menu is undefined');
});

test('Markdown : le contenu de la page ne peut pas créer de mise en forme', () => {
  const md = markdown({ title: '# <b>x</b>', steps: '1. Clic', context: [['Adresse', 'https://a.example/']], errors: ['Erreur `x`\n## faux'], requests: [], shot: 'capture.png' });
  assert.match(md, /^# \\# \\<b\\>x\\<\/b\\>\n/);
  assert.match(md, /- `` Erreur `x` ## faux ``/);
  assert.doesNotMatch(md, /Requêtes/);
  assert.match(markdown({ title: '', steps: ' ', context: [], errors: [], requests: [], shot: null }), /Non précisées/);
});

test('Formulaire GitHub et GitLab, texte trop long à coller', () => {
  const gh = { kind: 'github', base: 'https://github.com/a/b' };
  const url = new URL(issueUrl(gh, 'T & é', 'corps').url);
  assert.equal(url.pathname, '/a/b/issues/new');
  assert.deepEqual([url.searchParams.get('title'), url.searchParams.get('body')], ['T & é', 'corps']);
  assert.match(issueUrl({ kind: 'gitlab', base: 'https://gitlab.com/a/b' }, 'T', 'c').url, /\/-\/issues\/new\?issue%5Btitle%5D=T/);
  const long = issueUrl(gh, 'T', 'é'.repeat(3000));
  assert.ok(long.paste && long.url.length < 7000);
});

test('ZIP lisible : noms, tailles et sommes de contrôle', () => {
  const files = [['rapport.md', Buffer.from('Été')], ['capture.png', Buffer.from([0, 255, 7])]];
  const z = Buffer.from(zip(files));
  const end = z.length - 22;
  assert.equal(z.readUInt32LE(end), 0x06054b50);
  let at = z.readUInt32LE(end + 16);
  for (const [name, data] of files) {
    assert.equal(z.readUInt32LE(at), 0x02014b50);
    assert.equal(z.readUInt32LE(at + 16), crc32(data));
    const len = z.readUInt16LE(at + 28);
    assert.equal(z.subarray(at + 46, at + 46 + len).toString(), name);
    const local = z.readUInt32LE(at + 42);
    assert.equal(z.readUInt32LE(local), 0x04034b50);
    assert.deepEqual(z.subarray(local + 30 + len, local + 30 + len + data.length), data);
    at += 46 + len;
  }
  assert.equal(at, end);
});
