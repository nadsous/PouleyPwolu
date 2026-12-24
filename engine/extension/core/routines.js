import { ready } from './main.js';
import { models, nextDue, promptFor } from '../lib/local-model.js';

const local = browser.storage.local;
const alarm = 'pouley-routines';
let job;

async function execute(project, scheduled) {
  if (job) return { error: 'Une génération est déjà en cours.' };
  job = { id: project.id, cancelled: false };
  try {
    const model = (await models()).find(m => m.name === project.model);
    if (!model) return { error: 'Choisis un modèle installé dans Ollama.' };
    if (scheduled) {
      const memory = await browser.pouleyPrivate.getMemoryInfo();
      if (!(memory.availableCapacity > model.size + 1024 ** 3) || memory.availableCapacity === memory.capacity) {
        return { waiting: true };
      }
    }
    if (job.cancelled) return { error: 'Génération interrompue.' };
    const answer = await browser.pouleyPrivate.localChat(model.name, promptFor(project));
    return { answer };
  } catch {
    return { error: job.cancelled ? 'Génération interrompue.' : 'Vérifie que le serveur Ollama local est disponible.' };
  } finally { job = null; }
}

async function dueTasks() {
  if (job) return;
  if (await browser.pouleyPrivate.isMcpSession()) { await browser.alarms.clear(alarm); return; }
  const { projectIds = [] } = await local.get('projectIds');
  const records = await local.get(projectIds.map(id => 'project-' + id));
  const pending = Object.values(records).filter(p => p.auto && !p.done && p.due);
  if (!pending.length) { await browser.alarms.clear(alarm); return; }
  const project = pending.sort((a, b) => a.due.localeCompare(b.due))[0];
  if (!(Date.parse(project.due) <= Date.now())) return;
  const result = await execute(project, true);
  if (result.waiting) return;
  const key = 'project-' + project.id;
  const latest = (await local.get(key))[key];
  if (latest?.updated !== project.updated) return;
  if (result.error) {
    project.error = result.error;
    project.auto = false;
  } else {
    project.answer = result.answer;
    project.error = '';
    project.due = nextDue(project.due, project.interval);
    project.done = !project.due;
    if (project.done) project.auto = false;
  }
  project.updated = Date.now();
  await local.set({ [key]: project });
}

browser.runtime.onMessage.addListener((msg, sender) => {
  if (sender.url?.split('#')[0] !== browser.runtime.getURL('pages/projets.html')) return;
  if (msg?.type === 'project.stop' && job && job.id === msg.id) {
    job.cancelled = true;
    return browser.pouleyPrivate.stopLocalChat();
  }
  if (msg?.type === 'project.run') return execute(msg.project, false);
});
function arm() {
  browser.alarms.create(alarm, { delayInMinutes: 1, periodInMinutes: 2 });
}
browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.entries(changes).some(([k, v]) => k.startsWith('project-') && v.newValue?.auto)) arm();
});
browser.alarms.onAlarm.addListener(a => {
  if (a.name === alarm) ready.then(dueTasks).catch(console.error);
});
browser.runtime.onStartup.addListener(arm);
