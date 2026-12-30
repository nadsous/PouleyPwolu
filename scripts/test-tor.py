"""Fenêtre Tor dans Gecko, sans interface ni réseau, avec un faux tor.exe et des profils jetables.

    python -B scripts/test-tor.py [dossier où garder les captures]

Deux PouleyPwolu ouvrent Tor en même temps pendant qu'un autre programme occupe le port 9155.
Vérifie aussi l'échec expliqué, le nouvel essai, l'annulation, et qu'après un plantage de Tor
rien ne part en direct.
"""
import json
import msvcrt
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def fake_tor(args):
    """Mêmes lignes de journal que tor.exe 0.4.9 ; répond lui-même aux pages demandées."""
    options = dict(zip(args[::2], args[1::2]))
    say = lambda level, text: print(f'Dec 30 00:00:00.000 [{level}] {text}', flush=True)
    data = Path(options['--DataDirectory'])
    mode_file = data.parent / 'mode'
    mode = mode_file.read_text() if mode_file.exists() else 'ok'
    lock = open(data / 'lock', 'a+')
    try:
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        mode = 'locked'
    if mode == 'locked':
        say('warn', 'It looks like another Tor process is running with the same data directory.  Waiting 5 seconds to see if it goes away.')
        say('err', "No, it's still there.  Exiting.")
        say('err', 'Reading config failed--see warnings above.')
        sys.exit(1)
    host, port = options['--SocksPort'].split(':')
    server = socket.socket()
    try:
        server.bind((host, 0 if port == 'auto' else int(port)))
    except OSError:
        say('warn', f'Could not bind to {host}:{port}: Address already in use [WSAEADDRINUSE ]. Is Tor already running?')
        say('err', 'Reading config failed--see warnings above.')
        sys.exit(1)
    server.listen(50)
    say('notice', f'Socks listener listening on port {server.getsockname()[1]}.')
    say('notice', 'Bootstrapped 10% (conn_done): Connected to a relay')
    if mode == 'hang':
        time.sleep(60)
    say('notice', 'Bootstrapped 100% (done): Done')

    def serve(conn):
        with conn:
            conn.recv(262)
            conn.sendall(b'\x05\x00')
            conn.recv(262)
            conn.sendall(b'\x05\x00\x00\x01\x00\x00\x00\x00\x00\x00')
            conn.recv(65536)
            body = b'<title>PAR TOR</title>'
            conn.sendall(b'HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\nContent-Length: %d\r\n\r\n' % len(body) + body)
    while True:
        threading.Thread(target=serve, args=(server.accept()[0],), daemon=True).start()


if len(sys.argv) > 1 and sys.argv[1] == '--faux-tor':
    fake_tor(sys.argv[2:])

from prepare import ENGINE, VERSION, WORK  # noqa: E402

direct = []


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        direct.append(self.path)
        body = b'<title>EN DIRECT</title>'
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def swap(path, old, new):
    code = path.read_text(encoding='utf-8')
    if code.count(old) != 1:
        raise RuntimeError(f'{path.name} : repère introuvable')
    path.write_text(code.replace(old, new), encoding='utf-8')


def decoy(hits):
    """Un autre programme sur 9155 (ou celui qui l'occupe déjà) : il ne doit rien recevoir."""
    server = socket.socket()
    try:
        server.bind(('127.0.0.1', 9155))
    except OSError:
        return None
    server.listen(5)

    def loop():
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            hits.append(1)
            conn.close()
    threading.Thread(target=loop, daemon=True).start()
    return server


