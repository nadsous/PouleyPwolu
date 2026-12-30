// Exécuté par test-lecteur.py dans la première fenêtre Gecko de la copie de test uniquement.
if (!globalThis.pouleyLecteurTest) win.setTimeout(async () => {
  const wait = ms => new Promise(resolve => win.setTimeout(resolve, ms));
  const tabs = win.gBrowser;
  const policy = WebExtensionPolicy.getByID(ADDON_ID);
  try {
    ChromeUtils.registerWindowActor('PouleyLecteurTest', {
      allFrames: true, safeForUntrustedWebProcess: true,
      child: { esModuleURI: 'resource://builtin-addons/pouleypwolu/test-acteur.sys.mjs' },
    });
    const bar = () => (doc.getElementById('pouley-topbar') || doc.getElementById('pouley-sidebar')).browsingContext;
    const ask = async (where, task, sel, value) => where().currentWindowGlobal.getActor('PouleyLecteurTest').sendQuery('run', { task, sel, value });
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
    const command = name => Services.obs.notifyObservers(win, COMMAND_TOPIC, name);
    win.resizeTo(1200, 860);

    const files = __FILES__;
    const page = () => tabs.selectedBrowser.browsingContext;
    const give = (name, data = files[name]) => ask(page, 'file', null, { name, data });
    const seen = (sel, value) => until(sel + ' = ' + value, async () => (await text(page, sel)).includes(value));

    await until('Barre prête', async () => (await text(bar, '#url-text')).length);
    command('test-lecteur');
    await seen('#title', 'Dépose un document ici');
    await until('Bouton choisi', async () => await ask(page, 'focus') === 'choose');
    await shot('vide');

    await give('carnet.docx');
    await seen('.paper h1', 'Le carnet du poulailler');
    await seen('#name', 'carnet.docx');
    await until('Titre de l’onglet', async () => (await text(bar, '.tab')).some(t => t.includes('carnet.docx')));
    if (await ask(page, 'style', '.paper td[rowspan="2"]', 'borderTopWidth') !== '1px') throw new Error('Tableau sans bordure');
    await shot('word');
    if ((await text(page, '.paper a')).length !== 2) throw new Error('Liens');

    // Clavier : zoom, et Ctrl+S qui n'atteint plus la barre.
    await ask(page, 'key', null, '+');
    await seen('#level', '110 %');
    await ask(page, 'key', null, '0');
    await seen('#level', '100 %');
    if (!await ask(page, 'key', null, 's')) throw new Error('Ctrl+S non repris');
    await wait(300);
    if (!(await text(bar, '.tab')).length) throw new Error('Ctrl+S a masqué la barre');

    // Tableur : une feuille à la fois, en-têtes fixes, onglets au clavier et à la souris.
    await give('ponte.xlsx');
    await seen('.sheet td', '14/03/2026');
    await seen('#sheets button', 'Été');
    if (await ask(page, 'style', '.sheet thead th', 'position') !== 'sticky') throw new Error('En-têtes non fixes');
    await shot('tableur');
    await ask(page, 'click', '#sheets button', 'Été');
    await seen('.sheet td', 'Seule');
    await give('ete.odt');
    await seen('.paper h1', 'Été au poulailler');
    if ((await text(page, '#sheets')).length) throw new Error('Onglets restés');
    await shot('odt');
    await give('lettre.rtf');
    await seen('.paper h1', "L'été au poulailler");
    await shot('rtf');

    // PDF : dessin, texte sélectionnable, pages, sommaire, recherche, liens, mot de passe.
    await give('guide.pdf');
    await seen('.texts span', 'Bien démarrer');
    await seen('#count', '/ 3');
    await until('Dessin', async () => (await text(page, '.page canvas')).length >= 1);
    if ((await text(page, '#note')).length) throw new Error('Éléments non affichés : ' + await text(page, '#note'));
    await shot('pdf');
    if ((await ask(page, 'pixels', '.page canvas', [[100, 185], [230, 185], [100, 325]])).join('|') !== '20,102,217|255,224,0|239,62,54') throw new Error('Couleurs : ' + await ask(page, 'pixels', '.page canvas', [[100, 185], [230, 185], [100, 325]]));
    if ((await text(page, '.page .links a')).length !== 2) throw new Error('Liens du PDF');
    await ask(page, 'click', '#toc');
    await seen('#outline button', 'Le renard');
    await ask(page, 'click', '#outline button', 'Le renard');
    await seen('#page', '3');
    await shot('pdf-sommaire');
    await ask(page, 'click', '#toc');
    await ask(page, 'click', '#prev');
    await seen('#page', '2');
    if (!await ask(page, 'key', null, 'f')) throw new Error('Ctrl+F non repris');
    await ask(page, 'type', '#find', 'OEUFS');
    await seen('#found', 'Aucun résultat');
    await ask(page, 'type', '#find', 'cloture');
    await seen('#found', '1 / 1');
    await seen('#page', '1');
    await shot('pdf-recherche');
    await ask(page, 'key', null, '+');
    await seen('#level', '110 %');
    await give('guide-aes256.pdf');
    await seen('#title', 'Ce PDF est protégé par un mot de passe.');
    await shot('pdf-mot-de-passe');
    await ask(page, 'type', '#pass', 'renard');
    await ask(page, 'click', '#lock button');
    await seen('#title', 'Mot de passe incorrect.');
    await ask(page, 'type', '#pass', 'poule');
    await ask(page, 'click', '#lock button');
    await seen('.texts span', 'Bien démarrer');

    command('test-clair');
    await until('Thème clair', async () => await ask(page, 'style', 'body', 'backgroundColor') === 'rgb(233, 233, 236)');
    tabs.selectedBrowser.reload();
    await seen('#title', 'Dépose un document ici');
    await give('note.txt', win.btoa('Un \xe9t\xe9 au poulailler\nDeuxi\xe8me ligne'));
    await until('Texte', async () => (await text(page, '.paper pre'))[0]?.startsWith('Un été au poulailler'));
    await shot('texte-clair');
    await give('ponte.csv');
    await seen('.sheet td', 'Poule "Rousse"');
    await shot('csv-clair');
    await give('inconnu.xyz', win.btoa('abc'));
    await seen('#title', 'Ce format n’est pas encore pris en charge.');
    await seen('#rescue', 'Télécharger');
    await shot('erreur');

    // Documents du web : lien direct, type vague, pièce jointe, cookie strict, page HTML laissée tranquille.
    const load = url => tabs.selectedBrowser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    load('__SITE__/');
    await until('Site', () => tabs.selectedBrowser.contentTitle === 'PAGE');
    for (const [path, name, sel, value] of [['guide.pdf', 'guide.pdf', '.texts span', 'Bien démarrer'], ['carnet.docx?v=2', 'carnet.docx', '.paper h1', 'Le carnet du poulailler'],
      ['joint/guide.pdf', 'piece jointe.pdf', '.texts span', 'Bien démarrer'], ['prive/ponte.csv', 'ponte.csv', '.sheet td', 'Blanche']]) {
      load('__SITE__/' + path);
      await seen('#name', name);
      await seen(sel, value);
      await seen('#from', '__SITE__'.replace('http://', ''));
    }
    await shot('web');
    // Secours : le même PDF dans pdf.js, puis de nouveau dans notre lecteur.
    load('__SITE__/joint/guide.pdf');
    await seen('#name', 'piece jointe.pdf');
    await ask(page, 'click', '#other');
    await until('pdf.js', () => tabs.selectedBrowser.currentURI.spec === '__SITE__/joint/guide.pdf' && tabs.selectedBrowser.contentPrincipal.originNoSuffix === 'resource://pdf.js');
    await wait(900);
    await shot('pdfjs');
    load('__SITE__/guide.pdf');
    await seen('#name', 'guide.pdf');
    load('__SITE__/absent.pdf');
    await until('Page HTML', () => tabs.selectedBrowser.currentURI.spec === '__SITE__/absent.pdf' && tabs.selectedBrowser.contentTitle === 'PAGE');

    // Réglage désactivé : les PDF vont dans pdf.js, le reste est téléchargé, puis « Lire » depuis la liste.
    command('test-telecharger');
    await wait(400);
    load('__SITE__/guide.pdf');
    await until('PDF sans notre lecteur', () => tabs.selectedBrowser.currentURI.spec === '__SITE__/guide.pdf' && tabs.selectedBrowser.contentPrincipal.originNoSuffix === 'resource://pdf.js');
    load('__SITE__/carnet.docx');
    const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs');
    await until('Téléchargé', async () => (await (await Downloads.getList(Downloads.ALL)).getAll()).some(d => d.succeeded && d.target.path.endsWith('carnet.docx')));
    command('test-telechargements');
    await seen('.acts .btn', 'Lire');
    await shot('telechargements');
    await ask(page, 'click', '.acts .btn', 'Lire');
    await seen('#name', 'carnet(1).docx'); // Ctrl+S en a déjà enregistré un
    await seen('.paper h1', 'Le carnet du poulailler');
    console.log('POULEY_TEST_OK');
  } catch (error) {
    console.error('POULEY_TEST_ERROR', String(error), error.stack);
  } finally {
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }
}, 3000);
globalThis.pouleyLecteurTest = true;
