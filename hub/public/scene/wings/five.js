// Wing 5. Change anything here: the colours, the rug, and the three things that stand where no desk is needed yet.
import { cactus, filing, paperPile, plant } from '../props.js';
import { PAPER } from '../draw.js';

export default {
  a: '#8d74c4', deep: '#43317d',
  rug(d, { x, y, w, h }, c) {
    for (let j = 0; j < h + 20; j += 22) d.line(Array.from({ length: Math.ceil(w / 22) + 2 }, (_, i) => [x + i * 22 - 10, y + j + (i % 2) * 11]), c, 5);
  },
  things: [
    { solid: [80, 22], paint(d, x, y) { // one very long receipt
      d.shadow(x, y - 2, 46, 10, 0.3);
      d.box(x - 34, y - 6, 34, 16, 24, '#6b5a94');
      d.drum(x - 17, y - 12, 9, 15, PAPER, { z: 24, top: '#d9cbd6' });
      const { g } = d, [a, b] = d.at(x - 8, y - 8, 30);
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(a, b);
      g.bezierCurveTo(a + 16, b + 2, a + 4, y - 2, a + 22, y - 3);
      g.bezierCurveTo(a + 40, y - 4, a + 46, y - 14, a + 34, y - 15);
      g.bezierCurveTo(a + 26, y - 15, a + 28, y - 4, a + 50, y - 1);
      g.lineWidth = 11;
      g.strokeStyle = '#d3c5d4';
      g.stroke();
      g.lineWidth = 9;
      g.strokeStyle = PAPER;
      g.stroke();
    } },
    { solid: [80, 20], paint(d, x, y) {
      d.shadow(x, y, 48, 9, 0.3);
      filing(d, x - 20, y, '#8577ab');
      cactus(d, x - 20, y - 52, { size: 0.6 });
      paperPile(d, x + 18, y, 18, { seed: 31, w: 28 });
    } },
    { solid: [50, 20], paint(d, x, y) { plant(d, x - 8, y, { size: 1.4, pot: '#e59a7a' }); } },
  ],
};
