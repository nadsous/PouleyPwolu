"""Charge de la barre avec dix fenêtres, sans fenêtre visible (Gecko compilé, profil jetable).

    python -B scripts/bench-fenetres.py [dossier d'une autre extension à comparer]

Ouvre dix fenêtres de trois onglets, change 400 titres d'onglets à 8 ms d'intervalle,
puis affiche le nombre de dessins des barres, leur durée totale et le retard moyen
de l'arrière-plan. Le moteur et ton profil ne sont pas modifiés.
"""
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from prepare import ENGINE, VERSION, WORK

BIN = WORK / 'src' / f'firefox-{VERSION}' / 'obj-pouleypwolu' / 'dist' / 'bin'
ext_src = Path(sys.argv[1]) if len(sys.argv) > 1 else ENGINE / 'extension'
label = 'Comparaison' if len(sys.argv) > 1 else 'Extension du dépôt'
PROBE_MAIN = r'''
const __perf = { renders: 0, ms: 0 };
commands['test.render'] = ({ ms, n } = {}) => { __perf.renders += n || 0; __perf.ms += ms || 0; };
setTimeout(async () => {
  await ready;
  for (let i = 0; i < 9; i++) await chrome.windows.create({ url: ['about:blank', 'about:blank', 'about:blank'] });
  await new Promise(r => setTimeout(r, 8000));
  const recs = store.state.poulaillers.flatMap(p => p.tabs.map(t => t.id));
  __perf.renders = 0; __perf.ms = 0;
  let maxLag = 0, sumLag = 0;
  const t0 = performance.now();
  for (let i = 0; i < 400; i++) {
    updateRec(recs[i % recs.length], { title: 'Titre ' + i });
    if (i % 3 === 0) updateRec(recs[(i + 1) % recs.length], { title: 'Titre ' + (i - 1) }); // répétition
    const s = performance.now();
    await new Promise(r => setTimeout(r, 8));
    const lag = performance.now() - s - 8; maxLag = Math.max(maxLag, lag); sumLag += lag;
  }
  const busy = performance.now() - t0;
  await new Promise(r => setTimeout(r, 3000));
  dump('POULEY_PERF ' + JSON.stringify({ ports: ports.size, tabs: recs.length, renders: __perf.renders, renderMs: Math.round(__perf.ms), maxLag: Math.round(maxLag), avgLag: +(sumLag / 400).toFixed(2), busyMs: Math.round(busy) }) + '\n');
}, 6000);
'''
with tempfile.TemporaryDirectory(prefix='pouley-bench-') as tmp:
    binary = Path(tmp) / 'bin'
    shutil.copytree(BIN, binary)
    addon = binary / 'browser/chrome/browser/builtin-addons/pouleypwolu'
    shutil.rmtree(addon, ignore_errors=True)
    shutil.copytree(ext_src, addon)
    m = addon / 'core/main.js'
    m.write_text(m.read_text(encoding='utf-8') + PROBE_MAIN, encoding='utf-8')
    a = addon / 'sidebar/app.js'
    code = a.read_text(encoding='utf-8')
    assert code.count('  function render() {') == 1
    code = code.replace('  function render() {', '  function render() { const __t = performance.now(); try { return render_(); } finally { window.__rs = (window.__rs || 0) + performance.now() - __t; window.__rn = (window.__rn || 0) + 1; } }\n  function render_() {')
    code += "\nsetInterval(() => { if (window.__rn) { window.pouley.cmd('test.render', { ms: window.__rs, n: window.__rn }); window.__rs = 0; window.__rn = 0; } }, 500);\n"
    a.write_text(code, encoding='utf-8')
    profile = Path(tmp) / 'profile'; profile.mkdir()
    (profile / 'user.js').write_text('user_pref("browser.dom.window.dump.enabled", true);\nuser_pref("pouleypwolu.mcp", true);\n', encoding='ascii')
    p = subprocess.Popen([binary / 'pouleypwolu.exe', '-headless', '-no-remote', '-profile', profile, 'about:blank'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    out = b''
    try:
        end = time.time() + 75
        while time.time() < end:
            line = p.stdout.readline()
            if not line: break
            out += line
            if b'POULEY_PERF' in line: break
    finally:
        subprocess.run(['taskkill', '/F', '/T', '/PID', str(p.pid)], capture_output=True)
    txt = out.decode('utf-8', 'replace')
    m = re.search(r'POULEY_PERF (\{.*\})', txt)
    print(label, m.group(1) if m else 'ÉCHEC\n' + txt[-3000:])
