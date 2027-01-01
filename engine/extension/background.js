// PouleyPwolu : extension intégrée au navigateur (module intégré de Firefox, installé
// avec lui dans browser/extensions/pouleypwolu). Elle ne peut pas être désinstallée.
// Le cœur (core/main.js) reprend la logique de la version Electron.
// core/gecko.js d'abord : il recrée les API de Chromium dont les autres modules se servent.
import './core/gecko.js';
import './core/main.js';
import './core/inspect.js';
import './core/audit.js';
import './core/system.js';
import './core/tools.js';
import './core/masquage.js';
import './core/inspiration.js';
import './core/ecoute.js';
import './core/traduire.js';
import './core/etude.js';
import './core/features.js';
import './core/dev.js';
import './core/json.js';
import './core/lecteur.js';
import './core/shortcuts.js';
import './core/repo.js';
import './core/rapport.js';
import './core/regles.js';
import './core/sessions-page.js';

// La barre PouleyPwolu remplace la barre d'onglets : core/layout.js la place dans
// chaque fenêtre normale (à gauche, à droite ou en haut, masquée ou non).
import './core/layout.js';
import './core/routines.js';
