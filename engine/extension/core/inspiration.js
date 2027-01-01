// « S'inspirer d'un élément » : une fiche de style lisible par n'importe quelle IA ou par un
// développeur (content/fiche.js la lit, pages/fiche.html la montre avant toute copie).
import { commands, runtime, findTab, current, sendUi, openTab, openPage, ready, store } from './main.js';
import { pickElement, photoElement } from './tools.js';

const say = (text) => sendUi('toast', { text });
async function inspire() {
  const id = current();
  const f = id && findTab(id);
  const tabId = runtime.get(id)?.chromeId;
  if (tabId == null || !f || !/^https?:|^file:/.test(f.rec.url)) return say('Cet outil fonctionne sur les pages web.');
  const ask = async (func) => (await chrome.scripting.executeScript({ target: { tabId }, func }))[0].result;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content/fiche.js'] });
    if (await ask(() => self.__pouleyPrivate())) return say('Rien n’est lu sur une page de mot de passe ou de paiement.');
    if (!await pickElement(tabId, { hint: 'Clique sur l’élément qui te plaît · molette ou ↑ ↓ pour l’agrandir · Échap pour annuler' })) return;
    const fiche = await ask(() => self.__pouleyFiche());
    if (!fiche) return say('Cet élément a disparu de la page.');
    const image = await photoElement(tabId, { clear: true }).catch(() => null);
    await chrome.storage.session.set({ fiche: { fiche, image, at: Date.now() } });
    openPage('fiche');
  } catch (err) {
    console.warn('[fiche]', err);
    say('Cette page ne laisse pas lire son style.');
  }
}

Object.assign(commands, { 'style.pick': () => inspire() });

// Ouverture dans un assistant, demandée par la page de la fiche.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('pages/fiche.html'))) return false;
  if (msg?.type === 'fiche.assistants') {
    ready.then(() => reply({ chosen: store.state.settings.ai, list: Object.entries(self.PouleyConfig.AI_PROVIDERS).map(([id, a]) => ({ id, label: a.label })) }));
    return true;
  }
  if (msg?.type === 'fiche.open') {
    const ai = self.PouleyConfig.AI_PROVIDERS[msg.id];
    if (ai) openTab({ url: msg.text ? self.PouleyConfig.fill(ai.ask, msg.text) : ai.home });
  }
  return false;
});
