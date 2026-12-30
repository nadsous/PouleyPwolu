// Exécuté par test-environnements.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyEnvTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const tabs = win.gBrowser;
  const main = tabs.selectedBrowser;
  const policy = WebExtensionPolicy.getByID(ADDON_ID);
  try {
    ChromeUtils.registerWindowActor('PouleyEnvTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const bar = () => (doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar')).browsingContext;
    const panel = name => () => tabs.selectedBrowser.browsingContext.children.find(c => c.currentWindowGlobal?.documentURI.spec.includes(name));
    const ask = async (where, task, sel, value) => where().currentWindowGlobal.getActor('PouleyEnvTest').sendQuery('run', { task, sel, value });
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

    load(main, '__LOCAL__/panier?id=4#haut');
    await until('Page', () => main.contentTitle === 'PAGE');
    await wait(500);
    if ((await text(bar, '#btn-env')).length) throw new Error('Pastille sans environnement');

    // Éditeur du poulailler : adresse fausse refusée sur place, puis enregistrement.
    command('test-editeur');
    const editor = await until('Éditeur', async () => {
      for (const where of [panel('page=editor'), panel('panel='), () => tabs.selectedBrowser.browsingContext]) {
        try { if ((await text(where, '.env-add')).length) return where; } catch {}
      }
    });
    for (const [name, origin] of [['Local', '__LOCAL__/x'], ['Préprod', 'pas une adresse']]) {
      await ask(editor, 'click', '.env-add');
      await ask(editor, 'type', '.env-name', name);
      await ask(editor, 'type', '.env-origin', origin);
    }
    await ask(editor, 'click', '.actions .primary');
    await until('Erreur sous le champ', async () => (await text(editor, '.env-error'))[0] === 'Adresse non reconnue.');
    await shot('editeur');
    await ask(editor, 'type', '.env-origin', '__PREPROD__');
    await ask(editor, 'click', '.actions .primary');
    await until('Pastilles', async () => (await text(bar, '#btn-env'))[0] === 'Local' && (await text(bar, '.tab .env-tag')).join() === 'Local');
    await at('__LOCAL__/panier?id=4#haut');
    await shot('pastille');

    // Menu de la pastille : même page en préprod, dans un nouvel onglet.
    const menu = async label => {
      await ask(bar, 'click', '#btn-env');
      await until('Menu', async () => (await text(bar, '.pw-menu button')).includes(label));
    };
    await menu('Ouvrir en Préprod');
    await shot('menu');
    await ask(bar, 'click', '.pw-menu button', 'Ouvrir en Préprod');
    await at('__PREPROD__/panier?id=4#haut');
    await until('Pastille Préprod', async () => (await text(bar, '#btn-env'))[0] === 'Préprod' && (await text(bar, '.tab .env-tag')).length === 2);

    // Jeton : rien ne part sans accord.
    load(tabs.selectedBrowser, '__PREPROD__/retour?token=abc');
    await at('__PREPROD__/retour?token=abc');
    await wait(400);
    const count = tabs.tabs.length;
    const answer = async button => {
      await menu('Ouvrir en Local');
      await ask(bar, 'click', '.pw-menu button', 'Ouvrir en Local');
      const dialog = await until('Confirmation', () => win.gDialogBox.dialog?.frameContentWindow?.document.getElementById('commonDialog')?.getButton(button));
      if (button === 'cancel' && !/token/.test(win.gDialogBox.dialog.frameContentWindow.document.documentElement.textContent)) throw new Error('Paramètre non nommé');
      await wait(300);
      dialog.click();
      await until('Confirmation fermée', () => !win.gDialogBox.dialog);
    };
    await answer('cancel');
    await wait(500);
    if (tabs.tabs.length !== count) throw new Error('Ouvert malgré le refus');
    await answer('accept');
    await at('__LOCAL__/retour?token=abc');

    // Palette, côte à côte.
    load(tabs.selectedBrowser, '__LOCAL__/fiche');
    await at('__LOCAL__/fiche');
    await wait(400);
    command('new-tab');
    const palette = panel('panel=palette');
    await until('Palette', async () => (await text(palette, '.palette-input input')).length);
    await ask(palette, 'type', '.palette-input input', 'préprod');
    await until('Commandes', async () => (await text(palette, '.pl-item')).filter(t => t.includes('Ouvrir cette page en Préprod')).length === 2);
    await shot('palette');
    const wanted = (await text(palette, '.pl-item')).find(t => t.includes('côte à côte'));
    await ask(palette, 'click', '.pl-item', wanted);
    await until('Côte à côte', () => tabs.selectedTab.splitview && tabs.selectedTab.splitview.tabs.map(t => t.linkedBrowser.currentURI.spec).sort().join() === ['__LOCAL__/fiche', '__PREPROD__/fiche'].sort().join());

    // Barre en haut : le nom reste visible.
    command('test-haut');
    await until('Barre en haut', async () => !!doc.getElementById('pouley-topbar') && (await text(bar, '#btn-env .env-name')).length === 1);
    await shot('haut');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
globalThis.pouleyEnvTest = true;
