import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { shownType } from '../engine/extension/core/json.js';
const J = createRequire(import.meta.url)('../engine/extension/lib/json-view.js');

test('Les grands nombres gardent leur valeur d’origine, les autres restent des nombres', () => {
  const text = '{"id":9007199254740993,"neg":-12345678901234567890,"dec":0.12345678901234567891,"max":9007199254740991,"huge":1e999,"n":1.50,"s":"9007199254740993"}';
  const v = J.parse(text);
  const out = JSON.stringify(v);
  for (const n of ['9007199254740993', '-12345678901234567890', '0.12345678901234567891', '1e999']) assert.ok(out.includes(':' + n), n);
  assert.equal(v.max, 9007199254740991);
  assert.equal(v.n, 1.5);
  assert.equal(v.s, '9007199254740993');
  assert.throws(() => J.parse('{'));
});

test('JSON Lines : ligne fausse signalée avec son numéro, les autres gardées', () => {
  const r = J.read('{"a":1}\r\n\r\n{"a":\n{"a":3}\n', { lines: true });
  assert.deepEqual(r.data, [{ a: 1 }, { a: 3 }]);
  assert.deepEqual(r.errors, [{ line: 3, text: '{"a":' }]);
  assert.equal(J.read('{"a":1}\n{"a":2}').lines, true);
  assert.equal(J.read('[1,\n2]').lines, false);
  assert.deepEqual(J.read('{"a":1}', { lines: true }).data, [{ a: 1 }]);
  for (const text of ['[2026-01-01] journal\n[2026-01-02] journal', '{ body', 'bonjour', '{"a":1}\nx\ny']) assert.equal(J.read(text), null, text);
});

test('Différences : clés, types, listes par id et par position', () => {
  const d = (a, b) => J.diff(a, b).map((c) => c.sign + c.path);
  assert.deepEqual(d({ a: 1, b: 2, 'c-d': [1] }, { a: 1, b: '2', e: null, 'c-d': [1, 2] }), ['~$.b', '+$.e', '+$["c-d"][1]']);
  assert.deepEqual(d({ x: 1, y: 2 }, { y: 2, x: 1 }), []);
  assert.deepEqual(d([1, 2, 3], [0, 1, 2, 3]), ['+$[0]']);
  assert.deepEqual(d([1, 2, 3], [1, 3]), ['−$[1]']);
  assert.deepEqual(d([{ id: 1, n: 'a' }, { id: 2, n: 'b' }], [{ id: 3, n: 'c' }, { id: 2, n: 'B' }]), ['−$[0]', '+$[0]', '~$[1].n']);
  assert.deepEqual(d([], {}), ['~$']);
  assert.deepEqual(d({ a: null }, { a: {} }), ['~$.a']);
  assert.deepEqual(d(J.parse('{"id":9007199254740993}'), J.parse('{"id":9007199254740992}')), ['~$.id']);
  assert.deepEqual(d(J.parse('{"__proto__":1}'), {}), ['−$.__proto__']);
});

test('TypeScript : clés facultatives, guillemets, listes mixtes et vides', () => {
  assert.equal(J.typescript([{ id: 1, 'nom-court': 'a', tags: [] }, { id: null, tags: ['x', 2], sous: { ok: true } }]),
`export type Reponse = {
  id: number | null;
  "nom-court"?: string;
  tags: Array<string | number>;
  sous?: {
    ok: boolean;
  };
}[];
`);
  assert.equal(J.typescript({ vide: [], rien: {}, m: [[1]], id: J.parse('9007199254740993') }),
    'export type Reponse = {\n  vide: unknown[];\n  rien: Record<string, never>;\n  m: number[][];\n  id: number;\n};\n');
});

test('Tableau et CSV : formules neutralisées, nombres négatifs intacts', () => {
  for (const v of [[], [1], [{}], [{ a: 1 }, null], { a: 1 }]) assert.equal(J.table(v), null);
  const t = J.table([{ a: '=1+1', b: -5, c: 'x,"y"\nz' }, { a: '-2', b: null, d: { e: 1 } }, { a: '@x', '+k': ' +1' }, { a: J.parse('-9007199254740993') }]);
  assert.deepEqual(t.columns, ['a', 'b', 'c', 'd', '+k']);
  assert.equal(J.csv(t), "a,b,c,d,'+k\r\n'=1+1,-5,\"x,\"\"y\"\"\nz\",,\r\n'-2,,,\"{\"\"e\"\":1}\",\r\n'@x,,,,' +1\r\n-9007199254740993,,,,\r\n");
});

test('Types servis : affichés sans changer les téléchargements ni les autres pages', () => {
  const of = (type, url = 'https://a.example/x', extra = []) => shownType(url, [{ name: 'Content-Type', value: type }, ...extra]);
  assert.equal(of('application/problem+json; charset=utf-8'), 'application/json');
  assert.equal(of('application/x-ndjson'), 'text/plain; charset=utf-8');
  assert.equal(of('application/octet-stream', 'https://a.example/f.jsonl?x=1'), 'text/plain; charset=utf-8');
  assert.equal(of('application/octet-stream'), null);
  assert.equal(of('text/html', 'https://a.example/f.jsonl'), null);
  assert.equal(of('application/json'), null);
  assert.equal(of('application/x-ndjson', undefined, [{ name: 'content-disposition', value: 'attachment; filename=a' }]), null);
  // Sans cette préférence, la visionneuse de Firefox prend la page avant la nôtre.
  assert.match(readFileSync(new URL('../engine/prefs/pouleypwolu.js', import.meta.url), 'utf8'), /^pref\("devtools\.jsonview\.enabled", false\);/m);
});
