import { nestFor, readNest } from '../lib/nids.js';
import { parseRepo } from './repo.js';
import { listening, listenCmd, openListening } from './ecoute.js';
// Fonctions de la barre qui demandent le moteur (chrome.pouleyPrivate) ou des API de
// Chromium : fenêtres et panneaux des extensions (bouton Claude), onglet flottant,
// écran partagé, mini-lecteur de musique, mémoire des onglets.
// Repris de src/main/main.js.
import {
  store, commands, runtime, byChrome, findTab, current, sendUi, scheduleBroadcast, popupMenu,
  snapshotExtra, ensureView, mainWindow, activateTab, activePoulailler, openTab, openPage, ready, floatWindows, extBadges, userExtensions,
} from './main.js';

const S = () => store.state.settings;
const P = chrome.pouleyPrivate; // absent si le moteur est plus ancien que l'extension
const chromeIdOf = (recId) => { const rt = runtime.get(recId); return rt && rt.chromeId != null ? rt.chromeId : null; };

// ─────────────────────────────────────────────────────────────────────────────
// Extensions : leur bouton dans la barre ouvre leur fenêtre (à côté du bouton) ou
// leur panneau (à droite de la page, comme Claude).

async function refreshPanel() {
  if (!P) return;
  const id = await P.getExtensionPanel(await mainWindow()).catch(() => '');
  const panel = id || null;
  if (snapshotExtra.sidePanel !== panel) {
    snapshotExtra.sidePanel = panel;

    scheduleBroadcast();
  }
}

