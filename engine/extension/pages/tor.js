// Page de la fenêtre Tor (pouley://tor) : avertissement, puis connexion à Tor avec sa
// progression ; la fenêtre Tor s'ouvre quand Tor est prêt et cette page se ferme.
const P = (globalThis.browser && browser.pouleyPrivate) || chrome.pouleyPrivate;
const $ = (id) => document.getElementById(id);
const SLOW = 20000; // Tor se connecte en général en moins de 20 s.
let polling = 0;
let last = { progress: -1, at: 0 };

const setBar = (progress) => { $('bar').style.transform = `scaleX(${Math.max(4, progress) / 100})`; };

async function poll() {
  const st = await P.torStatus().catch(() => null);
  if (!st) return;
  if (!polling) return; // réponse arrivée après la fin : ne pas écraser le message d'erreur
  setBar(st.progress);
  if (st.progress !== last.progress) last = { progress: st.progress, at: Date.now() };
  $('stop').hidden = Date.now() - last.at <= SLOW;
  const slow = st.state !== 'ready' && Date.now() - last.at > SLOW;
  const text = st.state === 'ready' ? 'Connecté à Tor.'
    : slow ? `Toujours à ${st.progress} %. ${way() === 'direct' ? 'Vérifie ta connexion à Internet : certains réseaux bloquent Tor.' : 'Ce pont ne répond pas encore. Tu peux en essayer un autre.'}`
      : `Connexion au réseau Tor… ${st.progress} %`;
  // Même texte : ne pas le faire répéter par les lecteurs d'écran.
  if ($('status').textContent !== text) $('status').textContent = text;
}

const way = () => document.querySelector('[name=way]:checked').value;
function showWay() {
  $('custom-box').hidden = way() !== 'custom';
  $('bridge-error').textContent = '';
  $('custom').removeAttribute('aria-invalid');
}
let touched = false;
async function loadWay() {
  const saved = await P?.getTorBridges?.().catch(() => null);
  if (!saved || touched) return; // un choix déjà fait à l'écran l'emporte
  document.querySelector(`[name=way][value=${saved.mode}]`).checked = true;
  $('custom').value = saved.custom;
  $('bridges').open = saved.mode !== 'direct';
  showWay();
}

function fail(message) {
  clearInterval(polling);
  polling = 0;
  $('status').textContent = message;
  $('progress').classList.add('on', 'failed');
  $('stop').hidden = true;
}

async function open() {
  if (!P || !P.openTorWindow) {
    fail('Cette version de PouleyPwolu ne contient pas Tor.');
    return;
  }
  try { await P.setTorBridges({ mode: way(), custom: $('custom').value }); } catch (err) {
    $('bridges').open = true;
    $('bridge-error').textContent = err.message;
    $('custom').setAttribute('aria-invalid', 'true');
    $('custom').focus();
    return;
  }
  if ($('remember').checked) await chrome.runtime.sendMessage({ type: 'tor.remember' }).catch(() => {});
  $('go').disabled = true;
  $('progress').classList.add('on');
  $('progress').classList.remove('failed');
  $('status').textContent = 'Connexion au réseau Tor…';
  setBar(0);
  last = { progress: -1, at: Date.now() };
  polling = setInterval(poll, 400);
  try {
    await P.openTorWindow();
    clearInterval(polling);
    const tab = await chrome.tabs.getCurrent();
    if (tab) chrome.tabs.remove(tab.id);
  } catch (err) {
    fail((err && err.message) || String(err));
    $('go').textContent = 'Réessayer';
    $('go').disabled = false;
    $('go').focus();
  }
}

$('go').addEventListener('click', open);
$('stop').addEventListener('click', () => { $('bridges').open = true; P.stopTor(); });
$('bridges').addEventListener('change', () => { touched = true; showWay(); });
const ready = loadWay();
if (new URLSearchParams(location.search).get('auto') === '1') ready.then(open);
