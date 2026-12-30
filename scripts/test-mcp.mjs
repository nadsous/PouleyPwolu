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

const DEV_TOOLS = ['browser_console', 'browser_network', 'browser_screenshot', 'browser_viewport'];

test('--dev ajoute ses outils et refuse autre chose qu’une origine', async t => {
  const { connect, rpc, call } = client(t, ['--dev', 'http://localhost:3000', '--dev', 'https://preprod.example/']);
  await connect();
  const names = (await rpc('tools/list')).result.tools.map(t => t.name);
  for (const name of DEV_TOOLS) assert.ok(names.includes(name), name);
  for (const args of [{ width: 390 }, { width: '390', height: 844 }, { width: 10, height: 844 }, { width: 390.5, height: 844 }, { width: 99999, height: 844 }])
    assert.ok((await call('browser_viewport', args)).isError);
  assert.ok((await call('browser_console')).isError);
  for (const bad of ['localhost:3000', 'file:///C:/', 'http://a:b@localhost', 'http://localhost/page', 'http://localhost/?x=1']) {
    const child = spawn(process.execPath, [join(import.meta.dirname, '../engine/pouleypwolu-mcp.mjs'), '--dev', bad, '--config'], { stdio: 'ignore' });
    assert.notEqual((await once(child, 'exit'))[0], 0, bad);
  }
});

test('Gecko, console, réseau, captures et taille sur le seul site autorisé', { skip: !process.env.POULEY_MCP }, async t => {
  const SECRET = 'sentinelle';
  const listen = async handler => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.closeAllConnections(); server.close(); });
    return 'http://127.0.0.1:' + server.address().port;
  };
  const html = (res, body) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end('<!doctype html><title>Page</title>' + body); };
  const other = await listen((req, res) => {
    res.setHeader('access-control-allow-origin', '*');
    if (req.url.startsWith('/api')) return res.end('ok');
    html(res, `<p>Autre site</p><script>console.error("erreur-autre-site ${SECRET}"); fetch("/prive-${SECRET}")</script>`);
  });
  const site = await listen((req, res) => {
    if (req.url === '/part') { res.writeHead(302, { location: other + '/' }); return res.end(); }
    if (req.url.startsWith('/panne')) { res.statusCode = 500; res.setHeader('set-cookie', 'a=' + SECRET); return res.end(SECRET); }
    if (req.url === '/bruit') return html(res, '<script>for (let i = 0; i < 260; i++) console.error("bruit " + i); console.error("x".repeat(20).concat(" ").repeat(500))</script>');
    if (req.url === '/login') return html(res, '<input type="password"><script>console.error("page de connexion")</script>');
    html(res, `<style>body{margin:0;background:#0a0}</style><p>Accueil</p><script>
      console.log("message ordinaire"); console.warn("attention au menu");
      console.error("token=${SECRET}", 'réponse {"password":"${SECRET}"}');
      fetch("/panne?cle=${SECRET}&page=2", { headers: { Authorization: "Bearer ${SECRET}" } }).catch(() => {});
      fetch("${other}/api/${SECRET}?q=${SECRET}");
      setTimeout(() => { menuInconnu.ouvrir(); }, 20);
    </script>`);
  });
  const { connect, call, root } = client(t, ['--dev', site]);
  await connect();
  const read = async name => { const r = await call(name); assert.ok(!r.isError, name + ' ' + r.content[0].text); return JSON.parse(r.content[0].text).entries; };
  const until = async (name, ok) => {
    for (let i = 0; i < 60; i++) { const list = await read(name); if (ok(list)) return list; await delay(50); }
    assert.fail(name + ' : ' + JSON.stringify(await read(name)));
  };
  const refused = async () => { for (const name of DEV_TOOLS) assert.ok((await call(name, name === 'browser_viewport' ? { width: 390, height: 844 } : {})).isError, name); };

  await call('browser_navigate', { url: site + '/' });
  const logs = await until('browser_console', list => list.some(e => /menuInconnu/.test(e.text)));
  assert.deepEqual(logs.map(e => e.level), ['warn', 'error', 'error']);
  assert.match(logs[0].text, /attention au menu/);
  assert.match(logs[2].source, /^\/:\d+$/);
  const requests = await until('browser_network', list => list.some(e => e.status === 500) && list.some(e => e.url === other + '/'));
  assert.ok(requests.some(e => e.method === 'GET' && e.url === site + '/' && e.status === 200 && e.ms >= 0));
  assert.ok(requests.some(e => e.url === site + '/panne?cle=…&page=…'));
  assert.doesNotMatch(JSON.stringify([logs, requests]), new RegExp(SECRET));

  assert.ok(!(await call('browser_viewport', { width: 390, height: 844 })).isError);
  const shot = (await call('browser_screenshot')).content[0];
  assert.equal(shot.mimeType, 'image/jpeg');
  const jpeg = Buffer.from(shot.data, 'base64');
  let at = 2; // taille lue dans l'en-tête JPEG
  while (![0xc0, 0xc2].includes(jpeg[at + 1])) at += 2 + jpeg.readUInt16BE(at + 2);
  const ratio = jpeg.readUInt16BE(at + 7) / 390;
  assert.equal(jpeg.readUInt16BE(at + 5), Math.round(844 * ratio));

  // Page sensible, autre site, puis redirection : refus. Au retour, rien d'ailleurs ne ressort.
  await call('browser_navigate', { url: site + '/login' });
  await refused();
  await call('browser_navigate', { url: other + '/' });
  await refused();
  await call('browser_navigate', { url: site + '/part' });
  await delay(200);
  await refused();
  await call('browser_navigate', { url: site + '/' });
  const after = JSON.stringify([await read('browser_console'), await read('browser_network')]);
  assert.doesNotMatch(after, /erreur-autre-site|prive-|sentinelle/);

  // Rien n'est noté pendant une pause.
  const pause = join(root, readdirSync(root).find(f => f.startsWith('pouley-mcp-')), 'mcp-paused');
  writeFileSync(pause, 'pause');
  await refused();
  unlinkSync(pause);
  assert.ok(!(await call('browser_console')).isError);

  await call('browser_navigate', { url: site + '/bruit' });
  const noise = await until('browser_console', list => list.at(-1).text.startsWith('xxxx'));
  assert.equal(noise.length, 200);
  assert.ok(noise.every(e => e.text.length <= 1000));

  await call('browser_close');
  await call('browser_navigate', { url: site + '/panne' });
  assert.ok(!JSON.stringify(await read('browser_console')).includes('bruit'));
  const dir = join(root, 'PouleyPwolu', 'Acces');
  const journal = readdirSync(dir).map(f => readFileSync(join(dir, f), 'utf8')).join('');
  assert.match(journal, /"browser_screenshot","result":"terminé"/);
  assert.doesNotMatch(journal, /sentinelle|menuInconnu/);
});
