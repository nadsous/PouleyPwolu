// Calculs du rangement de la superposition, sans Windows ni Gecko (scripts/test-flottante.mjs).
export const clamp = (n, min, max) => Math.max(min, Math.min(Math.max(min, max), n));

// Où se pose la fenêtre quand on la lâche. Un lancer court suffit : on prolonge le geste,
// puis on prend le coin le plus proche. Lâchée doucement, elle ne s'aligne que près d'un bord.
export function landing(rect, speed, work, scale = 1) {
  const w = rect.right - rect.left, h = rect.bottom - rect.top;
  const gap = Math.round(16 * scale);
  const edges = {
    x: [work.left + gap, work.right - w - gap],
    y: [work.top + gap, work.bottom - h - gap],
  };
  const at = { x: rect.left, y: rect.top };
  const thrown = Math.hypot(speed.x, speed.y) > 0.5 * scale;
  const out = {};
  for (const axis of ["x", "y"]) {
    const goal = at[axis] + speed[axis] * 260;
    const near = edges[axis].reduce((a, b) => (Math.abs(b - goal) < Math.abs(a - goal) ? b : a));
    const beyond = at[axis] < edges[axis][0] || at[axis] > edges[axis][1];
    out[axis] = thrown || beyond || Math.abs(near - at[axis]) < 56 * scale ? near : at[axis];
  }
  // Jamais hors de l'écran, même plus grande que lui.
  return { x: clamp(out.x, work.left, work.right - w), y: clamp(out.y, work.top, work.bottom - h) };
}

// Ressort sans rebond : garde la vitesse du geste, s'arrête sur la cible.
export function springStep(state, target, dt, omega = 0.016) {
  const d = state.pos - target;
  const k = (state.speed + omega * d) * dt;
  const e = Math.exp(-omega * dt);
  return { pos: target + (d + k) * e, speed: (state.speed - omega * k) * e };
}
