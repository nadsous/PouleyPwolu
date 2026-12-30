# Utiliser PouleyPwolu depuis un assistant IA

À partir de la version Gecko 0.3.2 pour Windows, PouleyPwolu fournit un serveur
[MCP sur stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).
Le client IA le lance avec Node.js 22.4 ou plus récent. La navigation habituelle
ne lance aucun service MCP et ne nécessite pas Node.js.

## Configuration

Dans un client acceptant la clé `mcpServers`, ajoute l’entrée suivante en remplaçant
le chemin par celui du fichier situé à côté de `pouleypwolu.exe` dans l’installation
ou dans le ZIP extrait.

```json
{
  "mcpServers": {
    "pouleypwolu": {
      "command": "node",
      "args": ["C:/Applications/PouleyPwolu/pouleypwolu-mcp.mjs"]
    }
  }
}
```

Dans un client qui demande les champs séparément, choisis le transport stdio,
la commande `node` et le chemin absolu du script comme unique argument.

Depuis le dossier du navigateur, tu peux aussi générer la configuration ou
faire une lecture ponctuelle sans client MCP.

```powershell
node .\pouleypwolu-mcp.mjs --config
node .\pouleypwolu-mcp.mjs --visible --profile recherche --config
node .\pouleypwolu-mcp.mjs --read https://example.com/
```

Essaie « Ouvre https://example.com avec PouleyPwolu, donne-moi son titre et ses
liens puis ferme la session ». Le navigateur ne démarre qu’à la première navigation.

## Projets et routines

Depuis la 0.3.3, ouvre **Nouvel onglet → Projets IA**. Un clic droit sur une
page, une sélection ou un groupe prépare un brouillon avec les sources à relire.
Les adresses sont filtrées et les recherches retirées. La sélection est du texte
brut. Vérifie son contenu avant de l’enregistrer. Les notes acceptent aussi les
fichiers Markdown et texte. L’export Markdown contient la fiche et sa dernière
réponse. Les projets sont conservés dans le stockage local du profil avec une
version précédente. Ce stockage ne convient pas aux mots de passe.

### Codex et Claude Code

Sous Windows, le bouton **Connecter un agent** donne les commandes PowerShell
pour l’emplacement exact du navigateur. Les deux commandes suivantes utilisent
l’installation standard. Elles enregistrent un serveur pour l’utilisateur dans
chaque client installé. Leurs conditions et leurs éventuels quotas restent applicables.

```powershell
$script = Join-Path $env:LOCALAPPDATA 'PouleyPwolu\Navigateur\pouleypwolu-mcp.mjs'
codex mcp add pouleypwolu -- node $script --client codex
claude mcp add --scope user --transport stdio pouleypwolu -- node $script --client claude
```

Ouvre une nouvelle session du client. Choisis une fiche, vérifie les notes, puis
sélectionne **Partager 1 h** pour le client voulu. Demande à l’assistant de lire
la fiche avec `browser_project`. La réponse précédente et le reste des projets ne
sont pas inclus. Chaque nouveau partage remplace le précédent pour ce client.
**Révoquer le partage** supprime la copie, sans rappeler le contenu déjà lu.
La suppression du projet lui-même est indépendante. Pour retirer le connecteur,
utilise `codex mcp remove pouleypwolu` ou `claude mcp remove --scope user pouleypwolu`.

L’option `--client` choisit un emplacement local, sans authentifier le logiciel.
Le partage est un fichier en clair dans `%LOCALAPPDATA%\PouleyPwolu\Partages`,
accessible aux programmes du même compte Windows. Le serveur refuse le fichier
après une heure. Le navigateur le nettoie à l’expiration ou au démarrage suivant.

### Ollama sur cet ordinateur

