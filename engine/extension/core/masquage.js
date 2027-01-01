// Éléments masqués : content/masquer-appliquer.js est enregistré pour les seuls sites où
// l'utilisateur en a masqué (storage.local « hidden »). Ailleurs, rien n'est chargé.
const ID = 'pouley-masquer';
const FILE = 'content/masquer-appliquer.js';

// « site.fr » vaut aussi pour « www.site.fr », comme dans masquer-appliquer.js.
export const patternsOf = (hidden) => Object.keys(hidden || {}).filter((h) => hidden[h]?.length && /^[a-z0-9.-]+$/i.test(h))
  .flatMap((h) => [`*://${h}/*`, `*://www.${h}/*`]).sort();

let queue = Promise.resolve();
function sync(hidden) {
  queue = queue.then(async () => {
    const matches = patternsOf(hidden);
    const [old] = await chrome.scripting.getRegisteredContentScripts({ ids: [ID] });
    if (!matches.length) return old && chrome.scripting.unregisterContentScripts({ ids: [ID] });
    const had = new Set(old?.matches);
    const added = matches.filter((m) => !had.has(m));
    if (!added.length && had.size === matches.length) return;
    const script = { id: ID, js: [FILE], matches, runAt: 'document_start', persistAcrossSessions: true };
    await (old ? chrome.scripting.updateContentScripts([script]) : chrome.scripting.registerContentScripts([script]));
    // Onglets du site déjà ouverts : ils suivent tout de suite, comme les prochains.
    if (!added.length) return;
    for (const tab of await chrome.tabs.query({ url: added, discarded: false })) {
      chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [FILE] }).catch(() => {});
    }
  }).catch((err) => console.error('[masquage]', err));
  return queue;
}

if (globalThis.chrome?.scripting) {
  chrome.storage.local.get('hidden').then(({ hidden }) => sync(hidden));
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.hidden) sync(changes.hidden.newValue); });
}
