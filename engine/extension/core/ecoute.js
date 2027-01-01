// Lecture à voix haute et file d'écoute. Le lecteur (pages/ecoute.html) est posé en bas de la
// page par le moteur ; il tient les phrases et la voix. Ici : trouver le texte, ouvrir, fermer,
// garder l'onglet éveillé, et ranger la file.
import '../lib/article.js';
import { commands, runtime, byChrome, findTab, current, sendUi, activateTab, openPage } from './main.js';
import { duration, minutes } from '../lib/ecoute.js';

const P = chrome.pouleyPrivate;
const PAGE = chrome.runtime.getURL('pages/ecoute.html');
const FILE = 'ecoute-file';
const HIGHLIGHT = '::highlight(pouley-ecoute) { background-color: #ffe466; color: #111; }';
const WHY = {
  article: 'Aucun article trouvé ici. Sélectionne le texte, puis clic droit › Écouter la sélection.',
  selection: 'Sélectionne d’abord du texte.',
  field: 'Les champs de saisie restent privés.',
};
const say = (text) => sendUi('toast', { text, id: 'ecoute' });
let heard = null; // { recId, tabId, windowId, frameId } ; recId est vide pour la file
let state = null; // ce que le lecteur dit de lui-même, pour le mini-lecteur

// Mot de passe ou carte bancaire visibles : le texte ne part jamais vers un service.
export const guarded = () => [...document.querySelectorAll('input[type="password"], input[autocomplete^="cc-"], input[autocomplete="one-time-code"]')].some((e) => e.checkVisibility({ visibilityProperty: true }));

// Langue absente ou fausse : Firefox la reconnaît sur place, rien n'est envoyé.
async function language(sentences, said) {
  const sample = sentences.slice(0, 40).map((s) => s.t).join(' ').slice(0, 2000);
  const guess = await chrome.i18n.detectLanguage(sample).catch(() => null);
  const sure = guess?.isReliable && guess.languages[0]?.language;
  return sure && sure !== 'un' && sure !== String(said || '').toLowerCase().split('-')[0] ? sure : said || 'fr';
}
export async function readTab(tabId, { from = 'page', frameId = 0, target } = {}) {
  const where = { tabId, frameIds: [frameId] };
  await chrome.scripting.executeScript({ target: where, files: ['lib/article.js', 'content/ecoute.js'] });
  const [{ result }] = await chrome.scripting.executeScript({ target: where, func: (f, t) => self.__pouleyEcoute.read(f, t), args: [from, target ?? null] });
  if (result.error) return result;
  result.lang = await language(result.sentences, result.lang);
  const tab = await chrome.tabs.get(tabId);
  const [{ result: hide }] = await chrome.scripting.executeScript({ target: { tabId }, func: guarded });
  result.private = tab.incognito || hide;
  return result;
}
// Rend le texte, ou null après avoir dit pourquoi.
async function textOf(tabId, recId, options) {
  const f = findTab(recId);
  if (tabId == null || !f) return null;
  if (!/^(https?|file):/.test(f.rec.url)) return void say('La lecture fonctionne sur les pages web.');
  try {
    const text = await readTab(tabId, options);
    if (!text.error) return { ...text, url: f.rec.url, site: hostOf(f.rec.url) };
    say(WHY[text.error]);
  } catch (err) { console.warn('[écoute]', err); say('Cette page ne laisse pas lire son texte.'); }
  return null;
}
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

async function listen({ tabId, recId, from, frameId = 0, target, keyboard = false }) {
  const text = await textOf(tabId, recId, { from, frameId, target });
  if (!text) return;
  await chrome.scripting.insertCSS({ target: { tabId, frameIds: [frameId] }, css: HIGHLIGHT }).catch(() => {});
  const { windowId } = await chrome.tabs.get(tabId);
  await show({ ...text, tabId, frameId }, { recId, tabId, windowId, frameId }, keyboard);
}
async function show(text, who, keyboard) {
  await chrome.storage.session.set({ ecoute: text });
  free();
  heard = who;
  const rt = runtime.get(who.recId);
  if (rt) rt.listening = true;
  await P.player(who.windowId, 'open', { keyboard });
}

