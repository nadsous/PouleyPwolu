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
$env:POULEY_MCP = 'C:\pwff\src\firefox-160.0.1\obj-pouleypwolu\dist\bin\pouleypwolu-mcp.mjs'
node --test scripts/test-mcp.mjs
```

La première commande teste le protocole et les refus. La seconde ajoute les essais de lecture, pause, consentement et filtrage sur des sites locaux temporaires.
