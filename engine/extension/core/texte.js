// Demander un texte au service choisi dans Services d'IA (Ollama d'abord). Partagé par la
// traduction des langues absentes et le mode étude. Rien ne part sans un geste de l'utilisateur.
import { ask, call, listOf } from '../lib/services.js';

export async function textService() {
  const { services, defaults } = await ask('list');
  const able = services.filter((s) => s.uses.includes('texte') && s.ready);
  return able.find((s) => s.id === defaults.texte) || able[0] || null;
}
export async function think(service, messages, job) {
  const model = service.model || (await listOf(service, 'models'))[0]?.id;
  if (!model) throw Object.assign(new Error('model'), { code: 'model' });
  const { text } = await call(service.id, 'chat', { model, messages }, { job });
  if (!text) throw Object.assign(new Error('empty'), { code: 'empty' });
  return text;
}
