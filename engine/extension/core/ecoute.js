// Lecture à voix haute. Le lecteur (pages/ecoute.html) est posé en bas de la page par le moteur ;
// il tient les phrases et la voix. Ici : trouver le texte, ouvrir, fermer, garder l'onglet éveillé.
import { commands, runtime, byChrome, findTab, current, sendUi, activateTab } from './main.js';

const P = chrome.pouleyPrivate;
const PAGE = chrome.runtime.getURL('pages/ecoute.html');
const HIGHLIGHT = '::highlight(pouley-ecoute) { background-color: #ffe466; color: #111; }';
const WHY = {
  article: 'Aucun article trouvé ici. Sélectionne le texte, puis clic droit › Écouter la sélection.',
  selection: 'Sélectionne d’abord du texte.',
  field: 'Les champs de saisie restent privés.',
};
const say = (text) => sendUi('toast', { text });
let heard = null; // { recId, tabId, windowId }

export async function readTab(tabId, { from = 'page', frameId = 0, target } = {}) {
  const where = { tabId, frameIds: [frameId] };
  await chrome.scripting.executeScript({ target: where, files: ['lib/article.js', 'content/ecoute.js'] });
  const [{ result }] = await chrome.scripting.executeScript({ target: where, func: (f, t) => self.__pouleyEcoute.read(f, t), args: [from, target ?? null] });
  if (result.error) return result;
  // Langue absente de la page : Firefox la reconnaît sur place, rien n'est envoyé.
  const sample = result.sentences.slice(0, 40).map((s) => s.t).join(' ').slice(0, 2000);
  const guess = await chrome.i18n.detectLanguage(sample).catch(() => null);
  const sure = guess?.isReliable && guess.languages[0]?.language;
  result.lang = sure && sure !== 'un' && (!result.lang || sure !== result.lang.toLowerCase().split('-')[0]) ? sure : result.lang || 'fr';
  return result;
}

async function listen({ tabId, recId, from, frameId = 0, target, keyboard = false }) {
  const f = findTab(recId);
  if (tabId == null || !f) return;
  if (!/^(https?|file):/.test(f.rec.url)) return say('La lecture fonctionne sur les pages web.');
  let text;
  try { text = await readTab(tabId, { from, frameId, target }); } catch (err) { console.warn('[écoute]', err); return say('Cette page ne laisse pas lire son texte.'); }
  if (text.error) return say(WHY[text.error]);
  await chrome.scripting.insertCSS({ target: { tabId, frameIds: [frameId] }, css: HIGHLIGHT }).catch(() => {});
  const { windowId } = await chrome.tabs.get(tabId);
  await chrome.storage.session.set({ ecoute: { ...text, tabId, frameId } });
  free();
  heard = { recId, tabId, windowId, frameId };
  const rt = runtime.get(recId);
  if (rt) rt.listening = true;
  await P.player(windowId, 'open', { keyboard });
}

function free() {
  const rt = heard && runtime.get(heard.recId);
  if (rt) rt.listening = false;
  heard = null;
}
async function stop() {
  const was = heard;
  free();
  if (was) await P.player(was.windowId, 'close').catch(() => {});
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id || sender.url !== PAGE || !String(msg?.type).startsWith('ecoute.')) return;
  if (msg.type === 'ecoute.stop') stop();
  if (msg.type === 'ecoute.tab' && heard) activateTab(heard.recId);
  if (msg.type === 'ecoute.voices' && heard) P.player(heard.windowId, 'voices').catch(() => say('Ouvre Paramètres Windows › Heure et langue › Voix.'));
});
// Gardée en mémoire pour « Précédent », la page quittée ne coupe pas le lien avec le lecteur.
chrome.webNavigation.onCommitted.addListener((d) => { if (heard?.tabId === d.tabId && (d.frameId === 0 || d.frameId === heard.frameId)) stop(); });
chrome.tabs.onRemoved.addListener((id) => { if (heard?.tabId === id) stop(); });
chrome.windows.onRemoved.addListener((id) => { if (heard?.windowId === id) free(); });

const here = (from, options = {}) => listen({ recId: current(), tabId: runtime.get(current())?.chromeId, from, ...options });
Object.assign(commands, {
  'listen.page': (a) => here('page', { keyboard: !!a?.keyboard }),
  'listen.selection': (a) => here('selection', { keyboard: !!a?.keyboard }),
  'listen.stop': () => stop(),
});

const MENU = [
  { id: 'pw-listen-here', title: 'Écouter à partir d’ici', contexts: ['page', 'link', 'image'] },
  { id: 'pw-listen-selection', title: 'Écouter la sélection', contexts: ['selection'] },
];
export { MENU };
export const menu = (items) => { for (const m of items) chrome.contextMenus.create({ ...m, documentUrlPatterns: ['http://*/*', 'https://*/*', 'file:///*'] }, () => void chrome.runtime.lastError); };
chrome.contextMenus.onClicked.addListener((info, tab) => {
  const from = { 'pw-listen-here': 'page', 'pw-listen-selection': 'selection' }[info.menuItemId];
  const recId = from && tab && byChrome.get(tab.id);
  if (recId) listen({ recId, tabId: tab.id, from, frameId: info.frameId || 0, target: info.targetElementId });
});
