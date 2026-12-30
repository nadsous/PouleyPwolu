// Ouverture automatique des PDF et des documents du web dans pages/lecteur.html.
import { store, openPage } from './main.js';
import { opensInReader } from '../lib/documents.js';

const PAGE = chrome.runtime.getURL('pages/lecteur.html');

chrome.webRequest.onHeadersReceived.addListener((d) => {
  if (d.tabId < 0 || store.state?.settings.openDocuments === false || !opensInReader(d)) return undefined;
  // La page du lecteur n'est pas accessible aux sites : la navigation est arrêtée, puis l'onglet y va.
  chrome.tabs.update(d.tabId, { url: PAGE + '#url=' + encodeURIComponent(d.url) }).catch((err) => console.error('[lecteur]', err));
  return { cancel: true };
}, { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] }, ['blocking', 'responseHeaders']);

// Page Téléchargements : un fichier de l'ordinateur, désigné par son numéro de téléchargement.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'lecteur.download' || sender.id !== chrome.runtime.id || sender.url?.split(/[?#]/)[0] !== chrome.runtime.getURL('pages/telechargements.html')) return;
  if (Number.isInteger(msg.id)) openPage('lecteur', '#fichier=' + msg.id);
});
