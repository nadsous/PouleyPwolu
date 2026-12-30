"""Règles réseau dans Gecko, sans interface, avec un profil jetable.

    python -B scripts/test-regles.py [dossier où garder les captures]

Un serveur joue le site, l'autre l'API : redirection, en-tête, blocage, aucun effet depuis un
autre site, puis « Tout couper » sans toucher au bouclier.
"""
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prepare import ENGINE, VERSION, WORK


# Acteur du test : lit et clique dans la barre, l'éditeur et la palette.
ACTOR = '''export class PouleyRegTestChild extends JSWindowActorChild {
  receiveMessage({ data: { task, sel, value } }) {
    const doc = this.document, win = this.contentWindow;
    const list = [...doc.querySelectorAll(sel)];
    if (task === 'text') return list.filter((e) => e.getClientRects().length).map((e) => String(typeof e.value === 'string' && e.value || e.textContent).trim());
    const user = win.windowUtils.setHandlingUserInput(true);
    try {
      const e = value && task === 'click' ? list.find((x) => x.textContent.trim() === value) : list.at(-1);
      if (task === 'click') e.click();
      if (task === 'type') { e.focus(); e.value = value; e.dispatchEvent(new win.Event('input', { bubbles: true })); e.dispatchEvent(new win.Event('change', { bubbles: true })); }
      return !!e;
    } finally { user.destruct(); }
  }
}
'''


PORTS = []
# Sans règle, api.example n'existe pas : « échec ».
PAGE = '''<!doctype html><meta charset="utf-8"><title>PAGE</title><h1>Boutique</h1><p id="out"></p>
<script src="API/pay.js"></script><script>
fetch('https://api.example/v2/liste?n=1').then((r) => r.text(), () => 'échec').then((t) => {
  document.getElementById('out').textContent = ['DEBUG', t, window.pay ? 'paiement' : 'sans paiement'].join(' | ');
});</script>'''


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        debug = self.headers.get('X-Debug', '-')
        kind = 'text/html; charset=utf-8'
        if self.path.startswith('/pay.js'):
            body, kind = b'window.pay = true', 'text/javascript'
        elif self.path.startswith('/api/'):
            body, kind = f'{self.path} {debug}'.encode(), 'text/plain'
        else:
            body = PAGE.replace('DEBUG', debug).replace('API', f'http://127.0.0.1:{PORTS[1]}').encode()
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    servers = [ThreadingHTTPServer(('127.0.0.1', 0), Page) for _ in range(2)]
    PORTS.extend(server.server_port for server in servers)
    for server in servers:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-reg-', ignore_cleanup_errors=True) as tmp:
        binary = Path(tmp) / 'bin'
        shutil.copytree(src / 'obj-pouleypwolu/dist/bin', binary)
        chrome = binary / 'browser/chrome/browser'
        addon = chrome / 'builtin-addons/pouleypwolu'
        shutil.copytree(ENGINE / 'extension', addon, dirs_exist_ok=True)
        shutil.copyfile(ENGINE / 'chrome/pouleypwolu.css', chrome / 'content/browser/pouleypwolu.css')
        shutil.copyfile(src / 'testing/mochitest/tests/SimpleTest/EventUtils.js', addon / 'EventUtils.js')
        parent = addon / 'experiments/parent.js'
        code = parent.read_text(encoding='utf-8')
        if code.count('  installCommands(win);') != 1:
            raise RuntimeError('parent.js : repère introuvable')
        probe = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
        for name, server in zip(('__SITE__', '__API__'), servers):
            probe = probe.replace(name, f'http://{"localhost" if name == "__SITE__" else "127.0.0.1"}:{server.server_port}').replace(name[:-2] + 'PORT__', str(server.server_port))
        parent.write_text(code.replace('  installCommands(win);', '  installCommands(win);\n' + probe), encoding='utf-8')
        (addon / 'test-acteur.sys.mjs').write_text(ACTOR, encoding='utf-8')
        with (addon / 'core/shortcuts.js').open('a', encoding='utf-8') as file:
            file.write('''
ACTIONS['test-regles'] = () => commands['rules.open']();
''')
        profile = Path(tmp) / 'profile'
        (profile / 'captures').mkdir(parents=True)
        (profile / 'user.js').write_text('user_pref("devtools.console.stdout.chrome", true);\n', encoding='ascii')
        try:
            result = subprocess.run(
                [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'],
                timeout=80, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        finally:
            for server in servers:
                server.shutdown()
            if len(sys.argv) > 1:
                shutil.copytree(profile / 'captures', sys.argv[1], dirs_exist_ok=True)
        output = result.stdout.decode('utf-8', errors='replace')
        if result.returncode or 'POULEY_TEST_OK' not in output:
            at = output.find('POULEY_TEST_ERROR')
            raise RuntimeError(output[at if at >= 0 else -2500:][:1500])
        print('Règles réseau OK')


if __name__ == '__main__':
    main()
