"""Ponts Tor dans Gecko, sans interface, avec un profil jetable et le vrai Tor.

    python -B scripts/test-ponts.py [snowflake|obfs4] [dossier où garder les captures]

Demande Internet : se connecte par le pont choisi, puis lit check.torproject.org. L'archive de
Tor vient de scripts/prepare.py (install_tor), comme pour une vraie version.
"""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from prepare import ENGINE, PACKAGE_ANCHOR, VERSION, WORK, install_tor


# Acteur du test : lit et clique dans la barre, l'éditeur et la palette.
ACTOR = '''export class PouleyPonTestChild extends JSWindowActorChild {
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


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else 'snowflake'
    src = WORK / 'src' / f'firefox-{VERSION}'
    with tempfile.TemporaryDirectory(prefix='pouley-pon-', ignore_cleanup_errors=True) as tmp:
        binary = Path(tmp) / 'Program Files'
        shutil.copytree(src / 'obj-pouleypwolu/dist/bin', binary)
        # Mêmes fichiers que la vraie version, dans un dossier avec des espaces comme Program Files.
        fake = Path(tmp) / 'sources'
        (fake / 'browser/installer').mkdir(parents=True)
        (fake / 'browser/installer/package-manifest.in').write_text(PACKAGE_ANCHOR)
        install_tor(fake)
        install_tor(fake)
        listed = (fake / 'browser/installer/package-manifest.in').read_text(encoding='utf-8')
        for name in ('tor.exe', 'lyrebird.exe', 'pt_config.json', 'LICENSE-lyrebird.txt'):
            if listed.count('@BINPATH@/tor/' + name) != 1:
                raise RuntimeError('Paquet : ' + name)
        shutil.rmtree(binary / 'tor')
        shutil.copytree(fake / 'browser/extensions/pouleypwolu/tor', binary / 'tor')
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
        probe = probe.replace('__MODE__', mode)
        parent.write_text(code.replace('  installCommands(win);', '  installCommands(win);\n' + probe), encoding='utf-8')
        (addon / 'test-acteur.sys.mjs').write_text(ACTOR, encoding='utf-8')
        profile = Path(tmp) / 'profile'
        (profile / 'captures').mkdir(parents=True)
        (profile / 'user.js').write_text('user_pref("devtools.console.stdout.chrome", true);\n', encoding='ascii')
        try:
            result = subprocess.run(
                [binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'],
                timeout=150, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        finally:
            if len(sys.argv) > 2:
                shutil.copytree(profile / 'captures', sys.argv[2], dirs_exist_ok=True)
        output = result.stdout.decode('utf-8', errors='replace')
        if result.returncode or 'POULEY_TEST_OK' not in output:
            at = output.find('POULEY_TEST_ERROR')
            raise RuntimeError(output[at if at >= 0 else -2500:][:1500])
        print(output[output.find('POULEY_DUREE'):].split('"')[0].splitlines()[0])
        print(f'Pont {mode} OK')


if __name__ == '__main__':
    main()
