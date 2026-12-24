// Exclusivement le serveur local. Aucun téléchargement, aucun outil côté modèle.
const endpoint = 'http://127.0.0.1:11434/api/';
const localOnly = { credentials: 'omit', redirect: 'error', cache: 'no-store' };

export async function models() {
  const res = await fetch(endpoint + 'tags', { ...localOnly, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('Ollama indisponible');
  return (await res.json()).models.filter(m => !m.remote_model && !m.remote_host &&
    Number(m.size) > 0 && !/cloud/i.test(m.name));
}

export function nextDue(value, days, now = Date.now()) {
  if (![1, 7].includes(Number(days))) return '';
  const next = new Date(value);
  do { next.setDate(next.getDate() + Number(days)); } while (next.getTime() <= now);
  return new Date(next.getTime() - next.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export const promptFor = project => [project.name, project.notes, project.task].filter(Boolean).join('\n\n');
