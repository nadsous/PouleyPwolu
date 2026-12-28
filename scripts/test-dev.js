// Exécuté par test-dev.py dans la fenêtre Gecko de la copie de test uniquement.
win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  try {
    const bar = () => doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar');
    const page = () => win.gBrowser.selectedBrowser;
    const until = async (label, condition, tries = 240) => {
      for (let i = 0; i < tries; i++) {
        try { const r = condition(); if (r) return r; } catch {}
        await wait(50);
      }
      throw new Error(label + ' | page ' + page().contentTitle + ' | barre ' + bar()?.contentTitle);
    };
    const send = name => Services.obs.notifyObservers(win, COMMAND_TOPIC, name);
    const go = url => page().fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    const same = (label, got, want) => { if (got !== want) throw new Error(`${label} : « ${got} » au lieu de « ${want} »`); };
    let visit = 0;
    // L'annonce part dès le début du rechargement : attendre la page rechargée.
    const reloaded = (tab, hits) => until('Site rechargé', () => JSON.parse(tab.linkedBrowser.contentTitle).hits === hits);
    const state = async (host, seed) => {
      if (seed) { go(`http://${host}/?semer`); await until('Semer ' + host, () => page().currentURI.hostPort === host && page().contentTitle === 'SEME'); }
      const search = '?' + ++visit;
      go(`http://${host}/${search}`);
      return until('État ' + host, () => { const s = JSON.parse(page().contentTitle); return s.host === host && s.search === search && s; });
    };
    // Boîte de confirmation : vérifie son texte, puis répond.
    const answer = async (button, text) => {
      const box = await until('Confirmation', () => {
        const d = win.gDialogBox.dialog?._frame.contentDocument.querySelector('dialog');
        return d && d.getButton('accept') && !d.getButton('accept').disabled && d;
      });
      await wait(200);
      const shown = box.ownerDocument.documentElement.textContent + box.ownerDocument.getElementById('infoBody')?.textContent;
      if (!shown.includes(text)) throw new Error('Texte de confirmation : ' + shown);
      box.getButton(button).click();
      await until('Confirmation fermée', () => !win.gDialogBox.isOpen);
    };
    const toast = text => until('Annonce ' + text, () => bar().contentTitle.includes(text));

    const ALL = 'ls ss idb cache sw';
    const WWW = 'www.exemple.localhost:PORT_A';
    const PORT = 'www.exemple.localhost:PORT_B';
    const VOISIN = 'voisin.exemple.localhost:PORT_A';
    const AUTRE = 'autre.localhost:PORT_B';
    await wait(1500);
    for (const host of [AUTRE, VOISIN, PORT, WWW]) {
      const s = await state(host, true);
      same('Semé ' + host, s.left, (host === AUTRE ? 'hote ' : 'hote parent ') + ALL);
      same('En cache ' + host, s.hits, 1);
    }

    // Cache : seul le site affiché est redemandé au serveur, et rien d'autre ne part.
    send('test-dev.hardReload');
    await until('Rechargé sans cache', () => JSON.parse(page().contentTitle).hits === 2);
    same('Données après rechargement', (await state(WWW)).left, 'hote parent ' + ALL);
    same('Cache voisin', (await state(AUTRE)).hits, 1);

    // Annuler ne supprime rien.
    await state(WWW);
    send('test-dev.clearSite');
    await answer('cancel', 'communs à tous ses ports');
    await wait(500);
    same('Après annulation', (await state(WWW)).left, 'hote parent ' + ALL);

    // Effacer depuis la palette, avec un vrai clic.
    send('edit-url');
    await answer('accept', 'communs à tous ses ports');
    await toast('effacés');
    await reloaded(win.gBrowser.selectedTab, 3);
    same('Site effacé', (await state(WWW)).left, '');
    same('Même hôte, autre port', (await state(PORT)).left, ALL);
    same('Sous-domaine voisin', (await state(VOISIN)).left, 'hote ' + ALL);
    const other = await state(AUTRE);
    same('Autre site', other.left, 'hote ' + ALL);
    same('Cache de l’autre site', other.hits, 1);
    console.log('POULEY_DEV effacement limité au site');

    // Depuis les réglages : le bouton vise le dernier site affiché.
    await state(WWW, true);
    await until('Annonces parties', () => bar().contentTitle === 'T:');
    const siteTab = win.gBrowser.selectedTab;
    send('test-settings');
    await until('Réglages', () => win.gBrowser.selectedTab !== siteTab);
    await answer('accept', WWW);
    await toast('effacés');
    await reloaded(siteTab, 4);
    // Les outils visent aussi ce site, et le ramènent à l'écran.
    const { DevToolsShim } = lazy;
    send('test-tab.devtools');
    await until('Outils ouverts', () => win.gBrowser.selectedTab === siteTab && DevToolsShim.hasToolboxForTab(siteTab));
    console.log('POULEY_DEV outils ouverts');
    await wait(800);
    await (await DevToolsShim.getToolboxForTab(siteTab)).destroy();
    same('Effacé depuis les réglages', (await state(WWW)).left, '');

    // Un échec est annoncé, jamais « effacés ».
    await until('Annonces parties', () => bar().contentTitle === 'T:');
    const real = clearData;
    clearData = () => Promise.reject(new Error('essai'));
    send('test-dev.clearSite');
    await answer('accept', WWW);
    await toast('échoué');
    if (bar().contentTitle.includes('effacés')) throw new Error('Échec annoncé comme réussi');
    clearData = real;

    await until('Annonces parties', () => bar().contentTitle === 'T:');
    send('test-data.clearAll');
    await answer('accept', 'tous les sites');
    await toast('effacés');
    same('Tout effacé', (await state(AUTRE)).left, '');
    same('Tout effacé (voisin)', (await state(VOISIN)).left, '');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 2500);
