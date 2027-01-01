// Visionneuse JSON dans Gecko, sans fenêtre, avec un profil jetable.
//   node scripts/test-json-gecko.mjs [dossier où garder les captures]
// Le moteur compilé est cherché dans POULEY_BIN, sinon dans le dossier de travail habituel.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const engine = join(import.meta.dirname, '../engine');
const work = 'C:/pwff/src';
const bin = process.env.POULEY_BIN || join(work, readdirSync(work).filter(d => d.startsWith('firefox-')).sort().at(-1), 'obj-pouleypwolu/dist/bin');
const captures = process.argv[2];
const tmp = mkdtempSync(join(tmpdir(), 'pouley-json-'));

let visits = 0;
const pages = {
  '/api': () => ['application/json', visits++
    ? '{"id":9007199254740993,"nom":"Pouley","prix":14,"stock":true,"tags":["ferme","bio"]}'
    : '{"id":9007199254740993,"nom":"Pouley","prix":12,"ancien":null,"tags":["ferme"]}'],
  '/liste': () => ['application/problem+json', JSON.stringify([{ id: 1, nom: 'Éloïse', solde: -5 }, { id: 2, nom: '=1+1', ville: 'Brest' }])],
  '/journal': () => ['application/x-ndjson', '{"n":1}\n{"n":\n{"n":3}'],
  '/octets.jsonl': () => ['application/octet-stream', '{"n":1}\n{"n":2}'],
  '/gros': () => ['application/json', '["' + 'a'.repeat(9 * 1024 * 1024) + '"]'],
  '/texte': () => ['text/plain', '[note] rien à voir\n[note] suite'],
};
const server = createServer((req, res) => {
  const page = pages[req.url]?.();
  if (!page) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', page[0]);
  res.end(page[1]);
}).listen(0, '127.0.0.1');
await new Promise(ok => server.once('listening', ok));
const site = 'http://127.0.0.1:' + server.address().port;

