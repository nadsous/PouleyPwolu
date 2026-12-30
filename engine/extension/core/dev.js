// Outils pour les développeurs : réglages en JSON (pouley.json), code source, rapport de
// la page en JSON, JavaScript du site, cache et données du site.
import { store, commands, runtime, current, findTab, activateTab, sendUi, openTab, setEnvironments, scheduleBroadcast } from './main.js';
import { DEFAULT_STATE } from './state.js';

const P = chrome.pouleyPrivate;

const chromeIdOf = (recId) => { const rt = runtime.get(recId); return rt && rt.chromeId != null ? rt.chromeId : null; };

// Valeurs possibles des réglages à choix.
const CHOICES = {
  theme: ['nads', 'light'],
  shieldLevel: ['off', 'standard', 'strict'],
  memoryMode: ['econome', 'equilibre', 'performance', 'perso'],
  newTabPosition: ['start', 'end', 'next'],
  sidebarPosition: ['left', 'right', 'top'],
  windowMaterial: ['acrylic', 'mica', 'none'],
};
const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

// pouley.json : chaque clé doit exister et garder son type ; les choix sont vérifiés.
function validate(next) {
  const errors = [];
  if (kind(next) !== 'object') return { errors: ['Le fichier doit contenir un objet { … }.'] };
  const defaults = DEFAULT_STATE.settings;
  const { SEARCH_ENGINES, AI_PROVIDERS, withCustomEngine } = self.PouleyConfig;
  withCustomEngine({ ...store.state.settings, ...next });
  const patch = {};
  for (const [k, v] of Object.entries(next)) {
    if (!(k in defaults)) { errors.push(`« ${k} » n’existe pas`); continue; }
    const want = kind(defaults[k]);
    if (want !== 'null' && kind(v) !== want) { errors.push(`« ${k} » doit être ${{ string: 'un texte', number: 'un nombre', boolean: 'true ou false', array: 'une liste', object: 'un objet' }[want] || want}`); continue; }
    if (CHOICES[k] && !CHOICES[k].includes(v)) { errors.push(`« ${k} » : ${CHOICES[k].join(', ')}`); continue; }
    if ((k === 'searchEngine' || k === 'searchEngine2') && !SEARCH_ENGINES[v]) { errors.push(`« ${k} » : ${Object.keys(SEARCH_ENGINES).join(', ')}`); continue; }
    if (k === 'ai' && !AI_PROVIDERS[v]) { errors.push(`« ai » : ${Object.keys(AI_PROVIDERS).join(', ')}`); continue; }
    if (want === 'number' && !Number.isFinite(v)) { errors.push(`« ${k} » doit être un nombre`); continue; }
    if (JSON.stringify(v) !== JSON.stringify(store.state.settings[k])) patch[k] = v;
  }
  return { errors, patch };
}

// Les réglages s'ouvrent dans un onglet : leurs boutons visent le dernier site affiché.
function targetId() {
  const recId = current();
  const isSettings = (id) => (findTab(id)?.rec.url || '').startsWith('pouley://reglages');
  if (!isSettings(recId)) return recId;
  let last = null;
  for (const [id, rt] of runtime) {
    const rec = findTab(id)?.rec;
    if (!rec || rt.chromeId == null || rt.asleep || !/^https?:/.test(rec.url)) continue;
    if (!last || (rec.lastActive || 0) > (last.lastActive || 0)) last = rec;
  }
  return last ? last.id : recId;
}

async function pageOf() {
  const recId = targetId();
  const chromeId = chromeIdOf(recId);
  const tab = chromeId != null ? await chrome.tabs.get(chromeId).catch(() => null) : null;
  if (!tab || !/^https?:/.test(tab.url || '')) {
    sendUi('toast', { text: 'Ouvre d’abord un site web.' });
    return null;
  }
  return { recId, tab, origin: new URL(tab.url).origin };
}

const failed = (title, err) => {
  console.error('[' + title + ']', err);
  sendUi('toast', { title, text: 'L’effacement a échoué ou n’est pas complet. Réessaie, ou redémarre PouleyPwolu.' });
};

// Ce que l'effacement touche au-delà de l'adresse affichée.
function sharedCookies({ hostname }) {
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.startsWith('[') || /^[\d.]+$/.test(hostname)) {
    return `Les cookies de ${hostname} sont communs à tous ses ports : tes autres serveurs locaux perdront aussi les leurs.`;
  }
  return 'Les cookies partagés avec le reste du domaine seront aussi effacés : tu devras sans doute te reconnecter.';
}

