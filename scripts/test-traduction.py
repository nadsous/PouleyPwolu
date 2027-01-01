"""Traduction sur l'ordinateur, dans Gecko. Demande une connexion : Firefox télécharge deux
langues chez Mozilla (environ 60 Mo), puis les traductions se font sans réseau.

    python -B scripts/test-traduction.py [dossier où garder les captures]
"""
from recette import lancer

ANGLAIS = '''<!doctype html><html lang="en"><meta charset="utf-8"><title>Hens</title><style>body{font:18px Arial;margin:40px;max-width:640px}</style>
<h1>The hens of the village</h1><p id="un">Every morning, the hens lay <b>fresh eggs</b> and the children <a href="/suite" id="lien">collect them</a> before school.</p>
<p>Nobody knows why the old fox never comes back to the farm.</p>
<p>The farmer built a wooden house for them last summer, with a small door that closes every evening when the sun goes down.
Visitors often stop by the road to look at the birds, and some of them leave with a box of eggs and a few good stories to tell.</p>
<form><input id="champ" value="The weather is nice today."><textarea id="zone">Good morning.
See you tomorrow.</textarea><input type="password" id="secret" value="secret words"></form></html>'''
ALLEMAND = ('<!doctype html><html lang="de"><meta charset="utf-8"><title>Hühner</title><p id="un">Jeden Morgen legen die Hühner frische Eier, '
            'und die Kinder sammeln sie vor der Schule ein.</p></html>')

if __name__ == '__main__':
    lancer('traduction', {'/en': ANGLAIS, '/de': ALLEMAND}, delai=230)
