// Lecture à voix haute : choix de la voix, temps restant. Sans page ni navigateur, pour les tests.
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
export const base = (lang) => String(lang || '').toLowerCase().split(/[-_]/)[0];

// La voix retenue pour cette langue, sinon celle du même pays, sinon la première de la langue.
// null : aucune voix ne parle cette langue.
export function pickVoice(voices, lang, saved = {}) {
  const same = voices.filter((v) => base(v.lang) === base(lang));
  return same.find((v) => v.id === saved[base(lang)])
    || same.find((v) => v.lang.toLowerCase().replace('_', '-') === String(lang).toLowerCase())
    || same.find((v) => v.default) || same[0] || null;
}

// Une phrase n'est lue par une autre voix que si Windows en a une pour sa langue.
export function voiceFor(voices, sentence, main, saved) {
  return (sentence.l && base(sentence.l) !== base(main?.lang) && pickVoice(voices, sentence.l, saved)) || main;
}

const words = (t) => t.split(/\s+/).filter(Boolean).length;
export const minutes = (sentences, from = 0, rate = 1) => sentences.slice(from).reduce((n, s) => n + words(s.t), 0) / 165 / rate;
export const duration = (m) => (m < 1 ? 'moins d’une minute' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')}`);
