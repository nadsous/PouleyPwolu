"""Scripts chargés à la demande et rapport de vie privée, dans Gecko, avec un profil jetable.

Les domaines de traqueurs mènent tous à cet ordinateur : rien ne sort sur le réseau.
    python -B scripts/test-leger.py [dossier où garder les captures]
"""
import tempfile
from pathlib import Path

from recette import lancer

JSON = '{"nom":"Pouley","prix":12}'
PAGE = '''<!doctype html><meta charset="utf-8"><title>PAGE</title><h1>Une page</h1><p class="pub">Publicité</p><p id="out"></p>
<script>
let n = 0; const port = location.port, img = (h) => { new Image().src = `http://${h}:${port}/pixel?${n++}`; };
if (location.pathname === '/suivi') {
  ['ad.doubleclick.net', 'ad.doubleclick.net', 'static.hotjar.com', 'www.google-analytics.com', 'cdn.exemple.test', 'cdn.exemple.test'].forEach(img);
  fetch('/api/liste').then((r) => r.json()).then(() => { document.getElementById('out').textContent = 'prêt'; });
}
</script>'''


def api(req):
    return 200, 'application/json', JSON


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='pouley-json-') as tmp:
        local = Path(tmp) / 'un fichier é.json'
        local.write_text(JSON, encoding='utf-8')
        texte = Path(tmp) / 'notes.txt'
        texte.write_text('des notes', encoding='utf-8')
        lancer('leger', {
            '/page': PAGE, '/suivi': PAGE, '/autre': PAGE,
            '/data': ('application/json', JSON), '/probleme': ('application/problem+json', JSON),
            '/brut': ('text/plain', JSON), '/texte': ('text/plain', 'bonjour'),
            '/cadre': '<!doctype html><title>CADRE</title><iframe src="/data"></iframe>',
            '/api/liste': api, '/pixel': ('image/gif', b'GIF89a\x01\x00\x01\x00\x00\x00\x00;'),
        }, prefs=['"network.dns.localDomains", "ad.doubleclick.net,static.hotjar.com,www.google-analytics.com,cdn.exemple.test"'],
            remplace={'background.js': {"import './core/gecko.js';": "import './core/gecko.js';\nglobalThis.FICHIERS = ['" + local.as_uri() + "', '" + texte.as_uri() + "'];"}})
