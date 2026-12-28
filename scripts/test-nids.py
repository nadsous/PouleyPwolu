"""Bulle des Nids dans Gecko, sans interface, avec un faux Gmail local et un profil jetable.

    python -B scripts/test-nids.py [dossier où garder les captures]

Vérifie le réveil d'un favori en veille, la liste gardée quand un message est ouvert, la
fermeture et la place de la bulle avec la barre à gauche, à droite et en haut.
"""
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prepare import ENGINE, VERSION, WORK

# Mêmes repères que Gmail (lib/nids.js), avec des messages fictifs. La liste arrive en retard.
MAIL = """<!doctype html><meta charset="utf-8"><title>Boîte de réception (2)</title>
<style>body{margin:0;background:#fff;font:14px sans-serif}td{padding:10px}</style>
<div role="main"></div><script>
const mails = [['Léa Martin', 'Réunion de jeudi'], ['Atelier Poule', 'Ta commande est prête'], ['Karim B.', 'Photos du week-end'],
  ['Billetterie', 'Tes places pour samedi'], ['Nina', 'Re: le plan du jardin'], ['Gazette', 'Le résumé de la semaine']];
const draw = () => {
  const inbox = /^#inbox$/.test(location.hash);
  document.querySelector('[role=main]').innerHTML = inbox ? '<table>' + mails.map(([a, b], i) =>
    `<tr class="zA ${i < 2 ? 'zE' : ''}"><td class="yW"><span email="x">${a}</span></td><td><span class="bog" data-legacy-thread-id="18c000000000000${i}">${b}</span></td></tr>`).join('') + '</table>' : 'Message';
};
addEventListener('hashchange', draw);
setTimeout(draw, 900);
</script>"""


class Mail(BaseHTTPRequestHandler):
    def do_GET(self):
        body = MAIL.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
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


def append(path, code):
    with path.open('a', encoding='utf-8') as file:
        file.write(code)


def main():
    server = ThreadingHTTPServer(('127.0.0.1', 0), Mail)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    mail = f'http://127.0.0.1:{server.server_port}/mail/u/0/#inbox'
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-nids-', ignore_cleanup_errors=True) as tmp:
        binary = Path(tmp) / 'bin'
        shutil.copytree(src / 'obj-pouleypwolu/dist/bin', binary)
        chrome = binary / 'browser/chrome/browser'
        addon = chrome / 'builtin-addons/pouleypwolu'
        shutil.copytree(ENGINE / 'extension', addon, dirs_exist_ok=True)
        shutil.copyfile(ENGINE / 'chrome/pouleypwolu.css', chrome / 'content/browser/pouleypwolu.css')
        shutil.copyfile(src / 'testing/mochitest/tests/SimpleTest/EventUtils.js', addon / 'EventUtils.js')
        probe = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
        swap(addon / 'experiments/parent.js', '  installCommands(win);', '  installCommands(win);\n' + probe)
        # Dans la copie seulement : le faux Gmail compte comme un site reconnu.
        swap(addon / 'lib/nids.js', "['mail.google.com', ['Gmail', 'mail']],", "['127.0.0.1', ['Gmail', 'mail']],")
        swap(addon / 'lib/nids.js', "u.protocol !== 'https:' || u.port ||", '')
        append(addon / 'core/main.js', """
ready.then(() => {
  store.state.settings.sidebarPosition = 'left';
  store.state.favorites.push(makeTab('%s', { id: 'nid-mail', title: 'Gmail' }),
    makeTab('https://github.com/nadsous/PouleyPwolu', { id: 'nid-repo', title: 'GitHub' }),
    makeTab('https://www.youtube.com/', { id: 'nid-video', title: 'YouTube' }));
  scheduleBroadcast();
});
""" % mail)
        append(addon / 'core/shortcuts.js', """
for (const side of ['right', 'top']) ACTIONS['test-' + side] = () => commands['settings.set']({ sidebarPosition: side });
ACTIONS['test-light'] = () => commands['settings.set']({ theme: 'light' });
""")
        append(addon / 'sidebar/app.js', """
if (!location.search.includes('page=') && !location.search.includes('panel=')) setInterval(() => {
  const all = [...document.querySelectorAll('.nest-trigger')];
  document.title = JSON.stringify({
    side: ['left', 'right', 'top'].find(s => document.body.classList.contains('side-' + s)),
    triggers: all.map(b => { const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }),
    open: all.filter(b => b.getAttribute('aria-expanded') === 'true').length,
    tabsTop: document.querySelector('#tabs').getBoundingClientRect().top,
  });
}, 60);
""")
        append(addon / 'sidebar/nid.js', """
setInterval(() => { document.title = JSON.stringify({ rows: document.querySelectorAll('.nest-row').length,
  kind: document.querySelector('.nest-name small')?.textContent, hint: document.querySelector('.nest-empty p')?.textContent }); }, 60);
""")
        profile = Path(tmp) / 'profile'
        (profile / 'captures').mkdir(parents=True)
        (profile / 'user.js').write_text('user_pref("devtools.console.stdout.chrome", true);\n', encoding='ascii')
        try:
            result = subprocess.run(
                [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'],
                timeout=90, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        finally:
            server.shutdown()
            if len(sys.argv) > 1:
                shutil.copytree(profile / 'captures', sys.argv[1], dirs_exist_ok=True)
        output = result.stdout.decode('utf-8', errors='replace')
        for line in output.splitlines():
            if 'POULEY_NID' in line:
                print(line.strip())
        if result.returncode or 'POULEY_TEST_OK' not in output:
            at = output.find('POULEY_TEST_ERROR')
            raise RuntimeError(output[:1500] + '\n…\n' + output[at if at >= 0 else -2500:][:2500])
        print('Nids OK')


if __name__ == '__main__':
    main()
