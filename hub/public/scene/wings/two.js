// Wing 2. Change anything here: the colours, the rug, and the three things that stand where no desk is needed yet.
import { filing, paperPile, plant } from '../props.js';
import { PAPER, darker } from '../draw.js';

/** A fish folded from paper. It's low effort for everybody. */
const fish = (d, x, y, c, s) => {
  d.shape([[x - 9 * s, y], [x, y - 6], [x + 7 * s, y], [x, y + 6]], c, 0.8);
  d.shape([[x - 6 * s, y], [x - 14 * s, y - 5], [x - 14 * s, y + 5]], darker(c, 0.14), 0.8);
  d.oval(x + 3 * s, y - 1, 1, 1.2, '#33202b');
};

export default {
  a: '#3f9f95', deep: '#14514b',
  rug(d, { x, y, w, h }, c) { for (let i = -h; i < w; i += 26) d.shape([[x + i, y + h], [x + i + 13, y + h], [x + i + 13 + h * 0.6, y], [x + i + h * 0.6, y]], c); },
  things: [
    { solid: [84, 22], paint(d, x, y) {
      d.shadow(x, y, 54, 10, 0.34);
      d.box(x - 38, y, 76, 20, 20, '#8a6247');
      d.box(x - 34, y - 1, 68, 16, 32, '#7cc4d4', { z: 20, top: '#c9f0f2', side: '#58a2b6' });
      const [a, b] = d.at(x, y, 20);
      d.rect(a - 33, b - 6, 66, 4, '#ead9b4', 2);
      d.line([[a - 22, b - 5], [a - 24, b - 14], [a - 21, b - 20]], '#3f8f5b', 2.4);
      d.line([[a + 25, b - 5], [a + 23, b - 13]], '#3f8f5b', 2.4);
      fish(d, a - 4, b - 20, '#f08a5d', 1);
      fish(d, a + 15, b - 12, PAPER, -0.8);
      d.faded(0.5, () => d.line([[a - 28, b - 28], [a - 22, b - 28]], '#ffffff', 2));
      for (const [p, q] of [[8, 25], [10, 21]]) d.oval(a + p, b - q, 1.5, 1.5, '#e6fbff');
    } },
    { solid: [80, 20], paint(d, x, y) {
      d.shadow(x, y, 50, 9, 0.3);
      filing(d, x - 24, y, '#5f8f88');
      plant(d, x - 24, y - 4 - 48, { size: 0.55, pot: '#f0dcb8' });
      paperPile(d, x + 14, y, 32, { seed: 5, w: 28 });
    } },
    { solid: [50, 20], paint(d, x, y) { plant(d, x, y, { size: 1.5, pot: '#e2b04c' }); } },
  ],
};
