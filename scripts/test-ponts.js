// Exécuté par test-ponts.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyPonTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const tabs = win.gBrowser;
  const main = tabs.selectedBrowser;
  const policy = WebExtensionPolicy.getByID(ADDON_ID);
  try {
    ChromeUtils.registerWindowActor('PouleyPonTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const bar = () => (doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar')).browsingContext;
    const panel = name => () => tabs.selectedBrowser.browsingContext.children.find(c => c.currentWindowGlobal?.documentURI.spec.includes(name));
    const ask = async (where, task, sel, value) => where().currentWindowGlobal.getActor('PouleyPonTest').sendQuery('run', { task, sel, value });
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

    const page = () => main.browsingContext;
    load(main, policy.getURL('pages/tor.html'));
    await until('Page Tor', async () => (await text(page, '#go')).length);
    await ask(page, 'click', 'summary');

    // Pont faux : expliqué sur place, Tor ne démarre pas.
    await ask(page, 'click', '[value=custom]');
    await ask(page, 'click', '#custom');
    await until('Zone de texte', async () => (await text(page, '#custom')).length);
    await ask(page, 'type', '#custom', 'obfs4 192.0.2.1:443 --ControlPort 9051');
    await ask(page, 'click', '#go');
    await until('Erreur', async () => /Ligne 1/.test((await text(page, '#bridge-error'))[0]));
    if (tor.proc) throw new Error('Tor lancé avec un pont faux');
    await shot('faux-pont');

    await ask(page, 'click', '[value=__MODE__]');
    const start = Date.now();
    await ask(page, 'click', '#go');
    await until('Lancement', () => tor.proc);
    await shot('connexion');
    await until('Fenêtre Tor', () => torWindows().length === 1 && tor.state === 'ready', 1600);
    console.log('POULEY_DUREE ' + Math.round((Date.now() - start) / 1000) + ' s');
    if (savedBridges().mode !== '__MODE__') throw new Error('Choix non gardé');
    const secret = torWindows()[0].gBrowser.selectedBrowser;
    await until('Accueil Tor', () => /tor-accueil/.test(secret.currentURI.spec));
    load(secret, 'https://check.torproject.org/');
    await until('Vérification par le Tor Project', () => /Congratulations/.test(secret.contentTitle), 900)
      .catch(error => { throw new Error(error.message + ' | ' + secret.contentTitle); });
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    await stopTor();
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
globalThis.pouleyPonTest = true;