let child;
try {
  // Le dossier compilé contient des liens que cpSync garderait : Gecko ne peut pas lire hors du sien.
  const copy = spawnSync('robocopy', [bin.replaceAll('/', '\\'), join(tmp, 'bin'), '/E', '/MT:8', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], { stdio: 'ignore' });
  assert.ok(copy.status < 8, 'Copie du moteur');
  cpSync(join(engine, 'extension'), join(tmp, 'bin/browser/chrome/browser/builtin-addons/pouleypwolu'), { recursive: true, force: true });
  copyFileSync(join(engine, 'chrome/pouleypwolu.css'), join(tmp, 'bin/browser/chrome/browser/content/browser/pouleypwolu.css'));
  mkdirSync(join(tmp, 'profil'));
  // Vaut pour un moteur compilé avant l'ajout de cette ligne dans prefs/pouleypwolu.js.
  writeFileSync(join(tmp, 'profil/user.js'), 'user_pref("devtools.jsonview.enabled", false);\n');
  child = spawn(join(tmp, 'bin/pouleypwolu.exe'), ['-headless', '-no-remote', '-profile', join(tmp, 'profil'), '--remote-debugging-port', '0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((ok, no) => {
    let text = '';
    child.stderr.on('data', d => { const m = /listening on (ws:\S+)/.exec(text += d); if (m) ok(m[1]); });
    setTimeout(() => no(new Error('Gecko ne démarre pas')), 25000).unref();
  });
  const socket = new WebSocket(address + '/session');
  await new Promise(ok => { socket.onopen = ok; });
  const waiting = new Map();
  let id = 0;
  socket.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
  const command = (method, params) => new Promise((ok, no) => {
    waiting.set(++id, m => (m.type === 'success' ? ok(m.result) : no(new Error(method + ' : ' + m.message))));
    socket.send(JSON.stringify({ id, method, params }));
    setTimeout(() => no(new Error(method + ' : délai')), 25000);
  });
  await command('session.new', { capabilities: {} });
  const { contexts: [{ context }] } = await command('browsingContext.getTree', { maxDepth: 0 });
  const open = url => command('browsingContext.navigate', { context, url: site + url, wait: 'complete' });
  const run = async code => {
    const r = await command('script.evaluate', {
      target: { context }, awaitPromise: true, userActivation: true,
      expression: `JSON.stringify((() => { const root = document.body.firstElementChild?.shadowRoot, $ = s => root?.querySelector(s), text = s => $(s)?.textContent ?? null; return ${code}; })() ?? null)`,
    });
    if (r.type !== 'success') throw new Error(r.exceptionDetails.text);
    return JSON.parse(r.result.value);
  };
  const until = async (label, code) => {
    for (let i = 0; i < 100; i++) { if (await run(code).catch(() => false)) return; await delay(50); } // la visionneuse arrive juste après la page
    throw new Error(label + ' : ' + await run('root?.querySelector(".wrap")?.innerText.slice(0, 600) ?? document.body.innerText.slice(0, 300)'));
  };
  const click = sel => run(`$(${JSON.stringify(sel)}).click()`);
  const shot = async name => {
    if (!captures) return;
    await delay(300);
    mkdirSync(captures, { recursive: true });
    writeFileSync(join(captures, name + '.png'), Buffer.from((await command('browsingContext.captureScreenshot', { context })).data, 'base64'));
  };

  await open('/texte');
  await command('browsingContext.setViewport', { context, viewport: { width: 1200, height: 640 } });
  await delay(3000); // l'extension intégrée démarre après la fenêtre
  await open('/api');
  await until('Grand nombre intact', 'text(".body").includes("9007199254740993") && $("[data-v=diff]").hidden && $("[data-v=table]").hidden');
  await click('[data-a=ts]');
  await until('Copie TypeScript', '/TypeScript copiés/.test(text(".toast"))');
  await click('[data-a=keep]');
  await until('Référence gardée', 'text("[data-v=diff]") === "Différences · 0"');
  await open('/api');
  await until('Différences après rechargement', 'text("[data-v=diff]") === "Différences · 4"');
  await click('[data-v=diff]');
  assert.deepEqual(await run('[...root.querySelectorAll(".chg")].map(r => r.querySelector("i").textContent + r.querySelector(".path").textContent)'),
    ['−$.ancien', '~$.prix', '+$.stock', '+$.tags[1]']);
  await shot('differences');
  await click('[data-a=copy]');
  await until('Copie des différences', '/Différences copiées/.test(text(".toast"))');
  await click('[data-a=forget]');
  await until('Référence oubliée', '$("[data-v=diff]").hidden && !!$(".jv")');
  await open('/api');
  await delay(500);
  assert.ok(await run('$("[data-v=diff]").hidden'));

  await open('/liste');
  await until('problem+json affiché', '!$("[data-v=table]").hidden');
  await click('[data-v=table]');
  assert.deepEqual(await run('[...root.querySelectorAll("tr")].map(r => [...r.children].map(c => c.textContent))'),
    [['id', 'nom', 'solde', 'ville'], ['1', 'Éloïse', '-5', ''], ['2', '=1+1', '', 'Brest']]);
  await shot('tableau');
  await click('[data-a=copy]');
  await until('Copie CSV', 'text(".toast") === "CSV copié"');

  await open('/journal');
  await until('JSON Lines', '/2 lignes · 1 invalide/.test(text(".meta")) && /Ligne 2 invalide/.test(text(".bad"))');
  await shot('json-lines');
  await open('/octets.jsonl');
  await until('.jsonl sans type', '/JSON Lines · 2 lignes/.test(text(".meta"))');
  await open('/texte');
  await delay(400);
  assert.equal(await run('document.body.innerText.startsWith("[note]") && !root'), true);
  await open('/gros');
  await delay(500);
  assert.ok(await run('document.body.children.length === 2 && document.body.firstElementChild.offsetHeight > 20'));
  await shot('trop-grand');
  await command('browser.close', {}).catch(() => {});
  console.log('Visionneuse JSON OK');
} finally {
  server.closeAllConnections();
  server.close();
  await delay(800);
  child?.kill();
  await delay(300);
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
}
process.exit();
