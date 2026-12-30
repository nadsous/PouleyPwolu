"""Barre latérale sur un petit écran, dans Gecko, sans interface et avec un profil jetable.

    python -B scripts/test-barre-etroite.py [dossier où garder les captures]

Mesure la barre à plusieurs largeurs et hauteurs : adresse lisible, favoris tous visibles,
aucun titre superposé, flèches des Nids accessibles au clavier. Tous les onglets sont fictifs.
"""
import json
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from prepare import ENGINE, VERSION, WORK


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        body = '<!doctype html><meta charset="utf-8"><title>Tableau de bord</title><body style="margin:0;background:#e9e9ee">'.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def append(path, code):
    with path.open('a', encoding='utf-8') as file:
        file.write(code)


def main():
    server = ThreadingHTTPServer(('127.0.0.1', 0), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    page = f'http://tableau-de-bord.exemple.localhost:{server.server_port}/projets/2026'
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-etroite-', ignore_cleanup_errors=True) as tmp:
        binary = Path(tmp) / 'bin'
        shutil.copytree(src / 'obj-pouleypwolu/dist/bin', binary)
        chrome = binary / 'browser/chrome/browser'
        addon = chrome / 'builtin-addons/pouleypwolu'
        shutil.copytree(ENGINE / 'extension', addon, dirs_exist_ok=True)
        shutil.copyfile(ENGINE / 'chrome/pouleypwolu.css', chrome / 'content/browser/pouleypwolu.css')
        shutil.copyfile(src / 'testing/mochitest/tests/SimpleTest/EventUtils.js', addon / 'EventUtils.js')
        parent = addon / 'experiments/parent.js'
        code = parent.read_text(encoding='utf-8')
        marker = '  installCommands(win);'
        if code.count(marker) != 1:
            raise RuntimeError('Point d’insertion de la sonde introuvable')
        probe = Path(__file__).with_suffix('.js').read_text(encoding='utf-8').replace('PAGE_URL', page)
        parent.write_text(code.replace(marker, marker + '\n' + probe), encoding='utf-8')
        append(addon / 'core/main.js', """
ready.then(() => {
  store.state.settings.sidebarPosition = 'left';
  const p = activePoulailler();
  const fake = (host, title, extra) => makeTab('https://' + host + '/', { title, ...extra });
  store.state.favorites.push(...%s.map(([host, title], i) => fake(host, title, { id: 'fav-' + i })));
  p.tabs.push(...['Calendrier du projet', 'Notes de réunion', 'Suivi du budget'].map((t, i) => fake('epingle' + i + '.example', t, { pinned: true })),
    ...Array.from({ length: 22 }, (_, i) => fake('exemple' + i + '.example', ['Le blog du jardin : conseils et astuces pour débuter', 'Documentation de l’API', 'Recette de tarte aux pommes', 'Horaires des trains'][i %% 4])));
  scheduleBroadcast();
});
""" % json.dumps([['github.com/nadsous', 'GitHub'], ['www.youtube.com', 'YouTube'], ['claude.ai', 'Claude'], ['mail.google.com', 'Gmail'],
                  ['photos.example', 'Photos'], ['musique.example', 'Musique'], ['cours.example', 'Cours'], ['banque.example', 'Budget']]))
        append(addon / 'core/shortcuts.js', """
for (const w of [200, 264, 380]) ACTIONS['test-w' + w] = () => commands['settings.set']({ sidebarWidth: w });
for (const side of ['left', 'right', 'top']) ACTIONS['test-' + side] = () => commands['settings.set']({ sidebarPosition: side });
for (const theme of ['light', 'nads']) ACTIONS['test-' + theme] = () => commands['settings.set']({ theme });
""")
        append(addon / 'sidebar/app.js', """
if (!location.search.includes('page=') && !location.search.includes('panel=')) setInterval(() => {
  const rect = (e) => e.getBoundingClientRect();
  const all = (s) => [...document.querySelectorAll(s)];
  const seen = (e) => { const r = rect(e); return r.width > 0 && r.height > 0; };
  const list = rect(document.querySelector('.lists'));
  const add = rect(document.querySelector('#btn-newtab'));
  const url = document.querySelector('#url-text');
  const host = url.querySelector('b')?.firstChild;
  let label = 0, whole = 0;
  if (host) {
    const range = document.createRange();
    range.setStart(host, 0); range.setEnd(host, host.data.length); whole = range.getBoundingClientRect().width;
    range.setEnd(host, (host.data + '.').indexOf('.')); label = range.getBoundingClientRect().width;
  }
  const favs = all('.fav').filter(seen);
  const center = (e) => { const r = rect(e); return [r.left + r.width / 2, r.top + r.height / 2]; };
  document.title = JSON.stringify({
    host: host?.data, width: innerWidth, height: innerHeight,
    side: ['left', 'right', 'top'].find(s => document.body.classList.contains('side-' + s)),
    room: rect(url).width, label, whole,
    overlap: all('.lists .tab').filter(seen).filter(t => { const r = rect(t); return r.bottom > add.top + 1 && r.top < add.bottom - 1; }).length,
    favs: favs.length, perRow: favs.filter(f => Math.abs(rect(f).top - rect(favs[0]).top) < 2).length,
    favOut: favs.filter(f => rect(f).right > innerWidth || rect(f).left < 0).length,
    tabs: all('.lists .tab').filter(t => rect(t).top >= list.top - 1 && rect(t).bottom <= list.bottom + 1).length,
    wide: document.querySelector('#sidebar').scrollWidth > innerWidth,
    chevron: getComputedStyle(document.querySelector('.nest-trigger') || document.body).opacity,
    focus: document.activeElement?.className || document.activeElement?.id,
    more: seen(document.querySelector('#btn-more') || document.head) && center(document.querySelector('#btn-more')),
    fold: seen(document.querySelector('#fav-label')) && center(document.querySelector('#fav-label')),
    menu: all('.pw-menu button').map(b => b.textContent),
    menuWide: all('.pw-menu button').some(b => b.scrollWidth > b.clientWidth),
  });
}, 60);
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
            if 'POULEY_BARRE' in line:
                print(line.split('POULEY_BARRE', 1)[1].strip())
        if result.returncode or 'POULEY_TEST_OK' not in output:
            at = output.find('POULEY_TEST_ERROR')
            raise RuntimeError('\n'.join(output[at:].splitlines()[:3]) if at >= 0 else output[-2500:])
        print('Barre étroite OK')


if __name__ == '__main__':
    main()
