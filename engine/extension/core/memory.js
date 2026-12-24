// Une mesure basse isolée ne doit pas vider les onglets. Sur une machine avec
// beaucoup de RAM, quelques pourcents peuvent encore représenter plusieurs Go.
const modes = { econome: [30, 10], equilibre: [60, 20], performance: [120, 45] };
const MiB = 1024 * 1024;

export function pressure(previous, memory) {
  const capacity = Number(memory?.capacity);
  const free = Number(memory?.availableCapacity);
  if (!(capacity > 0 && free >= 0 && free <= capacity)) return 0;
  if (free < Math.min(capacity * 0.08, 1536 * MiB)) return Math.min(previous + 1, 3);
  if (previous === 3 && free < Math.min(capacity * 0.12, 2048 * MiB)) return 3;
  return 0;
}

export function idleMinutes(settings, samples) {
  if (settings.memoryMode === 'perso') return Math.max(0, Number(settings.sleepAfterMinutes) || 0);
  const mode = modes[settings.memoryMode] || modes.equilibre;
  return mode[samples >= 3 ? 1 : 0];
}

export function candidates(entries, now, minutes) {
  if (!(minutes > 0)) return [];
  return entries.filter(t => !t.protected && t.last > 0 && now - t.last >= minutes * 60000)
    .sort((a, b) => a.last - b.last);
}
