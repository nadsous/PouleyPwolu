"""Lecture à voix haute et file d'écoute, dans Gecko, sans interface et sans son (volume 0).

    python -B scripts/test-ecoute.py [dossier où garder les captures]
"""
from recette import lancer

LONG = ' '.join(f'Voici la phrase numéro {n} du grand récit des poules.' for n in range(1, 40))
ARTICLE = f'''<!doctype html><html lang="fr"><meta charset="utf-8"><title>Le grand récit</title>
<style>body{{font:18px Arial;margin:0}} article{{max-width:640px;margin:auto}} p{{margin:0 0 500px}}</style>
<nav><a href="/">Accueil du site</a> <a href="/">Rubrique cuisine</a></nav>
<div class="cookie-banner">Nous utilisons des cookies pour vous suivre partout, acceptez-les donc vite.</div>
<article><h1>Le grand récit</h1>
<p id="un">Oui. M. Dupont élève des poules[1]. Elles pondent chaque matin, même en hiver, et personne ne sait vraiment pourquoi elles le font.</p>
<div class="ad">Publicité : achetez nos graines, les meilleures graines du marché, livrées en deux jours.</div>
<p id="deux">Le deuxième paragraphe raconte la suite. Il parle <b>du renard</b> et de ses ruses. Il se termine bien, heureusement pour tout le monde.</p>
<p id="anglais" lang="en">The fox jumped over the fence. Nobody saw it, and the hens kept sleeping until the morning came.</p>
<p>{LONG}</p></article><footer>Mentions légales</footer></html>'''
VIDE = '<!doctype html><html lang="fr"><title>Vide</title><p>Rien.</p><input value="secret saisi">'
ALLEMAND = '<!doctype html><html lang="is"><meta charset="utf-8"><title>Hænur</title><article>' + '<p>' + 'Hænurnar verpa eggjum á hverjum morgni og enginn veit hvers vegna þær gera það. ' * 6 + '</p></article>'

if __name__ == '__main__':
    lancer('ecoute', {'/recit': ARTICLE, '/vide': VIDE, '/islandais': ALLEMAND})
