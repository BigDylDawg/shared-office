// The coffee corner, for whoever has nothing to do.
import { WINGS } from '../wings.js';
import { INK, PAPER, darker, lighter, mix } from '../draw.js';
import { mug } from '../people.js';
import { bin, paperPile } from '../props.js';

export const height = 128;
export const spots = () => [46, 132, 218, 304].map((x, i) => ({ for: 'idle', x, y: 92, pose: 'mug', f: i % 2 ? -0.6 : 0.6 }));
export const solid = () => [{ x: 14, y: 0, w: 326, h: 42 }];

export function ground(d, x, y) { d.cast(x + 16, y + 38, 236, 34, 34, 0.32); d.cast(x + 302, y + 34, 38, 28, 60, 0.3); }

export function things(x, y) {
  const base = y + 38;
  return [
    { y: base, box: [x + 6, y - 62, 256, 108], paint(d) {
      d.box(x + 16, base, 236, 32, 32, '#c98f5b', { top: '#f7efe2', side: '#a06c42', soft: 2 });
      for (let i = 0; i < 4; i++) {
        const [a, b] = d.at(x + 16 + i * 59, base, 32);
        d.rect(a + 4, b + 5, 51, 23, '#bb7f4c', 2);
        d.rect(a + (i % 2 ? 8 : 45), b + 13, 3, 7, '#f0d6a8', 1);
      }
      // the machine
      d.box(x + 34, base - 8, 46, 20, 38, '#c94f4a', { z: 32, soft: 2.4 });
      const [a, b] = d.at(x + 57, base - 8, 32);
      d.rect(a - 17, b - 21, 34, 17, '#4a2b36', 2);
      d.rect(a - 17, b - 33, 34, 8, '#e9e2dc', 2);
      d.oval(a - 11, b - 29, 2, 2, '#58a86a');
      d.oval(a - 5, b - 29, 2, 2, '#e9b949');
      d.rect(a + 1, b - 31.4, 14, 5, '#4a2b36', 1);
      d.rect(a - 6, b - 21, 3, 5, '#cfc3c6');
      d.rect(a + 3, b - 21, 3, 5, '#cfc3c6');
      mug(d, a, b - 5, PAPER);
      // everybody has a mug here, in their own colour
      WINGS.forEach((w, i) => { const [p, q] = d.at(x + 104 + i * 15, base - 9 - (i % 2) * 6, 32); mug(d, p, q, w.a); });
      const [j, k] = d.at(x + 196, base - 11, 32);
      d.drum(x + 194, base - 11, 8, 17, '#8a5a3c', { z: 32, top: '#6b3f2a' });
      d.rect(j - 8, k - 13, 13, 8, PAPER, 1);
      d.text('beans', j - 1.6, k - 6.8, 5.6, INK);
      d.drum(x + 216, base - 12, 7, 12, '#e8dccb', { z: 32, top: '#ffffff' });
      paperPile(d, x + 238, base - 8, 6, { w: 16, z: 32, seed: 4 });
    } },
    { y: base + 0.5, box: [x + 34, y - 70, 48, 52], rate: () => 2.5, paint(d, t) {
      const [a, b] = d.at(x + 57, base - 10, 72);
      for (let i = 0; i < 3; i++) {
        const p = (t * 0.3 + i / 3) % 1;
        d.faded(Math.min(p * 3, 1 - p) * 0.6, () => d.oval(a + 8 + Math.sin(p * 6 + i * 2) * 3, b - p * 20, 3 + p * 4, 3 + p * 3, '#ffffff'));
      }
    } },
    { y: base - 2, box: [x + 262, y - 44, 34, 88], rate: () => 0.4, paint(d, t) { // the water cooler
      const cx = x + 279, cy = base - 8;
      d.shadow(cx + 2, cy + 6, 17, 6, 0.3);
      d.box(cx - 11, cy + 6, 22, 17, 36, '#eef0ee', { side: '#c3cdd0', soft: 2 });
      const [a, b] = d.at(cx, cy + 6, 26);
      d.rect(a - 6, b - 2, 12, 8, '#b9c6ca', 1.5);
      d.oval(a - 3, b, 1.4, 1.4, '#4a86c5');
      d.oval(a + 3, b, 1.4, 1.4, '#cf5a63');
      d.drum(cx, cy - 2, 9, 24, '#8fcbe4', { z: 36, top: '#c6e8f3' });
      const [p, q] = d.at(cx, cy - 2, 44);
      const up = Math.floor(t * 0.4) % 3 * 3;
      d.oval(p - 2, q - 1 - up, 1.8, 1.8, '#e9fbff');
      d.oval(p + 3, q + 3 - up, 1.2, 1.2, '#e9fbff');
    } },
    { y: base, box: [x + 248, y - 72, 102, 118], paint(d) { // the fridge. Everything in it has a name on it
      d.box(x + 302, base - 2, 36, 26, 78, '#dfe9e2', { side: '#b2c4bd', soft: 2.4 });
      const [a, b] = d.at(x + 302, base - 2, 78);
      d.rect(a + 1, b + 27, 34, 1.6, '#a9bcb4');
      d.rect(a + 29, b + 12, 2.6, 11, '#8ea29b', 1);
      d.rect(a + 29, b + 33, 2.6, 13, '#8ea29b', 1);
      [[6, 6, '#f6d46b'], [15, 11, '#ffffff'], [6, 34, '#f0a4a0'], [14, 40, '#ffffff']].forEach(([p, q, c], i) => {
        d.g.save();
        d.g.translate(a + p + 4, b + q + 4);
        d.g.rotate((i % 2 ? 1 : -1) * 0.12);
        d.rect(-4, -4.4, 8.6, 8.6, c, 0.6);
        d.line([[-2, -1], [2, -1]], mix(INK, c, 0.4), 0.8);
        d.line([[-2, 1.4], [1, 1.4]], mix(INK, c, 0.4), 0.8);
        d.g.restore();
      });
      bin(d, x + 262, base + 1, lighter(darker('#6f9a86', 0.1), 0.1), 2);
    } },
  ];
}
