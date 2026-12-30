"""Rapport de bug dans Gecko, sans interface, avec un profil jetable.

    python -B scripts/test-rapport.py [dossier où garder les captures]

Une page locale lève une erreur et appelle une adresse en 500, avec de faux secrets : le
rapport doit contenir l'erreur et la requête, jamais les secrets.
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
ACTOR = '''export class PouleyBugTestChild extends JSWindowActorChild {
  receiveMessage({ data: { task, sel, value } }) {
    const doc = this.document, win = this.contentWindow;
    const root = sel.startsWith('^') ? doc.getElementById('pouley-rapport')?.openOrClosedShadowRoot : doc;
    const list = root ? [...root.querySelectorAll(sel.replace('^', ''))] : [];
    if (task === 'style') return list.length ? win.getComputedStyle(list[0]).backgroundColor : '';
    if (task === 'text') return list.filter((e) => e.getClientRects().length).map((e) => (e.value || e.textContent).trim());
    const user = win.windowUtils.setHandlingUserInput(true);
    try {
      const e = value && task === 'click' ? list.find((x) => x.textContent.trim() === value) : list.at(-1);
      if (task === 'click') e.click();
      if (task === 'type') { e.focus(); e.value = value; e.dispatchEvent(new win.Event('input', { bubbles: true })); }
      return !!e;
    } finally { user.destruct(); }
  }
}
'''


PAGE = '''<!doctype html><meta charset="utf-8"><title>PAGE</title><h1>Panier</h1>
<input value="sentinelle"><button id="payer">Payer</button>
<script nonce="a">throw new Error('Erreur au chargement');</script>
<script nonce="a">document.getElementById('payer').onclick = () => {
  fetch('/api/payer?carte=sentinelle', { method: 'POST', body: 'sentinelle', headers: { Authorization: 'Bearer sentinelle' } });
  throw new Error('Paiement refusé, token=sentinelle');
};</script>'''.encode()


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        body = PAGE if self.path.startswith('/panier') else b'{"secret":"sentinelle"}'
        self.send_response(200 if self.path.startswith('/panier') else 500)
        self.send_header('Set-Cookie', 'session=sentinelle')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'nonce-a'; style-src 'self'")
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        self.rfile.read(int(self.headers.get('Content-Length', 0)))
        self.do_GET()

    def log_message(self, *args):
        pass


def main():
    servers = [ThreadingHTTPServer(('127.0.0.1', 0), Page) for _ in range(1)]
    for server in servers:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-bug-', ignore_cleanup_errors=True) as tmp:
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
        for name, server in zip(('__LOCAL__',), servers):
            probe = probe.replace(name, f'http://127.0.0.1:{server.server_port}')
        parent.write_text(code.replace('  installCommands(win);', '  installCommands(win);\n' + probe), encoding='utf-8')
        (addon / 'test-acteur.sys.mjs').write_text(ACTOR, encoding='utf-8')
        with (addon / 'core/shortcuts.js').open('a', encoding='utf-8') as file:
            file.write('''
ACTIONS['test-bug'] = () => commands['bug.toggle']();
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
        print('Rapport de bug OK')


if __name__ == '__main__':
    main()
