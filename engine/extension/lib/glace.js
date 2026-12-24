// Monde en unités de glace. x suit la rive, z sa profondeur, y le saut.
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export function start() {
  return {
    x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, t: 0, shield: false, slow: 0,
    foxes: [-1, 1].map(dir => ({ x: -dir * 340, z: dir * 62, dir, speed: 116, aim: 24 })),
    prizes: [{ x: -175, z: 12, kind: 'egg' }, { x: 185, z: -16, kind: 'ice' }],
    wave: 0, next: 2.25, reward: 5, caught: null,
  };
}

export function tick(s, input, dt, random = Math.random) {
  if (s.caught) return;
  s.t += dt;
  s.slow = Math.max(0, s.slow - dt);
  // L’inertie persiste après le relâchement. Contre-braquer freine plus vite.
  const length = Math.max(1, Math.hypot(input.x, input.z));
  const drag = Math.exp(-(s.y > 0 ? 0.6 : 1.8) * dt);
  const accel = (s.y > 0 ? 240 : 720) * dt / length;
  s.vx = clamp(s.vx * drag + input.x * accel, -345, 345);
  s.vz = clamp(s.vz * drag + input.z * accel * .75, -210, 210);
  s.x += s.vx * dt;
  s.z += s.vz * dt;
  if (Math.abs(s.x) > 384) { s.x = Math.sign(s.x) * 384; s.vx *= -.44; }
  if (Math.abs(s.z) > 103) { s.z = Math.sign(s.z) * 103; s.vz *= -.38; }
  if (input.jump && s.y === 0) s.vy = 360;
  s.vy -= 1090 * dt;
  s.y = Math.max(0, s.y + s.vy * dt);
  if (!s.y) s.vy = 0;
  if (s.t >= s.next) {
    const dir = ++s.wave % 2 ? 1 : -1;
    s.foxes.push({ x: -dir * 485, z: clamp(s.z + (random() - .5) * 120, -100, 100),
      dir, speed: 165 + Math.min(196, s.t * 5) + random() * 45, aim: Math.min(100, 38 + s.t * 1.6) });
    s.next = s.t + Math.max(.56, 1.86 - s.t * .042);
  }
  if (s.t >= s.reward) {
    if (s.prizes.length < 3) s.prizes.push({ x: (s.reward % 2 ? 1 : -1) * (140 + random() * 206),
      z: (random() - .5) * 170, kind: random() > .5 ? 'egg' : 'ice' });
    s.reward += 5;
  }
  const near = (a, rx, rz) => ((a.x - s.x) / rx) ** 2 + ((a.z - s.z) / rz) ** 2 < 1;
  for (const p of s.prizes) {
    if (s.y > 36 || !near(p, 32, 29)) continue;
    if (p.kind === 'egg') s.shield = true;
    else s.slow = 4;
    p.used = true;
  }
  s.prizes = s.prizes.filter(p => !p.used);
  for (const fox of s.foxes) {
    const step = dt * (s.slow ? .45 : 1);
    fox.x += step * fox.speed * fox.dir;
    if ((s.x - fox.x) * fox.dir > 32) fox.z += clamp(s.z - fox.z, -fox.aim * step, fox.aim * step);
    if (s.y > 32 || !near(fox, 42, 27)) continue;
    if (s.shield) { s.shield = false; fox.used = true; }
    else { s.caught = fox; break; }
  }
  s.foxes = s.foxes.filter(f => !f.used && Math.abs(f.x) < 510);
}
