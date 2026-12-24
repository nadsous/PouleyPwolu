"""Recette Gecko sans interface. La sonde ne vit que dans la copie temporaire."""
import shutil
import subprocess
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
        probe = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
        marker = '  installCommands(win);'
        if code.count(marker) != 1:
            raise RuntimeError('Point d’insertion de la sonde introuvable')
        parent.write_text(code.replace(marker, marker + '\n' + probe), encoding='utf-8')
        with (addon / 'pages/newtab.js').open('a', encoding='utf-8') as file:
            file.write("\nsetInterval(() => { if (document.querySelector('#assistant').options.length && "
                       "document.querySelector('#q').getBoundingClientRect().width) document.title = 'NewTabOK'; }, 100);")
        with (addon / 'pages/acces.js').open('a', encoding='utf-8') as file:
            file.write("\nsetInterval(() => { if (document.querySelector('.row')) document.title = 'LogOK'; }, 100);")
        profile = Path(tmp) / 'profile'
        profile.mkdir()
        (profile / 'user.js').write_text(
            'user_pref("devtools.console.stdout.chrome", true);\n'
            'user_pref("pouleypwolu.interact", true);\n'
            'user_pref("pouleypwolu.mcp", true);\n', encoding='ascii')
        result = subprocess.run(
            [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'],
            timeout=90, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        output = result.stdout.decode('utf-8', errors='replace')
        if result.returncode or 'POULEY_TEST_OK' not in output:
            raise RuntimeError(output[:4000] + output[4000:][-2000:])
        print('Barre Gecko et raccourcis OK')


if __name__ == '__main__':
    main()
