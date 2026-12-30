"""Recette Gecko sans interface. La sonde ne vit que dans la copie temporaire."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from prepare import ENGINE, VERSION, WORK


def main():
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-test-') as tmp:
        binary = Path(tmp) / 'bin'
        shutil.copytree(src / 'obj-pouleypwolu/dist/bin', binary)
        chrome = binary / 'browser/chrome/browser'
        addon = chrome / 'builtin-addons/pouleypwolu'
        shutil.copytree(ENGINE / 'extension', addon, dirs_exist_ok=True)
        shutil.copyfile(ENGINE / 'chrome/pouleypwolu.css', chrome / 'content/browser/pouleypwolu.css')
        shutil.copyfile(src / 'testing/mochitest/tests/SimpleTest/EventUtils.js', addon / 'EventUtils.js')
        parent = addon / 'experiments/parent.js'
        code = parent.read_text(encoding='utf-8')
        code = code.replace('const auditDir = () => PathUtils.join(Services.dirsvc.get("LocalAppData", Ci.nsIFile).path,',
                            'const auditDir = () => PathUtils.join(PathUtils.profileDir,')
        if os.environ.get('POULEY_TEST_OLLAMA'):
            # Vérifie le POST depuis le moteur sans charger les poids du modèle.
            code = code.replace('win.fetch(endpoint + "chat"', 'win.fetch(endpoint + "show"')
            code = code.replace('const answer = (await response.json()).message?.content?.trim();',
                                'const answer = (await response.json()).details ? "Test local OK" : "";')
        probe = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
        marker = '  installCommands(win);'
        if code.count(marker) != 1:
            raise RuntimeError('Point d’insertion de la sonde introuvable')
        parent.write_text(code.replace(marker, marker + '\n' + probe), encoding='utf-8')
        with (addon / 'pages/newtab.js').open('a', encoding='utf-8') as file:
            file.write("""
let blurred = false;
setInterval(() => {
  const q = document.querySelector('#q');
  if (!document.querySelector('#assistant').options.length || !q.getBoundingClientRect().width) return;
  if (!blurred) { blurred = true; q.blur(); document.title = 'NewTabOK'; }
  else if (document.activeElement === q) document.title = 'NewTabFocus';
}, 100);
""")
        with (addon / 'pages/acces.js').open('a', encoding='utf-8') as file:
            file.write("\nsetInterval(() => { if (document.querySelector('.row')) document.title = 'LogOK'; }, 100);")
        with (addon / 'core/main.js').open('a', encoding='utf-8') as file:
            file.write("""
browser.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type !== 'test.memory') return;
  return (async () => {
    await ready;
    const ids = [...runtime.keys()].filter(id => id !== currentTabId && runtime.get(id).chromeId != null && findTab(id)?.poulailler);
    const old = Date.now() - 3 * 3600000;
    for (const id of ids) {
      findTab(id).rec.lastActive = old;
      runtime.get(id).changedAt = old;
    }
    const edited = runtime.get(ids[0]);
    edited.edited = true;
    await housekeeping();
    const asleep = ids.filter(id => runtime.get(id)?.asleep);
    return { count: asleep.length, protected: !edited.asleep, total: ids.length };
  })();
});
""")
        with (addon / 'sidebar/app.js').open('a', encoding='utf-8') as file:
            file.write("""
