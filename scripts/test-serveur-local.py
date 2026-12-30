"""Attente d'un serveur local arrêté, dans Gecko, sans interface et avec un profil jetable.

    python -B scripts/test-serveur-local.py [dossier où garder les captures]

Le serveur est arrêté puis relancé par le test : un seul rechargement attendu, jamais pour un
formulaire, et aucune connexion quand l'onglet est masqué.
"""
import json
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prepare import ENGINE, VERSION, WORK

seen = {'GET': 0, 'POST': 0, 'connexions': 0}
state = {'server': None}


class App(BaseHTTPRequestHandler):
    def setup(self):
        seen['connexions'] += 1
        super().setup()

    def answer(self):
        if self.path != '/favicon.ico':
            seen[self.command] += 1
        self.rfile.read(int(self.headers.get('Content-Length') or 0))
        body = b'<title>SERVEUR</title><form method="post" action="/envoi"><input name="a" value="1"></form>'
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Connection', 'close')
        self.end_headers()
        self.wfile.write(body)
    do_GET = do_POST = answer

    def log_message(self, *args):
        pass


class Local(ThreadingHTTPServer):
    allow_reuse_address = True

    def handle_error(self, *args):
        pass


class Refuse(BaseHTTPRequestHandler):
    """Accepte la connexion puis la coupe, comme un relais dont le serveur n'est pas prêt."""
    def handle(self):
        seen['connexions'] += 1
        self.connection.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b'\x01\x00\x00\x00')


def make_control(port):
    class Control(BaseHTTPRequestHandler):
        def do_GET(self):
            command = self.path.strip('/')
            if state['server'] and command in ('stop', 'start', 'coupe'):
                state['server'].shutdown()
                state['server'].server_close()
                state['server'] = None
            if command in ('start', 'coupe'):
                state['server'] = Local(('127.0.0.1', port), App if command == 'start' else Refuse)
                threading.Thread(target=state['server'].serve_forever, args=(0.05,), daemon=True).start()
            body = json.dumps(seen).encode()
            self.send_response(200)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass
    return Control


def swap(path, old, new):
    code = path.read_text(encoding='utf-8')
    if code.count(old) != 1:
        raise RuntimeError(f'{path.name} : repère introuvable')
    path.write_text(code.replace(old, new), encoding='utf-8')


def main():
    with socket.socket() as free:
        free.bind(('127.0.0.1', 0))
        port = free.getsockname()[1]
    control = ThreadingHTTPServer(('127.0.0.1', 0), make_control(port))
    threading.Thread(target=control.serve_forever, daemon=True).start()
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-serveur-', ignore_cleanup_errors=True) as tmp:
        binary = Path(tmp) / 'bin'
        shutil.copytree(src / 'obj-pouleypwolu/dist/bin', binary)
        chrome = binary / 'browser/chrome/browser'
        addon = chrome / 'builtin-addons/pouleypwolu'
        shutil.copytree(ENGINE / 'extension', addon, dirs_exist_ok=True)
        shutil.copyfile(ENGINE / 'chrome/pouleypwolu.css', chrome / 'content/browser/pouleypwolu.css')
        probe = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
        probe = probe.replace('__PORT__', str(port)).replace('__CONTROL__', f'http://127.0.0.1:{control.server_port}/')
        swap(addon / 'experiments/parent.js', '  installCommands(win);', '  installCommands(win);\n' + probe)
        with (addon / 'pages/attente.js').open('a', encoding='utf-8') as file:
            file.write("""
setInterval(() => {
  const go = location.hash.slice(1);
  if (go) { history.replaceState(null, '', location.pathname + location.search); $(go).click(); }
  document.title = JSON.stringify({ error: $('error').textContent, hint: $('hint').textContent, hidden: document.hidden,
    games: $('games').getClientRects().length, back: document.body.classList.contains('back') });
}, 50);
""")
        profile = Path(tmp) / 'profile'
        (profile / 'captures').mkdir(parents=True)
        (profile / 'user.js').write_text('user_pref("devtools.console.stdout.chrome", true);\n', encoding='ascii')
        try:
            result = subprocess.run(
                [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'],
                timeout=90, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        finally:
            control.shutdown()
            if len(sys.argv) > 1:
                shutil.copytree(profile / 'captures', sys.argv[1], dirs_exist_ok=True)
        output = result.stdout.decode('utf-8', errors='replace')
        if result.returncode or 'POULEY_TEST_OK' not in output:
            at = output.find('POULEY_TEST_ERROR')
            raise RuntimeError(output[at if at >= 0 else -2500:][:1500])
        print('Attente du serveur local OK')


if __name__ == '__main__':
    main()