async function runAction(id, rect) {
  if (!P) {
    sendUi('toast', { text: 'Mets à jour PouleyPwolu pour ouvrir les extensions depuis la barre.' });
    return 'none';
  }
  const r = rect || {};
  const result = await P.runExtensionAction({
    extensionId: id, windowId: await mainWindow(),
    left: Math.round(r.x || 0), top: Math.round(r.y || 0), width: Math.round(r.width || 1), height: Math.round(r.height || 1),
  }).catch((err) => { console.warn('[extension]', err); return 'none'; });
  await refreshPanel();
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Onglet flottant : l'onglet part dans une petite fenêtre toujours au premier plan
// (déplacé, pas rechargé : une vidéo continue de jouer).

const FLOATS_MAX = 2;
const floats = () => [...runtime.entries()].filter(([, rt]) => rt.floatWindowId != null);
const siteOfTab = (recId) => { try { return new URL(findTab(recId).rec.url).hostname.replace(/^www\./, ''); } catch { return ''; } };

async function floatTab(recId) {
  const rt = await ensureView(recId);
  if (!rt || rt.chromeId == null) return;
  if (rt.floating) {
    // La fenêtre laisse passer les clics : ce geste la rend d'abord cliquable.
    if (rt.float?.through) return setFloat(recId, { through: false });
    return dockTab(recId, true);
  }
  if (floats().length >= FLOATS_MAX) return sendUi('toast', { text: 'Deux superpositions au plus. Ramène-en une dans le navigateur d’abord.' });
  if (snapshotExtra.split && [snapshotExtra.split.a, snapshotExtra.split.b, snapshotExtra.split.c].includes(recId)) await endSplit();
  const main = await chrome.windows.get(await mainWindow()).catch(() => null);
  const w = 560;
  const h = 370;
  const left = main ? main.left + main.width - w - 24 : undefined;
  const top = main ? main.top + main.height - h - 24 - floats().length * 60 : undefined;
  const known = (store.state.floatSites || {})[siteOfTab(recId)];
  rt.floating = true;
  rt.float = { opacity: known?.opacity ?? 1, quiet: !!S().floatQuiet, through: false, simple: false };
  // Une fenêtre PouleyPwolu sans barre latérale : juste la page, sous la petite barre
  // de la superposition (pages/flottant.html), comme dans la version Electron.
  floatWindows.pending += 1;
  const win = await chrome.windows.create({ tabId: rt.chromeId, type: 'normal', width: w, height: h, left, top, focused: true }).catch(() => null);
  floatWindows.pending = Math.max(0, floatWindows.pending - 1);
  if (!win) { rt.floating = false; return; }
  floatWindows.ids.add(win.id);
  rt.floatWindowId = win.id;
  // Chromium garde la taille de la fenêtre d'origine pour un onglet déplacé : on la réduit.
  await chrome.windows.update(win.id, { width: w, height: h, left, top }).catch(() => {});
  if (P) {
    await P.float(win.id, 'open').catch(() => {});
    if (known?.rect) await P.float(win.id, 'place', { rect: known.rect }).catch(() => {});
    await P.setTopBar(win.id, true, 36, 'pages/flottant.html').catch(() => {});
    await setFloat(recId, {});
  }
  // La barre affiche un autre onglet du poulailler.
  if (current() === recId) {
    const p = activePoulailler();
    const next = p.tabs.find((t) => t.id !== recId && !runtime.get(t.id)?.floating);
    if (next) activateTab(next.id);
  }
  scheduleBroadcast();
}

// Taille, place et transparence, retenues pour chaque site (cinquante au plus).
async function rememberFloat(recId) {
  const rt = runtime.get(recId);
  const site = siteOfTab(recId);
  if (!site || rt?.floatWindowId == null || findTab(recId).rec.ephemeral) return;
  const state = await P.float(rt.floatWindowId, 'rect').catch(() => null);
  if (!state) return;
  const { [site]: old, ...rest } = store.state.floatSites || {};
  store.state.floatSites = Object.fromEntries([[site, { rect: state.rect, opacity: rt.float.opacity }], ...Object.entries(rest)].slice(0, 50));
  store.save();
}

async function setFloat(recId, patch) {
  const rt = runtime.get(recId);
  if (!rt?.float || rt.floatWindowId == null) return;
  Object.assign(rt.float, patch);
  // « Se faire oublier » n'aurait aucun effet sur une fenêtre opaque.
  if (patch.quiet && rt.float.opacity > 0.9) rt.float.opacity = 0.4;
  const { opacity, quiet, through } = rt.float;
  await P.float(rt.floatWindowId, 'set', { opacity, quiet, through }).catch(() => {});
  chrome.runtime.sendMessage({ type: 'float.changed', windowId: rt.floatWindowId }).catch(() => {});
  scheduleBroadcast();
}

async function dockTab(recId, show) {
  const rt = runtime.get(recId);
  if (!rt || !rt.floating) return;
  await rememberFloat(recId);
  if (rt.float?.simple) await simpleView(recId);
  const windowId = await mainWindow();
  rt.floating = false;
  rt.floatWindowId = null;
  rt.float = null;
  await chrome.tabs.move(rt.chromeId, { windowId, index: -1 }).catch(() => {});
  if (show) activateTab(recId);
  scheduleBroadcast();
}

async function simpleView(recId) {
  const rt = runtime.get(recId);
  const [r] = await chrome.scripting.executeScript({ target: { tabId: rt.chromeId }, files: ['lib/article.js', 'content/simple.js'] }).catch(() => []);
  if (!r || r.result === 'none') return sendUi('toast', { text: 'Aucun article ni vidéo trouvé sur cette page.' });
  if (rt.float) rt.float.simple = r.result === 'on';
}

chrome.windows.onRemoved.addListener((windowId) => {
  floatWindows.ids.delete(windowId);
  for (const rt of runtime.values()) if (rt.floatWindowId === windowId) { rt.floating = false; rt.floatWindowId = null; rt.float = null; scheduleBroadcast(); }
});
// Une nouvelle page n'a plus la feuille de la vue simplifiée.
chrome.webNavigation.onCommitted.addListener(({ tabId, frameId }) => {
  const rt = !frameId && runtime.get(byChrome.get(tabId));
  if (rt?.float) rt.float.simple = false;
});

// Petite barre de la fenêtre flottante (pages/flottant.html).
async function floatCommand({ windowId, name, arg }) {
  const entry = floats().find(([, rt]) => rt.floatWindowId === windowId);
  if (!entry) return null;
  const [recId, rt] = entry;
  const f = findTab(recId);
  switch (name) {
    case 'info': {
      const tab = rt.chromeId != null ? await chrome.tabs.get(rt.chromeId).catch(() => null) : null;
      // Lu dans Gecko : le tabs.onUpdated de flottant.js peut arriver avant onHistoryState.
      const nav = tab && P ? await P.getHistoryState(tab.id).catch(() => null) : null;
      return f && {
        title: f.rec.title || f.rec.url, url: f.rec.url, favicon: (tab && tab.favIconUrl) || f.rec.favicon || null,
        ...rt.float, canGoBack: nav ? nav.canGoBack : !!rt.canGoBack,
      };
    }
    case 'opacity':
      await setFloat(recId, { opacity: Math.max(0.25, Math.min(1, Number(arg) || 1)) });
      return rememberFloat(recId);
    // Opacité temporaire (survol des boutons de la barre) : la valeur choisie reste enregistrée.
    case 'peek': return P.float(windowId, 'set', { peek: !!arg }).catch(() => null);
    case 'quiet':
      store.state.settings.floatQuiet = !rt.float.quiet;
      return setFloat(recId, { quiet: !rt.float.quiet });
    case 'through': return setFloat(recId, { through: !rt.float.through });
    case 'simple': return simpleView(recId);
    case 'size': return P.float(windowId, 'size', { name: String(arg) }).then(() => rememberFloat(recId));
    case 'back': if (rt.chromeId != null) await chrome.tabs.goBack(rt.chromeId).catch(() => {}); return null;
    case 'reload': if (rt.chromeId != null) await chrome.tabs.reload(rt.chromeId).catch(() => {}); return null;
    // Fermer la superposition : l'onglet revient dans le navigateur (comme Electron).
    case 'dock':
    case 'close': {
      await dockTab(recId, true);
      const main = await mainWindow();
      chrome.windows.update(main, { focused: true }).catch(() => {});
      return null;
    }
  }
  return null;
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'float.cmd' || sender.id !== chrome.runtime.id) return false;
  ready.then(() => floatCommand(msg)).then(reply, () => reply(null));
  return true;
});

