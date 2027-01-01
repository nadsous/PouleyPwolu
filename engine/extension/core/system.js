// Réglages « Performances », « Données » et « À propos » dans Chromium : mémoire,
// effacement des données, navigateur par défaut, mises à jour.
import { store, commands, runtime, findTab, scheduleBroadcast, sendUi, snapshotExtra, openTab, ready } from './main.js';
import { clearListening } from './ecoute.js';

const S = () => store.state.settings;
const P = chrome.pouleyPrivate;
const REPO = 'nadsous/PouleyPwolu';

// Navigateur par défaut : « default », « available » ou null (inconnu). Revérifié quand
// on revient dans PouleyPwolu (après le réglage de Windows, par exemple).
snapshotExtra.defaultBrowser = null;
function setDefaultState(state) {
  const next = state === 'default' || state === 'available' ? state : null;
  if (next !== snapshotExtra.defaultBrowser) { snapshotExtra.defaultBrowser = next; scheduleBroadcast(); }
}
let lastCheck = 0;
async function checkDefault() {
  if (Date.now() - lastCheck < 3000) return;
  lastCheck = Date.now();
  if (P && P.getDefaultBrowser) setDefaultState(await P.getDefaultBrowser().catch(() => null));
}
ready.then(checkDefault);
chrome.windows.onFocusChanged.addListener((id) => { if (id !== chrome.windows.WINDOW_ID_NONE) checkDefault(); });

async function freePct() {
  try {
    const m = await chrome.system.memory.getInfo();
    return Math.round((m.availableCapacity / m.capacity) * 100);
  } catch { return null; }
}

// Effacer à la fermeture : les cookies et données des sites ne durent que la session.
async function applyClearOnExit() {
  const cs = chrome.contentSettings && chrome.contentSettings.cookies;
  if (!cs) return;
  if (S().clearOnExit) await cs.set({ primaryPattern: '<all_urls>', setting: 'session_only' }).catch(() => {});
  else await cs.clear({}).catch(() => {});
}

// Démarrage du navigateur : le cache des pages de la session précédente est effacé.
chrome.runtime.onStartup.addListener(async () => {
  await ready;
  if (S().wipeCacheOnExit !== false) chrome.browsingData.removeCache({}).catch(() => {});
});

// ─────────────────────────────────────────────────────────────────────────────
// Mises à jour : la dernière version publiée sur GitHub contient moteur.json
// (docs/migration-electron.md), avec le numéro de la version Chromium.

const update = { status: 'idle' };
snapshotExtra.update = update;

function newer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

const myVersion = () => chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version;
// Copie installée sous Windows : l'installateur est téléchargé et installé tout seul
// (experiments/parent.js : prepareUpdate). Sinon, on montre seulement la page GitHub.
const canAuto = ready.then(() => (P && P.canAutoUpdate ? P.canAutoUpdate(myVersion()).catch(() => false) : false));

function publish() {
  scheduleBroadcast();
  sendUi('update', { ...update });
}

// Télécharge l'installateur trouvé par checkUpdate ; « ready » une fois vérifié.
async function download() {
  if (!update.installer || update.status === 'downloading' || update.status === 'ready') return;
  Object.assign(update, { status: 'downloading', error: null });
  publish();
  try {
    await P.prepareUpdate(update.installer, update.sha256, update.version);
    Object.assign(update, { status: 'ready' });
  } catch (err) {
    Object.assign(update, { status: 'available', error: String(err && err.message || err) });
  }
  publish();
}

async function checkUpdate({ auto = false } = {}) {
  if (update.status === 'downloading' || update.status === 'ready') return;
  Object.assign(update, { status: 'checking', error: null });
  scheduleBroadcast();
  try {
    const rel = await (await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })).json();
    const assets = rel.assets || [];
    const asset = assets.find((x) => x.name === 'moteur.json');
    const info = asset ? await (await fetch(asset.browser_download_url)).json() : null;
    if (info && newer(info.version, myVersion())) {
      const inst = assets.find((x) => x.name === info.installer);
      Object.assign(update, { status: 'available', version: info.version, url: rel.html_url,
        installer: inst && /^[0-9a-f]{64}$/i.test(info.sha256 || '') ? inst.browser_download_url : null, sha256: info.sha256 });
    } else Object.assign(update, { status: 'uptodate' });
  } catch (err) {
    Object.assign(update, { status: 'error', error: String(err && err.message || err) });
  }
  scheduleBroadcast();
  if (update.status !== 'available') return;
  // Automatique : téléchargé en arrière-plan, la barre annonce « prêt » à la fin.
  if (update.installer && await canAuto) return download();
  if (auto) sendUi('toast', { text: `PouleyPwolu ${update.version} est disponible : Paramètres → À propos.` });
}
chrome.alarms.create('pouley-maj', { delayInMinutes: 1, periodInMinutes: 6 * 60 });
chrome.alarms.onAlarm.addListener(async (a) => { if (a.name === 'pouley-maj' && (await ready, S().autoUpdate !== false)) checkUpdate({ auto: true }); });

const setSettings = commands['settings.set'];

Object.assign(commands, {
  'settings.set': async (patch = {}) => {
    const r = await setSettings(patch);
    if ('clearOnExit' in patch) await applyClearOnExit();
    return r;
  },
  'memory.report': async () => {
    const tabs = [];
    for (const [id, rt] of runtime) {
      const f = !rt.asleep && rt.chromeId != null && findTab(id);
      if (f) tabs.push({ title: f.rec.title || f.rec.url, mb: null });
    }
    return { totalMb: null, gpuMb: null, freePct: await freePct(), tabs };
  },
  'data.clearAll': async () => {
    const win = await chrome.windows.getLastFocused();
    if (!await P.confirm(win.id, 'Effacer les données de tous les sites ?', 'Cookies, stockage et caches de tous les sites seront supprimés. Tu seras déconnecté partout.', 'Tout effacer')) return;
    await clearListening();
    try { await P.clearAllSiteData(); } catch (err) {
      console.error('[effacer tout]', err);
      return sendUi('toast', { text: 'L’effacement a échoué ou n’est pas complet. Réessaie, ou redémarre PouleyPwolu.' });
    }
    sendUi('toast', { text: 'Cookies, caches et données des sites effacés.' });
  },
  'browser.default': async () => {
    if (!P || !P.setDefaultBrowser) return openTab({ url: 'chrome://settings/defaultBrowser' });
    setDefaultState(await P.setDefaultBrowser().catch(() => null));
  },
  'update.check': () => checkUpdate(),
  'update.install': async () => {
    if (update.status === 'ready') return P.installUpdateNow();
    if (update.installer && await canAuto) return download();
    if (update.url) openTab({ url: update.url });
  },
});

ready.then(applyClearOnExit);
ready.then(() => { if (S().clearOnExit) return clearListening(true); });
