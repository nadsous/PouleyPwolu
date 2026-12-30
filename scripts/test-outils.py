"""Boîte à outils dans Gecko (palette et nouvel onglet), sans interface, avec un profil jetable.

    python -B scripts/test-outils.py [dossier où garder les captures]

Vérifie l'affichage, la copie, et qu'aucune requête ne contient ce qui a été tapé.
"""
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prepare import ENGINE, VERSION, WORK


# Acteur du test : lit les lignes affichées et tape dans le champ de la palette ou de l'onglet.
ACTOR = '''export class PouleyToolsTestChild extends JSWindowActorChild {
  receiveMessage({ data: { task, arg } }) {
    const doc = this.document, win = this.contentWindow;
    const input = doc.querySelector('.palette-input input, #q');
    if (task === 'state') return { ready: !!input, rows: [...doc.querySelectorAll('.pl-tool, #tool:not([hidden]) button')].map((e) => e.textContent) };
    const user = win.windowUtils.setHandlingUserInput(true);
    try {
      input.focus();
      if (task === 'type') { input.value = arg; input.dispatchEvent(new win.Event('input', { bubbles: true })); }
      if (task === 'enter') {
        const go = input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...arg }));
        if (go && input.form) input.form.requestSubmit();
      }
    } finally { user.destruct(); }
    return true;
  }
}
'''


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        body = '<!doctype html><meta charset="utf-8"><title>PAGE</title><h1>Une page</h1>'.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    server = ThreadingHTTPServer(('127.0.0.1', 0), Page)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-outils-', ignore_cleanup_errors=True) as tmp:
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
        probe = probe.replace('__SITE__', f'http://127.0.0.1:{server.server_port}/')
        parent.write_text(code.replace('  installCommands(win);', '  installCommands(win);\n' + probe), encoding='utf-8')
        (addon / 'test-acteur.sys.mjs').write_text(ACTOR, encoding='utf-8')
        profile = Path(tmp) / 'profile'
        (profile / 'captures').mkdir(parents=True)
        (profile / 'user.js').write_text('user_pref("devtools.console.stdout.chrome", true);\n', encoding='ascii')
        try:
            result = subprocess.run(
                [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'],
                timeout=80, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        finally:
            server.shutdown()
            if len(sys.argv) > 1:
                shutil.copytree(profile / 'captures', sys.argv[1], dirs_exist_ok=True)
        output = result.stdout.decode('utf-8', errors='replace')
        if result.returncode or 'POULEY_TEST_OK' not in output:
            at = output.find('POULEY_TEST_ERROR')
            raise RuntimeError(output[at if at >= 0 else -2500:][:1500])
        print('Boîte à outils OK')


if __name__ == '__main__':
    main()
