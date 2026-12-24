// The shared board, and the meeting table in front of it with the boat we're all building.
import { WINGS } from '../wings.js';
import { INK, PAPER, mix } from '../draw.js';
import { paperBoat, paperPile } from '../props.js';

export const height = 128, above = 104; // how much of the board sticks out over the top
export const spots = () => [{ for: 'idle', x: 304, y: 92, pose: 'look', tag: { x: 304, y: 96 } }, { for: 'idle', x: 44, y: 92, pose: 'mug', f: 0.8 }, { for: 'asleep', x: 226, y: 62, z: 22, over: 81, lying: true, tag: { x: 174, y: 85 } }];
export const solid = () => [{ x: 44, y: 0, w: 260, h: 14 }, { x: 68, y: 44, w: 212, h: 36 }];
/** Where the board is in the picture, so the page can put a link on it. */
export const link = (x, y) => ({ x: x + 40, y: y - 104, w: 268, h: 112 });

export function ground(d, x, y) { d.cast(x + 48, y + 10, 252, 8, 30, 0.26); d.cast(x + 68, y + 80, 212, 38, 22, 0.32); }

const COLUMNS = [['todo', 'To do'], ['doing', 'Doing'], ['checking', 'Check']];
export function things(x, y, { board }) {
  const cards = board?.open ?? [];
  return [
    { y: y + 10, box: [x + 32, y - 106, 298, 122], paint(d) {
      for (const p of [x + 62, x + 286]) { d.line([d.at(p, y + 10, 2), d.at(p, y + 10, 30)], '#6a4a52', 4); d.line([[p - 9, y + 13], [p + 9, y + 7]], '#6a4a52', 3); }
      const [l, t] = d.at(x + 44, y + 10, 112), [r] = d.at(x + 304, y + 10, 112), w = r - l, h = 90;
      d.rect(l - 1, t + 3, w + 3, h + 2, 'rgba(50,20,45,.25)', 5);
      d.rect(l - 3, t - 3, w + 6, h + 6, '#7b4a3c', 5);
      d.rect(l - 3, t - 3, w + 6, 3, '#a56a50', 3);
      d.rect(l, t, w, h, '#d9a873', 2);
      for (let i = 0; i < 60; i++) d.oval(l + 4 + (i * 73) % (w - 8), t + 4 + (i * 37) % (h - 8), 0.8, 0.8, i % 2 ? '#c6925c' : '#e6bd8c');
      d.rect(l + w / 2 - 60, t + 3.4, 120, 16, PAPER, 2);
      d.text('The shared board', l + w / 2, t + 15.4, 11.6, INK);
      for (const p of [-55, 55]) d.oval(l + w / 2 + p, t + 6.6, 1.7, 1.7, '#c7263c');
      if (!cards.length) {
        const words = !board ? '' : board.projects ? 'All done. Nobody knows what to do.' : 'No projects yet';
        if (words) d.text(words, l + w / 2, t + 58, 13, INK);
        return;
      }
      COLUMNS.forEach(([state, name], c) => {
        const cx = l + 6 + c * (w - 6) / 3, cw = (w - 6) / 3 - 6, mine = cards.filter((k) => k.state === state), room = mine.length > 6 ? 5 : 6;
        d.text(name, cx + 2, t + 31, 9.6, '#5b3420', { align: 'left' });
        d.faded(0.35, () => d.rect(cx + 2, t + 34, cw - 4, 1.2, '#5b3420'));
        mine.slice(0, room).forEach((k, i) => {
          const a = cx + 1 + (i % 3) * 26.6, b = t + 40 + Math.floor(i / 3) * 24.4, tilt = ((i * 7 + c * 5) % 5 - 2) * 0.022, own = k.wing === null ? '#b3a7a4' : WINGS[k.wing].a;
          d.g.save();
          d.g.translate(a + 12, b + 10);
          d.g.rotate(tilt);
          d.rect(-11, -8.4, 24, 20, 'rgba(60,25,30,.25)', 1);
          d.rect(-12, -10, 24, 20, PAPER, 1);
          d.rect(-12, -10, 24, 6, own, 1);
          d.text(String(k.number), 0, 7.4, 12, INK);
          d.oval(0, -10, 1.8, 1.8, '#c7263c');
          d.g.restore();
        });
        if (mine.length > room) d.text(`+${mine.length - room}`, cx + 1 + 2 * 26.4 + 12, t + 39 + 24 + 15, 12.5, INK);
      });
    } },
    { y: y + 80, box: [x + 56, y - 40, 238, 130], paint(d) {
      const leg = (p, q) => d.box(p, q, 6, 5, 18, '#8a5a44', { edge: false });
      leg(x + 72, y + 48);
      leg(x + 270, y + 48);
      leg(x + 72, y + 80);
      leg(x + 270, y + 80);
      d.box(x + 66, y + 80, 216, 38, 5, '#b5764f', { z: 17, top: '#e3b98a', soft: 3 });
      d.faded(0.2, () => {
        d.line([d.at(x + 80, y + 66, 22), d.at(x + 268, y + 66, 22)], '#8a5a44', 1);
        d.line([d.at(x + 80, y + 54, 22), d.at(x + 268, y + 54, 22)], '#8a5a44', 1);
      });
      const [a, b] = d.at(x + 122, y + 66, 22);
      d.faded(0.25, () => d.oval(a + 5, b + 1, 32, 6, INK));
      paperBoat(d, a, b, 1.12); // it's not finished. It's never finished. It floats
      d.rect(a + 13, b - 14, 11, 9, mix(WINGS[2].a, PAPER, 0.3), 0.6);
      d.rect(a - 22, b - 12, 9, 8, mix(WINGS[1].a, PAPER, 0.3), 0.6);
      d.line([[a + 14, b - 15], [a + 23, b - 6]], PAPER, 1);
      d.line([[a, b - 45], [a, b - 58]], '#7b4a3c', 1.8);
      d.shape([[a, b - 58], [a + 15, b - 53.5], [a, b - 49]], WINGS[0].a);
      const [p, q] = d.at(x + 262, y + 74, 22);
      d.rect(p - 9, q - 6, 17, 6, PAPER, 0.6);
      d.rect(a + 40, b + 1, 15, 4, '#e9b949', 1.6);
      paperPile(d, x + 80, y + 74, 5, { w: 16, z: 22, seed: 14, deep: 10 });
    } },
  ];
}
