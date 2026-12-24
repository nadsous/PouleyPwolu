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
  $('q').placeholder = 'Rechercher avec ' + engine.label + '…';
  $('t-engine').textContent = 'Rechercher avec ' + engine.label;
  $('lg-engine').innerHTML = icon(engineKey);
  $('t-ai').textContent = 'Demander à ' + ai.label;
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
  const hr = new Date().getHours();
  $('greet').textContent = hr < 5 ? 'Encore debout ? 🌙' : hr < 12 ? 'Bonjour ☀️' : hr < 18 ? 'Bon après-midi' : 'Bonsoir 🌙';
  const clock = $('clock');
  const tick = () => { clock.textContent = new Date().toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); };
  tick();
  setInterval(tick, 15000);

  const picker = $('assistant');
  for (const [key, provider] of Object.entries(AI_PROVIDERS)) {
    picker.add(new Option(provider.label, key, false, key === aiKey));
  }
  picker.onchange = () => {
    $('lg-ai').innerHTML = icon(picker.value);
    $('t-ai').textContent = 'Demander à ' + AI_PROVIDERS[picker.value].label;
    $('q').focus();
  };
  $('q').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || !(e.shiftKey || (e.ctrlKey && engine2Key))) return;
    e.preventDefault();
    $('f').requestSubmit(e.shiftKey ? $('ask') : $('b-engine2'));
  });
  $('f').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('q').value.trim();
    if (!q) return;
    const go = (e.submitter && e.submitter.dataset.go) || 'search';
    if (go === 'ask' || (go === 'search' && q.startsWith('?'))) {
      const provider = AI_PROVIDERS[picker.value];
      const prompt = q.replace(/^\?/, '').trim();
      location.href = prompt ? fill(provider.ask, prompt) : provider.home;
    } else if (go === 'search2' && engine2Key) {
      location.href = fill(SEARCH_ENGINES[engine2Key].url, q);
    } else {
      location.href = PouleyConfig.keywordSearch(q)?.target || fill(engine.url, q);
    }
  });
})();
