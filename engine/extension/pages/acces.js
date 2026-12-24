const list = document.querySelector('#list');
const refresh = document.querySelector('#refresh');
const names = {
  browser_project: 'Lecture du projet partagé', browser_find: 'Recherche dans la page',
  browser_back: 'Page précédente', browser_forward: 'Page suivante', browser_new_tab: 'Nouvel onglet',
  browser_close_tab: 'Fermeture d’un onglet',
  browser_navigate: 'Navigation', browser_read: 'Lecture du texte', browser_links: 'Liste des liens',
  browser_tabs: 'Liste des onglets', browser_select: 'Sélection d’un onglet', browser_snapshot: 'Liste des contrôles',
  browser_click: 'Clic', browser_fill: 'Saisie', browser_close: 'Fermeture de session',
  unknown: 'Outil inconnu', openLogins: 'Ouverture du coffre', addLogin: 'Ajout au coffre',
  modifyLogin: 'Mise à jour d’un identifiant', removeLogin: 'Suppression d’un identifiant',
  'passwordmgr-form-submission-detected': 'Envoi d’un formulaire de connexion',
  'passwordmgr-crypto-login': 'Déverrouillage du coffre',
  'passwordmgr-crypto-loginCanceled': 'Déverrouillage annulé',
};
function block(className, text) {
  const element = document.createElement('div');
  element.className = className;
  if (text) element.textContent = text;
  return element;
}
async function load() {
  refresh.disabled = true;
  try {
    const events = await browser.pouleyPrivate.getAccessLog();
    const rows = document.createDocumentFragment();
    let lastDay;
    for (const { time, action, result, site, client } of events) {
      const date = new Date(time);
      const day = date.toLocaleDateString('fr-FR', { dateStyle: 'long' });
      if (day !== lastDay) rows.append(block('day', day));
      lastDay = day;
      const row = block('row');
      const info = block('txt');
      const source = action.startsWith('browser_') || action === 'unknown' ? 'MCP' : 'Coffre';
      info.append(block('title', names[action] || action), block('url', [source, client, site].filter(Boolean).join(' · ')));
      row.append(block('time', date.toLocaleTimeString('fr-FR')), info,
        block('chip ' + (result === 'refusé' ? 'denied' : 'ok'), result));
      rows.append(row);
    }
    if (!events.length) rows.append(block('empty', 'Aucun accès enregistré.'));
    list.replaceChildren(rows);
  } catch {
    list.replaceChildren(block('empty', 'Lecture du journal impossible.'));
  } finally { refresh.disabled = false; }
}
refresh.onclick = load;
load();
