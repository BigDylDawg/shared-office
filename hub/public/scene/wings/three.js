// Wing 3. Change anything here: the colours, the rug, and the three things that stand where no desk is needed yet.
import { bin, cactus, crumpled, filing, paperPile, plant } from '../props.js';
import { PAPER } from '../draw.js';

export default {
  a: '#dfa034', deep: '#6f4508',
  rug(d, { x, y, w, h }, c) { for (let j = 10; j < h; j += 24) for (let i = 12 + (j % 48 > 24 ? 14 : 0); i < w; i += 28) d.oval(x + i, y + j, 5.4, 4, c); },
  things: [
    { solid: [80, 22], paint(d, x, y) { // the hoop is regulation height for paper
      d.shadow(x - 20, y, 16, 6, 0.3);
      d.line([d.at(x - 22, y - 8, 0), d.at(x - 22, y - 8, 60)], '#5a4a5e', 3);
      const [a, b] = d.at(x - 22, y - 8, 50);
      d.rect(a - 17, b - 16, 34, 25, '#5a4a5e', 3);
      d.rect(a - 15.4, b - 14.4, 30.8, 21.8, PAPER, 2);
      d.rect(a - 6, b - 5, 12, 9, '#d9573f', 1);
      d.rect(a - 4.4, b - 3.4, 8.8, 5.8, PAPER);
      d.g.lineWidth = 2.2;
      d.g.strokeStyle = '#d9573f';
      d.g.beginPath();
      d.g.ellipse(a, b + 9, 9, 3, 0, 0, 7);
      d.g.stroke();
      bin(d, x - 22, y + 1, '#7d8aa0', 3);
      for (const [p, q] of [[4, -2], [14, -12], [22, 1], [31, -9], [38, -1]]) { d.shadow(x + p, y + q + 3, 6, 2.4, 0.25); crumpled(d, x + p, y + q, 4.4, p); }
    } },
    { solid: [70, 20], paint(d, x, y) {
      cactus(d, x - 26, y, { size: 1.15 });
      cactus(d, x + 2, y - 5, { size: 0.8, pot: '#cf5a63' });
      cactus(d, x + 27, y, { size: 1.4, pot: '#4a9d93' });
    } },
    { solid: [80, 20], paint(d, x, y) {
      d.shadow(x, y, 50, 9, 0.3);
      filing(d, x + 20, y, '#b58a45', { open: 2 });
      paperPile(d, x - 16, y, 20, { seed: 12, w: 28 });
      plant(d, x - 16, y - 23, { size: 0.6 });
    } },
  ],
};