// ─────────────────────────────────────────────────────────────────────────────
// Écran partagé : la vue côte à côte de Firefox (onglets en « split view »), par l'API
// privée (pouleyPrivate.createSplit / unsplit).
const createSplit = (ids) => P.createSplit(ids);
const unsplit = (id) => P.unsplit(id);

snapshotExtra.split = null;

async function startSplit({ other, input } = {}) {
  const a = current();
  if (!a) return;
  let b = other;
  if (!b && input != null) {
    const f = findTab(a);
    b = openTab({ input, background: true, poulaillerId: f && f.poulailler ? f.poulailler.id : undefined });
  }
  if (!b || b === a || !findTab(b)) return;
  for (const id of [a, b]) if (runtime.get(id)?.floating) await dockTab(id, false);
  const ra = await ensureView(a, true);
  const rb = await ensureView(b);
  if (!ra || !rb) return;
  try {
    const ta = await chrome.tabs.get(ra.chromeId);
    const tb = await chrome.tabs.get(rb.chromeId);
    if (tb.splitViewId > 0) await unsplit(tb.splitViewId).catch(() => {});
    if (ta.splitViewId > 0) await unsplit(ta.splitViewId).catch(() => {});
    if (tb.pinned !== ta.pinned) await chrome.tabs.update(tb.id, { pinned: ta.pinned });
    if (tb.groupId !== ta.groupId) await (ta.groupId > 0 ? chrome.tabs.group({ groupId: ta.groupId, tabIds: [tb.id] }) : chrome.tabs.ungroup([tb.id]));
    const now = await chrome.tabs.get(ta.id);
    await chrome.tabs.move(tb.id, { windowId: now.windowId, index: now.index + 1 });
    const splitViewId = await createSplit([ta.id, tb.id]);
    snapshotExtra.split = { a, b, ratio: 0.5, id: splitViewId };
  } catch (err) {
    sendUi('toast', { text: 'Côte à côte impossible : ' + (err && err.message || err) });
  }
  scheduleBroadcast();
}

async function addThird(id) {
  const sp = snapshotExtra.split;
  if (!sp || sp.c || !findTab(id) || [sp.a, sp.b].includes(id)) return;
  try {
    const view = await ensureView(id);
    if (!view || sp !== snapshotExtra.split) return;
    await createSplit([chromeIdOf(sp.a), chromeIdOf(sp.b), view.chromeId]);
    sp.c = id;
    scheduleBroadcast();
  } catch (error) {
    sendUi('toast', { text: 'Partage impossible. ' + error.message });
  }
}

async function endSplit() {
  const sp = snapshotExtra.split;
  snapshotExtra.split = null;
  if (sp && sp.id > 0) await unsplit(sp.id).catch(() => {});
  scheduleBroadcast();
}

// Côte à côte quitté depuis Chromium (menu de la vue partagée, onglet fermé…).
chrome.tabs.onUpdated.addListener((tabId, change) => {
  const sp = snapshotExtra.split;
  if (!sp || change.splitViewId === undefined) return;
  const rec = byChrome.get(tabId);
  if ([sp.a, sp.b, sp.c].filter(Boolean).includes(rec) && change.splitViewId !== sp.id) { snapshotExtra.split = null; scheduleBroadcast(); }
});
chrome.tabs.onRemoved.addListener((tabId) => {
  const sp = snapshotExtra.split;
  if (sp && [sp.a, sp.b, sp.c].filter(Boolean).some((id) => chromeIdOf(id) === tabId || chromeIdOf(id) == null)) endSplit();
});

// ─────────────────────────────────────────────────────────────────────────────
// Mini-lecteur : le morceau de l'onglet qui joue (ou jouait) de la musique.

