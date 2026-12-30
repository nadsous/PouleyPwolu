// Exécuté par test-ecrans.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyEcrTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const tabs = win.gBrowser;
  const main = tabs.selectedBrowser;
  const policy = WebExtensionPolicy.getByID(ADDON_ID);
  let failShot;
  try {
    ChromeUtils.registerWindowActor('PouleyEcrTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const bar = () => (doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar')).browsingContext;
    const panel = name => () => tabs.selectedBrowser.browsingContext.children.find(c => c.currentWindowGlobal?.documentURI.spec.includes(name));
    const ask = async (where, task, sel, value) => where().currentWindowGlobal.getActor('PouleyEcrTest').sendQuery('run', { task, sel, value });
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
    failShot = () => shot('echec');
    win.resizeTo(1200, 860);

    const memory = async label => {
      await wait(1500);
      const info = await ChromeUtils.requestProcInfo();
      const total = info.children.reduce((n, p) => n + p.memory, info.memory);
      console.log(`MEMOIRE ${label} : ${Math.round(total / 1048576)} Mo, ${info.children.length} processus`);
    };
    const info = async where => ask(where, 'info', 'body');
    load(main, '__LOCAL__/');
    await until('Page', () => main.contentTitle === 'PAGE');
    await wait(600);

    // Mode téléphone : ouvert puis quitté par la même commande.
    const full = (await info(() => main.browsingContext)).w;
    command('test-tel');
    await until('Largeur de téléphone', async () => (await info(() => main.browsingContext)).w === 390);
    await shot('telephone');
    await wait(500);
    command('test-tel');
    await until('Taille rendue', async () => (await info(() => main.browsingContext)).w === full);

    await memory('avant');
    command('test-ecrans');
    const views = await until('Trois vues', () => {
      const list = [...tabs.selectedBrowser.parentElement.querySelectorAll('browser[messagemanagergroup="pouley-ecrans"]')];
      return list.length === 3 && list.every(v => v.contentTitle === 'PAGE') && list;
    });
    const at3 = i => () => views[i].browsingContext;
    const all = () => Promise.all([0, 1, 2].map(i => info(at3(i))));
    const sizes = (await all()).map(v => v.w + 'x' + v.h).join();
    if (sizes !== '390x844,820x1180,1440x900') throw new Error('Tailles : ' + sizes);
    await ask(at3(0), 'scroll', 'body', 0.5);
    await until('Défilement lié', async () => (await all()).every(v => Math.abs(v.y - 0.5) < 0.01));
    await wait(300);
    await shot('ecrans');
    if (!(await all()).every(v => Math.abs(v.y - 0.5) < 0.01)) throw new Error('Défilement instable');
    await ask(at3(1), 'click', 'button');
    await wait(200);
    if ((await all()).map(v => v.clicks).join() !== ',1,') throw new Error('Clic recopié');
    if (!(await all()).every(v => v.cookie === 'visite=1')) throw new Error('Cookies du site absents');

    // Sans balise viewport, un téléphone affiche la page en 980 px : l'aperçu aussi.
    load(views[0], '__LOCAL__/sans');
    await until('Page sans viewport', async () => views[0].currentURI.spec.endsWith('/sans') && (await info(at3(0))).w === 980);
    load(views[0], '__LOCAL__/');
    await until('Retour', async () => !views[0].currentURI.spec.endsWith('/sans') && (await info(at3(0))).w === 390);

    const page = () => tabs.selectedBrowser.browsingContext;
    await ask(page, 'click', '#sync');
    await wait(100);
    await ask(at3(2), 'scroll', 'body', 0.9);
    await wait(500);
    if ((await info(at3(0))).y > 0.6) throw new Error('Défilement encore lié');
    await memory('trois vues');

    // Image des trois tailles : dimensions réelles, enregistrée dans Téléchargements.
    const dir = PathUtils.join(PathUtils.profileDir, 'captures');
    Services.prefs.setIntPref('browser.download.folderList', 2);
    Services.prefs.setStringPref('browser.download.dir', dir);
    await ask(page, 'click', '#shot');
    const file = PathUtils.join(dir, 'ecrans-127.0.0.1.png');
    await until('Image', async () => (await IOUtils.exists(file)) && (await IOUtils.stat(file)).size > 5000);

    const tab = tabs.selectedTab;
    tabs.selectedTab = tabs.getTabForBrowser(main);
    tabs.removeTab(tab);
    await until('Vues libérées', () => !doc.querySelector('browser[messagemanagergroup="pouley-ecrans"]') && views.every(v => !v.isConnected));
    // Enregistrer un nom déjà pris échoue : la réussite prouve que l'acteur est parti.
    await until('Acteur retiré', () => { ChromeUtils.registerWindowActor('PouleyEcrans', { child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/experiments/ecrans-acteur.sys.mjs' } }); return true; });
    ChromeUtils.unregisterWindowActor('PouleyEcrans');
    await memory('après fermeture');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    try { await failShot(); } catch {}
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
globalThis.pouleyEcrTest = true;
