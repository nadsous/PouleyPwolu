// Exécuté par test-rapport.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyBugTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const tabs = win.gBrowser;
  const main = tabs.selectedBrowser;
  const policy = WebExtensionPolicy.getByID(ADDON_ID);
  try {
    ChromeUtils.registerWindowActor('PouleyBugTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const bar = () => (doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar')).browsingContext;
    const panel = name => () => tabs.selectedBrowser.browsingContext.children.find(c => c.currentWindowGlobal?.documentURI.spec.includes(name));
    const ask = async (where, task, sel, value) => where().currentWindowGlobal.getActor('PouleyBugTest').sendQuery('run', { task, sel, value });
    const text = (where, sel) => ask(where, 'text', sel);
    const until = async (label, condition, tries = 140) => {
      let last;
      for (let i = 0; i < tries; i++) {
        try { last = await condition(); if (last) return last; } catch (error) { last = error; }
        await wait(50);
      }
      throw new Error(label + ' | ' + last + ' | ' + tabs.selectedBrowser.currentURI.spec);
    };
    const shot = async name => {
      await wait(350);
      const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'rgb(17,17,19)');
      const canvas = doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await IOUtils.write(PathUtils.join(PathUtils.profileDir, 'captures', name + '.png'), new Uint8Array(await blob.arrayBuffer()));
    };
    const load = (browser, url) => browser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    const at = url => until(url, () => tabs.selectedBrowser.currentURI.spec === url);
    const command = name => Services.obs.notifyObservers(win, COMMAND_TOPIC, name);
    win.resizeTo(1200, 860);

    const page = () => tabs.selectedBrowser.browsingContext;
    const bug = () => main.browsingContext;
    load(main, '__LOCAL__/panier?client=sentinelle');
    await until('Page', () => main.contentTitle === 'PAGE');
    await wait(500);

    // Avant Démarrer : la page n'est pas rechargée et l'erreur n'est pas gardée.
    command('test-bug');
    await until('Démarrer', async () => (await text(bug, '^button')).join() === 'Annuler,Démarrer');
    const color = await ask(bug, 'style', '^.go');
    if (color !== 'rgb(255, 225, 0)') throw new Error('Témoin sans style : ' + color);
    await shot('demarrer');
    await ask(bug, 'click', '^button', 'Annuler');
    await until('Annulé', async () => !(await text(bug, '^button')).length);
    command('test-bug');
    await until('Démarrer', async () => (await text(bug, '^button')).includes('Démarrer'));
    await ask(bug, 'click', '^button', 'Démarrer');
    await until('Témoin après rechargement', async () => (await text(bug, '^button')).join() === 'Stylo,Annuler,Terminer');
    await ask(bug, 'click', '#payer');
    await wait(500);
    await shot('collecte');
    await ask(bug, 'click', '^button', 'Terminer');

    await until('Relecture', async () => (await text(page, '#context code')).length);
    if ((await text(bug, '^button')).length) throw new Error('Témoin resté dans la page');
    const all = (await text(page, 'code')).concat(await text(page, '#title')).join('\n');
    if (/sentinelle/.test(all)) throw new Error('Secret dans le rapport : ' + all);
    for (const part of ['Paiement refusé', 'Erreur au chargement', 'POST __LOCAL__/api/payer?carte=… → 500', '__LOCAL__/panier?client=…', 'Windows 1', '100 %', ' × '])
      if (!all.includes(part)) throw new Error('Manque ' + part + ' dans ' + all);
    if ((await text(page, '#errors code')).length !== 2) throw new Error('Erreurs : ' + all);
    await until('Capture', async () => (await text(page, '#shot')).length);
    await shot('relecture');

    // Une ligne retirée ne part pas dans la copie.
    await ask(page, 'type', '#steps', '1. Je clique sur Payer');
    await ask(page, 'click', '#requests input');
    await ask(page, 'click', '#copy');
    const copied = await until('Copie', () => {
      const t = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable);
      t.init(null); t.addDataFlavor('text/plain');
      Services.clipboard.getData(t, Services.clipboard.kGlobalClipboard);
      const out = {}; t.getTransferData('text/plain', out);
      const s = out.value.QueryInterface(Ci.nsISupportsString).data;
      return s.includes('Je clique sur Payer') && s;
    });
    if (/sentinelle|api\/payer/.test(copied) || !copied.includes('Paiement refusé')) throw new Error('Copie : ' + copied);

    // Fermer l'onglet observé arrête tout.
    tabs.selectedTab = tabs.getTabForBrowser(main);
    await wait(500);
    command('test-bug');
    await until('Démarrer', async () => (await text(bug, '^button')).includes('Démarrer'));
    await ask(bug, 'click', '^button', 'Démarrer');
    await until('Témoin', async () => (await text(bug, '^button')).includes('Terminer'));
    const count = tabs.tabs.length;
    tabs.removeTab(tabs.getTabForBrowser(main));
    await wait(700);
    if (tabs.tabs.length >= count) throw new Error('Rapport ouvert après la fermeture');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
globalThis.pouleyBugTest = true;