function mediaRead(origin) {
  if (origin && location.origin !== origin) return null;
  const ms = navigator.mediaSession;
  const m = ms && ms.metadata;
  const els = [...document.querySelectorAll('video, audio')];
  const el = els.find((e) => !e.paused) || els.find((e) => e.currentTime > 0) || els[0];
  const state = ms && ms.playbackState && ms.playbackState !== 'none' ? ms.playbackState : (el ? (el.paused ? 'paused' : 'playing') : 'none');
  const art = m && m.artwork && m.artwork.length ? m.artwork[m.artwork.length - 1].src : null;
  return { title: (m && m.title) || '', artist: (m && m.artist) || '', album: (m && m.album) || '', art,
    state, duration: el && isFinite(el.duration) ? el.duration : 0, time: el ? el.currentTime : 0, hasMedia: !!el || !!m };
}

// Boutons du lecteur de chaque site, avec repli sur l'élément audio/vidéo.
function mediaAction(a, origin) {
  if (origin && location.origin !== origin) return;
  const click = (...sels) => { for (const s of sels) { const b = document.querySelector(s); if (b) { b.click(); return true; } } return false; };
  const els = [...document.querySelectorAll('video, audio')];
  const el = els.find((e) => !e.paused) || els.find((e) => e.currentTime > 0) || els[0];
  if (a === 'toggle') {
    if (click('ytmusic-player-bar #play-pause-button', '[data-testid="control-button-playpause"]', '.playControl', 'button[data-testid="play_button_play"], button[data-testid="play_button_pause"]')) return;
    if (el) { if (el.paused) el.play(); else el.pause(); }
  } else if (a === 'next') {
    click('ytmusic-player-bar .next-button', '.ytp-next-button', '[data-testid="control-button-skip-forward"]', '.skipControl__next', 'button[data-testid="next_track_button"]');
  } else if (a === 'prev') {
    if (!click('ytmusic-player-bar .previous-button', '.ytp-prev-button', '[data-testid="control-button-skip-back"]', '.skipControl__previous', 'button[data-testid="previous_track_button"]') && el) el.currentTime = 0;
  }
}

let mediaTab = null;
let mediaIdle = 0;
let lastMediaJson = '';

async function pollMedia() {
  if (!S().mediaPlayer) {
    if (lastMediaJson !== 'null') { lastMediaJson = 'null'; sendUi('media', null); }
    return;
  }
  // Un onglet qui se met à jouer devient l'onglet du lecteur.
  for (const [id, rt] of runtime) if (rt.audible && rt.chromeId != null && id !== mediaTab) { mediaTab = id; mediaIdle = 0; }
  let pick = null;
  const voice = listening();
  const chromeId = mediaTab && chromeIdOf(mediaTab);
  const f = mediaTab && findTab(mediaTab);
  if (!chromeId || !f || runtime.get(mediaTab)?.asleep) mediaTab = null;
  else {
    try {
      const [res] = await chrome.scripting.executeScript({ target: { tabId: chromeId }, world: 'MAIN', func: mediaRead });
      const m = res.result;
      if (!m.hasMedia || m.state === 'none') { if (++mediaIdle > 4) mediaTab = null; }
      else {
        mediaIdle = 0;
        let host = '';
        try { host = new URL(f.rec.url).hostname.replace(/^www\./, ''); } catch {}
        const rt = runtime.get(mediaTab);
        pick = { source: 'tab', tabId: mediaTab, app: host, title: m.title || f.rec.title || host, artist: m.artist, album: m.album,
          state: m.state, duration: m.duration, time: m.time, art: (m.art && /^https?:|^data:/.test(m.art) ? m.art : null) || f.rec.favicon || null, muted: !!(rt && rt.muted) };
      }
    } catch { /* page en cours de chargement */ }
  }
  // La musique des applications de Windows (Spotify…), par le moteur (data/system-media.ps1).
  let sys = null;
  if (!voice && pick?.state !== 'playing' && S().mediaSystem && P && P.systemMedia) sys = readSys(await P.systemMedia('state').catch(() => ''));
  // La lecture à voix haute passe devant tout le reste.
  if (voice) pick = { source: 'voice', app: voice.site || 'Lecture à voix haute', title: voice.title, artist: '', album: '', state: voice.playing ? 'playing' : 'paused', duration: voice.duration, time: voice.time, art: null, muted: false };
  // L'onglet qui joue a la priorité ; sinon l'application ; sinon l'onglet en pause.
  else pick = pick && pick.state === 'playing' ? pick : sys && sys.state === 'playing' ? sys : pick || sys;
  const json = JSON.stringify(pick);
  if (json !== lastMediaJson) { lastMediaJson = json; sendUi('media', pick); }
}

