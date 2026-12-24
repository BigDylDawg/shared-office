// Things that can stand anywhere. (x, y) is the middle of where they touch the floor, unless it says something else.
import { INK, PAPER, chance, darker, lighter, mix } from './draw.js';

const LEAF = ['#3f8f5b', '#58a86a', '#2f7550'];

export function plant(d, x, y, { size = 1, pot = '#d9764a' } = {}) {
  d.shadow(x + 4 * size, y, 17 * size, 7 * size, 0.3); d.drum(x, y, 7.5 * size, 13 * size, pot, { wide: 9.5 * size, top: '#5a3b32' });
  const [a, b] = d.at(x, y, 13 * size);
  for (const [turn, long, c] of [[-1.25, 21, 2], [1.2, 22, 2], [-0.75, 28, 0], [0.8, 27, 0], [-0.3, 32, 1], [0.32, 31, 1], [0, 26, 0]]) {
    const tx = a + Math.sin(turn) * long * size, ty = b - Math.cos(turn) * long * size, { g } = d;
    g.fillStyle = LEAF[c];
    g.beginPath();
    g.moveTo(a, b);
    g.quadraticCurveTo((a + tx) / 2 - 7 * size, (b + ty) / 2 - 3 * size, tx, ty);
    g.quadraticCurveTo((a + tx) / 2 + 7 * size, (b + ty) / 2 + 3 * size, a, b);
    g.fill();
    d.faded(0.45, () => d.line([[a, b], [a + (tx - a) * 0.86, b + (ty - b) * 0.86]], lighter(LEAF[c], 0.4), 0.9));
  }
}
export function cactus(d, x, y, { size = 1, pot = '#f2dfc2' } = {}) {
  d.shadow(x + 3, y, 12 * size, 5 * size, 0.28); d.drum(x, y, 6 * size, 9 * size, pot, { wide: 7 * size, top: '#6a4a3a' });
  const [a, b] = d.at(x, y, 9 * size), s = size, c = '#4d9a63';
  d.line([[a + 1, b - 9 * s], [a + 9 * s, b - 10 * s], [a + 9 * s, b - 17 * s]], c, 5 * s);
  d.line([[a, b - 6 * s], [a - 8 * s, b - 7 * s], [a - 8 * s, b - 12 * s]], c, 4.6 * s);
  d.line([[a, b], [a, b - 22 * s]], c, 9 * s);
  d.faded(0.5, () => { for (const o of [-2, 1.4]) d.line([[a + o * s, b - 2 * s], [a + o * s, b - 22 * s]], lighter(c, 0.5), 0.9); });
  d.oval(a, b - 27 * s, 2.6 * s, 2.2 * s, '#ef7f9a');
}
/** A pile of paper. `h` is how high it is. (x, y) is the middle of its front edge. */
export function paperPile(d, x, y, h, { w = 24, deep = 13, z = 0, seed = 1, tint = PAPER } = {}) {
  const step = 2.6, n = Math.max(1, Math.round(h / step));
  for (let i = 0; i < n; i++) {
    const off = (chance(seed, i) - 0.5) * 3.4;
    d.box(x - w / 2 + off, y + (chance(i, seed) - 0.5) * 1.6, w, deep, step, i % 4 === 3 ? '#e9ddd0' : mix(tint, '#e4d8cc', 0.18 + (i % 2) * 0.16), { z: z + i * step, top: tint, side: '#cdbfb6', soft: 0.4, edge: false });
  }
}
export function filing(d, x, y, c, { drawers = 3, open = -1 } = {}) {
  const w = 30, h = drawers * 15 + 3; d.box(x - w / 2, y, w, 18, h, c);
  for (let i = 0; i < drawers; i++) {
    const [a, b] = d.at(x - w / 2, y, i * 15 + 3);
    if (i === open) {
      d.box(x - w / 2 + 2, y + 9, w - 4, 11, 12, c, { z: i * 15 + 2 });
      paperPile(d, x, y + 5, 5, { w: 20, deep: 6, z: i * 15 + 11, seed: i });
      const [p, q] = d.at(x, y + 9, i * 15 + 7);
      d.rect(p - 4, q, 8, 2.4, lighter(c, 0.55), 1);
    } else { d.rect(a + 2, b - 13, w - 4, 12.4, darker(c, 0.1), 1.5); d.rect(a + 11, b - 9, 8, 2.4, lighter(c, 0.55), 1); }
  }
}
export function carton(d, x, y, { w = 34, deep = 20, h = 22, words = '', z = 0, c = '#cf9a5e' } = {}) {
  d.box(x - w / 2, y, w, deep, h, c, { z });
  const [a, b] = d.at(x, y, z + h);
  d.shape([[a - 3, b], [a + 3, b], [a + 3, b - deep], [a - 3, b - deep]], '#e8c995');
  d.rect(a - 3, b, 6, 6, '#e0bb82');
  if (words) { const [p, q] = d.at(x, y, z + h / 2); d.text(words, p, q + 5, Math.min(11, w / words.length * 1.6), darker(c, 0.62)); }
}
export function bin(d, x, y, c = '#8b95a0', full = 3) {
  d.shadow(x + 3, y, 13, 5, 0.3); d.drum(x, y, 7, 17, c, { wide: 9, top: darker(c, 0.5) }); const [a, b] = d.at(x, y, 17);
  for (let i = 0; i < full; i++) crumpled(d, a - 4 + i * 4, b - 1 - (i % 2) * 3, 4);
}
export function crumpled(d, x, y, r = 4, seed = 1) {
  const { g } = d;
  g.fillStyle = PAPER;
  g.beginPath();
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, s = r * (0.8 + chance(seed, i) * 0.35); g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s * 0.9); }
  g.closePath();
  g.fill();
  d.line([[x - r * 0.5, y - r * 0.2], [x, y + r * 0.3], [x + r * 0.5, y - r * 0.3]], '#c9bcb8', 0.9);
  d.line([[x - r * 0.1, y - r * 0.7], [x, y + r * 0.2]], '#d9cdc6', 0.8);
}
export function floorLamp(d, x, y, c, on = true) {
  d.shadow(x + 2, y, 12, 5, 0.3);
  d.drum(x, y, 8, 2, '#4a3646');
  const [a, b] = d.at(x, y, 62);
  d.line([d.at(x, y, 2), [a, b]], '#4a3646', 2.2);
  d.shape([[a - 7, b - 8], [a + 7, b - 8], [a + 12, b + 8], [a - 12, b + 8]], on ? lighter(c, 0.55) : darker(c, 0.2), 2);
  if (on) d.oval(a, b + 8, 11, 2.4, '#fff3c4');
}
/** A folded paper boat. (x, y) is the middle of its waterline. */
export function paperBoat(d, x, y, s = 1, c = PAPER) {
  const { g } = d; g.save(); g.translate(x, y); g.scale(s, s);
  d.shape([[-17, -13], [0, -40], [17, -13]], mix(c, '#d8cbd0', 0.25), 1); d.shape([[0, -40], [17, -13], [0, -13]], mix(c, '#b9a9b8', 0.42), 0.6);
  d.shape([[-38, -20], [-22, 0], [22, 0], [38, -20], [0, -8]], c, 1);
  d.shape([[0, -8], [38, -20], [22, 0], [0, 0]], mix(c, '#c3b3bd', 0.35), 0.6);
  d.line([[-38, -20], [0, -8], [38, -20]], mix(c, '#a595a5', 0.5), 1);
  d.line([[-22, 0], [0, -8], [22, 0]], mix(c, '#b7a8b4', 0.4), 0.9);
  g.restore();
}
/** A paper plane, pointing where it flies. */
export function plane(d, x, y, turn, s = 1) {
  const { g } = d;
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.scale(s, s);
  d.shape([[14, 0], [-9, -8], [-4, 0]], PAPER, 1);
  d.shape([[14, 0], [-10, 6], [-4, 0]], '#d5c9d6', 1);
  d.line([[14, 0], [-4, 0]], '#9c8ea2', 1);
  g.restore();
}

