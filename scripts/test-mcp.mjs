// node --test scripts/test-mcp.mjs ; POULEY_MCP désigne le serveur du moteur à tester.
import test from 'node:test';
import config from '../engine/extension/lib/config.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Recherche IA, encodage, moteur secondaire et protection des liens à résumer', () => {
  for (const [prefix, host] of [['!p', 'www.perplexity.ai'], ['!gpt', 'chatgpt.com'],
    ['!brave', 'search.brave.com'], ['!google', 'www.google.com']]) {
    const url = new URL(config.keywordSearch(prefix + ' café & thé').target);
    assert.equal(url.hostname, host);
    assert.equal(url.searchParams.get('q'), 'café & thé' + (prefix === '!brave' ? '??' : ''));
  }
  assert.equal(config.keywordSearch('question ordinaire'), null);
  assert.equal(config.secondaryEngine({ searchEngine: 'comet' }), 'duckduckgo');
  assert.equal(config.secondaryEngine({ searchEngine: 'google' }), null);
  assert.equal(config.shareablePage('https://example.com/doc?token=test#secret'), 'https://example.com/doc');
  for (const url of ['about:logins', 'https://a:b@example.com', 'https://example.com/reset/secret',
    'https://example.com/abc12345678901234567890123456']) assert.equal(config.shareablePage(url), null);
});

function client(t, extra = []) {
  const script = process.env.POULEY_MCP || join(import.meta.dirname, '../engine/pouleypwolu-mcp.mjs');
  const root = mkdtempSync(join(tmpdir(), 'pouley-log-test-'));
  const server = spawn(process.execPath, [script, ...extra], { env: { ...process.env, MOZ_HEADLESS: "1", LOCALAPPDATA: root, TEMP: root, TMP: root }, stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  t.after(async () => {
    server.stdin.end();
    if (server.exitCode === null) await once(server, 'exit');
    rmSync(root, { recursive: true, force: true });
    assert.equal(server.exitCode, 0);
  });
  let id = 0;
  const send = msg => server.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  async function rpc(method, params) {
    send({ id: ++id, method, params });
    const msg = JSON.parse((await lines.next()).value);
    assert.equal(msg.id, id);
    assert.equal(msg.jsonrpc, '2.0');
    return msg;
  }
  async function connect() {
    const { result } = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(result.protocolVersion, '2025-11-25');
    send({ method: 'notifications/initialized' });
  }
  const call = async (name, args = {}) => (await rpc('tools/call', { name, arguments: args })).result;
  return { connect, rpc, call, root };
}

test('stdio, négociation, outils et entrées refusées sans ouvrir Gecko', async t => {
  const { connect, rpc, call } = client(t);
  assert.ok((await rpc('tools/list')).error);
  await connect();
  assert.deepEqual((await rpc('ping')).result, {});
  assert.equal((await rpc('other')).error.code, -32601);
  assert.deepEqual((await rpc('tools/list')).result.tools.map(t => t.name),
    ['browser_navigate', 'browser_read', 'browser_links', 'browser_snapshot', 'browser_tabs', 'browser_select', 'browser_find', 'browser_new_tab', 'browser_back', 'browser_forward', 'browser_close_tab', 'browser_close']);
  for (const url of ['file:///C:/test', 'about:config', 'javascript:void(0)', 'https://a:b@example.com', 'data:text/plain,x', '']) {
    assert.equal((await call('browser_navigate', { url })).isError, true);
  }
  assert.ok((await call('browser_read')).isError);
  assert.ok((await call('browser_read', { script: 'x' })).isError);
  assert.ok((await call('browser_close')).content);
});

test('Gecko, texte visible, liens et fermeture', { skip: !process.env.POULEY_MCP }, async t => {
  const site = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (req.url === '/protected') return res.end('<input type="password"><p>sentinelle</p>');
    res.end('<title>Essai</title><p>Bonjour</p><p hidden>secret</p><a href="/suite?code=sentinelle#privé">Suite</a><a href="file:///C:/test">local</a><input value="privé"><textarea>sentinelle</textarea><span contenteditable>privé</span><p>token=sentinelle</p>');
  });
  site.listen(0, '127.0.0.1');
  await once(site, 'listening');
  t.after(() => site.close());
  const { connect, call, root } = client(t);
  await connect();
  const url = 'http://127.0.0.1:' + site.address().port + '/';
  for (const name of ['browser_navigate', 'browser_read', 'browser_links']) {
    const result = await call(name, name === 'browser_navigate' ? { url: url + '?q=sentinelle' } : {});
    assert.ok(!result.isError, result.content[0].text);
    assert.doesNotMatch(result.content[0].text, /sentinelle|privé/);
    const page = JSON.parse(result.content[0].text);
    assert.equal(page.title, 'Essai');
    if (name === 'browser_links') assert.deepEqual(page.links, [{ text: 'Suite', url: url + 'suite' }]);
    else {
      assert.match(page.text, /Bonjour/);
      assert.doesNotMatch(page.text, /secret|privé/);
    }
  }
  const matches = JSON.parse((await call('browser_find', { query: 'bonJOUR' })).content[0].text).matches;
  assert.equal(matches.length, 1);
  assert.doesNotMatch(matches[0], /sentinelle|privé/);
  assert.ok(!(await call('browser_new_tab', { url: url + 'suite' })).isError);
  assert.equal(JSON.parse((await call('browser_tabs')).content[0].text).length, 2);
  assert.ok(!(await call('browser_close_tab')).isError);
  const tabs = JSON.parse((await call('browser_tabs')).content[0].text);
  assert.ok(tabs.some(t => t.url === url && t.selected));
  assert.ok(!(await call('browser_select', { tab: tabs.find(t => t.selected).tab })).isError);
  const snapshot = JSON.parse((await call('browser_snapshot')).content[0].text);
  assert.deepEqual(snapshot.controls.map(c => c.type), ['a', 'text', 'textarea']);
  const pause = join(root, readdirSync(root).find(f => f.startsWith('pouley-mcp-')), 'mcp-paused');
  writeFileSync(pause, 'pause');
  for (const name of ['browser_read', 'browser_tabs', 'browser_snapshot']) {
    assert.equal((await call(name)).isError, true);
  }
  unlinkSync(pause);
  assert.ok(!(await call('browser_read')).isError);
  assert.ok((await call('browser_navigate', { url: url + '?access_token=sentinelle' })).isError);
  assert.ok((await call('browser_navigate', { url: url + 'protected' })).isError);
  for (const name of ['browser_read', 'browser_links', 'browser_snapshot']) {
    assert.equal((await call(name)).isError, true);
  }
  const logs = join(root, 'PouleyPwolu', 'Acces');
  const log = readdirSync(logs).map(f => readFileSync(join(logs, f), 'utf8')).join('');
  assert.doesNotMatch(log, /sentinelle|privé|Bonjour|protected/);
  const records = log.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(records.filter(r => r.result === 'refusé').length, 8);
  assert.equal(records.filter(r => r.result === 'demandé').length, records.length / 2);
  assert.ok(!(await call('browser_close')).isError);
  assert.ok((await call('browser_read')).isError);
});

