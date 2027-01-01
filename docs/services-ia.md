# Ajouter un service d'IA

Un service est décrit par un fichier `engine/extension/data/services/<nom>.json`, ajouté à `index.json`. L'interface, les clés, l'accord, la limite et les erreurs sont communs : aucun code à écrire.

| Champ | Rôle |
| --- | --- |
| `label`, `about`, `site` | Nom, une phrase d'explication, page où obtenir une clé |
| `logo` ou `icon` | Logo de `scripts/make-brand-logos.js`, sinon une icône de `lib/icons.js` |
| `uses` | `voix`, `texte` (`traduction` : réservé au moteur de Firefox) |
| `address` | Adresse du service, sans `/` final. Vide avec `example` : l'utilisateur la donne |
| `key` | `header`, `prefix` facultatif, `optional`, `help`. Absent : pas de clé |
| `notice` | Ce que le service garde, dit avant le premier envoi |
| `unit`, `models[].rate` | Ce qui est compté, et le coût d'un caractère |
| `voices`, `models` | Liste fixe, ou l'appel qui la donne (`call`, `list`, `id`, `label`, `sample`) |
| `usage` | L'appel et les champs qui donnent les crédits utilisés et le total |
| `calls` | `test` (sans texte, gratuit), `speech`, `chat`, `voices`, `models` |

Dans un appel, `{text}`, `{voice}`, `{model}`, `{before}`, `{after}` et `{messages}` sont remplacés. `counts` nomme le texte envoyé : sans lui, l'appel est considéré comme gratuit et sans contenu personnel.

## Règles tenues par le navigateur

Le code est dans `experiments/services.sys.mjs`, hors de portée des pages et de l'extension.

- La clé est chiffrée par Windows (DPAPI) dans `pouley-services.json` du profil. Elle n'est jamais rendue à l'interface.
- `https://` obligatoire, sauf sur cet ordinateur. Pas de cookie, d'origine ni d'adresse de page ; aucune redirection suivie.
- L'accord et la clé valent pour une seule adresse : la changer les efface.
- Une session pilotée par le connecteur MCP ne peut ni enregistrer une clé ni envoyer de texte à un service en ligne.
- Une page privée, de mot de passe ou de paiement ne propose que les voix de l'ordinateur.

Tests : `node --test scripts/test-services.mjs` et `python -B scripts/test-services.py` (faux services, aucun crédit dépensé).
