// Exécuté par test-tor.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyTorTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  try {
    const utils = {
      window: win, document: win.document, navigator: win.navigator, KeyboardEvent: win.KeyboardEvent,
      Ci, Cc, ChromeUtils, _EU_Ci: Ci, _EU_Cc: Cc, _EU_ChromeUtils: ChromeUtils, _EU_Cu: Cu, _EU_OS: 'win',
    };
    Services.scriptloader.loadSubScript('resource://builtin-addons/pouleypwolu/EventUtils.js', utils);
    const profile = PathUtils.profileDir;
    let page = null, secret = null;
    const until = async (label, condition, tries = 200) => {
      for (let i = 0; i < tries; i++) {
        try { if (await condition()) return; } catch {}
        await wait(50);
      }
      throw new Error(label + ' | page ' + page?.contentTitle + ' | fenêtre Tor ' + secret?.browsingContext.currentWindowGlobal?.documentURI.spec + ' ' + secret?.contentTitle + ' | tor ' + tor.state + ' ' + tor.error);
    };
    const mode = name => IOUtils.writeUTF8(PathUtils.join(profile, 'mode'), name);
    const inPage = () => JSON.parse(page.contentTitle);
    const load = (browser, url) => browser.fixupAndLoadURIString(url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    const shot = async name => {
      await wait(400);
      const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'rgb(17,17,19)');
      const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await IOUtils.write(PathUtils.join(profile, 'captures', name + '.png'), new Uint8Array(await blob.arrayBuffer()));
    };
    const policy = WebExtensionPolicy.getActiveExtensions().find(p => p.getURL('').startsWith('moz-extension:') && /pouley/i.test(p.id + p.name));
    win.resizeTo(1100, 820);
    page = win.gBrowser.selectedBrowser;

    // Tor refuse de démarrer : la raison est écrite, et Entrée suffit pour réessayer.
    await mode('locked');
    load(page, policy.getURL('pages/tor.html?auto=1'));
    await until('Échec affiché', () => inPage().failed);
    if (!/tourne déjà pour ce profil/.test(inPage().status)) throw new Error('Raison absente : ' + inPage().status);
    if (inPage().go !== 'Réessayer' || inPage().focus !== 'go') throw new Error('Nouvel essai : ' + page.contentTitle);
    await shot('echec');

    // Arrêt pendant la connexion : la page ne reste pas bloquée.
    await mode('hang');
    page.focus();
    utils.synthesizeKey('KEY_Enter', {}, win);
    await until('Connexion en cours', () => / 10 %/.test(inPage().status) && !inPage().failed);
    await shot('connexion');
    await stopTor();
    await until('Annulation affichée', () => inPage().failed && /annulée/.test(inPage().status));

    // Les deux PouleyPwolu gardent Tor ouvert ensemble.
    await mode('ok');
    utils.synthesizeKey('KEY_Enter', {}, win);
    await until('Fenêtre Tor', () => torWindows().length === 1 && tor.active && tor.proxy);
    if (tor.proxy.port === 9155) throw new Error('Port fixe');
    if (!(await IOUtils.exists(PathUtils.join(profile, 'tor', 'lock')))) throw new Error('Dossier Tor hors du profil');
    await IOUtils.writeUTF8(PathUtils.join(profile, 'pret'), '1');
    const peer = await IOUtils.readUTF8(PathUtils.join(profile, 'peer'));
    await until('Tor dans l’autre PouleyPwolu', () => IOUtils.exists(peer), 600);
    secret = torWindows()[0].gBrowser.selectedBrowser;
    await until('Accueil Tor', () => /tor-accueil/.test(secret.currentURI.spec));
    load(secret, 'http://site.test__SITE__secret-1');
    await until('Page par Tor', () => secret.contentTitle === 'PAR TOR');
    const refused = async (host, path) => {
      load(secret, 'http://' + host + '__SITE__' + path);
      await until('Refus de ' + path, () => {
        const uri = secret.browsingContext.currentWindowGlobal.documentURI.spec;
        return uri.startsWith('about:neterror') && uri.includes(path);
      });
    };
    const normal = win.gBrowser.selectedBrowser;
    load(normal, 'http://site.test__SITE__normal');
    await until('Page normale', () => normal.contentTitle === 'EN DIRECT');

    // Firefox enverrait ces deux adresses en direct, même avec un proxy.
    await refused('exception.test', 'secret-exception');
    await refused('127.0.0.1', 'secret-local');

    // Tor plante : ses fenêtres sont coupées, puis repartent avec le nouveau port.
    await tor.proc.kill(0);
    await until('Arrêt vu', () => tor.state === 'off');
    await refused('site.test', 'secret-2');
    await startTor();
    load(secret, 'http://site.test__SITE__secret-3');
    await until('Reprise', () => secret.contentTitle === 'PAR TOR');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    await stopTor();
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 2500);
globalThis.pouleyTorTest = true;
