# PouleyPwolu — moteur Gecko (Firefox)

Depuis le 23 novembre 2026, PouleyPwolu est construit sur le moteur de Firefox (Gecko,
licence MPL-2.0), version Release (une nouvelle version toutes les 4 semaines). L'édition
Chromium est archivée dans la branche `moteur-chromium`.

Ce dépôt ne contient pas Firefox : il fige la version utilisée et garde ce que
PouleyPwolu y ajoute.

## Barre et assistants IA

Depuis la 0.3.2, Ctrl+H et Ctrl+J ouvrent ou retrouvent les onglets Historique et
Téléchargements dans la fenêtre courante. Ctrl+B bascule les marque-pages Firefox.
Les panneaux de Firefox et des extensions s’ouvrent à côté des onglets PouleyPwolu.
Ctrl+S masque la barre latérale sans fermer le panneau.

Ctrl+T et le bouton + ouvrent la page de recherche. Sous la recherche, **Ajouter un lien** crée une tuile vers un site (douze au plus). Survole une tuile pour la modifier ou la retirer, glisse-la pour la déplacer. L’icône vient d’un onglet ou d’un favori du même site. Sinon, une initiale s’affiche : aucun service d’icônes n’est contacté. Ctrl+K conserve la palette.

**Rapport de bug** : palette (Ctrl+K), « Signaler un bug sur cette page », puis **Démarrer**. La page se recharge ; reproduis le problème, entoure-le au stylo, puis **Terminer**. L’écran de relecture permet de retirer chaque ligne, de copier en Markdown, d’enregistrer un ZIP ou de préremplir une issue d’un dépôt ouvert. Un seul onglet est écouté, 5 minutes au plus, et rien n’est envoyé. Les valeurs des adresses et les secrets reconnus sont masqués, mais relis toujours : la capture montre la page telle quelle. Tests : `node --test scripts/test-rapport.mjs` et `python -B scripts/test-rapport.py`.

**Tailles d’écran** : palette (Ctrl+K) ou Paramètres → Développeurs. « Voir comme sur un téléphone » ouvre et quitte le mode adaptatif de Firefox. « Aperçu multi-écrans » montre la page à trois largeurs modifiables, avec défilement lié et capture en une image. Ce sont de vraies vues du navigateur : les protections du site restent en place. Test : `python -B scripts/test-ecrans.py`.

**Règles réseau** : palette (Ctrl+K) ou Paramètres → Développeurs. Bloque, redirige, ajoute ou retire un en-tête pour un seul site de départ, tous ports et sous-domaines compris. Une règle dure jusqu’à la fermeture, sauf avec « Garder ». Un témoin reste visible sur le site concerné, avec « Tout couper ». Le bouclier utilise les règles dynamiques de `declarativeNetRequest` en priorité 2 ; les règles réseau sont des règles de session en priorité 1 : le bouclier l’emporte toujours. Tests : `node --test scripts/test-regles.mjs` et `python -B scripts/test-regles.py`.

**Sessions séparées** : « Sessions » dans la palette (Ctrl+K) en crée une, puis clic droit sur un onglet → « Rouvrir dans une session ». Cookies, stockage et cache sont séparés ; l’adresse IP, l’historique, les mots de passe et les extensions restent communs. Un onglet éphémère reçoit une session jetable, effacée à sa fermeture ou au démarrage suivant. Test : `python -B scripts/test-sessions.py`.

**Lecteur de documents** (`pages/lecteur.html`) : les PDF et les documents du web s’y ouvrent tout seuls (`core/lecteur.js`, réglage « Ouvrir les documents dans PouleyPwolu »), même servis en pièce jointe. La navigation est arrêtée puis la page récupère le fichier avec `fetch`. Aussi : « Ouvrir un document » dans la palette, « Lire » dans les téléchargements, ou un fichier déposé sur la page. pdf.js reste en secours pour les cadres, les fichiers locaux et les envois par `POST` ; le bouton « Lecteur Firefox » y ouvre un PDF du web. Il lit les PDF, Word (`.docx`), OpenDocument (`.odt`, `.ods`), RTF, Excel (`.xlsx`), CSV et les fichiers texte. Les formules des tableurs ne sont pas calculées : seule la valeur enregistrée s’affiche, sur 10 000 lignes au plus. Tout se passe sur l’ordinateur : aucune image distante, macro ou objet incorporé n’est chargé, et les liens ne s’ouvrent qu’au clic. Les convertisseurs de `lecteur/` rendent un arbre simple, et `lecteur/vue.js` est le seul à créer des éléments, avec des balises et des styles en liste fermée. Les PDF ont leur propre moteur, `lecteur/pdf/`, sans pdf.js : analyse, filtres, déchiffrement, polices et dessin dans un Web Worker, arrêté si une page prend plus de 20 secondes. Pas encore pris en charge : polices Type 1, masques de transparence, JPEG 2000, JBIG2, fax et saisie dans les formulaires ; un bandeau le signale. Tests : `node --test scripts/test-lecteur.mjs` et `python -B scripts/test-lecteur.py`.

