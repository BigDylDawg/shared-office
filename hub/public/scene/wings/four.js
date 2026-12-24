// Wing 4. Change anything here: the colours, the rug, and the three things that stand where no desk is needed yet.
import { carton, filing, floorLamp, paperPile, plant } from '../props.js';

export default {
  a: '#4a86c5', deep: '#1b4170',
  rug(d, { x, y, w, h }, c) {
    for (let i = 0; i < w; i += 30) d.rect(x + i, y, 10, h, c);
    for (let j = 8; j < h; j += 30) d.faded(0.6, () => d.rect(x, y + j, w, 7, c));
  },
  things: [
    { solid: [70, 22], paint(d, x, y) { // the filing is done. It's all here
      d.shadow(x - 8, y, 30, 10, 0.36);
      const { g } = d;
      g.save();
      g.translate(x - 12, y);
      g.transform(1, 0, -0.1, 1, 0, 0);
      g.translate(-(x - 12), -y);
      paperPile(d, x - 12, y, 66, { w: 32, deep: 16, seed: 21 });
      g.restore();
      paperPile(d, x + 26, y, 12, { seed: 2 });
    } },
    { solid: [80, 20], paint(d, x, y) { d.shadow(x, y, 48, 9, 0.3); floorLamp(d, x - 26, y - 4, '#4a86c5'); filing(d, x + 14, y, '#6d8fb3'); } },
    { solid: [80, 20], paint(d, x, y) {
      d.shadow(x - 10, y, 34, 9, 0.3);
      carton(d, x - 16, y, { w: 40, h: 24 });
      carton(d, x - 12, y - 1, { w: 28, h: 16, z: 24 });
      plant(d, x + 28, y, { size: 0.9, pot: '#f0dcb8' });
    } },
  ],
};