let sysArt = { key: '', data: null };
function readSys(text) {
  let d = null;
  try { d = JSON.parse(text || 'null'); } catch {}
  if (!d || d.none || !d.title) return null;
  if (d.art) sysArt = { key: d.artKey, data: d.art };
  else if (sysArt.key !== d.artKey) sysArt = { key: d.artKey, data: null };
  const app = String(d.app || '');
  const name = /spotify/i.test(app) ? 'Spotify' : /zune|music/i.test(app) ? 'Musique' : app.split(/[\\!.]/).filter(Boolean).slice(-1)[0] || 'Application';
  return { source: 'system', app: name, title: d.title, artist: d.artist || '', album: d.album || '', state: d.state === 'playing' ? 'playing' : 'paused', duration: d.duration || 0, time: d.time || 0, art: sysArt.data };
}
// Aucun sondage d’application pendant la lecture dans le navigateur.
let mediaTimer;
let polling = false;
let pollAgain = false;
async function refreshMedia() {
  if (polling) { pollAgain = true; return; }
  clearTimeout(mediaTimer);
  polling = true;
  try { await ready; await pollMedia(); } catch {}
  finally {
    polling = false;
    if (pollAgain) { pollAgain = false; setTimeout(refreshMedia); }
    else if (S()?.mediaPlayer && (listening() || mediaTab || (S().mediaSystem && P?.systemMedia))) {
      mediaTimer = setTimeout(refreshMedia, listening() || mediaTab ? 2000 : 12000);
    }
  }
}
ready.then(refreshMedia);
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.audible !== undefined) refreshMedia();
}, { properties: ['audible'] });

// ─────────────────────────────────────────────────────────────────────────────
// Mémoire de chaque onglet (chrome.processes, autorisée pour l'extension intégrée).

async function processMemory() {
  if (!chrome.processes) return null;
  const all = await new Promise((resolve) => chrome.processes.getProcessInfo([], true, resolve)).catch(() => null);
  if (!all) return null;
  const tabs = new Map(); // id d'onglet Chromium -> octets
  let total = 0;
  let gpu = 0;
  for (const p of Object.values(all)) {
    const bytes = p.privateMemory || 0;
    total += bytes;
    if (p.type === 'gpu') gpu += bytes;
    for (const t of p.tasks || []) if (t.tabId != null) tabs.set(t.tabId, (tabs.get(t.tabId) || 0) + bytes / Math.max(1, (p.tasks || []).filter((x) => x.tabId != null).length));
  }
  return { total, gpu, tabs };
}

const MB = (b) => Math.round(b / (1024 * 1024));

async function refreshMemory() {
  const mem = await processMemory();
  if (!mem) return;
  for (const rt of runtime.values()) rt.memMb = rt.chromeId != null ? MB(mem.tabs.get(rt.chromeId) || 0) : 0;
  scheduleBroadcast();
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'pouley-menage') refreshMemory(); });

const baseReport = commands['memory.report'];

let previewOpen = null;
let nestShown = null; // favori dont la bulle est ouverte
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Un clic dans une page ferme l'aperçu d'un favori (content/raccourcis.js).
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'preview.close' && previewOpen) commands['fav.unpeek']();
  return false;
});

// Badges des boutons d'extensions (le nombre de pubs bloquées…), pour l'onglet affiché.
async function refreshBadges() {
  if (!P || !P.getExtensionBadges || (!userExtensions.length && !extBadges.size)) return;
  const list = await P.getExtensionBadges(await mainWindow()).catch(() => null);
  if (!list) return;
  const next = new Map(list.map((b) => [b.extensionId, { text: b.text, color: b.color }]));
  const same = next.size === extBadges.size && [...next].every(([k, v]) => extBadges.get(k)?.text === v.text && extBadges.get(k)?.color === v.color);
  if (same) return;
  extBadges.clear();
  for (const [k, v] of next) extBadges.set(k, v);
  scheduleBroadcast();
}
// Relus toutes les 3 s, seulement quand une fenêtre du navigateur est devant.
let badgeTimer = 0;
async function watchBadges() {
  await ready;
  const on = (await chrome.windows.getAll()).some((w) => w.focused);
  if (on && !badgeTimer) { refreshBadges().catch(() => {}); badgeTimer = setInterval(() => refreshBadges().catch(() => {}), 3000); }
  if (!on && badgeTimer) { clearInterval(badgeTimer); badgeTimer = 0; refreshBadges().catch(() => {}); }
}
chrome.windows.onFocusChanged.addListener(watchBadges);
watchBadges();
chrome.tabs.onActivated.addListener(() => ready.then(refreshBadges));

