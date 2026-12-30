"""Outils développeurs dans Gecko, sans interface, avec deux serveurs locaux et un profil jetable.

    python -B scripts/test-dev.py

Vérifie que « Vider le cache » et « Effacer les données du site » ne touchent que le site visé,
que l'annulation et l'échec n'annoncent rien d'effacé, et que les outils s'ouvrent vraiment.
"""
import shutil
import subprocess
import tempfile
import threading
import time
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prepare import ENGINE, VERSION, WORK

# « /?semer » remplit tous les stockages ; chaque page écrit ensuite dans son titre ce qui reste.
PAGE = """<!doctype html><meta charset="utf-8"><script src="/compteur.js"></script><script>
(async () => {
  const open = name => new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result.close()); r.onerror = no; });
  if (location.search === '?semer') {
    document.cookie = 'hote=1; max-age=9999';
    const parent = location.hostname.split('.').slice(1).join('.');
    if (parent.includes('.')) document.cookie = 'parent=1; max-age=9999; domain=' + parent;
    localStorage.setItem('ls', '1');
    sessionStorage.setItem('ss', '1');
    await open('base');
    await (await caches.open('cache')).put('/x', new Response('x'));
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    document.title = 'SEME';
    return;
  }
  const left = document.cookie.split('; ').filter(Boolean).map(c => c.split('=')[0]).sort();
  if (localStorage.length) left.push('ls');
  if (sessionStorage.length) left.push('ss');
  if ((await indexedDB.databases()).length) left.push('idb');
  if ((await caches.keys()).length) left.push('cache');
  if ((await navigator.serviceWorker.getRegistrations()).length) left.push('sw');
  document.title = JSON.stringify({ host: location.host, search: location.search, left: left.join(' '), hits });
})().catch(e => { document.title = 'ERREUR ' + e; });
</script>"""


class Site(BaseHTTPRequestHandler):
    hits = Counter()

    def do_GET(self):
        path = self.path.split('?')[0]
        kind, cache = 'text/javascript', 'no-store'
        if path == '/compteur.js':
            host = self.headers['Host']
            Site.hits[host] += 1
            body, cache = f'var hits = {Site.hits[host]};', 'max-age=3600'
        elif path == '/sw.js':
            body = 'addEventListener("install", () => skipWaiting());'
        else:
            body, kind = PAGE, 'text/html; charset=utf-8'
        data = body.encode()
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Cache-Control', cache)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


def append(path, code):
    with path.open('a', encoding='utf-8') as file:
        file.write(code)


def main():
    servers = [ThreadingHTTPServer(('127.0.0.1', 0), Site) for _ in range(2)]
    for server in servers:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-dev-', ignore_cleanup_errors=True) as tmp:
        binary = Path(tmp) / 'bin'
        shutil.copytree(src / 'obj-pouleypwolu/dist/bin', binary)
        chrome = binary / 'browser/chrome/browser'
        addon = chrome / 'builtin-addons/pouleypwolu'
        shutil.copytree(ENGINE / 'extension', addon, dirs_exist_ok=True)
        shutil.copyfile(ENGINE / 'chrome/pouleypwolu.css', chrome / 'content/browser/pouleypwolu.css')
        probe = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
        for name, server in zip(('PORT_A', 'PORT_B'), servers):
            probe = probe.replace(name, str(server.server_port))
        parent = addon / 'experiments/parent.js'
        code = parent.read_text(encoding='utf-8')
        marker = '  installCommands(win);'
        if code.count(marker) != 1:
            raise RuntimeError('Point d’insertion de la sonde introuvable')
        parent.write_text(code.replace(marker, marker + '\n' + probe), encoding='utf-8')
        append(addon / 'core/shortcuts.js', """
for (const name of ['dev.hardReload', 'dev.clearSite', 'tab.devtools', 'data.clearAll']) ACTIONS['test-' + name] = () => commands[name]();
ACTIONS['test-settings'] = () => commands['ui.page']({ name: 'settings', arg: 'dev' });
""")
        # Barre : les annonces dans le titre. Réglages et palette : un vrai clic, une fois.
        append(addon / 'sidebar/app.js', """
{
  const q = new URLSearchParams(location.search);
  const once = (selector, text) => {
    const t = setInterval(() => {
      const el = [...document.querySelectorAll(selector)].find(e => e.textContent.includes(text));
      if (el) { clearInterval(t); el.click(); }
    }, 100);
  };
  if (q.get('page') === 'settings') once('button.danger', 'Effacer les données du site');
  else if (q.get('panel') === 'palette') {
    const t = setInterval(() => {
      const input = document.querySelector('.palette-input input');
      if (!input) return;
      clearInterval(t);
      input.value = 'effacer les données du site';
      input.dispatchEvent(new Event('input'));
      once('.pl-item', 'Effacer les données du site');
    }, 100);
  } else if (!q.get('page') && !q.get('panel')) setInterval(() => {
    document.title = 'T:' + [...document.querySelectorAll('.toast')].map(e => e.textContent).join('|');
  }, 60);
}
""")
        profile = Path(tmp) / 'profile'
        profile.mkdir()
        (profile / 'user.js').write_text('user_pref("devtools.console.stdout.chrome", true);\n', encoding='ascii')
        try:
            started = time.monotonic()
            result = subprocess.run(
                [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'],
                timeout=120, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        finally:
            for server in servers:
                server.shutdown()
        print(f'Navigateur : {time.monotonic() - started:.0f} s')
        output = result.stdout.decode('utf-8', errors='replace')
        for line in output.splitlines():
            if 'POULEY_DEV' in line:
                print(line.strip())
        if result.returncode or 'POULEY_TEST_OK' not in output:
            at = output.find('POULEY_TEST_ERROR')
            raise RuntimeError(output[:1500] + '\n…\n' + output[at if at >= 0 else -2500:][:2500])
        print('Outils développeurs OK')


if __name__ == '__main__':
    main()
