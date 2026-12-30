// Ouverture automatique des PDF et des documents du web dans pages/lecteur.html.
import { store, openPage } from './main.js';
import { opensInReader } from '../lib/documents.js';

const PAGE = chrome.runtime.getURL('pages/lecteur.html');

const firefox = new Set(); // onglets qui demandent pdf.js pour leur prochain document

chrome.webRequest.onHeadersReceived.addListener((d) => {
  if (firefox.delete(d.tabId)) {
    if (d.statusCode !== 200 || !opensInReader(d)) return undefined;
    // Même servi en pièce jointe ou avec un type vague, il s'affiche.
    const headers = d.responseHeaders.filter((h) => !/^content-(type|disposition)$/i.test(h.name));
    return { responseHeaders: [...headers, { name: 'Content-Type', value: 'application/pdf' }] };
  }
  if (d.tabId < 0 || store.state?.settings.openDocuments === false || !opensInReader(d)) return undefined;
  // La page du lecteur n'est pas accessible aux sites : la navigation est arrêtée, puis l'onglet y va.
  chrome.tabs.update(d.tabId, { url: PAGE + '#url=' + encodeURIComponent(d.url) }).catch((err) => console.error('[lecteur]', err));
  return { cancel: true };
}, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] }, ['blocking', 'responseHeaders']);

// Bouton « Lecteur Firefox » : formulaires, scans et polices que notre moteur ne gère pas encore.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'lecteur.firefox' || sender.id !== chrome.runtime.id || !sender.tab || sender.url?.split(/[?#]/)[0] !== PAGE || !/^https?:/.test(msg.url)) return;
  firefox.add(sender.tab.id);
  chrome.tabs.update(sender.tab.id, { url: msg.url }).catch((err) => { firefox.delete(sender.tab.id); console.error('[lecteur]', err); });
});
chrome.tabs.onRemoved.addListener((id) => firefox.delete(id));

// Page Téléchargements : un fichier de l'ordinateur, désigné par son numéro de téléchargement.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'lecteur.download' || sender.id !== chrome.runtime.id || sender.url?.split(/[?#]/)[0] !== chrome.runtime.getURL('pages/telechargements.html')) return;
  if (Number.isInteger(msg.id)) openPage('lecteur', '#fichier=' + msg.id);
});
