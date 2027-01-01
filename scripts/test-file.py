"""File d'écoute, mini-lecteur et touches multimédia, dans Gecko, sans interface ni son.

    python -B scripts/test-file.py [dossier où garder les captures]
"""
from recette import lancer

VUS = []


def article(titre, n, lang='fr'):
    phrases = ' '.join(f'Phrase {k} de {titre}, avec assez de mots pour que la lecture dure un petit moment.' for k in range(1, n + 1))
    return f'<!doctype html><html lang="{lang}"><meta charset="utf-8"><title>{titre}</title><nav><a href="/b" id="lien">Lien</a></nav><article><p>{phrases}</p></article></html>'


def page_b(req):
    VUS.append(req.headers.get('Cookie'))
    return 200, 'text/html; charset=iso-8859-1', article('Poulailler é', 3).encode('latin-1')


if __name__ == '__main__':
    lancer('file', {'/a': article('Article A', 4), '/b': page_b, '/c': article('Article C', 12), '/vide': '<!doctype html><title>Vide</title><p>Rien.</p>',
                    '/cookies': lambda req: (200, 'application/json', __import__('json').dumps(VUS))})