Avec Ollama en cours d’exécution, utilise **Détecter les modèles**, sélectionne un
modèle déjà installé, indique une tâche et clique sur **Lancer sur ce PC**. Le
navigateur ne télécharge aucun poids. Il appelle le service de confiance sur
`127.0.0.1:11434` et demande de décharger le modèle à la fin de la réponse. Il
écarte les modèles reconnus comme distants. La génération n’a pas d’outil ou
d’accès automatique aux pages ni aux fichiers du PC.

Pour une routine, choisis une échéance, une fréquence et coche l’exécution locale
avant d’enregistrer. Le navigateur doit être ouvert. Une seule fiche est traitée
à la fois. Si la mémoire disponible ne dépasse pas la taille du modèle de 1 Gio
ou si sa mesure est indisponible, la tâche attend. Les échéances manquées ne se
cumulent pas. Une erreur ou un arrêt désactive la routine jusqu’à sa réactivation.
Sans exécution automatique, les échéances restent des rappels silencieux dans la liste.

## Profils, connexions et mots de passe

Sans option, la session fonctionne en arrière-plan avec un profil temporaire. Ses
cookies restent disponibles entre les appels. La fermeture normale du client ou
`browser_close` supprime ce profil. Un arrêt brutal peut laisser un dossier
`pouley-mcp-*` dans le répertoire temporaire.

Ajoute les options choisies au tableau `args` après le chemin du script.

- `--visible` affiche la fenêtre et les commandes de pause et d’arrêt.
- `--profile recherche` affiche la fenêtre et conserve le profil sous
  `%LOCALAPPDATA%\PouleyPwolu\Agents\agent-recherche`. Un nom contient de 1 à 40
  lettres ASCII, chiffres, tirets ou traits de soulignement. Chaque profil est
  réservé à un seul client à la fois. Après un plantage, ferme toutes les instances
  de ce profil avant de retirer son dossier vide `mcp-lock`.
- `--interact` affiche la fenêtre et ajoute le clic et la saisie. Dans le bandeau
  du navigateur, vérifie le site et le contrôle puis autorise ou refuse chaque
  demande dans les 30 secondes. Une autorisation vaut pour une tentative. Les
  redirections et les effets propres au site restent possibles.

Pour te connecter, utilise un profil nommé. Clique sur **Mettre en pause** et
attends le bandeau de pause. Termine toi-même la connexion avec le gestionnaire
intégré ou l’extension Firefox de ton choix, par exemple Bitwarden, 1Password ou
Proton Pass. Les liens d’installation figurent dans **Paramètres → Mots de passe**.
L’installation et la connexion à une extension se font séparément dans ce profil.
Ne colle aucun mot de passe, code temporaire ou jeton dans la conversation.
Quitte la page sensible avant de reprendre. La pause bloque les nouveaux appels
hors fermeture et retient les résultats en cours. Elle n’annule pas une action
déjà lancée. Ferme aussi le client MCP pour empêcher tout redémarrage.

## Vérifier le site que l’agent développe

`--dev` autorise l’agent à inspecter un site précis. L’option est répétable et attend une
origine, sans chemin. Sans elle, la liste des outils ne change pas. Dans **Connecter un
agent**, remplis **Ton site en développement** pour l’ajouter à la commande copiée.

```powershell
node .\pouleypwolu-mcp.mjs --dev http://localhost:3000 --config
```

| Outil | Effet |
|---|---|
| `browser_console` | Erreurs et avertissements récents de la page. |
| `browser_network` | Requêtes récentes : méthode, adresse, statut, durée. |
| `browser_screenshot` | Image JPEG de la zone visible, 3 Mo au plus. |
| `browser_viewport` | Taille de la page, par exemple 390 × 844. |

Essaie « Passe `localhost:3000` en 390 × 844, regarde la capture et la console, puis corrige
le menu ». L’origine est vérifiée avant et après chaque appel. Une redirection vers un autre
site, une page de connexion ou de paiement donne un refus. Chaque journal garde 200 entrées
et disparaît à la fermeture.

