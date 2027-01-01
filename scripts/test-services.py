"""Services d'IA et voix en ligne, dans Gecko, avec de faux services sur cet ordinateur.

Aucun vrai service n'est appelé : l'adresse d'ElevenLabs est remplacée dans la copie de test.
    python -B scripts/test-services.py [dossier où garder les captures]
"""
import io
import json
import socket
import time
import wave
from pathlib import Path

from recette import lancer

CLE = 'sk-SECRET-9f8e7d6c5b4a'
ETAT = {'credits': 200, 'appels': [], 'mode': 'normal'}
PHRASE = 'La poule numéro {} pond un bel œuf dans la paille du grand poulailler.'
ARTICLE = ('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Poules en ligne</title><article>'
           + ''.join(f'<p>{PHRASE.format(n)}</p>' for n in range(1, 7)) + '</article></html>')
LOGIN = ARTICLE.replace('<article>', '<form><input type="password"></form><article>')


def son():
    out = io.BytesIO()
    with wave.open(out, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(8000)
        w.writeframes(b'\0\0' * 4000)
    return out.getvalue()


def rep(code, data):
    return code, 'application/json', json.dumps(data)


def cle_ok(req):
    return req.headers.get('xi-api-key') == CLE or req.headers.get('Authorization') == 'Bearer ' + CLE


def compte(req):
    if not cle_ok(req):
        # Réponse volontairement bavarde : elle ne doit ressortir nulle part.
        return rep(401, {'detail': {'code': 'invalid_api_key', 'message': 'clé reçue ' + str(req.headers.get('xi-api-key'))}})
    return rep(200, {'character_count': 10000 - ETAT['credits'], 'character_limit': 10000})


def voix(req):
    return rep(200, {'voices': [{'voice_id': 'v1', 'name': 'Rachel'}, {'voice_id': 'v2', 'name': 'Antoine'}]})


def parler(req):
    body = json.loads(req.corps)
    if ETAT['mode'] == 'coupe':
        req.connection.shutdown(socket.SHUT_RDWR)
        return 200, 'text/plain', b''
    if ETAT['mode'] == 'lent':
        time.sleep(4)
        return 200, 'audio/wav', son()
    if len(body['text']) > ETAT['credits']:
        return rep(401, {'detail': {'status': 'quota_exceeded'}})
    ETAT['credits'] -= len(body['text'])
    ETAT['appels'].append({'chemin': req.path, 'corps': body, 'cle': cle_ok(req), 'origine': req.headers.get('Origin'), 'cookie': req.headers.get('Cookie'), 'page': req.headers.get('Referer')})
    return 200, 'audio/wav', son()


def regler(req):
    ETAT.update(json.loads(req.corps))
    return rep(200, {})


ROUTES = {
    '/article': ARTICLE, '/login': LOGIN,
    '/v1/user/subscription': compte, '/v2/voices': voix,
    '/v1/text-to-speech/v1/stream': parler, '/v1/text-to-speech/v2/stream': parler,
    '/etat': lambda req: rep(200, ETAT), '/regler': regler,
    '/v1/models': lambda req: rep(200, {'data': [{'id': 'kokoro'}]}),
    '/v1/audio/voices': lambda req: rep(200, {'voices': ['ff_siwis', 'af_bella']}),
    '/v1/audio/speech': lambda req: (ETAT['appels'].append({'compatible': json.loads(req.corps)}), (200, 'audio/wav', son()))[1],
    '/v1/chat/completions': lambda req: rep(200, {'choices': [{'message': {'content': 'Une poule.'}}]}),
}


def fouiller(profil, sortie):
    """La clé ne doit apparaître dans aucun fichier du profil, ni dans la console."""
    fichiers = [f for f in Path(profil).rglob('*') if f.is_file()]
    for f in fichiers:
        try:
            data = f.read_bytes()
        except OSError:
            continue
        if CLE.encode() in data or CLE.encode('utf-16-le') in data:
            raise RuntimeError(f'La clé est lisible dans {f.name}')
    if CLE in sortie:
        raise RuntimeError('La clé est écrite dans la console')
    if not any(f.name == 'pouley-services.json' for f in fichiers):
        raise RuntimeError('Réglages des services absents')
    print('Clé introuvable dans', len(fichiers), 'fichiers')


if __name__ == '__main__':
    lancer('services', ROUTES, apres=fouiller, remplace={
        'data/services/elevenlabs.json': {'https://api.elevenlabs.io': '__SITE__'},
        # Le faux ElevenLabs tourne ici, mais doit être traité comme un service en ligne.
        'experiments/services.sys.mjs': {
            'const local = isLocal(address);': 'const local = isLocal(address) && service.id !== "elevenlabs";',
            '(url.protocol === "http:" && local)': 'url.protocol === "http:"',
            'local: !!service.builtin || isLocal(address)': 'local: !!service.builtin || (isLocal(address) && service.id !== "elevenlabs")',
            '(call.timeout || 20) * 1000': '2000',
        },
    })
