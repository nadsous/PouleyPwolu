<div align="center">

<img src="build/icon.png" alt="Poule jaune en pixel art" width="82">

# PouleyPwolu

**Un navigateur Windows pour organiser tes onglets et choisir ce que ton IA peut lire.**

Gecko · Extensions Firefox · Recherche IA · Ollama · MCP pour Codex et Claude Code

[![Dernière version](https://img.shields.io/github/v/release/nadsous/PouleyPwolu?label=version&color=FFE100&labelColor=111113)](https://github.com/nadsous/PouleyPwolu/releases/latest)
[![Téléchargements](https://img.shields.io/github/downloads/nadsous/PouleyPwolu/total?label=t%C3%A9l%C3%A9chargements&color=1565D8&labelColor=111113)](https://github.com/nadsous/PouleyPwolu/releases)
[![Windows 10 et 11](https://img.shields.io/badge/Windows-10%20%C2%B7%2011-3BB273?labelColor=111113&logo=windows)](https://github.com/nadsous/PouleyPwolu/releases/latest)
[![Basé sur Gecko](https://img.shields.io/badge/moteur-Gecko-EF3E36?labelColor=111113&logo=firefox&logoColor=white)](docs/moteur-gecko.md)
[![Gratuit](https://img.shields.io/badge/usage-gratuit-A66CFF?labelColor=111113)](legal/LICENSE.txt)

### [Télécharger pour Windows x64](https://github.com/nadsous/PouleyPwolu/releases/latest) · [Contribuer](CONTRIBUTING.md) · [In English](#in-english)

<img src="docs/captures/gecko-newtab.png" alt="Nouvel onglet avec une recherche DuckDuckGo, un sélecteur d’assistant et la barre verticale de PouleyPwolu" width="960">

</div>

## Essayer en trois minutes

1. Récupère le fichier Windows dont le nom finit par **-installateur.exe**, ou le **ZIP Windows x64** pour un essai sans installation. La version 0.1.12 sert à la migration des anciennes installations Electron. L’installateur actuel est non signé. Compare son empreinte avec celle de la release avant de l’exécuter.
2. Ouvre un onglet avec **Ctrl+T**. Tape `!p pourquoi la glace glisse-t-elle ?` pour interroger Perplexity. Les raccourcis `!gpt`, `!brave` et `!google` envoient la question au service correspondant. Le navigateur fonctionne aussi sans compte IA.
3. Sélectionne un passage, puis utilise le menu contextuel pour créer une fiche dans **Projets IA**. Relis le texte, ajoute ta tâche et choisis le mode de traitement.

| Pour travailler avec… | Ce que tu contrôles |
| --- | --- |
| [Ollama sur ton ordinateur](docs/mcp.md#ollama-sur-cet-ordinateur) | Choisis un modèle installé. Seule la fiche est envoyée au serveur local. Tu peux programmer une tâche quotidienne ou hebdomadaire. |
| [Codex ou Claude Code](docs/mcp.md#codex-et-claude-code) | Le connecteur MCP navigue dans un profil séparé. Tu peux partager une fiche pendant une heure et révoquer cet accès. Le client peut transmettre son contenu à son fournisseur. |
| Aucun assistant | Tes notes restent dans le profil. Tu peux importer du texte ou du Markdown et exporter ta fiche. |

Le partage crée une copie locale en clair accessible aux programmes de ton compte Windows. N’y mets aucun secret. Les services externes peuvent appliquer leurs propres quotas. [Consulter les protections et les limites du connecteur](docs/mcp.md).

![Fiche d’exemple et commandes de partage temporaire pour Codex et Claude Code](docs/captures/gecko-projets.png)

## Au quotidien

- **Organiser** les onglets par espace de travail, appelé « poulailler ». Imbrique des groupes et affiche jusqu’à trois pages côte à côte. **Ctrl+H** ouvre l’historique, **Ctrl+B** les marque-pages Firefox.
- **Réduire les interruptions** avec le bouclier silencieux. Le compteur reste accessible dans la barre. Règle les exceptions dans *Sons et alertes*.
- **Choisir la veille** dans *Performances*. Le mode équilibré attend une heure d’inactivité en temps normal et ne met en veille qu’un onglet à la fois. [Détails et limites](docs/moteur-gecko.md#veille-et-discrétion).
- **Ouvrir un [Nid](docs/moteur-gecko.md#nids-des-favoris)** avec la flèche d’un favori dans la barre latérale. Consulte les objets des messages Gmail, pilote la musique, retrouve une discussion ou passe d’un document à l’autre.
- **Lire autrement** depuis le clic droit ou la palette (**Ctrl+K**). Écoute un article avec les voix de Windows et prépare une file d’écoute. Traduis une page sans rien envoyer : Firefox télécharge la langue une fois, puis traduit sur ton PC.
- **Étudier une page** : surligne, prends des notes et prépare des fiches de révision pour Anki. Les explications demandent Ollama ou un autre [service d’IA](docs/services-ia.md). Tout le reste fonctionne sans.
- **S’inspirer d’un élément** : capture un bouton ou une carte sur fond transparent, puis copie son style pour l’assistant de ton choix ou ton propre code.
- **Garder des pages et des vidéos sous les yeux** avec **Ctrl+Maj+P**. Jusqu’à huit pages flottent au-dessus de ton travail. Range-les en un clic, en rangée, en colonne ou en grille, et règle leur transparence. [Tous les réglages](docs/moteur-gecko.md#superpositions).
- **Jouer hors ligne** depuis une erreur réseau ou *Nouvel onglet → Jouer*. Choisis entre la glissade sur le lac, le sauvetage de poussins, la moisson et la cavale. Les détails réseau et le bouton de nouvelle tentative restent accessibles.

| Modes de veille | La dernière traversée |
| --- | --- |
| ![Paramètres de veille et mémoire libre](docs/captures/gecko-legerete.png) | ![Glissade sur une erreur DNS avec un Nid Gmail de démonstration et des messages fictifs](docs/captures/gecko-glace.png) |

## Performances et configuration

Il faut Windows 10 ou 11 en 64 bits. PouleyPwolu consomme à peu près autant que Firefox, dont il partage le moteur. Edge reste plus économe.

| Navigateur | Mémoire avec 20 pages ouvertes |
| --- | --- |
| Edge 159 | 2,1 Go |
| Firefox 162 | 3,4 Go |
| **PouleyPwolu 0.3.6** | **3,5 Go** |

Médiane de trois essais, le 30 décembre 2026, sur un PC de 32 Go. [Méthode et limites](docs/moteur-gecko.md).

| Mémoire du PC | À quoi s’attendre |
| --- | --- |
| 2 Go | [Minimum de Firefox en 64 bits](https://www.firefox.com/firefox/system-requirements) : déconseillé |
| 4 Go | Quelques onglets, avec le mode économe |
| **8 Go** | **Recommandé** |
| 16 Go et plus | Confortable avec beaucoup d’onglets |

Ces repères sont des estimations, pas encore vérifiées sur des PC de 4 ou 8 Go. Quand la mémoire manque, les onglets inactifs sont déchargés. Tu as un petit PC ? [Raconte ton essai](https://github.com/nadsous/PouleyPwolu/issues/new/choose).

## PouleyPwolu, Ardia et Aside

Ce comparatif décrit des usages documentés le 24 décembre 2026. Aucune mesure de vitesse ou de mémoire n’a été réalisée entre ces trois navigateurs.

| Navigateur | Environnement | Comment l’assistant travaille |
| --- | --- | --- |
| **PouleyPwolu** | [Gecko sur Windows x64](docs/moteur-gecko.md) | [Profil MCP distinct](docs/mcp.md), partage explicite d’une fiche ou exécution locale avec Ollama. |
| [Ardia](https://ardia.dev/) | WebKit et Chromium sur Mac, éditions de développement pour Windows et Linux | [Le connecteur MCP](https://ardia.dev/cli/) peut travailler dans les sessions déjà ouvertes. |
| [Aside](https://aside.com/) | Windows et macOS | L’agent intervient sur les sites connectés et dans des applications du bureau. [L’offre gratuite](https://docs.aside.com/help/subscription.md) prévoit des crédits et jusqu’à trois routines actives. |

## Participer sur GitHub

Tu peux aider sans compiler Firefox. Essaie une version, décris un problème reproductible, améliore un guide ou ajoute un test JavaScript.

**[Premières contributions](https://github.com/nadsous/PouleyPwolu/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)** · [Guide de contribution](CONTRIBUTING.md) · [Signaler un problème ou proposer une idée](https://github.com/nadsous/PouleyPwolu/issues/new/choose) · [Compiler Gecko](docs/moteur-gecko.md#compiler)

Si PouleyPwolu t’est utile, une étoile sur GitHub aide les autres à le découvrir.

## In English

**PouleyPwolu is a privacy-focused Windows x64 browser built on Gecko.** The French interface includes vertical tabs, nested workspaces, split views, Firefox extensions and quiet tracker blocking. Run a project locally with Ollama or share one brief for an hour with Codex or Claude Code through the [MCP server](docs/mcp.en.md). Agent browsing uses a separate profile.

It can also read articles aloud, translate pages on your PC, turn highlights into study cards and keep a see-through page above your other windows. AI services are optional: bring your own key, or use local ones.

Requires 64-bit Windows 10 or 11; 8 GB of RAM recommended (estimate). With 20 pages open, version 0.3.6 used 3.5 GB, against 3.4 GB for Firefox and 2.1 GB for Edge.

[Download the Windows build](https://github.com/nadsous/PouleyPwolu/releases/latest) · [Start contributing](CONTRIBUTING.md#english) · [File an issue](https://github.com/nadsous/PouleyPwolu/issues/new/choose)

## Licence

PouleyPwolu est un logiciel propriétaire gratuit. La [licence, article 2 bis](legal/LICENSE.txt) autorise les modifications pour préparer une pull request au dépôt officiel. La redistribution d’une version modifiée reste interdite. Les [composants tiers](legal/THIRD_PARTY_NOTICES.txt) conservent leurs licences respectives.

[Documentation historique d’Electron](docs/electron.md)