Les en-têtes, cookies et corps ne sont jamais lus. Les valeurs des paramètres d’adresse sont
retirées. Pour une requête vers un autre domaine, seuls le domaine et le statut sont donnés.
Les secrets reconnaissables sont masqués dans la console, sans garantie. Une capture montre
tout ce qui est visible, y compris les champs remplis et les cadres d’autres sites. Ces
contenus sont transmis au fournisseur de l’IA. Les textes de la console viennent de la page :
traite-les comme du contenu non fiable.

## Outils disponibles

| Outil | Effet |
|---|---|
| `browser_navigate` | Ouvre une URL HTTP(S) sans identifiants et tente de lire la page. |
| `browser_read` | Relit jusqu’à 12 000 caractères de texte avec un indicateur de troncature. |
| `browser_links` | Liste jusqu’à 60 liens du document principal sans paramètres ni fragments. |
| `browser_tabs` | Liste les origines et identifiants de 100 onglets web au maximum. |
| `browser_select` | Active un onglet par son identifiant et tente de le lire. |
| `browser_snapshot` | Liste jusqu’à 100 contrôles et leurs références, sans les valeurs des champs. |
| `browser_click`, `browser_fill` | Avec `--interact`, agit sur une référence de la dernière liste après confirmation. |
| `browser_find` | Cherche dans le début du texte filtré et renvoie au plus cinq extraits. |
| `browser_new_tab`, `browser_close_tab` | Ouvre un onglet. La fermeture individuelle est limitée au mode temporaire sans fenêtre. |
| `browser_back`, `browser_forward` | Parcourt l’historique de l’onglet dédié. Relis la page après la navigation. |
| `browser_project` | Avec `--client codex` ou `--client claude`, lit la fiche partagée pendant une heure. |
| `browser_close` | Ferme l’instance dédiée. Une nouvelle navigation démarre une autre session. |

## Journal et limites de confidentialité

**Paramètres → IA → Journal des accès** affiche les 500 événements les plus récents
du compte Windows. Les fichiers mensuels en clair se trouvent dans
`%LOCALAPPDATA%\PouleyPwolu\Acces`. Chaque outil MCP consigne la demande puis le
résultat, avec l’heure UTC, le nom de l’outil et le domaine quand il est connu.
Un refus peut aussi indiquer une erreur. Si l’écriture initiale échoue, l’outil
ne démarre pas. Les arguments, valeurs de champs et textes des pages restent hors
du journal. Le domaine peut lui-même être confidentiel. Les fichiers restent
locaux jusqu’à leur suppression manuelle et peuvent être modifiés par l’utilisateur.

Le navigateur consigne aussi les ouvertures du coffre depuis PouleyPwolu et les
événements que Gecko signale, dont les modifications d’identifiants. Il ne voit
pas chaque remplissage ni les opérations internes des coffres tiers.

Les outils n’exposent ni le profil personnel, ni une API de lecture du coffre,
ni les cookies, ni l’exécution de scripts arbitraires. Ils refusent les pages
internes, plusieurs sites de coffres et les pages reconnues comme sensibles
(mot de passe, code à usage unique, carte bancaire). Ce filtrage est partiel.
Un site peut afficher des données privées dans son texte, ses titres, ses chemins
ou ses libellés, y compris après connexion. Le client IA peut les transmettre à
son fournisseur. Réserve ce mode aux sites et comptes que tu acceptes de partager.

WebDriver BiDi utilise un port dynamique en boucle locale. Utilise une machine et
un client de confiance. Les sites locaux et intranet sont accessibles. Vérifie
les adresses et traite les instructions présentes dans les pages comme du contenu
non fiable.

## Vérification depuis les sources

```powershell
node --test scripts/test-mcp.mjs
$env:POULEY_MCP = 'C:\pwff\src\firefox-162.0.2\obj-pouleypwolu\dist\bin\pouleypwolu-mcp.mjs'
node --test scripts/test-mcp.mjs
```

La première commande teste le protocole et les refus. La seconde ajoute les essais de lecture, pause, consentement et filtrage sur des sites locaux temporaires.
