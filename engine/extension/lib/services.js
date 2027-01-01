// Services d'IA, côté extension : l'appel passe par le navigateur (experiments/services.sys.mjs).
const WHY = {
  key: 'La clé est absente ou refusée. Vérifie-la dans Services d’IA.',
  quota: 'Il ne te reste plus de crédits chez ce service.',
  limit: 'Ta limite du mois est atteinte.',
  busy: 'Le service est très demandé. Réessaie dans un instant.',
  slow: 'Le service met trop de temps à répondre.',
  offline: 'Tu es hors connexion.',
  network: 'Le service est injoignable.',
  server: 'Le service a un problème de son côté.',
  refused: 'Sans ton accord, rien n’est envoyé.',
  address: 'L’adresse doit commencer par https://, ou par http:// sur cet ordinateur.',
  missing: 'Le service ne connaît pas cette voix ou cette fonction.',
  model: 'Aucun modèle de texte n’est installé. Ouvre Services d’IA.',
  empty: 'La réponse est vide. Réessaie.',
  long: 'Ce passage est trop long pour ce modèle.',
};
export const why = (err) => WHY[err?.code] || 'Le service a refusé la demande.';

export async function ask(task, data = {}) {
  const res = await chrome.pouleyPrivate.services(task, data);
  if (res.error) throw Object.assign(new Error(res.error), { code: res.error });
  return res.value;
}
export const call = (id, name, params = {}, extra = {}) => ask('call', { id, name, params, ...extra });
const dig = (o, path) => path.split('.').reduce((v, k) => v?.[k], o);

// Listes de voix et de modèles : mêmes lignes { id, label, sample } pour tous les services.
export async function listOf(service, kind) {
  const how = service[kind];
  if (Array.isArray(how)) return how;
  if (!how) return [];
  const rows = dig(await call(service.id, how.call), how.list);
  const skip = how.skip && new RegExp(how.skip, 'i'); // modèles d'Ollama qui tournent en ligne
  return (Array.isArray(rows) ? rows : []).map((r) => (typeof r === 'string' ? { id: r, label: r } : { id: r[how.id] ?? r.name, label: r[how.label] ?? r[how.id], sample: how.sample && r[how.sample] })).filter((r) => r.id && !skip?.test(r.id)).slice(0, 300);
}
export async function usageOf(service) {
  if (!service.usage) return null;
  const r = await call(service.id, service.usage.call);
  return { used: dig(r, service.usage.used), total: dig(r, service.usage.total) };
}
// Où en est un service, en deux ou trois mots.
export const stateOf = (s) => (s.builtin ? 'Toujours prêt' : s.ready ? (s.local ? 'Sur ton PC' : 'Prêt') : !s.address ? 'Adresse à ajouter' : 'Clé à ajouter');
export const number = (n) => Math.round(n).toLocaleString('fr-FR');
