// Exécuté par test-nids.py dans la fenêtre Gecko de la copie de test uniquement.
win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  try {
    const utils = {
      window: win, document: doc, navigator: win.navigator, KeyboardEvent: win.KeyboardEvent,
      Ci, Cc, ChromeUtils, _EU_Ci: Ci, _EU_Cc: Cc, _EU_ChromeUtils: ChromeUtils, _EU_Cu: Cu, _EU_OS: 'win',
    };
    Services.scriptloader.loadSubScript('resource://builtin-addons/pouleypwolu/EventUtils.js', utils);
    const until = async (label, condition, tries = 200) => {
      for (let i = 0; i < tries; i++) {
        try { if (condition()) return; } catch {}
        await wait(50);
      }
      throw new Error(label + ' | barre ' + bar()?.contentTitle + ' | nid ' + nid()?.contentTitle);
    };
    const bar = () => doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar');
    const root = () => doc.querySelector('#pouley-nid[open]');
    const nid = () => doc.querySelector('#pouley-nid browser');
    const inBar = () => JSON.parse(bar().contentTitle);
    const inNid = () => JSON.parse(nid().contentTitle);
    const send = name => Services.obs.notifyObservers(win, COMMAND_TOPIC, name);
    const shot = async name => {
      await wait(450);
      const bmp = await win.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'rgb(17,17,19)');
      const canvas = doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
      canvas.width = bmp.width; canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await IOUtils.write(PathUtils.join(PathUtils.profileDir, 'captures', name + '.png'), new Uint8Array(await blob.arrayBuffer()));
    };
    const click = i => {
      const host = bar().getBoundingClientRect();
      const [x, y] = inBar().triggers[i];
      utils.synthesizeMouseAtPoint(host.left + x, host.top + y, {}, win);
    };
    const inside = () => {
      const r = root().getBoundingClientRect();
      return r.left >= 0 && r.top >= 0 && r.right <= win.innerWidth && r.bottom <= win.innerHeight;
    };
    const closed = async label => {
      await until(label, () => !doc.getElementById('pouley-nid'));
      await until(label + ' (chevron)', () => inBar().open === 0);
    };
    const mailTab = () => [...win.gBrowser.tabs].find(t => t.linkedBrowser.currentURI.spec.includes('/mail/u/0/'));

    win.resizeTo(1280, 800);
    await until('Favoris', () => inBar().triggers.length === 3);
    await wait(500);

    // Favori jamais ouvert : réveillé, lu, et rien ne bouge dans la barre.
    const before = inBar().tabsTop;
    const started = win.performance.now();
    click(0);
    await until('Bulle', root);
    console.log('POULEY_NID apparition ' + Math.round(win.performance.now() - started) + ' ms');
    await until('Messages après réveil', () => inNid().rows === 5);
    if (inBar().tabsTop !== before) throw new Error('Les onglets ont été déplacés');
    if (!inside()) throw new Error('Bulle hors de la fenêtre (gauche)');
    if (inBar().open !== 1) throw new Error('Chevron non marqué');
    await shot('gauche');
    utils.synthesizeKey('KEY_Escape', {}, win);
    await closed('Échap');

    // Déchargé par Gecko : c'était le cas des mails qui ne s'affichaient plus.
    win.gBrowser.discardBrowser(mailTab(), true);
    await until('Mise en veille', () => !mailTab().linkedPanel);
    await wait(300);
    click(0);
    await until('Messages après veille', () => inNid().rows === 5);

    // Message ouvert dans Gmail : la dernière liste reste lisible.
    click(0);
    await closed('Chevron');
    const mail = mailTab().linkedBrowser;
    mail.fixupAndLoadURIString(mail.currentURI.spec.replace(/#.*/, '#inbox/18c0000000000001'), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    await wait(400);
    click(0);
    await until('Dernière liste', () => inNid().rows === 5 && inNid().kind === 'Dernière liste affichée');
    await shot('liste-gardee');

    // Un autre Nid prend la place, puis un clic dans la page referme.
    click(1);
    await until('Autre Nid', () => inNid().rows === 4);
    if (doc.querySelectorAll('#pouley-nid').length !== 1 || inBar().open !== 1) throw new Error('Deux Nids ouverts');
    utils.synthesizeMouseAtPoint(win.innerWidth - 80, win.innerHeight - 60, {}, win);
    await closed('Clic dans la page');

    // Barre masquée : elle reste sortie tant que la bulle est ouverte.
    const edge = doc.documentElement;
    send('toggle-bar');
    await until('Barre masquée', () => edge.hasAttribute('pouley-hidden'));
    doc.getElementById('pouley-hotzone').dispatchEvent(new win.MouseEvent('mouseenter'));
    await wait(300);
    click(1);
    await until('Nid sur la barre masquée', root);
    doc.getElementById('pouley-sidebox').dispatchEvent(new win.MouseEvent('mouseleave'));
    await wait(450);
    if (!edge.hasAttribute('pouley-peek')) throw new Error('La barre s’est cachée sous la bulle');
    utils.synthesizeKey('KEY_Escape', {}, win);
    await closed('Échap, barre masquée');
    send('toggle-bar');
    await until('Barre revenue', () => !edge.hasAttribute('pouley-hidden'));

    for (const side of ['right', 'top']) {
      send('test-' + side);
      await until('Barre ' + side, () => side === 'top' ? bar().id === 'pouley-topbar' : bar().getBoundingClientRect().left > 500);
      await until('Favoris ' + side, () => inBar().side === side && inBar().triggers.length === 3);
      await wait(700);
      click(0);
      await until('Nid ' + side, () => root() && inNid().rows === 5);
      if (!inside()) throw new Error('Bulle hors de la fenêtre ' + side);
      const caret = doc.querySelector('.pouley-nid-caret').getBoundingClientRect();
      const [x] = inBar().triggers[0];
      if (Math.abs(caret.left + caret.width / 2 - bar().getBoundingClientRect().left - x) > 40) throw new Error('Pointe loin du favori ' + side);
      await shot(side === 'top' ? 'haut' : 'droite');
      utils.synthesizeKey('KEY_Escape', {}, win);
      await closed('Fermeture ' + side);
    }
    send('test-light');
    await wait(500);
    click(1);
    await until('Thème clair', () => inNid().rows === 4);
    await shot('haut-clair');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 2500);