**Boîte à outils** : dans la palette (Ctrl+K) ou le nouvel onglet, `=` liste les outils : `=uuid`, `=date`, `=b64`, `=b64d`, `=url`, `=urld`, `=jwt`, `=sha256`, `=couleur`. Entrée copie le résultat. Tout est calculé par `lib/outils.js` ; une saisie d’outil, même fausse, n’est envoyée ni à un moteur ni à une IA. Tests : `node --test scripts/test-outils.mjs` et `python -B scripts/test-outils.py`.
Ctrl+E ouvre ou ferme l’assistant sélectionné dans les réglages. Maj+Entrée pose
une question à l’IA sélectionnée dans le nouvel onglet. Si un moteur IA est le
moteur principal, Ctrl+Entrée utilise le moteur classique de secours.
La recherche IA transmet la requête au fournisseur choisi. L’action de résumé
lui donne le domaine et le chemin, sans paramètres ni fragment. Évite de partager
une page dont le chemin est confidentiel. Le blocage de certains liens sensibles
peut aussi empêcher de résumer une page publique.

Pour afficher trois pages, crée une vue côte à côte, puis fais un clic droit sur
un autre onglet de la même fenêtre et choisis « Ajouter une troisième colonne ».
Les trois pages ont la même largeur.

Le [serveur MCP facultatif](mcp.md) travaille dans un profil séparé. Le journal des
accès est disponible dans les réglages IA ou Mots de passe.

Après compilation, `python -B scripts/test-barre.py` teste une copie temporaire de
Gecko sans modifier ton profil. La sonde vérifie le nouvel onglet, les panneaux,
la barre, le journal et les trois colonnes.

## Veille et discrétion

Depuis la 0.3.3, les trois modes n’imposent aucun nombre maximal de pages. La
veille traite au plus un onglet par minute, en commençant par le plus ancien.
Le mode équilibré attend une heure, l’économe 30 minutes et le mode performance
deux heures. Le délai personnalisé reste fixe. Zéro désactive la veille de
PouleyPwolu. Gecko ou Windows peuvent gérer séparément une pénurie de mémoire.

Trois mesures successives sous 8 % et sous 1 536 Mio de mémoire disponible
ramènent les délais à 20, 10 et 45 minutes respectivement. Le délai normal revient
à 12 % ou 2 048 Mio disponibles. Les favoris, onglets épinglés, affichés,
flottants, partagés, audibles ou marqués **Garder éveillé** sont exclus de la
veille automatique. Une saisie détectée dans le document principal le protège
jusqu’à la navigation. Certaines applications et les formulaires en iframe
peuvent échapper à cette détection. Utilise **Garder éveillé** pour une page
dont tu as besoin en permanence.

Les alertes du bouclier et les sons sont facultatifs. Les requêtes bloquées
restent consultables dans le rapport. Les demandes de notifications des sites
sont refusées par défaut, sans supprimer les autorisations existantes.

Pour les tests de veille, de dossiers et de routines, lance
`node --test scripts/test-usage.mjs`. Avec `POULEY_TEST_OLLAMA=1`, la sonde Gecko
teste également la détection et un POST sur le serveur local en demandant les
métadonnées d’un modèle, sans le charger.

## Superpositions

Une page sortie du navigateur (**Ctrl+Maj+P**), une vidéo détachée et la petite fenêtre ouverte
par un site (minuteur, appel) ont la même barre : transparence, réglages, retour au navigateur,
fermeture. Le bouton de réglages ouvre le panneau :

