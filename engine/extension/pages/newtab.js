// Page Nouvel onglet (reprise de src/pages/newtab.html) : moteur et IA lus dans les réglages.
// Dans une fenêtre Tor (privée), le nouvel onglet est la page d'accueil Tor.
if (chrome.extension && chrome.extension.inIncognitoContext) location.replace('tor-accueil.html');
(async () => {
  const { SEARCH_ENGINES, AI_PROVIDERS, fill } = PouleyConfig;
  const { state } = await chrome.storage.local.get('state').catch(() => ({}));
  const s = (state && state.settings) || {};
  PouleyConfig.withCustomEngine(s);
  const engineKey = SEARCH_ENGINES[s.searchEngine] ? s.searchEngine : 'duckduckgo';
  const engine = SEARCH_ENGINES[engineKey];
  const aiKey = AI_PROVIDERS[s.ai] ? s.ai : 'claude';
  const ai = AI_PROVIDERS[aiKey];
  const engine2Key = PouleyConfig.secondaryEngine(s);
  const icon = key => PouleyBrands.svg(SEARCH_ENGINES[key]?.logo || key);

  const $ = (id) => document.getElementById(id);
  $('q').focus();
  // Clic sur la barre d'adresse, Ctrl+L ou Ctrl+K (core/shortcuts.js).
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== 'newtab.focus') return false;
    chrome.tabs.getCurrent().then((tab) => { if (tab && tab.id === msg.tabId) { $('q').focus(); $('q').select(); } });
    return false;
  });
  $('q').placeholder = 'Rechercher avec ' + engine.label + '…';
  $('submit').title = 'Rechercher avec ' + engine.label + ' (Entrée)';
  $('protection').textContent = s.shieldLevel === 'off' ? 'Bouclier désactivé' :
    'Bouclier ' + (s.shieldLevel === 'standard' ? 'standard' : 'strict') + (s.httpsOnly !== false ? ' · HTTPS activé' : '');
  for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = PouleyIcons.svg(el.dataset.icon);
  $('lg-engine').innerHTML = icon(engineKey);
  $('ask').title = 'Demander à ' + ai.label;
  $('lg-ai').innerHTML = icon(aiKey);
  if (engine2Key) {
    $('b-engine2').hidden = false;
    $('t-engine2').textContent = SEARCH_ENGINES[engine2Key].label;
    $('lg-engine2').innerHTML = PouleyBrands.svg(engine2Key);
  }

  const poule = $('poule');
  poule.innerHTML = PouleySprites.toSvg(PouleySprites.POULE);
  poule.onclick = () => { poule.classList.remove('peck'); void poule.offsetWidth; poule.classList.add('peck'); };
  poule.addEventListener('animationend', () => poule.classList.remove('peck'));
  let timer;
  function tick() {
    clearTimeout(timer);
    if (document.hidden) return;
    const now = new Date();
    const hr = now.getHours();
    $('greet').textContent = hr < 5 ? 'Encore debout ?' : hr < 12 ? 'Bonjour' : hr < 18 ? 'Bon après-midi' : 'Bonsoir';
    $('clock').textContent = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) +
      ' · ' + now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    timer = setTimeout(tick, 60000 - now.getTime() % 60000);
  }
  tick();
  document.addEventListener('visibilitychange', tick);

  const picker = $('assistant');
  for (const [key, provider] of Object.entries(AI_PROVIDERS)) {
    picker.add(new Option(provider.label, key, false, key === aiKey));
  }
  picker.onchange = () => {
    $('lg-ai').innerHTML = icon(picker.value);
    $('ask').title = 'Demander à ' + AI_PROVIDERS[picker.value].label;
    $('q').focus();
  };
  // Boîte à outils (lib/outils.js) : le résultat s'affiche sous le champ, rien n'est envoyé.
  const Outils = PouleyOutils;
  let asked = 0;
  let shown = null; // saisie affichée : Entrée copie ce résultat-là, pas un nouvel UUID
  async function useTool(row, button) {
    if (row.insert) {
      $('q').value = row.insert;
      $('q').focus();
      return showTool();
    }
    if (row.error || row.info) return;
    const kind = button.querySelector('.kind');
    const ok = await navigator.clipboard.writeText(row.value).then(() => true, () => false);
    kind.textContent = ok ? 'Copié' : 'Copie impossible';
    setTimeout(() => { kind.textContent = row.kind; }, 1400);
  }
  async function showTool() {
    const id = ++asked;
    const text = $('q').value;
    const rows = await Outils.results(text);
    if (id !== asked) return;
    shown = text;
    $('f').classList.toggle('tooling', !!rows);
    $('tool').hidden = !rows;
    $('tool').replaceChildren(...(rows || []).map((row) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.disabled = !!(row.error || row.info);
      b.className = row.error ? 'error' : row.insert || row.info ? 'plain' : '';
      const value = document.createElement('code');
      value.textContent = row.value;
      const kind = document.createElement('span');
      kind.className = 'kind';
      kind.textContent = row.kind;
      b.append(kind, value);
      if (row.color) { const dot = document.createElement('i'); dot.style.background = row.color; b.append(dot); }
      if (row.note) { const note = document.createElement('small'); note.textContent = row.note; b.append(note); }
      b.onclick = () => useTool(row, b);
      return b;
    }));
  }
  $('q').addEventListener('input', showTool);
  $('q').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || !(e.shiftKey || (e.ctrlKey && engine2Key))) return;
    e.preventDefault();
    $('f').requestSubmit(e.shiftKey ? $('ask') : $('b-engine2'));
  });
  $('f').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('q').value.trim();
    if (!q) return;
    if (Outils.parse(q)) return Promise.resolve(shown === $('q').value || showTool()).then(() => $('tool').querySelector('button:not(:disabled)')?.click());
    const go = (e.submitter && e.submitter.dataset.go) || 'search';
    if (go === 'ask' || (go === 'search' && q.startsWith('?'))) {
      const provider = AI_PROVIDERS[picker.value];
      const prompt = q.replace(/^\?/, '').trim();
      location.href = prompt ? fill(provider.ask, prompt) : provider.home;
    } else if (go === 'search2' && engine2Key) {
      location.href = fill(SEARCH_ENGINES[engine2Key].url, q);
    } else {
      location.href = PouleyConfig.keywordSearch(q)?.target || PouleyConfig.addressInput(q) || fill(engine.url, q);
    }
  });
})();