// ─────────────────────────────────────────────────────────────────────────────

Object.assign(commands, {
  'ext.popup': ({ id, rect } = {}) => id && runAction(id, rect),
  // L'assistant utilise le panneau web natif de Gecko. Si la fonction est
  // désactivée dans Firefox, ouvrir le même service dans un onglet.
  'ai.toggle': async () => {
    const providers = self.PouleyConfig.AI_PROVIDERS;
    const provider = providers[S().ai] || providers.claude;
    const opened = await P.toggleAssistant(await mainWindow(), provider.home).catch(() => false);
    if (!opened) openTab({ url: provider.home });
  },
  'ext.panelRefresh': refreshPanel,
  'ext.panelClose': async () => { if (P) await P.closeExtensionPanel(await mainWindow()).catch(() => {}); return refreshPanel(); },
  // Une fenêtre qui laisse passer les clics ne peut pas être cliquée : le raccourci la reprend.
  'tab.float': (id) => {
    const lost = !id && floats().find(([, rt]) => rt.float?.through);
    return lost ? setFloat(lost[0], { through: false }) : floatTab(id || current());
  },
  'tab.floatMoved': async () => { for (const [id] of floats()) await rememberFloat(id); },
  'tab.floatDock': async () => {
    const w = await chrome.windows.getLastFocused().catch(() => null);
    const [id, rt] = floats().find(([, x]) => x.floatWindowId === w?.id) || [];
    if (!id) return;
    return rt.float.through ? setFloat(id, { through: false }) : floatCommand({ windowId: w.id, name: 'dock' });
  },
  'tab.dock': (id) => dockTab(id || current(), true),
  'tab.focusFloat': (id) => {
    const rt = runtime.get(id || current());
    if (rt?.float?.through) setFloat(id || current(), { through: false });
    if (rt && rt.floatWindowId != null) chrome.windows.update(rt.floatWindowId, { focused: true, state: 'normal' }).catch(() => {});
  },
  'split.start': (a) => startSplit(a),
  'split.end': () => endSplit(),
  'split.addThird': addThird,
  'split.ratio': () => null,
  'split.swap': () => null,
  'split.menu': () => {
    if (!snapshotExtra.split) return;
    popupMenu([{ label: 'Quitter le côte à côte', click: () => endSplit() }]);
  },
  'nest.open': async ({ id, rect, keyboard, instant } = {}) => {
    const f = findTab(id);
    if (!P?.openNest || !S().nests || !f || f.poulailler || !nestFor(f.rec.url) || !rect) return false;
    nestShown = id;
    return P.openNest(await mainWindow(), id, { x: +rect.x || 0, y: +rect.y || 0, width: +rect.width || 1, height: +rect.height || 1 },
      { light: S().theme === 'light', color: activePoulailler().color || '', keyboard: !!keyboard, instant: !!(instant || keyboard) });
  },
  'nest.size': ({ id, height } = {}) => P.sizeNest(String(id), Math.max(1, Math.round(Number(height) || 1))),
  'nest.close': () => P.closeNest(),
  'nest.closed': () => { nestShown = null; sendUi('nest:closed'); },
  // Réponse limitée au port demandeur. Aucun enregistrement ni diffusion des titres.
  'nest.read': async ({ id, key, action, desktop, explicit } = {}) => {
    if (!P?.isMcpSession || await P.isMcpSession()) return null;
    const f = findTab(id);
    if (!S().nests || !f || f.poulailler) return null;
    const nest = nestFor(f.rec.url);
    if (!nest) return null;
    if (nest.type === 'work') {
      const tabs = [f.rec, ...activePoulailler().tabs, ...store.state.favorites.filter(t => t.id !== id)];
      return { items: tabs.filter(t => nestFor(t.url)?.origin === nest.origin)
        .map(t => ({ title: t.title || nest.name, subtitle: t.id === id ? 'Favori' : 'Onglet ouvert', tab: t.id })) };
    }
    if (nest.type === 'repo') {
      const repo = parseRepo(f.rec.url);
      const base = repo?.base || nest.origin;
      if (nest.name === 'GitLab') {
        if (!repo) return { hint: 'Ouvre un projet GitLab dans ce favori.' };
        return { items: [['Fichiers', ''], ['Issues', '/-/issues'], ['Merge requests', '/-/merge_requests'], ['Pipelines', '/-/pipelines']]
          .map(([title, path]) => ({ title, subtitle: repo.path, url: base + path })) };
      }
      const links = repo ? [['Fichiers', ''], ['Issues', '/issues'], ['Pull requests', '/pulls'], ['Versions', '/releases']] :
        [['Mes dépôts', '/dashboard'], ['Mes issues', '/issues'], ['Pull requests', '/pulls'], ['Notifications', '/notifications']];
      return { items: links.map(([title, path]) => ({ title, subtitle: repo?.path, url: base + path })) };
    }
    const isLive = () => chromeIdOf(id) != null && !runtime.get(id)?.asleep;
    const script = async (func, args, world = 'ISOLATED') => {
      if (!isLive()) return null;
      const tabId = chromeIdOf(id);
      const tab = await chrome.tabs.get(tabId);
      if (!S().nests || findTab(id)?.poulailler !== null || chromeIdOf(id) !== tabId || tab.incognito || tab.discarded || nestFor(tab.url)?.origin !== nest.origin) return null;
      // Une page figée ou en plein chargement ne doit pas bloquer la bulle.
      return Promise.race([chrome.scripting.executeScript({ target: { tabId }, world, func, args }).then((r) => r[0]?.result), pause(4000).then(() => null)]);
    };
    if (nest.type === 'media') {
      if (!S().mediaPlayer) return { hint: 'Active le mini-lecteur dans Sons et alertes.' };
      if (action === 'wake') {
        await ensureView(id);
        for (let i = 0; i < 40 && nestShown === id && (!isLive() || runtime.get(id)?.loading); i++) await pause(300);
        action = null;
      }
      if (action && !['toggle','prev','next'].includes(action)) return null;
      if (!desktop) {
        if (action) await script(mediaAction, [action,nest.origin], 'MAIN');
        if (action) await new Promise(resolve => setTimeout(resolve,240));
        const m = await script(mediaRead, [nest.origin], 'MAIN').catch(() => null);
        if (m?.hasMedia) return { player: { title: String(m.title || f.rec.title).slice(0,100),
          artist: String(m.artist || '').slice(0,80), state: m.state === 'playing' ? 'playing' : 'paused' } };
      }
      if (nest.name === 'Spotify' && S().mediaSystem && ((!action && !explicit) || desktop)) {
        const player = readSys(await P.spotifySession(action || 'state').catch(() => ''));
        if (player) return { player, desktop: true };
        if (desktop) return { hint: 'Aucune lecture Spotify détectée sur Windows. Actualise pour revenir au favori.' };
      }
      // Un lecteur en veille n'est pas réveillé d'office : il pourrait se mettre à jouer.
      if (!isLive()) return { hint: nest.name + ' est en veille.', act: { name: 'wake', label: 'Réveiller' } };
      return { hint: nest.name === 'Spotify' ? 'Lance un titre dans Spotify sur Windows ou dans le favori, puis actualise.' : 'Lance une lecture dans ce favori, puis actualise.' };
    }
    // En veille (redémarrage, mémoire basse) : le favori est rechargé en arrière-plan, puis lu
    // dès que sa liste est là. On abandonne si la bulle est refermée.
    const waking = !isLive() || !!runtime.get(id)?.loading;
    if (!isLive()) await ensureView(id);
    if (action === 'home' && nest.type === 'mail') await script(() => { location.hash = '#inbox'; }, []);
    const limit = S().nestMailCount === '10' ? 10 : 5;
    const deadline = Date.now() + (waking ? 25000 : action === 'home' ? 6000 : 0);
    let result;
    for (;;) {
      result = await script(readNest, [nest.origin, nest.type, limit, key || null]).catch(() => null);
      if ((result?.items && !(action === 'home' && result.stale)) || result?.opened || Date.now() >= deadline || nestShown !== id) break;
      await pause(400);
    }
    if (result?.opened) activateTab(id);
    return result;
  },
  'media.refresh': () => refreshMedia(),
  'media.cmd': async (action) => {
    if (listening()) return listenCmd(String(action));
    if (lastMediaJson && JSON.parse(lastMediaJson)?.source === 'system') {
      if (P && P.systemMedia) await P.systemMedia(String(action)).catch(() => {});
      setTimeout(() => pollMedia().catch(() => {}), 250);
      return;
    }
    const chromeId = mediaTab && chromeIdOf(mediaTab);
    if (!chromeId) return;
    if (action === 'mute') {
      const t = await chrome.tabs.get(chromeId).catch(() => null);
      if (t) await chrome.tabs.update(chromeId, { muted: !t.mutedInfo.muted });
    } else {
      await chrome.scripting.executeScript({ target: { tabId: chromeId }, world: 'MAIN', func: mediaAction, args: [String(action)] }).catch(() => {});
    }
    setTimeout(() => pollMedia().catch(() => {}), 250);
  },
  'media.open': () => { if (listening()) return openListening(); if (mediaTab) activateTab(mediaTab); },
  // Lecteur de documents (pages/lecteur.html) ; openFile met le bouton « Choisir un fichier » sous la main.
  'lecteur.open': () => openPage('lecteur'),
  'lecteur.openFile': () => openPage('lecteur', '#choisir'),
  'tab.copyUrl': () => { const f = current() && findTab(current()); if (f) sendUi('clipboard', f.rec.url); },
  'tab.pinnedMenu': () => {
    const p = activePoulailler();
    const pinned = p.tabs.filter((t) => t.pinned);
    const tpl = pinned.length ? pinned.map((t) => ({
      label: (t.title || t.url || 'Page').slice(0, 70),
      type: t.id === current() ? 'checkbox' : 'normal', checked: t.id === current(),
      click: () => activateTab(t.id),
    })) : [{ label: 'Aucune page épinglée', enabled: false }];
    const cur = current() && findTab(current());
    tpl.push({ type: 'separator' });
    if (cur && cur.poulailler) tpl.push({ label: cur.rec.pinned ? 'Désépingler l’onglet actuel' : 'Épingler l’onglet actuel', click: () => commands['tab.pin'](cur.rec.id) });
    popupMenu(tpl);
  },
  // Recherche dans la page : celle du moteur (Ctrl+F).
  'tab.find': () => null,
  // Palette : elle se ferme en copiant, la barre confirme. Seul le nom de l'outil passe ici.
  'tool.copied': (kind) => sendUi('toast', { text: `${String(kind).slice(0, 40)} : copié.` }),
  'tab.findStop': () => null,
  // Aperçu d'un favori au survol : la page dans une bulle à côté de la barre.
  'fav.peek': async ({ id, anchor } = {}) => {
    const f = id && findTab(id);
    if (!P || !P.showPreview || !S().favHoverPreview || !f || !/^https?:/.test(f.rec.url)) return;
    const a = anchor || {};
    const ok = await P.showPreview(await mainWindow(), f.rec.url, {
      left: Math.round(a.x || 0), top: Math.round(a.y || 0), width: Math.round(a.width || 1), height: Math.round(a.height || 1),
    }).catch(() => false);
    if (ok) { previewOpen = id; sendUi('favpeek', id); }
  },
  'fav.unpeek': async () => {
    if (!previewOpen || !P || !P.showPreview) return;
    previewOpen = null;
    sendUi('favpeek', null);
    await P.showPreview(await mainWindow(), '', { left: 0, top: 0, width: 1, height: 1 }).catch(() => {});
  },
  'peek.watch': () => null,
  'permission.respond': () => null,
  'memory.report': async () => {
    const r = await baseReport();
    const mem = await processMemory();
    if (!mem) return r;
    const tabs = [];
    for (const [id, rt] of runtime) {
      const f = !rt.asleep && rt.chromeId != null && findTab(id);
      if (f) tabs.push({ title: f.rec.title || f.rec.url, mb: MB(mem.tabs.get(rt.chromeId) || 0) });
    }
    tabs.sort((a, b) => b.mb - a.mb);
    return { ...r, totalMb: MB(mem.total), gpuMb: MB(mem.gpu), tabs };
  },
});