| Réglage | Effet |
| --- | --- |
| Taille, Place | Trois tailles ou la moitié de l’écran, neuf places. |
| Disposition | Rangée de gauche à droite, colonne à gauche ou à droite, deux côtés, grille. Elle se maintient : une nouvelle fenêtre y prend place, une fenêtre fermée ou réduite libère la sienne, et glisser une fenêtre change l’ordre. Choisir une taille ou une place à la main en sort. |
| Se faire oublier | Transparente au repos, nette au survol. |
| Clics au travers | La souris agit sur la fenêtre de derrière. La barre reste cliquable, et **Ctrl+Maj+P** depuis le navigateur reprend la fenêtre. |
| Barre fixe | Désactivée, la barre s’efface après deux secondes et revient avec la souris. |

Sans disposition, une nouvelle fenêtre se pose à côté des autres. Glissée près d’un bord ou d’une
autre superposition, elle s’y aligne ; lancée, elle part dans le coin visé. La place et la
transparence d’une page sont retenues par site. La palette (**Ctrl+K**, « Superpositions ») range,
réduit, réaffiche ou ramène toutes les fenêtres.

Code : `experiments/superpositions.sys.mjs` (barre, panneau, dispositions), `flottante.sys.mjs`
(fenêtre Windows), `rangement.sys.mjs` et `ressort.sys.mjs` (calculs). Tests :
`scripts/test-flottante.mjs`, `scripts/test-flottante.py`, `scripts/test-superpositions.py`.
Les deux derniers ouvrent de vraies fenêtres pendant une minute.

## Nids des favoris

Glisse un onglet dans les favoris, que la barre soit à gauche, à droite ou en haut. Clique sur son icône pour ouvrir le site ou sur la flèche pour ouvrir son **Nid** dans une bulle. Elle s’affiche au-dessus des onglets et de la page, sans rien déplacer. Un seul Nid reste ouvert. Utilise la flèche circulaire pour actualiser. Échap ou un clic ailleurs le ferme. Pour réorganiser les favoris, déplace leur icône.

| Favori | Contenu du Nid |
| --- | --- |
| Gmail | Expéditeur, objet et indicateur de lecture des 5 ou 10 premières lignes de la boîte de réception. Si un message est ouvert dans ce favori, le Nid montre la dernière liste affichée et propose de revenir à la boîte de réception. Dans **Paramètres → Barre des onglets → Messages Gmail**, choisis la taille de la liste. Une ligne sans identifiant de conversation ramène à la boîte de réception. |
| Claude, ChatGPT, Gemini | Conversation en cours puis premiers liens de discussion présents dans la navigation du site, dans son propre ordre. |
| Spotify, YouTube, YouTube Music, SoundCloud | Commandes de lecture selon le lecteur du site. Spotify peut aussi utiliser la session Spotify de Windows à la demande. Ce réglage se trouve dans **Sons et alertes**. La disponibilité du contenu dépend du service et des DRM. |
| GitHub, GitLab.com | Raccourcis vers le dépôt du favori, ses issues et ses demandes de fusion. |
| Google Docs, Sheets et Slides, Notion, Figma | Titres des onglets du même site dans le poulailler actif et dans les favoris. |

Le Nid s’ouvre sous son favori, avec l’icône du site et le nombre de messages non lus. Gmail affiche une pastille par expéditeur et un point bleu sur les messages non lus. Les discussions marquent la conversation **En cours**. Spotify et YouTube affichent la pochette et un égaliseur pendant la lecture. Les Nids lisent le favori lui-même. S’il est en veille, ouvrir le Nid de Gmail ou d’une discussion le recharge en arrière-plan, ce qui contacte le site. Un lecteur de musique en veille n’est réveillé que par le bouton **Réveiller**. Rien n’est réveillé sans ton clic. Les Nids fonctionnent sans envoyer les aperçus à une IA ni les ajouter à l’historique. Le connecteur MCP ne peut pas les consulter. Les aperçus de messagerie et de discussions sont lus à la demande dans la page déjà chargée et disparaissent à la fermeture du Nid. Seule la dernière liste de Gmail reste en mémoire dans sa propre page, jusqu’à son rechargement ou sa mise en veille. Leur disponibilité dépend de la structure du site et de la session ouverte. Un clic pour ouvrir un contenu ou lancer la lecture peut contacter le site concerné. Pour tester la bulle et le réveil avec un faux Gmail local : `python -B scripts/test-nids.py`. Désactive **Nids des favoris** dans **Barre des onglets** pour retirer les flèches. L’aperçu au survol est un réglage distinct.

