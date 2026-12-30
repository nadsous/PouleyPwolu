"""Lecteur de documents dans Gecko, sans interface, avec un profil jetable.

    python -B scripts/test-lecteur.py [dossier où garder les captures]
"""
import base64
import json
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prepare import ENGINE, VERSION, WORK

FIXTURES = Path(__file__).parent / 'fixtures/lecteur'


# Acteur du test : lit la page, y choisit un fichier et clique.
ACTOR = '''export class PouleyLecteurTestChild extends JSWindowActorChild {
  receiveMessage({ data: { task, sel, value } }) {
    const doc = this.document, win = this.contentWindow;
    const list = [...doc.querySelectorAll(sel)];
    if (task === 'text') return list.filter((e) => e.getClientRects().length).map((e) => String(typeof e.value === 'string' && e.value || e.textContent).trim());
    if (task === 'style') return win.getComputedStyle(list[0])[value];
    if (task === 'pixels') {
      const copy = doc.createElement('canvas'); copy.width = 420; copy.height = 595;
      const pen = copy.getContext('2d'); pen.drawImage(list[0], 0, 0, 420, 595);
      return value.map(([x, y]) => [...pen.getImageData(x, y, 1, 1).data].slice(0, 3).join());
    }
    if (task === 'focus') return doc.activeElement?.id;
    if (task === 'file') {
      const bytes = Uint8Array.from(win.atob(value.data), (c) => c.charCodeAt(0));
      const file = new win.File([bytes], value.name);
      const input = doc.getElementById('file');
      input.mozSetFileArray([file]);
      input.dispatchEvent(new win.Event('change'));
      return true;
    }
    if (task === 'key') return !win.dispatchEvent(new win.KeyboardEvent('keydown', { key: value, ctrlKey: true, cancelable: true }));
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


TYPES = {'.pdf': 'application/pdf', '.docx': 'application/octet-stream', '.csv': 'text/csv'}


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        name = self.path.split('?')[0].strip('/')
        body, kind = b'<!doctype html><title>PAGE</title>', 'text/html'
        # Le document privé n'est donné qu'avec le cookie posé par la page d'accueil.
        if name.startswith('prive/') and 'cle=1' not in (self.headers.get('Cookie') or ''):
            name = 'refus'
        file = FIXTURES / name.split('/')[-1]
        if file.suffix in TYPES and file.is_file():
            body, kind = file.read_bytes(), TYPES[file.suffix]
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        if name == 'refus' or not name:
            self.send_header('Set-Cookie', 'cle=1; SameSite=Strict; Path=/')
        if name.startswith('joint/'):
            self.send_header('Content-Disposition', 'attachment; filename="piece jointe.pdf"')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    server = ThreadingHTTPServer(('127.0.0.1', 0), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-lecteur-', ignore_cleanup_errors=True) as tmp:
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
        probe = probe.replace('__SITE__', f'http://127.0.0.1:{server.server_port}')
        probe = probe.replace('__FILES__', json.dumps({f.name: base64.b64encode(f.read_bytes()).decode() for f in FIXTURES.glob('*.*') if f.suffix != '.py'}))
        parent.write_text(code.replace('  installCommands(win);', '  installCommands(win);\n' + probe), encoding='utf-8')
        (addon / 'test-acteur.sys.mjs').write_text(ACTOR, encoding='utf-8')
        with (addon / 'core/shortcuts.js').open('a', encoding='utf-8') as file:
            file.write('''
ACTIONS['test-lecteur'] = () => commands['lecteur.openFile']();
ACTIONS['test-telecharger'] = () => commands['settings.set']({ openDocuments: false });
ACTIONS['test-telechargements'] = () => openTab({ url: 'pouley://telechargements' });
ACTIONS['test-clair'] = () => commands['settings.set']({ theme: 'light' });
''')
        profile = Path(tmp) / 'profile'
        (profile / 'captures').mkdir(parents=True)
        (profile / 'user.js').write_text('user_pref("devtools.console.stdout.chrome", true);\n'
                                           # Ctrl+S télécharge pour de vrai : jamais dans le dossier de l'utilisateur.
                                           'user_pref("browser.download.folderList", 2);\n'
                                           f'user_pref("browser.download.dir", {json.dumps(str(profile / "recus"))});\n'
                                           'user_pref("browser.download.useDownloadDir", true);\nuser_pref("browser.download.always_ask_before_handling_new_types", false);\n'
                                           'user_pref("pdfjs.disabled", false);\n', encoding='ascii')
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
            raise RuntimeError(output[at if at >= 0 else -2500:][:600])
        print('Lecteur OK')


if __name__ == '__main__':
    main()