// Transparence de la fenêtre (Windows 11) : verre de Windows derrière la barre.
// Langue du navigateur : menus de Firefox et langue annoncée aux sites (Google…).
function applyLanguage() {
  if (P && P.setLanguage) P.setLanguage(S().browserLanguage || 'fr').catch((err) => sendUi('toast', { text: 'Langue : ' + (err && err.message || err) }));
}
ready.then(applyLanguage);

function applyMaterial() {
  if (P && P.setWindowMaterial) P.setWindowMaterial(S().windowMaterial || 'none').catch(() => {});
}
const applyBrowsingOptions = () => P.setBrowsingOptions(!!S().autoPip, !!S().compactLinks, !!S().quietRequests);
ready.then(applyBrowsingOptions);

const setSettings = commands['settings.set'];
commands['settings.set'] = async (patch = {}) => {
  const r = await setSettings(patch);
  if ('windowMaterial' in patch) applyMaterial();
  if ('autoPip' in patch || 'compactLinks' in patch || 'quietRequests' in patch) await applyBrowsingOptions();
  if ('mediaPlayer' in patch || 'mediaSystem' in patch) refreshMedia();
  if ('browserLanguage' in patch) applyLanguage();
  return r;
};
chrome.windows.onCreated.addListener(() => ready.then(applyMaterial));

ready.then(refreshPanel);
ready.then(applyMaterial);
