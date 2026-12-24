# Contribuer à PouleyPwolu

Bienvenue. Une première contribution peut être un test, une correction de texte ou un exemple reproductible. Les échanges en français et en anglais sont bienvenus.

## Choisir un sujet

- [Trouver une première issue](https://github.com/nadsous/PouleyPwolu/issues?q=is%3Aopen%20label%3A%22good%20first%20issue%22) ou [proposer un sujet](https://github.com/nadsous/PouleyPwolu/issues/new/choose).
- Pour un problème d’interface, indique la version du navigateur, la largeur de la fenêtre, le zoom et la position de la barre. Masque les domaines privés sur les captures.
- Garde les identifiants, cookies, journaux MCP, données de profil et clés API hors des issues et des pull requests. Pour une faille, utilise le [signalement privé de GitHub](https://github.com/nadsous/PouleyPwolu/security/advisories/new). N’en publie pas les détails dans une issue.

## Tester sans compiler Firefox

Installe Git et Node.js 22.18 ou plus récent. Place-toi à la racine d’un clone de ton fork. Ces tests utilisent les modules natifs de Node.js.

```powershell
git switch -c test/ma-contribution
node --test scripts/test-usage.mjs scripts/test-mcp.mjs
```

Deux tests de navigation sont ignorés en l’absence du moteur. Pour les activer, décompresse le [ZIP Windows x64](https://github.com/nadsous/PouleyPwolu/releases/latest) et adapte le chemin.

```powershell
$env:POULEY_MCP = 'C:\Applications\PouleyPwolu\pouleypwolu-mcp.mjs'
node --test scripts/test-mcp.mjs
Remove-Item Env:POULEY_MCP
```

Cette commande teste le serveur du ZIP. Pour vérifier tes propres modifications du connecteur, utilise une copie de travail du navigateur extrait et remplace le script à côté de son exécutable. Les tests emploient des profils jetables et des serveurs HTTP locaux.

## Trouver le bon fichier

| Sujet | Point de départ |
| --- | --- |
| Barre, raccourcis et paramètres | [Interface](engine/extension/sidebar/app.js) et [styles](engine/extension/sidebar/styles.css) |
| Veille des onglets | [Règles](engine/extension/core/memory.js) et [tests](scripts/test-usage.mjs) |
| Projets et IA locale | [Éditeur](engine/extension/pages/projets.js) et [routines](engine/extension/core/routines.js) |
| Serveur MCP | [Connecteur](engine/pouleypwolu-mcp.mjs) et [tests](scripts/test-mcp.mjs) |
| Jeu sur la glace | [Physique](engine/extension/lib/glace.js) et [rendu](engine/extension/pages/glace.js) |

L’édition distribuée utilise [Gecko](docs/moteur-gecko.md#compiler). Après compilation, `python -B scripts/test-barre.py` vérifie les raccourcis et les écrans internes sur une copie temporaire. Pour les changements visuels, teste une fenêtre réduite, la navigation au clavier et la réduction des animations de Windows.

## Ouvrir une pull request

1. Fais un fork du dépôt officiel et une branche pour ton changement.
2. Limite la modification au sujet choisi. Indique les tests réussis, ignorés ou impossibles à exécuter. Ajoute une capture anonymisée pour un changement visuel.
3. Vérifie `git diff --check` et les fichiers à publier. Ouvre ta pull request vers `nadsous/PouleyPwolu:main`.

La [licence, article 2 bis](legal/LICENSE.txt) autorise les modifications pour préparer, tester et soumettre une pull request au dépôt officiel. Ne distribue pas de version modifiée, d’installateur ou d’archive compilée. Les licences des composants tiers restent applicables.

## English

Fork the official repository, create a branch, and run `node --test scripts/test-usage.mjs scripts/test-mcp.mjs` with Node.js 22.18 or newer. No npm install is needed. Two integration tests require the Windows build. English issues and pull requests are welcome. Link the issue, describe how to reproduce the change, and list the tests you ran. Never include private data.

The [license](legal/LICENSE.txt) permits changes to prepare, test and submit a pull request to the official repository. Do not redistribute modified builds. Third-party components retain their own licenses.
