// Wing 1. Change anything here: the colours, the rug, and the three things that stand where no desk is needed yet.
import { crumpled, filing, paperPile, plant } from '../props.js';
import { darker, lighter } from '../draw.js';

export default {
  a: '#cf5a63', deep: '#76202f', // the wing's colour, and a dark one that white words can be read on
  /** The pattern on the rug, inside its border. */
  rug(d, { x, y, w, h }, c) { for (let j = 0; j < h; j += 18) for (let i = (j / 18 % 2) * 18; i < w; i += 36) d.rect(x + i, y + j, 18, 18, c); },
  /** (x, y) is the middle of the front of the empty spot. There is room for 50 to each side and 70 up. */
  things: [
    { solid: [80, 24], paint(d, x, y) { // every rubber band that ever came round a pile of post
      d.shadow(x - 8, y - 2, 34, 11, 0.36);
      const X = x - 12, Y = y - 25, { g } = d;
      g.save();
      g.beginPath();
      g.arc(X, Y, 25, 0, 7);
      g.fillStyle = '#b8434d';
      g.fill();
      g.clip();
      ['#e8a13a', '#4a9d93', '#f3e3c7', '#d9737a', '#5b86bd', '#8f3340', '#efc56a', '#7f6bb0', '#e58f94', '#3f8f5b'].forEach((c, i) => {
        g.beginPath();
        g.ellipse(X, Y, 25.5, 4 + (i * 7) % 23, i * 0.67, 0, 7);
        g.lineWidth = 3.4;
        g.strokeStyle = darker(c, 0.25);
        g.stroke();
        g.lineWidth = 2.2;
        g.strokeStyle = c;
        g.stroke();
      });
      d.faded(0.28, () => d.oval(X + 11, Y + 13, 24, 18, '#2a1430'));
      d.faded(0.4, () => d.oval(X - 9, Y - 12, 8, 5, '#ffffff', -0.6));
      g.restore();
      plant(d, x + 34, y, { size: 0.95, pot: lighter('#cf5a63', 0.3) });
    } },
    { solid: [80, 20], paint(d, x, y) {
      d.shadow(x, y, 50, 9, 0.3);
      filing(d, x - 22, y, '#b86a70', { open: 1 });
      filing(d, x + 12, y, '#a85a62');
      paperPile(d, x + 12, y - 3, 14, { z: 48, seed: 3 });
      crumpled(d, x + 42, y - 2, 5, 4);
    } },
    { solid: [60, 20], paint(d, x, y) { plant(d, x - 18, y, { size: 1.25, pot: '#f0dcb8' }); paperPile(d, x + 24, y, 24, { seed: 8 }); } },
  ],
};
