"""Mode étude dans Gecko, avec un faux serveur de texte sur cet ordinateur.

    python -B scripts/test-etude.py [dossier où garder les captures]
"""
import json
import time

from recette import lancer

RECU = {'demandes': [], 'lent': False}
ARTICLE = ('<!doctype html><html lang="fr"><meta charset="utf-8"><title>La vie des poules</title><nav>Menu du site</nav><article><h1>La vie des poules</h1>'
           '<p>La poule domestique pond en moyenne <b>un œuf par jour</b> au printemps. Elle ralentit quand les jours raccourcissent.</p>'
           '<h2>Le langage</h2><p>Une poule possède plus de vingt cris différents pour prévenir les autres d’un danger, appeler ses poussins ou annoncer un œuf.</p>'
           '<ul><li>Le caquètement annonce souvent la ponte.</li><li>Le gloussement rassure les poussins.</li></ul>'
           '<blockquote>Une poule contente se baigne dans la poussière.</blockquote>'
           + '<p>Le poulailler doit rester sec, aéré et fermé la nuit pour éviter les visites du renard.</p>' * 3
           + '<script>document.title += " et du coq"</script></article></html>')


def texte(req):
    body = json.loads(req.corps)
    RECU['demandes'].append(body['messages'])
    if RECU['lent']:
        time.sleep(3)
    fiches = json.dumps([
        {'question': 'Combien d’œufs par jour au printemps ?', 'reponse': 'Environ un.', 'passage': 'La poule domestique pond en moyenne un œuf par jour au printemps.'},
        {'question': 'Combien de temps vit une poule ?', 'reponse': 'Huit ans.', 'passage': 'Une poule vit environ huit ans.'},
    ])
    answer = fiches if 'fiches' in body['messages'][0]['content'] else 'Au printemps, une poule donne à peu près un œuf chaque jour.'
    return 200, 'application/json', json.dumps({'choices': [{'message': {'content': answer}}]})


def regler(req):
    RECU['lent'] = json.loads(req.corps)
    return 200, 'application/json', '{}'


if __name__ == '__main__':
    lancer('etude', {
        '/article': ARTICLE, '/prive': ARTICLE.replace('<article>', '<form><input type="password"></form><article>'),
        '/vide/api/tags': lambda req: (200, 'application/json', '{"models":[]}'),
        '/lent': regler, '/recu': lambda req: (200, 'application/json', json.dumps(RECU['demandes'])),
        '/v1/models': lambda req: (200, 'application/json', '{"data":[{"id":"petit"}]}'),
        '/v1/chat/completions': texte,
        # Jamais le vrai Ollama de cet ordinateur : celui-ci n'a aucun modèle.
    }, remplace={'data/services/ollama.json': {'http://127.0.0.1:11434': '__SITE__/vide'}})