## Mémoire

Mémoire privée de tous les processus du navigateur, avec les 20 pages de `bench/sites.txt`, un profil vierge et 90 secondes d’attente. Médiane de trois essais, le 30 décembre 2026.

| Navigateur | Version | Médiane | Min – max | Processus |
| --- | --- | --- | --- | --- |
| Edge | 159.0.4402.78 | 2 059 Mo | 1 919 – 2 081 | 36 |
| Firefox | 162.0.2 | 3 398 Mo | 3 358 – 3 442 | 40 |
| PouleyPwolu | 0.3.6 (Gecko 162.0.2) | 3 519 Mo | 3 230 – 3 544 | 37 |

PouleyPwolu est au niveau de Firefox : 4 % de plus en médiane, avec des plages qui se recouvrent. Edge utilise environ 40 % de moins que les deux navigateurs Gecko. PouleyPwolu ouvre en plus son onglet d’accueil sur un profil vierge.

Machine : Windows 11 Pro (10.0.26300), 31 Go de RAM. Elle n’était pas entièrement au repos : un autre PouleyPwolu y était ouvert, non compté. Chrome et Brave, absents de la machine, n’ont pas été mesurés. Pour refaire la série : `powershell -File bench\ram.ps1 -Browser pouley,edge,firefox -Runs 3`.

### Mesurer un seul changement

Avant de fusionner un changement qui touche aux pages ou au réseau, lance `powershell -ExecutionPolicy Bypass -File bench\ab.ps1`. Le script compare, avec le même moteur compilé, Gecko sans l’extension, la référence (`-Reference origin/main`) et ton dossier de travail. Les essais sont entrelacés et sans fenêtre. Tout se passe dans des copies. L’ordre change à chaque essai. Compter environ 15 minutes sur les vrais sites. Une différence n’est sûre que si les plages ne se touchent pas.

Les publicités d’un vrai site changent d’un essai à l’autre et cachent les petits écarts. `-Local` les remplace par 12 pages toujours identiques, servies par l’ordinateur (`bench/pages.py`) : avec `-Runs 5 -Wait 20 -Local`, compter environ 10 minutes. `-Only avant,apres` ne mesure que ces variantes.

Mesures de la 0.4.1, le 1er janvier 2027, même PC que plus haut. « Avant » est la 0.4.0. Mémoire privée en médiane, minimum et maximum entre parenthèses.

| Pages | Firefox sans l’extension | Avant | Après |
| --- | --- | --- | --- |
| 12 pages locales, 5 essais : mémoire | 417 Mo (412 à 440) | 488 Mo (469 à 501) | 461 Mo (454 à 485) |
| 12 pages locales, 5 essais : processeur | 19,8 s (16,1 à 23) | 25,8 s (18,5 à 29,6) | 22,6 s (17 à 25,4) |
| Vrais sites, 3 essais : mémoire | 2 623 Mo | 2 772 Mo | 2 769 Mo |
| Vrais sites, 3 essais : processeur | 158 s | 249 s | 264 s |

Sur les pages locales, la mémoire baisse à chacun des 5 essais, de 27 Mo en médiane, mais les plages se touchent encore. Le PC servait à autre chose pendant la mesure : l’écart de processeur est indicatif. Sur les vrais sites, aucun gain n’est visible.

### Ce qui ne tourne plus

