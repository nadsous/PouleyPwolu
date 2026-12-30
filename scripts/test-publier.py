"""Contrôle avant publication (inspecteur) dans Gecko, sans interface, avec un profil jetable.

    python -B scripts/test-publier.py [dossier où garder les captures]

Une page contient une erreur de chaque type, une autre n'en a aucune. Le serveur vérifie que le
test des liens n'envoie ni cookie, ni GET, ni demande aux adresses de déconnexion.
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
ACTOR = '''export class PouleyPubTestChild extends JSWindowActorChild {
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


BAD = """<!doctype html><html><head><meta charset="utf-8"><title>Page fautive</title>
<meta name="robots" content="noindex"><link rel="canonical" href="https://autre.example/"><meta property="og:image" content="/carte.png"></head>
<body style="background:#fff"><h1>Titre</h1><h3>Sauté</h3><img src="/logo.png"><img src="/deco.png" alt="">
<input id="nu"><input placeholder="Ton nom"><button></button><a href="/vide"></a>
<p style="color:#aaa">Texte trop clair</p><div style="background-image:linear-gradient(#000,#333);color:#fff">Sur un dégradé</div>
<div style="position:relative;height:40px"><p style="position:absolute;color:#fff;margin:0">Posé sur une image</p></div>
<a href="http://localhost:3000/oubli">Oubli</a> <a href="/casse">Cassé</a> <a href="/refus">Refus</a> <a href="/ok?page=2">Bon</a>
<a href="/deconnexion">Se déconnecter</a> <a href="/x?action=vider">Vider</a> <a href="/compte/7">Supprimer</a></body></html>"""
GOOD = """<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Page propre</title><meta name="description" content="Une page sans erreur.">
<meta property="og:image" content="https://image.example/carte.png"><link rel="canonical" href="/propre"></head>
<body style="background:#fff;color:#222"><h1>Titre</h1><h2>Suite</h2><img src="/deco.png" alt=""><label>Nom <input></label>
<button aria-label="Fermer"><svg></svg></button><a href="/ok"><img src="/logo.png" alt="Accueil"></a></body></html>"""
SEEN = []


class Page(BaseHTTPRequestHandler):
    def answer(self):
        path = self.path.split('?')[0]
        SEEN.append((self.command, self.path, bool(self.headers.get('Cookie'))))
        body = {'/': BAD, '/propre': GOOD}.get(path, 'ok').encode()
        self.send_response({'/casse': 404, '/refus': 405}.get(path, 200))
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Set-Cookie', 'session=secret')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    do_GET = do_HEAD = answer

    def log_message(self, *args):
        pass


def main():
    servers = [ThreadingHTTPServer(('127.0.0.1', 0), Page) for _ in range(1)]
    for server in servers:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-publier-', ignore_cleanup_errors=True) as tmp:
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
        for name, server in zip(('__SITE__',), servers):
            probe = probe.replace(name, f'http://127.0.0.1:{server.server_port}')
        parent.write_text(code.replace('  installCommands(win);', '  installCommands(win);\n' + probe), encoding='utf-8')
        (addon / 'test-acteur.sys.mjs').write_text(ACTOR, encoding='utf-8')
        with (addon / 'core/shortcuts.js').open('a', encoding='utf-8') as file:
            file.write("\nACTIONS['test-publier'] = () => commands['inspector.toggle']({ tab: 'audit', open: true });\n")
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
        heads = [s for s in SEEN if s[0] == 'HEAD']
        if sorted(h[1] for h in heads) != ['/casse', '/ok?page=2', '/refus', '/vide'] or any(h[2] for h in heads):
            raise RuntimeError(f'Liens demandés : {heads}')
        print('Contrôle avant publication OK')


if __name__ == '__main__':
    main()
