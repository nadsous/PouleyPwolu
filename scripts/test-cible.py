"""Capturer un élément et s'en inspirer, dans Gecko, sans interface et avec un profil jetable.

    python -B scripts/test-cible.py [dossier où garder les captures]
"""
from recette import lancer

STYLE = '''body{margin:0;background:#dfe8ff;font-family:Arial} .secret{display:none}
:root{--bleu:#1565d8}
.carte{width:320px;margin:40px;padding:20px;border-radius:24px;background:#fff;box-shadow:0 8px 24px rgba(0,0,0,.2);transition:transform .2s ease-out}
.carte:hover{transform:translateY(-4px)} .carte h2{margin:0 0 8px;font-size:22px;color:#111}
.carte button{padding:10px 18px;border:0;border-radius:12px;background:var(--bleu);color:#fff;font-weight:700;animation:pouls 2s infinite}
.carte button:hover{background:#0d4aa3} .carte button:active{transform:scale(.97)}
@keyframes pouls{50%{opacity:.8}}
@media (max-width:600px){.carte{width:auto;margin:12px}}
.grand{width:700px;height:2600px;background:linear-gradient(red,blue)} .colle{position:sticky;top:0;width:200px;height:60px;background:#0a0}'''
PAGE = f'''<!doctype html><html lang="fr"><meta charset="utf-8"><title>CARTES</title><style>{STYLE}</style>
<div class="carte" id="carte"><h2>Offre de Nadir</h2><p>Contact : nadir@exemple.fr, code 1234-SECRET</p><button onclick="document.title='CLIC'">Acheter maintenant</button>
<input value="motdepasse-saisi" data-jeton="abc123"><img alt="photo privée" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40"></div>
<div class="colle" id="colle">Collé</div><x-boite id="ombre"></x-boite><div class="grand" id="grand"></div>
<script>document.getElementById('ombre').attachShadow({{mode:'closed'}}).innerHTML='<div style="width:150px;height:50px;background:#a0a" id="dedans">Dans l’ombre</div>'</script>'''
LOGIN = '<!doctype html><meta charset="utf-8"><title>LOGIN</title><form><input type="password"></form>'

if __name__ == '__main__':
    lancer('cible', {'/cartes': PAGE, '/login': LOGIN})