- **Visionneuse JSON** : chargée seulement dans une page servie en JSON ou en texte, et dans les fichiers `.json`, `.jsonl`, `.ndjson`, `.geojson`, `.har`, `.map`, `.webmanifest`, `.txt` et `.log` de l’ordinateur.
- **Masquage** : son script n’est enregistré que pour les sites où tu as masqué un élément.
- **Rapport de vie privée** : l’extension n’est réveillée que pour la page elle-même et pour les traqueurs connus. Les domaines tiers, les appels d’API et les cookies sont lus à l’ouverture du rapport. Firefox garde 250 ressources par cadre : au-delà, le rapport dit que sa liste est incomplète. Les en-têtes des appels d’API ne sont lus que pendant que l’inspecteur est ouvert.
- **Compteur de plumes et badges des extensions** : leurs minuteurs s’arrêtent quand aucune fenêtre du navigateur n’est devant.
- **Fonctions de Firefox sans bouton dans PouleyPwolu** : détection du mode lecture, moteur d’IA, aperçu des liens par IA, groupes d’onglets « intelligents », captures, aperçu au survol des onglets, temps passé sur les pages, météo, sauvegarde de profil et classement des recherches. Pour en réactiver une, cherche son réglage dans `about:config` : la liste est à la fin de `engine/prefs/pouleypwolu.js`.

## Plusieurs fenêtres

Depuis la 0.3.5, l’état n’est sérialisé qu’une fois pour toutes les barres. Il n’est pas renvoyé s’il n’a pas changé. Une barre ne se redessine qu’une fois par image, et pas du tout tant que sa fenêtre est recouverte ou réduite. Elle se met à jour dès que la fenêtre réapparaît. Firefox ne réveille plus l’extension pour les changements d’onglet qu’elle n’utilise pas. Les écritures de l’état sont regroupées : au plus une toutes les 3 secondes pendant un chargement. La session de Firefox est enregistrée toutes les 30 secondes au lieu de 15.

Mesure sans fenêtre visible avec `python -B scripts/bench-fenetres.py` (moteur 162.0.2, dix fenêtres, 28 onglets, 400 changements de titre, moyenne de deux passages). Sans fenêtre visible, aucune barre n’est recouverte : le gain réel est plus grand.

| | 0.3.4 | 0.3.5 |
| --- | --- | --- |
| Dessins des barres | 1 525 | 335 |
| Temps de dessin cumulé | 3,4 s | 0,74 s |
| Retard moyen de l’arrière-plan | 24,8 ms | 5,4 ms |
| Durée de la série | 13,1 s | 5,4 s |

## Erreurs réseau et jeu

Une erreur DNS, une perte de réseau, un délai dépassé ou une connexion refusée peut afficher **Les jeux du poulailler** dans une fenêtre normale. Le jeu reste immobile avant le lancement. **Détails** révèle la page de diagnostic de Gecko. **Réessayer** recharge la page. Si l’adresse est `localhost`, `*.localhost`, `127.0.0.0/8` ou `[::1]`, une page dédiée attend le retour du serveur : elle teste seulement le port demandé, chaque seconde puis de moins en moins souvent, et recharge la page quand il répond. Elle s’arrête si l’onglet est masqué. Une page envoyée par un formulaire, ou une partie lancée avec **Jouer en attendant**, n’est jamais rechargée sans ton clic. Test : `python -B scripts/test-serveur-local.py`. Les avertissements de certificat, les réponses HTTP comme une erreur 404, les fenêtres privées et les sessions MCP conservent leur traitement d’origine.

Pour jouer sans attendre une panne, ouvre **Nouvel onglet → Jouer**. Le jeu proposé suit la saison. Les quatre restent disponibles toute l’année. Les flèches déplacent Pouley et P met la partie en pause. Les records sont locaux.

- **Glissade** propose un seul renard à la fois durant les 25 premières secondes. Espace fait sauter, même avec une pression légèrement avant l’atterrissage. L’œuf protège, le cristal ralentit les renards, la plume allonge les sauts et le maïs fait faire demi-tour aux renards.
- **Au nid** donne 45 secondes pour ramener les poussins au centre du pré.
- **Moisson** donne 45 secondes pour attraper le maïs dans le panier en évitant les cailloux.
- **La cavale** reprend la poursuite à travers dix décors. Espace déclenche un sprint.

## Organisation

| Chemin | Rôle |
| --- | --- |
| `engine/mozconfig` | Réglages de compilation (nom, marque, sans télémétrie ni rapport de plantage) |
| `engine/prefs/pouleypwolu.js` | Réglages par défaut (vie privée, interface, Mica) |
| `engine/extension/` | Extension intégrée : barre, poulaillers, bouclier, inspecteur, stylo… |
| `engine/extension/core/gecko.js` | Recrée pour Firefox les API de Chromium dont l'extension se sert |
| `engine/extension/experiments/` | API privée `pouleyPrivate` (droits du navigateur) |
| `engine/installateur/` | Fenêtre d'installation PouleyPwolu |
| `scripts/make-iconoir.js` | Copie les icônes Iconoir (MIT) dans `lib/icons.js` |

