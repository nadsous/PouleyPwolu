"""Banc commun des recettes Gecko : copie du moteur compilé, extension du dépôt, profil jetable.

Une recette donne son nom, sa sonde (scripts/test-<nom>.js) et ses pages locales. La sonde
dispose de `t` (scripts/recette.js) ; `__SITE__` y est remplacé par l'adresse du serveur.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prepare import ENGINE, VERSION, WORK

ICI = Path(__file__).parent

# Exécute le code de la sonde dans une page (ou dans le fond de l'extension).
ACTEUR = '''export class PouleyRecetteChild extends JSWindowActorChild {
  async receiveMessage({ data: { code, args } }) {
    const win = this.contentWindow;
    const box = Cu.Sandbox(win, { sandboxPrototype: win, wantXrays: false, sameZoneAs: win });
    // __root(élément) : son calque, même fermé, comme les bulles de PouleyPwolu.
    Cu.exportFunction((e) => e.openOrClosedShadowRoot, box, { defineAs: '__root' });
    const user = win.windowUtils.setHandlingUserInput(true);
    try { return await Cu.evalInSandbox(`(async () => { const r = await (${code})(...JSON.parse(${JSON.stringify(args)})); return JSON.stringify(r ?? null); })()`, box); }
    catch (e) { return JSON.stringify({ __erreur: String(e && e.message || e) + ' ' + String(e && e.stack || '').split('\\n')[0] }); }
    finally { user.destruct(); }
  }
}
'''


def serveur(routes):
    """routes : chemin → texte HTML, (type, octets) ou fonction(requête) → (code, type, octets)."""
    class Page(BaseHTTPRequestHandler):
        def repondre(self):
            size = int(self.headers.get('Content-Length') or 0)
            self.corps = self.rfile.read(size) if size else b''
            route = routes.get(self.path.split('?')[0])
            code, kind, body = 404, 'text/plain', b''
            if callable(route):
                code, kind, body = route(self)
            elif isinstance(route, tuple):
                code, (kind, body) = 200, route
            elif route is not None:
                code, kind, body = 200, 'text/html; charset=utf-8', route
            body = body.encode('utf-8') if isinstance(body, str) else body
            self.send_response(code)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        do_GET = do_POST = repondre

        def log_message(self, *args):
            pass

    http = ThreadingHTTPServer(('127.0.0.1', 0), Page)
    http.daemon_threads = True
    threading.Thread(target=http.serve_forever, daemon=True).start()
    return http


def lancer(nom, routes=None, prefs=(), ajouts=None, remplace=None, visible=False, apres=None, delai=85):
    """Lance la sonde. `ajouts` : fichier de l'extension → code ajouté ; `remplace` : fichier → {ancien: nouveau}."""
    http = serveur(routes or {})
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix=f'pouley-{nom}-', ignore_cleanup_errors=True) as tmp:
        binary = Path(tmp) / 'bin'
        shutil.copytree(src / 'obj-pouleypwolu/dist/bin', binary)
        chrome = binary / 'browser/chrome/browser'
        addon = chrome / 'builtin-addons/pouleypwolu'
        shutil.copytree(ENGINE / 'extension', addon, dirs_exist_ok=True)
        shutil.copyfile(ENGINE / 'chrome/pouleypwolu.css', chrome / 'content/browser/pouleypwolu.css')
        shutil.copyfile(src / 'testing/mochitest/tests/SimpleTest/EventUtils.js', addon / 'EventUtils.js')
        (addon / 'recette-acteur.sys.mjs').write_text(ACTEUR, encoding='utf-8')
        site = f'http://127.0.0.1:{http.server_port}'
        sonde = ((ICI / 'recette.js').read_text(encoding='utf-8')
                 .replace('/* SONDE */', (ICI / f'test-{nom}.js').read_text(encoding='utf-8'))
                 .replace('__SITE__', site))
        parent = addon / 'experiments/parent.js'
        code = parent.read_text(encoding='utf-8')
        marker = '  installCommands(win);'
        if code.count(marker) != 1:
            raise RuntimeError('parent.js : repère introuvable')
        code = code.replace(marker, marker + '\n' + sonde)
        parent.write_text(code, encoding='utf-8')
        for file, changes in (remplace or {}).items():
            code = (addon / file).read_text(encoding='utf-8')
            for old, new in changes.items():
                if old not in code:
                    raise RuntimeError(f'{file} : texte à remplacer introuvable : {old}')
                code = code.replace(old, new.replace('__SITE__', site))
            (addon / file).write_text(code, encoding='utf-8')
        # Le fond de l'extension montre ses modules à la sonde.
        ajouts = {'background.js': "\nimport * as Coeur from './core/main.js';\nglobalThis.T = Coeur;\n", **(ajouts or {})}
        for file, more in ajouts.items():
            with (addon / file).open('a', encoding='utf-8') as f:
                f.write(more.replace('__SITE__', site))
        profile = Path(tmp) / 'profile'
        (profile / 'captures').mkdir(parents=True)
        (profile / 'user.js').write_text(
            'user_pref("devtools.console.stdout.chrome", true);\n' + ''.join(f'user_pref({p});\n' for p in prefs), encoding='ascii')
        command = [binary / 'pouleypwolu.exe', *([] if visible else ['-headless']), '-no-remote', '-profile', profile, 'about:blank']
        env = {**os.environ, 'MOZ_DISABLE_AUTO_SAFE_MODE': '1'}
        try:
            result = subprocess.run(command, timeout=delai, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)
            output = result.stdout.decode('utf-8', errors='replace')
        except subprocess.TimeoutExpired as e:
            output = (e.stdout or b'').decode('utf-8', errors='replace') + '\nPOULEY_TEST_ERROR délai dépassé'
        finally:
            http.shutdown()
            if len(sys.argv) > 1:
                shutil.copytree(profile / 'captures', sys.argv[1], dirs_exist_ok=True)
                (Path(sys.argv[1]) / 'console.txt').write_text(output, encoding='utf-8')
        for line in output.splitlines():
            if 'POULEY_NOTE' in line:
                print(line[line.index('POULEY_NOTE') + 12:].strip().strip('"'))
        if 'POULEY_TEST_OK' not in output:
            at = output.find('POULEY_TEST_ERROR')
            raise RuntimeError(output[at if at >= 0 else -2500:][:1800])
        if apres:
            apres(profile, output)
    print(f'{nom} OK')
