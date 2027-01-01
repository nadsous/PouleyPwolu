// Une fonction d'un autre module, appelée sans être importée, ne casse qu'au moment du clic :
// ce test la trouve avant.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../engine/extension/', import.meta.url);
const files = ['core', 'lib', 'pages'].flatMap((dir) => fs.readdirSync(new URL(dir + '/', root)).filter((f) => f.endsWith('.js')).map((f) => dir + '/' + f));
const code = Object.fromEntries(files.map((f) => [f, fs.readFileSync(new URL(f, root), 'utf8')]));
const modules = files.filter((f) => /^(import|export) /m.test(code[f]));

const exported = new Set();
for (const f of modules) {
  for (const m of code[f].matchAll(/^export (?:async )?(?:function\*?|const|let|class) ([\w$]+)/gm)) exported.add(m[1]);
  for (const m of code[f].matchAll(/^export \{([^}]+)\}/gm)) for (const n of m[1].split(',')) exported.add(n.trim().split(' as ').pop());
}

export function missing(text, names = exported) {
  const bare = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return [...names].filter((n) => {
    if (!new RegExp(`(?<![\\w$.'"\`-])${n}\\(`).test(bare)) return false; // appelée par son nom seul
    const known = `import[^;]*[{,\\s]${n}[\\s,}][^;]*from|(?:function\\*?|const|let|var|class) ${n}\\b|[{,(\\[]\\s*(?:\\w+: ?)?${n}\\s*(?:=[^=>][^,)}]*)?[,}\\])][^;\\n]*(?:=>|=|\\{)|\\b${n} ?=(?!=)|^\\s*(?:async )?${n}\\([^)]*\\) \\{|,\\s*${n} =`;
    return !new RegExp(known, 'm').test(bare);
  });
}

test('toute fonction utilisée est importée', () => {
  assert.ok(exported.has('popupMenu') && exported.has('menuPort'));
  assert.deepEqual(missing("import { popupMenu, ready } from './main.js';\nmenuPort(); popupMenu([]);"), ['menuPort']);
  const wrong = modules.flatMap((f) => missing(code[f]).map((n) => `${f} : ${n}`));
  assert.deepEqual(wrong, []);
});