Object.assign(commands, {
  'settings.replace': async (next) => {
    // Les environnements appartiennent aux poulaillers : même fichier, autre rangement.
    const { environments, ...settings } = next && typeof next === 'object' ? next : {};
    const { errors, patch } = validate(Array.isArray(next) ? next : settings);
    const env = environments === undefined ? { errors: [], lists: [] } : self.PouleyEnv.fromJson(environments, store.state.poulaillers);
    errors.push(...env.errors);
    if (errors.length) return { errors, changed: 0 };
    const moved = env.lists.filter(([p, list]) => JSON.stringify(p.environments || []) !== JSON.stringify(list));
    for (const [p, list] of moved) setEnvironments(p, list);
    if (moved.length) { store.save(); scheduleBroadcast(); }
    const changed = Object.keys(patch).length + moved.length;
    if (Object.keys(patch).length) await commands['settings.set'](patch);
    return { errors: [], changed };
  },
  'dev.source': async () => {
    const p = await pageOf();
    if (p) openTab({ url: 'view-source:' + p.tab.url });
  },
  // Rapport de l'inspecteur (en-têtes, technos, cookies, charte…) affiché en JSON.
  'dev.report': async () => {
    const p = await pageOf();
    if (!p) return;
    const data = await commands.inspect(p.recId);
    await chrome.storage.session.set({ devJson: { title: 'Rapport · ' + new URL(p.tab.url).hostname, data } });
    openTab({ url: 'pouley://json' });
  },
  'dev.javascript': async () => {
    const p = await pageOf();
    if (!p) return;
    const now = await chrome.contentSettings.javascript.get({ primaryUrl: p.tab.url });
    const block = now.setting !== 'block';
    await chrome.contentSettings.javascript.set({ primaryPattern: p.origin + '/*', setting: block ? 'block' : 'allow' });
    await chrome.tabs.reload(p.tab.id);
    sendUi('toast', { text: (block ? 'JavaScript coupé sur ' : 'JavaScript remis sur ') + new URL(p.origin).hostname + '.' });
  },
  'dev.hardReload': async () => {
    const p = await pageOf();
    if (!p) return;
    let error = null;
    await P.clearSiteCache(p.tab.id, p.origin).catch((err) => { error = err; });
    await chrome.tabs.reload(p.tab.id, { bypassCache: true });
    if (error) failed('Vider le cache', error);
    else if (p.recId !== current()) sendUi('toast', { text: 'Cache de ' + new URL(p.origin).host + ' vidé, page rechargée.' });
  },
  'dev.clearSite': async () => {
    const p = await pageOf();
    if (!p) return;
    const site = new URL(p.origin);
    const ok = await P.confirm(p.tab.windowId, 'Effacer les données de ' + site.host + ' ?',
      'Cookies, stockage local, bases IndexedDB, caches et service workers de ' + p.origin + ' seront supprimés.\n\n' + sharedCookies(site), 'Effacer');
    if (!ok) return;
    try { await P.clearSiteData(p.tab.id, p.origin); } catch (err) { return failed('Données du site', err); }
    await chrome.tabs.reload(p.tab.id, { bypassCache: true });
    sendUi('toast', { text: 'Cookies, stockage et cache de ' + site.host + ' effacés.' });
  },
  'tab.devtools': async () => {
    const recId = targetId();
    const chromeId = chromeIdOf(recId);
    if (chromeId == null) return;
    if (recId !== current()) await activateTab(recId);
    try { await P.openDevtools(chromeId); } catch (err) {
      console.error('[outils de développement]', err);
      sendUi('toast', { text: 'Les outils de développement ne se sont pas ouverts. Essaie F12.' });
    }
  },
  // Mode adaptatif de Firefox : la même commande l'ouvre et le quitte.
  'tab.phone': async () => {
    const p = await pageOf();
    if (!p) return;
    if (p.recId !== current()) await activateTab(p.recId);
    try { await P.togglePhone(p.tab.id); } catch (err) {
      console.error('[mode téléphone]', err);
      sendUi('toast', { text: 'Le mode téléphone ne s’est pas ouvert. Essaie Ctrl+Maj+M.' });
    }
  },
  'tab.screens': async () => {
    const p = await pageOf();
    if (p) openTab({ url: 'pouley://ecrans?u=' + encodeURIComponent(p.tab.url) });
  },
});
