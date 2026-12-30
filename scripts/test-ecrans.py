"""Mode téléphone et aperçu multi-écrans dans Gecko, sans interface, avec un profil jetable.

    python -B scripts/test-ecrans.py [dossier où garder les captures]

La page de test refuse les cadres (X-Frame-Options, CSP) : elle doit s'afficher quand même,
trois fois, à trois largeurs, avec le défilement lié. Affiche aussi la mémoire utilisée.
"""
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prepare import ENGINE, VERSION, WORK


# Acteur du test : lit et clique dans la barre, l'éditeur et la palette.
ACTOR = '''export class PouleyEcrTestChild extends JSWindowActorChild {
  receiveMessage({ data: { task, sel, value } }) {
    const doc = this.document, win = this.contentWindow;
    if (task === 'info') return { w: win.innerWidth, h: win.innerHeight, y: win.scrollMaxY ? win.scrollY / win.scrollMaxY : 0, cookie: doc.cookie, clicks: doc.body.dataset.n || '' };
    if (task === 'scroll') { win.scrollTo(0, value * win.scrollMaxY); return true; }
    const list = [...doc.querySelectorAll(sel)];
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


PAGE = '''<!doctype html><meta charset="utf-8"><title>PAGE</title><meta name="viewport" content="width=device-width">
<style>body{margin:0;font:18px sans-serif}header{padding:20px;background:#1565d8;color:#fff}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px;padding:16px}
main div{height:260px;background:#ffe100;border-radius:12px;padding:16px}</style>
<header><h1>Une page</h1><button onclick="document.body.dataset.n = 1">Clic</button></header>
<main>''' .replace('\n', '') + ''.join(f'<div>Bloc {i}</div>' for i in range(40)) + '</main>'
PAGE = PAGE.encode()


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        body = PAGE if self.path != '/sans' else PAGE.replace(b'name="viewport"', b'')
        self.send_response(200)
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Content-Security-Policy', "frame-ancestors 'none'")
        self.send_header('Set-Cookie', 'visite=1; SameSite=Strict')
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    servers = [ThreadingHTTPServer(('127.0.0.1', 0), Page) for _ in range(1)]
    for server in servers:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-ecr-', ignore_cleanup_errors=True) as tmp:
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
ACTIONS['test-tel'] = () => commands['tab.phone']();
ACTIONS['test-ecrans'] = () => commands['tab.screens']();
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
            raise RuntimeError(output[max(0, at - 1500) if at >= 0 else -2500:][:3000])
        print('\n'.join(re.findall(r'MEMOIRE [^"\r\n]*', output)))
        print('Aperçu multi-écrans OK')


if __name__ == '__main__':
    main()
