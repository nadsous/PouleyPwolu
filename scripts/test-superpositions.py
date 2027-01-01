"""Plusieurs superpositions à la fois : pages, vidéos et fenêtres ouvertes par les sites.

    python -B scripts/test-superpositions.py

De vraies fenêtres s'ouvrent pendant une minute (profil jetable). La souris n'est pas déplacée.
"""
from prepare import VERSION, WORK
from recette import lancer

VIDEO = (WORK / 'src' / f'firefox-{VERSION}' / 'toolkit/components/pictureinpicture/tests/test-video-long.mp4').read_bytes()
TETE = '<!doctype html><html lang="fr"><meta charset="utf-8"><style>body{margin:0;font:16px/1.6 system-ui;padding:20px}h1{font-size:22px}button{font:inherit;padding:10px 16px}</style>'
TEXTE = '<p>' + 'Le renard traverse la cour et la poule le regarde passer sans bouger. ' * 12 + '</p>'
PAGES = {
    '/video': TETE + '<title>Cours en vidéo</title><button id="ouvrir">Détacher</button><br><video id="v" src="/film.mp4" width="480" loop muted autoplay controls></video>'
              '<script>ouvrir.onclick=async()=>{try{await v.requestPictureInPicture();document.title="Détachée"}catch(e){document.title="Erreur "+e}}</script>',
    '/fenetre': TETE + '<title>Minuteur</title><button id="ouvrir">Détacher</button>'
                '<script>ouvrir.onclick=async()=>{try{const w=await documentPictureInPicture.requestWindow({width:420,height:280});w.document.body.innerHTML="<h1 style=\'font:600 40px system-ui;text-align:center\'>24:59</h1>";document.title="Détachée"}catch(e){document.title="Erreur "+e}}</script>',
    '/popup': TETE + '<title>Connexion</title><button onclick="open(\'/page2\',\'\',\'width=420,height=320,popup\')">Connexion</button>',
    '/film.mp4': ('video/mp4', VIDEO),
    **{f'/page{i}': TETE + f'<title>Document {i}</title><h1>Document {i}</h1>{TEXTE}' for i in range(1, 8)},
}

if __name__ == '__main__':
    lancer('superpositions', PAGES, visible=True, delai=70)
