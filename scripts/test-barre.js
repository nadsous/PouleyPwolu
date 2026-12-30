// Exécuté par test-barre.py dans la fenêtre Gecko de la copie de test uniquement.
win.setTimeout(async () => {
  try {
    const utils = {
      window: win, document: doc, navigator: win.navigator, KeyboardEvent: win.KeyboardEvent,
      Ci, Cc, ChromeUtils, _EU_Ci: Ci, _EU_Cc: Cc, _EU_ChromeUtils: ChromeUtils, _EU_Cu: Cu, _EU_OS: 'win',
    };
    Services.scriptloader.loadSubScript('resource://builtin-addons/pouleypwolu/EventUtils.js', utils);
    const key = k => utils.synthesizeKey(k, { ctrlKey: true }, win);
    const rect = id => doc.getElementById(id)?.getBoundingClientRect();
    const until = async (label, condition) => {
      for (let i = 0; i < 140; i++) {
        if (condition()) return;
        await new Promise(resolve => win.setTimeout(resolve, 50));
      }
      throw new Error(label + ' ' + win.gBrowser.selectedBrowser.contentTitle);
    };
    const tabs = win.gBrowser;
    await until('Barre absente', () => rect('pouley-sidebar')?.width > 0);
    const bar = doc.getElementById('pouley-sidebar');
    const width = rect('pouley-sidebox').width;
    const panel = () => rect('sidebar-box').width > 0;
    const page = name => tabs.selectedBrowser.currentURI.spec.endsWith('/pages/' + name + '.html');
    const agent = doc.getElementById('pouley-agent');
    const pause = agent.querySelector('button');
    pause.click();
    await until('Pause', () => agent.hasAttribute('paused'));
    pause.click();
    await until('Reprise', () => !agent.hasAttribute('paused'));
    const request = PathUtils.join(PathUtils.profileDir, 'mcp-request');
    const consent = doc.getElementById('pouley-consent');
    await IOUtils.writeJSON(request, { id: 'test', action: 'browser_click', origin: 'https://example.com', label: 'Essai' });
    await until('Autorisation', () => !consent.hidden);
    consent.lastChild.click();
    await until('Refus', () => consent.hidden);
    await IOUtils.remove(request);
    await auditLogin('openLogins');
    key('t');
    await until('Ctrl+T', () => page('newtab'));
    await until('Champ de recherche et assistants', () => tabs.selectedBrowser.contentTitle === 'NewTabOK');
    const addon = WebExtensionPolicy.getByID(ADDON_ID).extension;
    tabs.selectedTab = tabs.addTab(addon.baseURI.resolve('pages/acces.html'), { triggeringPrincipal: addon.principal });
    await until('Journal des accès', () => tabs.selectedBrowser.contentTitle === 'LogOK');
    key('t');
    await until('Autre onglet', () => tabs.selectedBrowser.contentTitle === 'NewTabOK');
    // Barre d'adresse et palette depuis le nouvel onglet : son champ, pas un onglet de plus.
    const newtab = tabs.selectedTab;
    const count = tabs.tabs.length;
    for (const k of ['l', 'k']) {
      key(k);
      await new Promise(resolve => win.setTimeout(resolve, 800));
      if (tabs.tabs.length !== count || tabs.selectedTab !== newtab) throw new Error('Ctrl+' + k + ' ouvre un onglet de plus');
    }
    await until('Champ du nouvel onglet', () => tabs.selectedBrowser.contentTitle === 'NewTabFocus');
    tabs.selectedTab = tabs.addTab(addon.baseURI.resolve('pages/projets.html'), { triggeringPrincipal: addon.principal });
    await until('Fiche et routine', () => tabs.selectedBrowser.contentTitle === 'ProjectOK');
    const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'rgb(17,17,19)');
    const canvas = new win.OffscreenCanvas(bmp.width, bmp.height);
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    await IOUtils.write(PathUtils.join(PathUtils.profileDir, 'captures', 'projets.png'), new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()));
    tabs.selectedTab = tabs.addTab(addon.baseURI.resolve('sidebar/index.html?page=settings'), { triggeringPrincipal: addon.principal });
    await until('Recherche et modes des paramètres', () => tabs.selectedBrowser.contentTitle === 'SettingsOK');
    key('h');
    await until('Ctrl+H', () => page('historique') && !panel());
    const history = tabs.selectedTab;
    key('j');
    await until('Ctrl+J', () => page('telechargements'));
    key('h');
    await until('Historique en double', () => tabs.selectedTab === history);
    key('b');
    await until('Ctrl+B', () => panel() && win.SidebarController.currentID === 'viewBookmarksSidebar');
    key('s');
    await until('Masquage', () => panel() && !rect('pouley-sidebox').width);
    doc.getElementById('pouley-hotzone').dispatchEvent(new win.MouseEvent('mouseenter'));
    await until('Survol', () => rect('pouley-sidebox').width === width);
    key('s');
    await until('Réouverture', () => panel() && !root.hasAttribute('pouley-hidden'));
    Services.prefs.setBoolPref('sidebar.position_start', false);
    await until('Droite', () => panel() && rect('pouley-sidebox').left >= rect('sidebar-box').right);
    if (!bar.isConnected || rect('pouley-sidebox').width !== width) throw new Error('Barre remplacée');
    const extension = WebExtensionPolicy.getByID(ADDON_ID).extension;
    await setTopBar(win, extension, true, 84);
    await until('Haut', () => panel() && rect('pouley-topbar')?.height === 84 && !bar.isConnected);
    key('b');
    await until('Fermeture des marque-pages', () => !panel());
    await setTopBar(win, extension, false, 0);
    await showSidebar(win, extension, true);
    await until('Retour latéral', () => rect('pouley-sidebar')?.width === width && !rect('pouley-topbar'));
    utils.synthesizeKey('u', { ctrlKey: true, altKey: true }, win);
    await until('Onglets Firefox', () => panel() && win.SidebarController.currentID === 'viewOpenTabsSidebar');
    key('h');
    await until('Historique avec panneau ouvert', () => tabs.selectedTab === history && panel());
    win.SidebarController.hide();
    await until('Panneau fermé', () => !panel() && rect('pouley-sidebar')?.width === width);
    key('e');
    await until('Assistant', () => panel() && win.SidebarController.currentID === 'viewGenaiChatSidebar');
    key('e');
    await until('Fermeture de l’assistant', () => !panel());
    const three = Array.from(tabs.tabs).filter(t => !t.pinned && !t.closing).slice(-3);
    const split = tabs.addTabSplitView(three.slice(0, 2), { insertBefore: three[0] });
    tabs.selectedTab = three[0];
    await until('Deux colonnes', () => three[0].splitview && rect(three[1].linkedPanel).width > 100);
    split.addTabs([three[2]]);
    tabs.selectedTab = three[2];
    await until('Trois colonnes', () => {
      const boxes = three.map(t => rect(t.linkedPanel));
      return boxes.length === 3 && boxes.every((b, i) => b.width > 100 && (!i || b.left >= boxes[i-1].right - 1));
    });
    split.unsplitTabs();
    await until('Fin du partage', () => !three[0].splitview);
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