def main():
    site = ThreadingHTTPServer(('127.0.0.1', 0), Site)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    stolen = []
    other = decoy(stolen)
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-tor-', ignore_cleanup_errors=True) as tmp:
        tmp = Path(tmp)
        binary = tmp / 'bin'
        shutil.copytree(src / 'obj-pouleypwolu/dist/bin', binary)
        chrome = binary / 'browser/chrome/browser'
        addon = chrome / 'builtin-addons/pouleypwolu'
        shutil.copytree(ENGINE / 'extension', addon, dirs_exist_ok=True)
        shutil.copyfile(ENGINE / 'chrome/pouleypwolu.css', chrome / 'content/browser/pouleypwolu.css')
        shutil.copyfile(src / 'testing/mochitest/tests/SimpleTest/EventUtils.js', addon / 'EventUtils.js')
        parent = addon / 'experiments/parent.js'
        probe = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
        probe = probe.replace('__SITE__', f':{site.server_port}/')
        swap(parent, '  installCommands(win);', '  installCommands(win);\n' + probe)
        # Dans la copie seulement : faux Tor, et surtout pas le vrai dossier Tor de la machine.
        old = tmp / 'local/PouleyPwolu/Tor'
        old.mkdir(parents=True)
        (old / 'state').write_text('ancien')
        (old / 'lock').write_text('')
        swap(parent, 'PathUtils.join(Services.dirsvc.get("LocalAppData", Ci.nsIFile).path, "PouleyPwolu", "Tor")', json.dumps(str(old)))
        swap(parent, 'const exe = torExe();', f'const exe = {json.dumps(sys.executable)};')
        swap(parent, '        "--SocksPort",', f'        "-B", {json.dumps(str(Path(__file__).resolve()))}, "--faux-tor", "--SocksPort",')
        with (addon / 'pages/tor.js').open('a', encoding='utf-8') as file:
            file.write("\nsetInterval(() => { document.title = JSON.stringify({ status: $('status').textContent,"
                       " go: $('go').textContent, focus: document.activeElement?.id,"
                       " failed: $('progress').classList.contains('failed') }); }, 60);\n")
        runs = []
        for name, peer in (('a', 'b'), ('b', 'a')):
            profile = tmp / name
            (profile / 'captures').mkdir(parents=True)
            (profile / 'peer').write_text(str(tmp / peer / 'pret'))
            # Noms de test renvoyés vers le site local : une fuite serait vue par ce site.
            (profile / 'user.js').write_text(
                'user_pref("devtools.console.stdout.chrome", true);\n'
                'user_pref("network.dns.localDomains", "site.test,exception.test");\n'
                'user_pref("network.proxy.no_proxies_on", "exception.test");\n'
                'user_pref("dom.security.https_first", false);\n'
                'user_pref("dom.security.https_first_pbm", false);\n', encoding='ascii')
            log = (tmp / f'{name}.log').open('wb')
            runs.append((name, profile, log, subprocess.Popen(
                [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'],
                stdout=log, stderr=subprocess.STDOUT)))
        failed = []
        for name, profile, log, proc in runs:
            try:
                proc.wait(90)
            except subprocess.TimeoutExpired:
                proc.kill()
                failed.append(f'{name} : délai dépassé')
            log.close()
            output = (tmp / f'{name}.log').read_text(encoding='utf-8', errors='replace')
            if 'POULEY_TEST_OK' not in output:
                at = output.find('POULEY_TEST_ERROR')
                failed.append(f'{name} : ' + output[at if at >= 0 else -2500:][:1500])
        if len(sys.argv) > 1:
            shutil.copytree(tmp / 'a/captures', sys.argv[1], dirs_exist_ok=True)
        if failed:
            raise RuntimeError('\n'.join(failed))
        kept = [name for name, profile, *_ in runs if (profile / 'tor/state').exists()]
        if len(kept) != 1 or old.exists():
            raise RuntimeError(f'Ancien dossier Tor mal repris : {kept}, encore là : {old.exists()}')
    site.shutdown()
    if other:
        other.close()
    if stolen:
        raise RuntimeError(f'{len(stolen)} connexion(s) envoyée(s) au programme du port 9155')
    if any('secret' in path for path in direct):
        raise RuntimeError(f'Pages Tor parties en direct : {direct}')
    if not any('normal' in path for path in direct):
        raise RuntimeError('La fenêtre normale devait charger la page en direct')
    print('Fenêtre Tor OK')


if __name__ == '__main__':
    main()