if (location.search.includes('page=settings')) {
  const check = setInterval(() => {
    const search = document.querySelector('.ide-search');
    if (!search || !document.querySelector('.set-page')) return;
    clearInterval(check);
    const find = value => {
      search.value = value;
      search.dispatchEvent(new Event('input'));
    };
    find('memoire');
    if (!document.querySelector('[data-setting="memoryMode"]')) return;
    find('pouleymotabsent');
    if (!document.querySelector('.set-none')) return;
    find('perplexity');
    if (!document.querySelector('[data-choice="comet"]')) return;
    // Le réglage trouvé reste visible dans la page.
    const hit = document.querySelector('.set-page .hit');
    if (!hit || getComputedStyle(hit).position === 'absolute') return;
    // Chaque logo doit rester au centre de sa case.
    const logos = [...document.querySelectorAll('.set-logo')];
    if (!logos.length || logos.some(slot => {
      const box = slot.getBoundingClientRect(), svg = slot.firstElementChild.getBoundingClientRect();
      return Math.abs(box.left + box.right - svg.left - svg.right) > 1 || Math.abs(box.top + box.bottom - svg.top - svg.bottom) > 1;
    })) return;
    find('');
    document.querySelector('.view-switch button:last-child').click();
    if (!document.querySelector('.view-code .ln')) return;
    document.querySelector('.view-switch button:first-child').click();
    if (document.querySelector('.set-page')) document.title = 'SettingsOK';
  }, 100);
}
""")
        with (addon / 'pages/projets.js').open('a', encoding='utf-8') as file:
            file.write("""
$('remote').click();
if ($('linked').hidden || !$('onDevice').hidden) throw Error('Sélection du client');
$('local').click();
if (!$('linked').hidden || $('onDevice').hidden) throw Error('Modèle local');
// Connecter un agent : le site en développement devient --dev, une adresse fausse ne copie rien.
let copied = '';
copy = async text => { copied = text; };
for (const [typed, end] of [['', '--client codex'], ['localhost:3000/menu?x=1', '--client codex --dev http://localhost:3000'],
  ['preprod.exemple.fr', '--client codex --dev https://preprod.exemple.fr'], ["http://a'b.fr", ''], ['file:///C:/', ''], ['http://moi:mdp@localhost', '']]) {
  copied = '';
  $('dev-site').value = typed;
  await $('codex').onclick();
  if (end ? !copied.endsWith(end) : copied || $('dev-site').getAttribute('aria-invalid') !== 'true') throw Error('Commande agent : ' + typed + ' : ' + copied);
}
$('dev-site').closest('details').open = true;
$('name').value = 'Test';
$('task').value = 'Essai';
$('interval').value = '7';
$('due').value = '2025-01-01T10:00';
await save();
await save(true);
await new Promise(resolve => setTimeout(resolve, 600));
const mem = await browser.runtime.sendMessage({ type: 'test.memory' });
document.title = 'Test mémoire ' + JSON.stringify(mem);
if (mem.total >= 3 && mem.count === 1 && mem.protected && projects.length === 1 && Date.parse(active.due) > Date.now() &&
    (await api.mcpPath()).endsWith('pouleypwolu-mcp.mjs')) document.title = 'ProjectOK';
""")
            if os.environ.get('POULEY_TEST_OLLAMA'):
                file.write("""
if (document.title === 'ProjectOK') {
  document.title = 'Détection Ollama';
  await $('detect').onclick();
  if ($('model').value) {
    const result = await browser.runtime.sendMessage({ type: 'project.run', project: { ...active, model: $('model').value } });
    document.title = result.answer === 'Test local OK' ? 'ProjectOK' : result.error;
  }
  else document.title = $('status').textContent;
  dirty = false;
}
""")
        profile = Path(tmp) / 'profile'
        (profile / 'captures').mkdir(parents=True)
        (profile / 'user.js').write_text(
            'user_pref("devtools.console.stdout.chrome", true);\n'
            'user_pref("pouleypwolu.interact", true);\n'
            'user_pref("pouleypwolu.mcp", true);\n', encoding='ascii')
        result = subprocess.run(
            [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'],
            timeout=90, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if len(sys.argv) > 1:
            shutil.copytree(profile / 'captures', sys.argv[1], dirs_exist_ok=True)
        output = result.stdout.decode('utf-8', errors='replace')
        if result.returncode or 'POULEY_TEST_OK' not in output:
            raise RuntimeError(output[:4000] + output[4000:][-2000:])
        print('Barre Gecko et raccourcis OK')


if __name__ == '__main__':
    main()