// Un texte sans page : une traduction, une note. Il n'est gardé nulle part.
export async function listenText({ text, lang, title, windowId, tabIncognito = false }) {
  const sentences = self.PouleyArticle.sentences(text, lang).map((s) => ({ t: self.PouleyArticle.spoken(text.slice(s.start, s.end)), l: lang })).filter((s) => s.t);
  if (sentences.length) await show({ title, lang, sentences, private: tabIncognito }, { recId: null, tabId: null, windowId }, false);
}

function free() {
  const rt = heard && runtime.get(heard.recId);
  if (rt) rt.listening = false;
  heard = null;
  state = null;
  commands['media.refresh']?.();
}
async function stop() {
  const was = heard;
  free();
  P.services('forget-tab', { tab: -1 }).catch(() => {});
  if (was) await P.player(was.windowId, 'close').catch(() => {});
}

// Mini-lecteur de la barre (core/features.js).
export const listening = () => state;
export const listenCmd = (action) => chrome.runtime.sendMessage({ type: 'ecoute.cmd', action }).catch(() => {});
export const openListening = () => { if (heard?.recId) activateTab(heard.recId); else if (heard) chrome.windows.update(heard.windowId, { focused: true }); };

// ── File d'écoute ────────────────────────────────────────────────────────────
// Une seule écriture à la fois : le lecteur et le clic droit peuvent la changer ensemble.
let writing = Promise.resolve();
function change(fn) {
  return (writing = writing.catch(() => {}).then(async () => {
    const { [FILE]: list = [] } = await chrome.storage.local.get(FILE);
    const next = fn(list);
    if (next) await chrome.storage.local.set({ [FILE]: next });
  }));
}
const ops = {
  at: ({ id, at }) => change((l) => l.map((q) => (q.id === id ? { ...q, at: Math.max(0, Number(at) || 0) } : q))),
  remove: ({ id }) => change((l) => l.filter((q) => q.id !== id)),
  move: ({ id, to }) => change((l) => {
    const item = l.find((q) => q.id === id);
    if (!item) return null;
    const rest = l.filter((q) => q !== item);
    rest.splice(Math.max(0, Math.min(rest.length, to)), 0, item);
    return rest;
  }),
};
async function add({ title, url, lang, sentences, private: hide }) {
  let full = false;
  await change((l) => {
    full = l.length >= 30;
    const item = { id: crypto.randomUUID(), title: String(title || hostOf(url) || 'Article').slice(0, 200), url, site: hostOf(url), lang, sentences, at: 0, private: !!hide };
    return full ? null : [...l.filter((q) => q.url !== url), item];
  });
  say(full ? 'La file d’écoute est pleine : 30 articles au plus.' : `Ajouté à la file d’écoute · ${duration(minutes(sentences))}.`);
}
async function addPage(recId) {
  const tabId = runtime.get(recId)?.chromeId;
  if (tabId != null && (await chrome.tabs.get(tabId)).incognito) return say('Une fenêtre privée ne garde rien : écoute la page directement.');
  const text = await textOf(tabId, recId, { from: 'page' });
  if (text) await add(text);
}
// Un lien est lu sans tes cookies : la page voit un visiteur inconnu.
async function addLink(url) {
  const fail = () => say('Cet article ne se lit pas sans l’ouvrir. Ouvre-le, puis ajoute la page.');
  if (!/^https?:/.test(url)) return fail();
  try {
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !/html/.test(type)) return fail();
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength > 8e6) return fail();
    const charset = (type.match(/charset=["']?([\w-]+)/i) || new TextDecoder().decode(bytes.slice(0, 2048)).match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
    const doc = new DOMParser().parseFromString(new TextDecoder(charset).decode(bytes), 'text/html');
    const root = self.PouleyArticle.find(doc);
    const sentences = root ? self.PouleyArticle.phrases(root) : [];
    if (!sentences.length) return fail();
    await add({ title: doc.title.trim(), url: res.url, lang: await language(sentences, doc.documentElement.lang), sentences });
  } catch (err) { console.warn('[écoute] lien', err?.name); fail(); }
}
export async function clearListening(quiet = false) {
  await stop();
  await change(() => []);
  await chrome.storage.session.remove('ecoute');
  if (!quiet) console.info('[écoute] file effacée');
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.url !== PAGE || !String(msg?.type).startsWith('ecoute.')) return false;
  if (msg.type === 'ecoute.file' && Object.hasOwn(ops, msg.op)) { ops[msg.op](msg).then(() => reply(true)); return true; }
  if (msg.type === 'ecoute.state' && heard) {
    const turned = !state !== !msg.state || state?.playing !== msg.state?.playing || state?.title !== msg.state?.title;
    state = msg.state;
    if (turned) commands['media.refresh']?.();
  }
  if (msg.type === 'ecoute.stop') stop();
  if (msg.type === 'ecoute.tab') openListening();
  if (msg.type === 'ecoute.voices' && heard) P.player(heard.windowId, 'voices').catch(() => say('Ouvre Paramètres Windows › Heure et langue › Voix.'));
  return false;
});
// Gardée en mémoire pour « Précédent », la page quittée ne coupe pas le lien avec le lecteur.
chrome.webNavigation.onCommitted.addListener((d) => { if (heard?.tabId === d.tabId && (d.frameId === 0 || d.frameId === heard.frameId)) stop(); });
chrome.tabs.onRemoved.addListener((id) => { P.services('forget-tab', { tab: id }).catch(() => {}); if (heard?.tabId === id) stop(); });
chrome.windows.onRemoved.addListener((id) => { if (heard?.windowId === id) free(); });

