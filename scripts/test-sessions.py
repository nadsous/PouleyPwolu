"""Sessions séparées dans Gecko, sans interface, avec un profil jetable.

    python -B scripts/test-sessions.py [dossier où garder les captures]

Un serveur donne un cookie par connexion : deux sessions, deux cookies. Le second lancement
du même profil vérifie le redémarrage et le nettoyage des onglets éphémères.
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
ACTOR = '''export class PouleySesTestChild extends JSWindowActorChild {
  receiveMessage({ data: { task, sel, value } }) {
    const doc = this.document, win = this.contentWindow;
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


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        user = self.path.partition('?u=')[2] or (self.headers.get('Cookie') or 'user=personne').partition('user=')[2]
        body = f'<!doctype html><meta charset="utf-8"><title>PAGE</title><h1 id="out">{user}</h1><a id="lien" target="_blank" href="/lien">Lien</a>'.encode()
        self.send_response(200)
        self.send_header('Cache-Control', 'no-store')
        if '?u=' in self.path:
            self.send_header('Set-Cookie', f'user={user}; Max-Age=86400; Path=/')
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
    with tempfile.TemporaryDirectory(prefix='pouley-ses-', ignore_cleanup_errors=True) as tmp:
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
ACTIONS['test-sessions'] = () => commands['session.manage']();
ACTIONS['test-ephemere'] = () => commands['tab.new']({ ephemeral: true });
ACTIONS['test-menu'] = () => commands['tab.menu'](store.state.poulaillers[0].activeTab);
ACTIONS['test-rouvrir'] = () => commands['tab.reopen']();
ACTIONS['test-editeur'] = () => commands['ui.page']({ name: 'editor', arg: store.state.activePoulailler });
''')
        profile = Path(tmp) / 'profile'
        (profile / 'captures').mkdir(parents=True)
        (profile / 'user.js').write_text('user_pref("devtools.console.stdout.chrome", true);\n', encoding='ascii')
        try:
            output = ''
            for turn in range(2):  # même profil : le second lancement est un redémarrage
                result = subprocess.run(
                    [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, *([] if turn else ['about:blank'])],
                    timeout=60, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
                output = result.stdout.decode('utf-8', errors='replace')
                if result.returncode or 'POULEY_TEST_OK' not in output:
                    break
        finally:
            for server in servers:
                server.shutdown()
            if len(sys.argv) > 1:
                shutil.copytree(profile / 'captures', sys.argv[1], dirs_exist_ok=True)
        if result.returncode or 'POULEY_TEST_OK' not in output:
            at = output.find('POULEY_TEST_ERROR')
            raise RuntimeError(output[at if at >= 0 else -2500:][:1500])
        print('Sessions OK')


if __name__ == '__main__':
    main()
