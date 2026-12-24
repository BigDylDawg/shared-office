// The copier, and the stock: paper, more paper, and one box that isn't.
import { INK, PAPER, darker } from '../draw.js';
import { crumpled, paperPile } from '../props.js';

export const height = 100, above = 42; // the copier is taller than its corner
export const spots = () => [{ for: 'asleep', x: 238, y: 50, z: 14, over: 40, lying: true, inside: true, tag: { x: 238, y: 65 } }, { for: 'asleep', x: 131, y: 48, z: 45, over: 61, lying: true, tag: { x: 131, y: 65 } }];
export const errand = { x: 40, y: 62 }; // where somebody stands who came for a copy
export const solid = () => [{ x: 6, y: 6, w: 66, h: 40 }, { x: 84, y: 18, w: 94, h: 44 }, { x: 192, y: 22, w: 92, h: 40 }];

export function ground(d, x, y) { d.cast(x + 10, y + 44, 58, 32, 44, 0.32); d.cast(x + 86, y + 60, 90, 40, 42, 0.34); d.cast(x + 194, y + 60, 88, 36, 30, 0.34); }

const ream = (d, x, y, z, i) => {
  d.box(x, y, 29, 36, 12.4, i % 3 ? '#fbf6ee' : '#f1e7da', { z, top: '#fffdf7', side: '#d5c7c2', soft: 1 });
  const [a, b] = d.at(x, y, z);
  d.rect(a + 1, b - 9.6, 27.4, 6, ['#4a9d93', '#cf5a63', '#4a86c5'][i % 3]);
};
export function things(x, y) {
  const base = y + 44, box = '#cf9a5e';
  return [
    { y: base, box: [x - 2, y - 40, 84, 94], rate: (t) => (t % 11 < 5.4 ? 4 : 0), paint(d, t) {
      d.box(x + 10, base, 56, 32, 40, '#e6e3e6', { side: '#b7b1bd', soft: 2.4 });
      const [a, b] = d.at(x + 10, base, 40), job = t % 11;
      d.rect(a + 3, b + 4, 50, 8, '#5a4a5e', 2);
      d.rect(a + 5, b + 16, 46, 9, '#cfc9d2', 1.6);
      d.rect(a + 5, b + 27.4, 46, 9, '#cfc9d2', 1.6);
      for (const q of [19, 30.4]) d.rect(a + 23, b + q, 10, 2, '#8d8496', 1);
      d.box(x + 8, base - 6, 60, 26, 7, '#f6f3f5', { z: 40, soft: 2.4 }); d.rect(a + 40, b + 6, 9, 4, job < 5 ? '#8fe0a0' : '#e9b949', 1);
      if (job < 5) {
        const p = (job % 1);
        d.faded(0.85, () => d.rect(a + 4 + p * 44, b - 1.5, 6, 3, '#d8fff0', 1));
        const out = Math.min(1, p * 1.4);
        d.rect(a + 12, b + 9.6, 30, 11 * out, PAPER, 0.6);
        if (out > 0.6) d.line([[a + 16, b + 13], [a + 34, b + 13]], '#b9aeb2', 1);
      }
      const [p, q] = d.at(x + 34, base - 14, 47);
      d.g.save();
      d.g.translate(p, q);
      d.g.rotate(-0.08);
      d.rect(-17, -7, 33, 13, '#f6d46b', 0.6);
      d.text("it's fine", 0, 2.6, 8, INK);
      d.g.restore();
    } },
    { y: y + 60, box: [x + 76, y - 34, 112, 104], paint(d) {
      d.box(x + 84, y + 62, 94, 44, 4, '#b98a5a', { edge: false });
      for (const row of [0, 1, 2]) for (let i = 0; i < 3; i++) ream(d, x + 87 + i * 29.6, y + 60, 5 + row * 12.8, i + row * 2 + 1);
      const [a, b] = d.at(x + 131, y + 60, 23);
      d.rect(a - 23, b - 8, 46, 17, PAPER, 2);
      d.g.lineWidth = 1.3;
      d.g.strokeStyle = INK;
      d.g.strokeRect(a - 21, b - 6, 42, 13);
      d.text('PAPER', a, b + 4.6, 11.5, INK);
    } },
    { y: y + 26, box: [x + 188, y - 22, 104, 92], paint(d) { // the back of the open box
      d.box(x + 196, y + 60, 84, 34, 30, box, { top: '#6a4426', soft: 1.6, edge: false });
      const l = d.at(x + 196, y + 26, 30), r = d.at(x + 280, y + 26, 30);
      d.shape([l, r, [r[0] - 6, r[1] - 13], [l[0] + 6, l[1] - 13]], '#dcae76', 1.4);
    } },
    { y: y + 60, box: [x + 180, y - 6, 120, 80], paint(d) { // and its front, over whoever is in it
      const q = (z, p) => d.at(p, y + 60, z);
      d.shape([q(0, x + 196), q(0, x + 280), q(30, x + 280), q(30, x + 196)], box, 1.6);
      d.line([q(30, x + 196), q(30, x + 280)], '#eacb98', 1.4);
      d.shape([q(30, x + 196), [q(30, x + 196)[0] - 11, y + 40], [q(30, x + 196)[0] - 9, y + 16], d.at(x + 196, y + 28, 30)], '#dcae76', 1.2);
      d.shape([q(30, x + 280), [q(30, x + 280)[0] + 11, y + 40], [q(30, x + 280)[0] + 9, y + 16], d.at(x + 280, y + 28, 30)], '#c08a50', 1.2);
      const [a, b] = d.at(x + 238, y + 60, 15); d.text('NOT PAPER', a, b + 4.6, 12.5, darker(box, 0.62));
    } },
    { y: y + 70, box: [x + 288, y + 20, 56, 56], paint(d) {
      d.shadow(x + 306, y + 52, 15, 6, 0.28);
      paperPile(d, x + 304, y + 52, 15, { seed: 9 });
      crumpled(d, x + 326, y + 60, 4.4, 2);
    } },
  ];
}
