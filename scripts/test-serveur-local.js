// Exécuté par test-serveur-local.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyServerTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const site = 'http://localhost:__PORT__/';
  const tabs = win.gBrowser;
  const main = tabs.selectedBrowser;
  const scene = (browser = main) => browser.closest('.browserStack').querySelector('.pouley-network');
  const page = browser => JSON.parse(scene(browser).contentTitle);
  try {
    const until = async (label, condition, tries = 160) => {
      for (let i = 0; i < tries; i++) {
        try { if (await condition()) return; } catch {}
        await wait(50);
      }
      throw new Error(label + ' | scène ' + scene()?.contentTitle + ' | page ' + main.contentTitle + ' ' + main.documentURI?.spec.slice(0, 60));
    };
    const control = async name => (await win.fetch('__CONTROL__' + name)).json();
    const load = (browser, url) => browser.fixupAndLoadURIString(url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    const click = id => {
      const s = scene();
      load(s, s.currentURI.specIgnoringRef + '#' + id);
    };
    const shot = async name => {
      await wait(350);
      const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'rgb(17,17,19)');
      const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await IOUtils.write(PathUtils.join(PathUtils.profileDir, 'captures', name + '.png'), new Uint8Array(await blob.arrayBuffer()));
    };
    win.resizeTo(1100, 760);

    // Port fermé, puis serveur lancé : un seul rechargement.
    load(main, site);
    await until('Écran dédié', () => /port __PORT__ ne répond pas/.test(page().error) && !page().games);
    await shot('attente');
    await control('start');
    await until('Retour tout seul', () => main.contentTitle === 'SERVEUR' && !scene());
    await wait(1500);
    let seen = await control('etat');
    if (seen.GET !== 1) throw new Error('Rechargements : ' + seen.GET);

    // Formulaire envoyé pendant l'arrêt : jamais renvoyé tout seul.
    await control('stop');
    const post = Cc['@mozilla.org/io/string-input-stream;1'].createInstance(Ci.nsIStringInputStream);
    post.setByteStringData('a=1');
    const mime = Cc['@mozilla.org/network/mime-input-stream;1'].createInstance(Ci.nsIMIMEInputStream);
    mime.addHeader('Content-Type', 'application/x-www-form-urlencoded');
    mime.setData(post);
    main.fixupAndLoadURIString(site + 'envoi', { postData: mime, triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    await until('Écran du formulaire', () => /formulaire/.test(page().hint));
    await control('start');
    await until('Serveur revenu', () => page().back && /renverra le formulaire/.test(page().hint));
    await wait(1500);
    seen = await control('etat');
    if (seen.POST || seen.GET !== 1) throw new Error('Formulaire renvoyé : ' + JSON.stringify(seen));
    await shot('formulaire');

    // Onglet masqué : plus aucune connexion ; affiché de nouveau, la page revient.
    await control('stop');
    load(main, site);
    await until('Nouvelle attente', () => /toute seule/.test(page().hint));
    const other = tabs.addTab('about:blank', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    const first = tabs.selectedTab;
    tabs.selectedTab = other;
    await until('Page masquée', () => page().hidden);
    await wait(400);
    const before = (await control('start')).connexions;
    await wait(2500);
    if ((await control('etat')).connexions !== before) throw new Error('Connexions pendant que l’onglet est masqué');
    tabs.selectedTab = first;
    await until('Retour après affichage', () => main.contentTitle === 'SERVEUR' && !scene());

    // Jouer en attendant : la partie n'est pas interrompue. Arrêter : plus rien ne part.
    await control('stop');
    load(main, site);
    await until('Attente avant le jeu', () => /toute seule/.test(page().hint));
    click('meanwhile');
    await until('Jeux affichés', () => page().games);
    await control('start');
    await until('Prévenu pendant le jeu', () => page().back && /partie/.test(page().hint));
    await shot('jeu');
    click('wait');
    await until('Attente arrêtée', () => /n’attend plus/.test(page().hint));
    await wait(400);
    const stopped = (await control('etat')).connexions;
    await wait(1500);
    if ((await control('etat')).connexions !== stopped) throw new Error('Connexions après l’arrêt');
    click('retry');
    await until('Réessayer', () => main.contentTitle === 'SERVEUR' && !scene());

    // Connexion acceptée puis coupée : pas de rechargement en boucle.
    await control('coupe');
    load(main, site);
    await until('Connexion coupée', () => /coupé la connexion/.test(page().error));
    const id = scene().dataset.scene;
    await wait(3000);
    if (scene()?.dataset.scene !== id) throw new Error('Rechargement en boucle');

    // Un site d'Internet garde les jeux.
    load(main, 'http://site.invalid/');
    await until('Site introuvable', () => scene().currentURI.spec.includes('reason=dnsNotFound') && !scene().currentURI.spec.includes('port='));
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 2500);
globalThis.pouleyServerTest = true;
