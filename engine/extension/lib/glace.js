// Monde en unités de glace. x suit la rive, z sa profondeur, y le saut.
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export function start() {
  return {
    x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, t: 0, shield: false, slow: 0, feather: 0, jumpBuffer: 0, level: 1,
    foxes: [{ x: -455, z: 0, dir: 1, speed: 102, aim: 0 }],
    prizes: [{ x: -175, z: 12, kind: 'egg' }, { x: 185, z: -16, kind: 'ice' }],
    wave: 1, next: 10, reward: 5, caught: null,
  };
}

export function tick(s, input, dt, random = Math.random) {
  if (s.caught) return;
  s.t += dt;
  s.level = 1 + Math.floor(s.t / 25);
  s.feather = Math.max(0, s.feather - dt);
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
  // Autoriser une pression un peu avant l’atterrissage et un bond long au départ.
  s.jumpBuffer = input.jump ? .18 : Math.max(0, s.jumpBuffer - dt);
  if (s.jumpBuffer && !s.y && s.vy <= 0) {
    s.vy = s.feather ? 455 : s.level === 1 ? 390 : 370;
    s.jumpBuffer = 0;
  }
  s.vy -= (s.feather ? 640 : s.level === 1 ? 700 : 840) * dt;
  s.y = Math.max(0, s.y + s.vy * dt);
  if (!s.y) s.vy = 0;
  if (s.t >= s.next && s.foxes.length < Math.min(5, s.level)) {
    const dir = ++s.wave % 2 ? 1 : -1;
    s.foxes.push({ x: -dir * 485, z: clamp(s.z + (random() - .5) * 90, -100, 100),
      dir, speed: 105 + Math.min(188, s.t * 1.75) + random() * 20, aim: Math.min(80, (s.level - 1) * 19) });
    s.next = s.t + Math.max(1.4, 10 / s.level);
  }
  if (s.t >= s.reward) {
    if (s.prizes.length >= 3) s.prizes.shift();
    s.prizes.push({ x: (s.reward % 2 ? 1 : -1) * (140 + random() * 206),
      z: (random() - .5) * 170, kind: ['feather', 'corn', 'egg', 'ice'][Math.floor(s.reward / 5 - 1) % 4] });
    s.reward += 5;
  }
  const near = (a, rx, rz) => ((a.x - s.x) / rx) ** 2 + ((a.z - s.z) / rz) ** 2 < 1;
  for (const p of s.prizes) {
    if (s.y > 36 || !near(p, 32, 29)) continue;
    if (p.kind === 'egg') s.shield = true;
    else if (p.kind === 'feather') s.feather = 7;
    else if (p.kind === 'corn') {
      for (const f of s.foxes) { f.dir *= -1; f.aim = 0; }
    } else s.slow = 4;
    p.used = true;
  }
  s.prizes = s.prizes.filter(p => !p.used);
  for (const fox of s.foxes) {
    const step = dt * (s.slow ? .45 : 1);
    fox.x += step * fox.speed * fox.dir;
    if ((s.x - fox.x) * fox.dir > 32) fox.z += clamp(s.z - fox.z, -fox.aim * step, fox.aim * step);
    if (s.y > 21 || !near(fox, 33, 22)) continue;
    if (s.shield) { s.shield = false; fox.used = true; }
    else { s.caught = fox; break; }
  }
  s.foxes = s.foxes.filter(f => !f.used && Math.abs(f.x) < 510);
}

export function field(mode) {
  const spring = mode === 'spring';
  return { mode, t: 0, x: 480, y: spring ? 270 : 386, vx: 0, score: 0, next: 1.5, carrying: false,
    items: spring ? [{ x: 130, y: 210 }, { x: 800, y: 250 }, { x: 310, y: 360 }] :
      [{ x: 480, y: 125 }, { x: 730, y: 60, stone: true }, { x: 210, y: 185 }] };
}

export function gather(g, input, dt, random = Math.random) {
  const spring = g.mode === 'spring';
  g.t += dt;
  const speed = spring ? (g.carrying ? 235 : 310) : 480;
  const scale = Math.max(1, Math.hypot(input.x, spring ? input.z : 0));
  g.vx = speed * input.x / scale;
  g.x = clamp(g.x + g.vx * dt, 28, 932);
  if (spring) {
    g.y = clamp(g.y + speed * input.z / scale * dt, 173, 405);
    if (g.carrying) {
      if (Math.hypot(g.x - 480, g.y - 192) < 55) {
        g.carrying = false;
        g.score++;
        g.items.push({ x: (random() < .5 ? 80 : 672) + random() * 208, y: 192 + random() * 185 });
      }
    } else {
      const index = g.items.findIndex(p => Math.hypot(g.x - p.x,g.y - p.y) < 44);
      if (index >= 0) { g.items.splice(index, 1); g.carrying = true; }
    }
  } else {
    if (g.t > g.next) {
      g.items.push({ x: 42 + random() * 876, y: 15, stone: random() < .23 });
      g.next = g.t + Math.max(.39, 1 - g.t / 70);
    }
    for (const p of g.items) {
      p.y += dt * (106 + 3.2 * g.t);
      if (Math.abs(p.x - g.x) < 58 && Math.abs(p.y - (g.y - 30)) < 22) {
        g.score = Math.max(0, g.score + (p.stone ? -1 : 1));
        p.y = 500;
      }
    }
    g.items = g.items.filter(p => p.y < 440);
  }
}