test('Gecko interactif, confirmation unique et refus', { skip: !process.env.POULEY_MCP }, async t => {
  const site = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<input placeholder="Recherche"><button>Appliquer</button>');
  });
  site.listen(0, '127.0.0.1');
  await once(site, 'listening');
  t.after(() => site.close());
  const { connect, call, root } = client(t, ['--interact']);
  await connect();
  const url = 'http://127.0.0.1:' + site.address().port + '/';
  assert.ok(!(await call('browser_navigate', { url })).isError);
  const profile = join(root, readdirSync(root).find(f => f.startsWith('pouley-mcp-')));
  const controls = async () => JSON.parse((await call('browser_snapshot')).content[0].text).controls;
  // Simule seulement la décision de la personne. Le vrai bandeau est testé dans test-barre.js.
  async function decide(allow) {
    for (let i = 0; i < 80; i++) {
      await delay(50);
      let request;
      try { request = JSON.parse(readFileSync(join(profile, 'mcp-request'), 'utf8')); }
      catch { continue; }
      assert.equal(request.origin + '/', url);
      assert.doesNotMatch(JSON.stringify(request), /sentinelle/);
      writeFileSync(join(profile, 'mcp-decision'), allow ? request.id : 'deny');
      return;
    }
    assert.fail('Demande de confirmation absente');
  }
  const ref = (await controls())[0].ref;
  const [fill] = await Promise.all([call('browser_fill', { ref, text: 'sentinelle' }), decide(true)]);
  assert.ok(!fill.isError);
  assert.ok((await call('browser_fill', { ref, text: 'sentinelle' })).isError);
  const button = (await controls())[1];
  const [click] = await Promise.all([call('browser_click', { ref: button.ref }), decide(false)]);
  assert.ok(click.isError);
  assert.doesNotMatch(JSON.stringify(await call('browser_read')), /sentinelle/);
  assert.ok(!(await call('browser_close')).isError);
});

test('La fiche partagée est séparée par client, révocable et temporaire', async t => {
  const { root, connect, call } = client(t, ['--client', 'codex']);
  await connect();
  const dir = join(root, 'PouleyPwolu', 'Partages');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'projet-codex.json');
  const data = JSON.stringify({ text: 'fiche-exemple', expires: Date.now() + 10000 });
  writeFileSync(join(dir, 'projet-claude.json'), data);
  assert.ok((await call('browser_project')).isError);
  writeFileSync(file, data);
  assert.match((await call('browser_project')).content[0].text, /fiche-exemple/);
  writeFileSync(file, JSON.stringify({ text: 'fiche-exemple', expires: Date.now() - 1 }));
  assert.ok((await call('browser_project')).isError);
  unlinkSync(file);
  assert.ok((await call('browser_project')).isError);
  const logs = join(root, 'PouleyPwolu', 'Acces');
  for (const f of readdirSync(logs)) assert.doesNotMatch(readFileSync(join(logs, f), 'utf8'), /fiche-exemple/);
});
