// Exécuté par test-sessions.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleySesTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const tabs = win.gBrowser;
  const main = tabs.selectedBrowser;
  const policy = WebExtensionPolicy.getByID(ADDON_ID);
  try {
    ChromeUtils.registerWindowActor('PouleySesTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const bar = () => (doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar')).browsingContext;
    const panel = name => () => tabs.selectedBrowser.browsingContext.children.find(c => c.currentWindowGlobal?.documentURI.spec.includes(name));
    const ask = async (where, task, sel, value) => where().currentWindowGlobal.getActor('PouleySesTest').sendQuery('run', { task, sel, value });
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

    const { ContextualIdentityService: CI } = ChromeUtils.importESModule('moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs');
    const jars = name => CI.getPublicIdentities().filter(c => c.name === name).map(c => c.userContextId);
    const cookie = userContextId => Services.cookies.getCookiesFromHost('127.0.0.1', { userContextId }).map(c => c.value).join();
    const page = () => tabs.selectedBrowser.browsingContext;
    const shows = async (user, path) => until(`${path} montre ${user}`, async () => tabs.selectedBrowser.currentURI.spec === '__LOCAL__' + path && (await text(page, '#out'))[0] === user);
    const visit = async (path, user) => { load(tabs.selectedBrowser, '__LOCAL__' + path); await shows(user, path); await wait(400); };
    const flag = PathUtils.join(PathUtils.profileDir, 'second');
    const choose = async (parent, item) => {
      command('test-menu');
      await until('Menu', async () => (await text(bar, '.pw-menu button')).some(t => t.startsWith(parent)));
      const label = (await text(bar, '.pw-menu button')).find(t => t.startsWith(parent));
      await ask(bar, 'click', '.pw-menu button', label);
      await until('Sous-menu', async () => (await text(bar, '.pw-menu button')).includes(item));
      await ask(bar, 'click', '.pw-menu button', item);
    };

    if (!await IOUtils.exists(flag)) {
      await visit('/?u=client', 'client');
      command('test-sessions');
      await until('Page', async () => (await text(page, '#add')).length);
      await ask(page, 'type', '#name', 'Admin');
      await ask(page, 'click', '#add button');
      await until('Session créée', async () => (await text(page, '.session input'))[0] === 'Admin' && jars('Admin').length === 1);
      await shot('gestion');
      tabs.selectedTab = tabs.getTabForBrowser(main);
      await wait(500);

      // Même site, autre session : personne, puis admin. Le client reste connecté.
      await choose('Rouvrir dans une session', 'Admin');
      const [admin] = jars('Admin');
      await until('Onglet dans la session', () => tabs.selectedTab.userContextId === admin);
      await shows('client', '/?u=client');
      await visit('/?u=admin', 'admin');
      await visit('/', 'admin');
      await until('Nom sur l’onglet', async () => (await text(bar, '.session-tag')).join() === 'Admin');
      if (cookie(0) !== 'client' || cookie(admin) !== 'admin') throw new Error('Cookies : ' + cookie(0) + ' / ' + cookie(admin));
      await ask(page, 'click', '#lien');
      await shows('admin', '/lien');
      await until('Lien dans la session', async () => (await text(bar, '.session-tag')).length === 2);
      await shot('onglets');
      tabs.removeTab(tabs.selectedTab);
      await until('Fermé', async () => (await text(bar, '.session-tag')).length === 1);
      command('test-rouvrir');
      await shows('admin', '/lien');

      // Éphémère : cookies effacés après la fermeture, lien compris.
      command('test-ephemere');
      const [jar] = await until('Session jetable', () => { const l = jars('PouleyPwolu éphémère'); return l.length === 1 && tabs.selectedTab.userContextId === l[0] && l; });
      await wait(500);
      await visit('/?u=fantome', 'fantome');
      if (cookie(jar) !== 'fantome') throw new Error('Cookie éphémère : ' + cookie(jar));
      tabs.removeTab(tabs.selectedTab);
      await until('Session jetable effacée', () => !jars('PouleyPwolu éphémère').length && !cookie(jar));

      command('test-editeur');
      const editor = await until('Éditeur', async () => {
        for (const where of [panel('page=editor'), page]) try { if ((await text(where, '.session-select')).length) return where; } catch {}
      });
      await ask(editor, 'type', '.session-select', '');
      await shot('editeur');

      // Resté ouvert à la fermeture : à nettoyer au prochain démarrage.
      command('test-ephemere');
      await until('Session jetable', () => jars('PouleyPwolu éphémère').length === 1);
      await wait(500);
      await visit('/?u=oublie', 'oublie');
      await wait(4000);
      await IOUtils.writeUTF8(flag, String(jars('PouleyPwolu éphémère')[0]));
    } else {
      const old = Number(await IOUtils.readUTF8(flag));
      await until('Éphémères nettoyés', () => !jars('PouleyPwolu éphémère').length && !cookie(old) && !tabs.tabs.some(t => t.userContextId === old));
      await until('Sessions gardées', async () => (await text(bar, '.session-tag')).length === 2);
      await ask(bar, 'click', '.tab:has(.session-tag)');
      await until('Admin reconnecté', async () => tabs.selectedTab.userContextId === jars('Admin')[0] && (await text(page, '#out'))[0] === 'admin');
      await shot('redemarrage');

      const [admin] = jars('Admin');
      command('test-sessions');
      await until('Page', async () => (await text(page, '.session')).length === 1);
      await ask(page, 'click', '.session > button');
      const button = await until('Confirmation', () => win.gDialogBox.dialog?.frameContentWindow?.document.getElementById('commonDialog')?.getButton('accept'));
      if (!/2 onglets/.test(win.gDialogBox.dialog.frameContentWindow.document.documentElement.textContent)) throw new Error('Nombre d’onglets absent');
      await wait(300);
      button.click();
      await until('Session supprimée', () => !jars('Admin').length && !cookie(admin) && !tabs.tabs.some(t => t.userContextId === admin));
      if (cookie(0) !== 'client') throw new Error('Session normale touchée');
    }
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
globalThis.pouleySesTest = true;