const here = (from, options = {}) => listen({ recId: current(), tabId: runtime.get(current())?.chromeId, from, ...options });
Object.assign(commands, {
  'listen.page': (a) => here('page', { keyboard: !!a?.keyboard }),
  'listen.selection': (a) => here('selection', { keyboard: !!a?.keyboard }),
  'listen.add': () => addPage(current()),
  'listen.queue': async (a) => {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    await show({ queue: true, play: a?.play === true }, { recId: null, tabId: null, windowId: win.id }, !!a?.keyboard);
  },
  'listen.stop': () => stop(),
  'services.open': (id) => openPage('services', /^[a-z0-9-]+$/.test(id || '') ? '#' + id : ''),
});

export const MENU = [
  { id: 'pw-listen-here', title: 'Écouter à partir d’ici', contexts: ['page', 'link', 'image'] },
  { id: 'pw-listen-selection', title: 'Écouter la sélection', contexts: ['selection'] },
  { id: 'pw-listen-add', title: 'Ajouter à la file d’écoute', contexts: ['page'] },
  { id: 'pw-listen-add-link', title: 'Ajouter le lien à la file d’écoute', contexts: ['link'] },
];
export const menu = (items) => { for (const m of items) chrome.contextMenus.create({ ...m, documentUrlPatterns: ['http://*/*', 'https://*/*', 'file:///*'] }, () => void chrome.runtime.lastError); };
chrome.contextMenus.onClicked.addListener((info, tab) => {
  const recId = tab && byChrome.get(tab.id);
  if (!recId) return;
  if (info.menuItemId === 'pw-listen-add') return void addPage(recId);
  if (info.menuItemId === 'pw-listen-add-link') return void addLink(info.linkUrl);
  const from = { 'pw-listen-here': 'page', 'pw-listen-selection': 'selection' }[info.menuItemId];
  if (from) listen({ recId, tabId: tab.id, from, frameId: info.frameId || 0, target: info.targetElementId });
});