La compilation se fait hors du dépôt, dans `C:\pwff` (sources de Firefox 162.0.2 dans
`C:\pwff\src`, ou le dossier de la variable `POULEY_WORK`). Il faut environ 40 Go libres.

## Préparer la machine (une fois)

1. Installer [MozillaBuild](https://ftp.mozilla.org/pub/mozilla/libraries/win32/MozillaBuildSetup-Latest.exe)
   dans `C:\mozilla-build`, et Python 3 avec Pillow (`pip install pillow`).
2. Installer les outils de compilation de Mozilla (clang, Rust…, dans `~\.mozbuild`) :
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -Etape bootstrap
   ```
   Le premier passage calcule longuement la liste des outils : laisser faire.

`mach` est lancé depuis Windows par `scripts\mach.cmd`, pas depuis le shell de
MozillaBuild, qui entre en conflit avec Git Bash.

## Compiler

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -Etape build     # ~1 h la première fois
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -Etape package   # zip + installateur du moteur
powershell -ExecutionPolicy Bypass -File scripts\package.ps1                # installateur PouleyPwolu
```

`build.ps1` relance toujours `scripts\prepare.py` : il télécharge les sources si besoin
(empreinte SHA-256 vérifiée), crée la marque, copie l'extension intégrée et `mozconfig`.
L'installateur et le zip arrivent dans `release\moteur`. Première compilation sur la
machine de Nads (22 cœurs) : 65 min.

### Essayer une modification de l'extension (sans recompiler Firefox)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\essai.ps1 -Extension   # profil d'essai neuf
powershell -ExecutionPolicy Bypass -File scripts\capture.ps1            # capture de la fenêtre
```

`essai.ps1 -Extension` recopie `engine\extension` dans `dist\bin` puis lance le navigateur ;
la console (erreurs JavaScript) est dans `C:\pwff\essai-console.txt` et `essai-erreurs.txt`.
Ne pas utiliser `mach build faster` : sous Windows il remplace les fichiers par des liens
symboliques que Firefox ne lit pas (l'arrière-plan de l'extension ne démarre plus).

À savoir :
- Firefox ne donne les API privées (`experiment_apis`) qu'à l'espace `browser.*` :
  `core/gecko.js` les recopie sous `chrome.pouleyPrivate`.
- Windows enregistre le navigateur sous `Firefox-<empreinte>` (nom affiché : PouleyPwolu) ;
  ses liens s'appellent `FirefoxURL-<empreinte>`. L'installateur retrouve la bonne clé par
  le chemin de `pouleypwolu.exe`.

### Tester les raccourcis et les panneaux

Après compilation, `python -B scripts/test-barre.py` lance une copie temporaire de
Gecko sans fenêtre et simule les raccourcis avec les outils de test de Firefox.
Le test vérifie les onglets Historique et Téléchargements, les marque-pages,
le survol de la barre masquée et les changements de position. Il laisse les
profils existants et le navigateur en cours intacts.

### Tester les outils développeurs

`python -B scripts/test-dev.py` ouvre deux serveurs locaux dans un profil jetable. Le test
vérifie que « Vider le cache » et « Effacer les données du site » ne touchent que le site
visé, qu’un échec est annoncé et que les outils de développement s’ouvrent. Lance les
recettes Gecko l’une après l’autre.

L’effacement porte sur l’adresse exacte, port compris. Les cookies ignorent le port : ceux de
`localhost` sont communs à tous les serveurs locaux, et la confirmation le rappelle.

### Tester la barre sur un petit écran

`python -B scripts/test-barre-etroite.py [dossier]` mesure la barre à 200, 264 et 380 px, en
1366 × 768 et en 1920 × 1080 à 150 %, avec des onglets fictifs. Le test vérifie que le domaine
reste lisible, qu’aucun onglet n’en recouvre un autre, que tous les favoris sont visibles et
que le menu **…** et les flèches des Nids fonctionnent. Il garde les captures si tu donnes un dossier.

## Compiler gratuitement sur GitHub

Onglet **Actions** → **moteur-windows** → **Run workflow**, ou pousser un tag
`moteur-<version>`. L'installateur et le zip arrivent dans l'artefact
`pouleypwolu-windows`. Pour publier : `node scripts/release-moteur.js <version> --windows <n° d'exécution>`.

## Mettre à jour Firefox

Changer `firefox`, `url` et `sha256` dans `engine/source.lock.json` (empreintes :
`https://archive.mozilla.org/pub/firefox/releases/<version>/SHA256SUMS`), puis recompiler.

## Feuille de route

1. **Première version qui tourne** (fait le 23/11/2026) : marque PouleyPwolu (nom, icônes), scripts de
   préparation et de compilation, extension intégrée chargée, barre à gauche ou à droite.
2. **Installateur et mises à jour** (publiés) : installateur Windows, publication sur les releases
   GitHub, passage proposé aux utilisateurs de la version Electron (0.1.11).
3. **Compilation gratuite sur GitHub** (workflow Windows).
4. **Parité avec l'édition Chromium** : barre en haut, aperçu des favoris, contrôles de la
   musique de Windows, import des données de la version Electron, installation des
   extensions depuis addons.mozilla.org dans la barre.
5. **Fenêtre Tor** (comme la « fenêtre privée avec Tor » de Brave) — faite et vérifiée (check.torproject.org) : page
   `pages/tor.html`, API `openTorWindow` / `torStatus` / `stopTor` dans
   `experiments/parent.js`, `tor.exe` ajouté par `scripts/prepare.py` (version et empreinte
   dans `engine/source.lock.json`). Tant qu'une fenêtre Tor est ouverte, **toutes** les
   fenêtres privées passent par Tor.
   - ponts pour les réseaux qui bloquent Tor : Snowflake, obfs4 intégré ou pont personnalisé
     (obfs4, WebTunnel, meek), choisis sur la page Tor. `lyrebird.exe` et `pt_config.json`
     viennent de la même archive vérifiée. Les lignes collées sont validées par
     `experiments/ponts.sys.mjs` et restent dans le profil. Tests : `node --test scripts/test-ponts.mjs`
     et, avec Internet, `python -B scripts/test-ponts.py snowflake` puis `obfs4` ;
   - `tor.exe` du Tor Project (BSD-3) fourni avec PouleyPwolu, lancé seulement à
     l'ouverture d'une fenêtre Tor (barre de connexion), arrêté à sa fermeture ;
   - port SOCKS libre choisi à chaque démarrage et dossier `tor` dans le dossier local du
     profil : deux PouleyPwolu peuvent ouvrir Tor en même temps. Si Tor s'arrête, ses fenêtres
     ne chargent plus rien. Rien n'y part en direct, même `localhost` ou un site de la liste
     « Pas de proxy pour » : ces adresses sont refusées. Test avec un faux Tor local : `python -B scripts/test-tor.py` ;
   - seul le trafic de cette fenêtre passe par Tor (proxy SOCKS, DNS compris : les sites
     `.onion` fonctionnent), le reste de la navigation garde sa vitesse ;
   - dans cette fenêtre : protection contre l'empreinte (`resistFingerprinting` des
     fenêtres privées), WebRTC coupé, rien de gardé à la fermeture ;
   - raccourci (Ctrl+Maj+N) et bouton dans la barre ;
   - avertissement clair : moins anonyme que le Tor Browser ;
   - `tor.exe` mis à jour automatiquement à chaque version de PouleyPwolu.
6. **Mémoire** : mesurée avec `bench\ram.ps1` contre Edge et Firefox (voir « Mémoire »). Reste à
   mesurer Chrome et Brave, et à réduire l'écart avec Edge.
7. **macOS et Linux.**

## Licences

Firefox est sous licence MPL-2.0 : les fichiers de Firefox modifiés restent sous MPL-2.0,
le reste de PouleyPwolu garde sa licence. Iconoir est sous licence MIT, Tor sous BSD-3 (licences de `lyrebird.exe` dans `tor\LICENSE-lyrebird.txt`).
« Firefox » et « Mozilla » sont des marques de la Mozilla Foundation : PouleyPwolu ne les
utilise pas comme nom de produit et n'est pas affilié à Mozilla.
Le nom et le logo PouleyPwolu appartiennent à Nadir Tounsi (Nads).
