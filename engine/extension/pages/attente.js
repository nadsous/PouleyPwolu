// Serveur local arrêté : attendre que son port réponde, puis recharger la page une seule fois.
// La page masquée (autre onglet, fenêtre réduite) n'attend plus ; elle reprend dès son retour.
const $ = (id) => document.getElementById(id);
const FAST = 10;       // essais rapprochés, un par seconde
const SLOWEST = 15000;

export function waitForServer(query, reason) {
  const api = browser.pouleyPrivate;
  const id = query.get('id');
  const port = query.get('port');
  const post = query.has('post');
  let waiting = true;
  let playing = false;
  let tries = 0;
  let timer = 0;
  let busy = false;

  const say = (text) => { if ($('hint').textContent !== text) $('hint').textContent = text; };
  const title = (back) => {
    const text = `Le serveur du port ${port} ` + (back ? 'est revenu' : reason === 'netReset' ? 'a coupé la connexion' : 'ne répond pas');
    if ($('error').textContent !== text) $('error').textContent = text;
  };
  const invite = () => say(waiting
    ? post ? 'Pouley attend son retour. Le formulaire ne sera pas renvoyé sans toi.'
      : playing ? 'Pouley attend son retour et te préviendra ici.'
        : 'Pouley attend son retour. La page reviendra toute seule.'
    : 'Pouley n’attend plus. Réessaie quand ton serveur est lancé.');

  function plan(delay) {
    clearTimeout(timer);
    if (waiting && !document.hidden) timer = setTimeout(probe, delay);
  }
  async function probe() {
    if (busy) return;
    busy = true;
    const state = await api.probeNetworkScene(id).catch(() => ({ up: false, auto: false }));
    busy = false;
    if (!waiting || document.hidden) return;
    if (state.up && state.auto && !post && !playing) return api.finishNetworkScene(id, true, true);
    document.body.classList.toggle('back', state.up);
    title(state.up && state.auto);
    if (!state.up) invite();
    else if (!state.auto) say(`Le port ${port} répond, mais la page ne se charge pas encore. Réessaie dans un instant.`);
    else say(post ? 'Réessayer renverra le formulaire.' : 'Réessaie quand ta partie est finie.');
    tries++;
    plan(tries < FAST ? 1000 : Math.min(SLOWEST, Math.round(1000 * 1.5 ** (tries - FAST + 1))));
  }

  document.title = `Port ${port}`;
  document.body.classList.add('waiting', 'watching');
  title(false);
  $('hen').innerHTML = PouleySprites.toSvg(PouleySprites.POULE);
  for (const key of ['hen', 'wait', 'meanwhile']) $(key).hidden = false;
  $('wait').onclick = () => {
    waiting = !waiting;
    tries = 0;
    document.body.classList.toggle('watching', waiting);
    document.body.classList.remove('back');
    title(false);
    $('wait').textContent = waiting ? 'Arrêter d’attendre' : 'Attendre son retour';
    invite();
    plan(0);
  };
  $('meanwhile').onclick = () => {
    playing = true;
    $('meanwhile').hidden = true;
    document.body.classList.remove('waiting');
    invite();
    $('play').focus({ preventScroll: true });
  };
  document.addEventListener('visibilitychange', () => { tries = 0; plan(0); });
  invite();
  plan(1000);
}
