"""Superposition sur une vraie fenêtre Windows (profil jetable, une quarantaine de secondes).

    python -B scripts/test-flottante.py

Une fenêtre s'ouvre : premier plan, calque et clics traversants n'existent pas sans écran. La
souris n'est pas déplacée : la recette remplace sa position et son bouton.
"""
from recette import lancer

ARTICLE = ''.join(f'<p>Paragraphe {i}. ' + 'Le renard traverse la cour et la poule le regarde passer sans bouger. ' * 4 + '</p>' for i in range(12))
PAGES = {
    '/article': f'<!doctype html><html lang="fr"><meta charset="utf-8"><title>COURS</title><header>Menu du site</header><nav>Liens</nav><article><h1>Le renard</h1>{ARTICLE}</article><aside>Publicité</aside>',
    '/autre': '<!doctype html><meta charset="utf-8"><title>AUTRE</title><p>Autre page',
}

if __name__ == '__main__':
    lancer('flottante', PAGES, visible=True)
