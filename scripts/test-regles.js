// Exécuté par test-regles.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyRegTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const tabs = win.gBrowser;
  const main = tabs.selectedBrowser;
  const policy = WebExtensionPolicy.getByID(ADDON_ID);
  try {
    ChromeUtils.registerWindowActor('PouleyRegTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const bar = () => (doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar')).browsingContext;
    const panel = name => () => tabs.selectedBrowser.browsingContext.children.find(c => c.currentWindowGlobal?.documentURI.spec.includes(name));
    const ask = async (where, task, sel, value) => where().currentWindowGlobal.getActor('PouleyRegTest').sendQuery('run', { task, sel, value });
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

    const site = () => main.browsingContext;
    const page = () => tabs.selectedBrowser.browsingContext;
    const visit = async (url, wanted) => {
      load(main, url);
      await until('Attendu « ' + wanted + ' »', async () => main.currentURI.spec === url && (last = (await text(site, '#out'))[0]) === wanted)
        .catch(error => { throw new Error(error.message + ' | reçu : ' + last); });
    };
    let last;
    const dynamic = () => ChromeUtils.importESModule('resource://gre/modules/ExtensionDNR.sys.mjs').ExtensionDNR.getRuleManager(policy.extension).getDynamicRules().length;

    await visit('__SITE__/a', '- | échec | paiement');
    const shield = dynamic();
    if (shield < 2) throw new Error('Bouclier absent : ' + shield);
    if ((await text(bar, '#btn-rules')).length) throw new Error('Témoin sans règle');
    command('test-regles');
    await until('Page des règles', async () => (await text(page, '#none')).length);
    const rule = async fields => {
      if (!(await text(page, '#editor')).length) await ask(page, 'click', '#new');
      for (const [sel, value] of fields) await ask(page, value === true ? 'click' : 'type', sel, value === true ? undefined : value);
      await ask(page, 'click', '#save');
    };

    // Site prérempli, adresse trop large refusée sur place.
    await rule([['[value=redirect]', true], ['[name=url]', 'https://*/v2/*'], ['[name=to]', '__API__/api/*']]);
    await until('Erreur', async () => /adresse complète/.test((await text(page, '#error'))[0]));
    if ((await text(page, '[name=site]'))[0] !== 'localhost') throw new Error('Site non prérempli');
    await shot('erreur');
    await rule([['[name=url]', 'https://api.example/v2/*']]);
    await until('Règle 1', async () => (await text(page, '.rule')).length === 1);
    await rule([['[value=header]', true], ['[name=header]', 'X-Debug'], ['[name=value]', '1']]);
    await until('Règle 2', async () => (await text(page, '.rule')).length === 2);
    await rule([['[value=block]', true], ['[name=url]', '__API__/pay.js']]);
    await until('Règle 3', async () => (await text(page, '.rule')).length === 3);
    await shot('liste');

    // En-tête de sécurité : prévenu avant d'enregistrer.
    await ask(page, 'click', '#new');
    await ask(page, 'click', '[value=header]');
    await ask(page, 'type', '[name=where]', 'response');
    await ask(page, 'type', '[name=op]', 'remove');
    await ask(page, 'type', '[name=header]', 'Content-Security-Policy');
    await until('Avertissement', async () => (await text(page, '#danger')).length === 1 && !(await text(page, '#value-box')).length);
    await shot('securite');
    await ask(page, 'click', '#cancel');

    tabs.selectedTab = tabs.getTabForBrowser(main);
    await visit('__SITE__/b', '1 | /api/liste?n=1 1 | sans paiement');
    await until('Témoin', async () => (await text(bar, '#btn-rules'))[0] === '3 règles');
    await shot('temoin');
    await visit('http://127.0.0.1:__SITEPORT__/c', '- | échec | paiement'); // autre site : rien
    await until('Pas de témoin', async () => !(await text(bar, '#btn-rules')).length);

    await visit('__SITE__/d', '1 | /api/liste?n=1 1 | sans paiement');
    await until('Témoin revenu', async () => (await text(bar, '#btn-rules')).length);
    await ask(bar, 'click', '#btn-rules');
    await until('Menu', async () => (await text(bar, '.pw-menu button')).includes('Tout couper'));
    await ask(bar, 'click', '.pw-menu button', 'Tout couper');
    await until('Témoin parti', async () => !(await text(bar, '#btn-rules')).length);
    await visit('__SITE__/e', '- | échec | paiement');
    if (dynamic() !== shield) throw new Error('Bouclier modifié');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
globalThis.pouleyRegTest = true;