/** The pigeon. It came in through the window in March and does the post now. */
export function pigeon(d, x, y, { left = false, step = 0, peck = false } = {}) {
  const { g } = d; d.shadow(x, y, 11, 4, 0.3); g.save(); g.translate(x, y); if (left) g.scale(-1, 1);
  const s = Math.sin(step * 6) * 2.4; d.line([[-1, -6], [-1 + s, 0], [1.6 + s, 0]], '#e2725b', 1.6); d.line([[2, -6], [2 - s, 0], [4.6 - s, 0]], '#e2725b', 1.6);
  const body = () => {
    g.beginPath();
    g.moveTo(-15, -9);
    g.quadraticCurveTo(-5, -17, 5, -14);
    g.quadraticCurveTo(10, -10, 6, -6);
    g.quadraticCurveTo(-2, -2, -15, -9);
    g.closePath();
  };
  g.lineJoin = 'round'; body(); g.lineWidth = 2; g.strokeStyle = INK; g.stroke(); g.fillStyle = '#9aa3b8'; g.fill();
  d.shape([[-14, -9.4], [-2, -13], [2, -9], [-4, -6.4]], '#7d879f', 1); d.line([[-7, -11], [-3, -7]], '#566079', 1.4);
  g.save();
  g.translate(5, -12);
  g.rotate(peck ? 1.5 : 0);
  d.line([[0, 0], [2, -7]], INK, 8);
  d.oval(2.4, -8, 5.2, 5, INK);
  d.line([[0, 0], [2, -7]], '#5f9b8c', 6);
  d.oval(2.4, -8, 4.2, 4, '#8490ab');
  d.shape([[6, -8.6], [10.4, -7], [6, -6]], '#f0b43c', 0.6);
  d.oval(3.4, -8.8, 1, 1.1, INK);
  g.restore();
  d.line([[-2, -14], [4, -6]], '#7a3b22', 1.2); d.rect(0, -9, 7, 5, '#a85a34', 1); d.rect(1.4, -8, 4.2, 1.2, PAPER);
  g.restore();
}
