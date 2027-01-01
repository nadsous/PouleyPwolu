// Où vont les superpositions quand il y en a plusieurs. Que des calculs, sans Windows ni
// Gecko (scripts/test-flottante.mjs). Un rectangle : { left, top, right, bottom }, en pixels
// de l'écran ; `work` : l'écran sans la barre des tâches ; `scale` : 1,5 pour un écran à 150 %.
export const LAYOUTS = ["libre", "rangee", "gauche", "droite", "cotes", "grille"];
export const GAP = 12;

const W = (r) => r.right - r.left;
const H = (r) => r.bottom - r.top;
const center = (r) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
const overlap = (a, b) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

// Une place par fenêtre, dans l'ordre. ax, ay (0, ½ ou 1) : le côté où s'appuie une fenêtre
// plus petite que sa place, une vidéo par exemple, qui garde ses proportions.
export function slots(layout, n, work, scale = 1) {
  const gap = GAP * scale;
  const out = [];
  const cell = (left, top, w, h, ax, ay) => out.push({ left, top, right: left + w, bottom: top + h, ax, ay });

  // Une colonne contre un bord ; deux quand les fenêtres deviendraient trop basses.
  const column = (count, right) => {
    const lines = Math.max(1, Math.floor((H(work) - gap) / (150 * scale + gap)));
    const cols = Math.ceil(count / lines);
    const [share, most] = layout === "cotes" ? [0.28, W(work) / 2] : [0.34, W(work)];
    const w = Math.min(420 * scale, W(work) * share, (most - gap * (cols + 1)) / cols);
    for (let i = 0; i < count; i++) {
      const col = Math.floor(i / lines);
      const inCol = Math.min(lines, count - col * lines);
      const h = Math.min(w * 0.68, (H(work) - gap * (inCol + 1)) / inCol);
      const x = gap + col * (w + gap);
      cell(right ? work.right - x - w : work.left + x, work.top + gap + (i % lines) * (h + gap), w, h, right ? 1 : 0, 0);
    }
  };

  if (layout === "rangee") {
    // De gauche à droite, en bas de l'écran ; une deuxième rangée dessous si c'est trop serré.
    const perRow = Math.max(1, Math.floor((W(work) - gap) / (240 * scale + gap)));
    const rows = Math.ceil(n / perRow);
    const cols = Math.ceil(n / rows);
    const w = Math.min(480 * scale, (W(work) - gap * (cols + 1)) / cols);
    const h = Math.min(w * 0.64, (H(work) - gap * (rows + 1)) / rows);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols);
      cell(work.left + gap + (i % cols) * (w + gap), work.bottom - (rows - row) * (h + gap), w, h, 0, 1);
    }
  } else if (layout === "gauche") column(n, false);
  else if (layout === "droite") column(n, true);
  else if (layout === "cotes") {
    column(Math.ceil(n / 2), false);
    column(Math.floor(n / 2), true);
  } else if (layout === "grille") {
    // Le nombre de colonnes qui donne les plus grandes fenêtres, à peu près en 16:10.
    let cols = 1, best = 0;
    for (let c = 1; c <= n; c++) {
      const w = Math.min((W(work) - gap * (c + 1)) / c, ((H(work) - gap) / Math.ceil(n / c) - gap) * 1.6);
      if (w > best) [best, cols] = [w, c];
    }
    const rows = Math.ceil(n / cols);
    const h = (H(work) - gap * (rows + 1)) / rows;
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols);
      // La dernière rangée, incomplète, s'étale : pas de trou à droite.
      const inRow = Math.min(cols, n - row * cols);
      const w = (W(work) - gap * (inRow + 1)) / inRow;
      cell(work.left + gap + (i - row * cols) * (w + gap), work.top + gap + row * (h + gap), w, h, 0.5, 0.5);
    }
  }
  return out;
}

// Taille d'une fenêtre dans sa place ; `ratio` (largeur / hauteur) pour une vidéo.
export function fit(slot, ratio = 0) {
  const w = W(slot), h = H(slot);
  if (!ratio) return { width: w, height: h };
  return w / h > ratio ? { width: h * ratio, height: h } : { width: w, height: w / ratio };
}

// Une fenêtre de cette taille, appuyée du bon côté de sa place.
export const align = (slot, { width, height }) => ({
  x: slot.left + (W(slot) - width) * slot.ax,
  y: slot.top + (H(slot) - height) * slot.ay,
});

// L'ordre de lecture : ce qui est à gauche d'abord, puis de haut en bas.
export function readingOrder(rects) {
  const c = rects.map(center);
  return c.map((_, i) => i).sort((a, b) => (Math.abs(c[a].x - c[b].x) > 80 ? c[a].x - c[b].x : c[a].y - c[b].y));
}

export function nearest(places, point) {
  let best = 0, min = Infinity;
  places.forEach((place, i) => {
    const c = center(place);
    const d = Math.hypot(c.x - point.x, c.y - point.y);
    if (d < min) [min, best] = [d, i];
  });
  return best;
}

// Une des neuf places de l'écran : 0 en haut à gauche, 4 au centre, 8 en bas à droite.
export function anchor(index, { width, height }, work, scale = 1) {
  const gap = GAP * scale;
  const at = (i, start, end, size) => [start + gap, (start + end - size) / 2, end - size - gap][i];
  return { x: at(index % 3, work.left, work.right, width), y: at(Math.floor(index / 3), work.top, work.bottom, height) };
}

// La place libre la plus proche de `wish` ; à défaut, celle qui cache le moins les autres.
export function freeSpot({ width, height }, wish, others, work, scale = 1) {
  const gap = GAP * scale;
  const xs = [wish.x, work.left + gap, work.right - width - gap];
  const ys = [wish.y, work.top + gap, work.bottom - height - gap];
  for (const o of others) {
    xs.push(o.left - gap - width, o.right + gap, o.left, o.right - width);
    ys.push(o.top - gap - height, o.bottom + gap, o.top, o.bottom - height);
  }
  let best = null, score = [Infinity, Infinity];
  for (const x of xs) {
    if (x < work.left || x + width > work.right) continue;
    for (const y of ys) {
      if (y < work.top || y + height > work.bottom) continue;
      const r = { left: x, top: y, right: x + width, bottom: y + height };
      const hidden = others.reduce((sum, o) => sum + overlap(r, o), 0);
      const far = Math.hypot(x - wish.x, y - wish.y);
      if (hidden < score[0] - 1 || (hidden < score[0] + 1 && far < score[1])) {
        best = { x, y };
        score = [hidden, far];
      }
    }
  }
  return best || { x: work.left, y: work.top };
}

export const overlaps = (r, others) => others.some((o) => overlap(r, o) > 1);
