// The front desk, where the hub works. Whoever is stuck takes a number and waits in the line.
import { WINGS } from '../wings.js';
import { INK, PAPER, darker } from '../draw.js';
import { paperPile, plant } from '../props.js';

export const size = ({ rows = 2 } = {}) => (rows > 1 ? 300 : 216);
const LINE = [44, 130, 216, 302];
export const spots = ({ rows = 2 } = {}) => // who is stuck stands here
  [...LINE.map((x) => ({ for: 'stuck', x, y: 182, pose: 'wait' })), ...(rows > 1 ? [...LINE].reverse().map((x) => ({ for: 'stuck', x, y: 268, pose: 'wait', behind: true })) : [])];
/** How many are in the line. */
export const waiting = ({ wings }) => wings.flatMap((w) => w.agents ?? []).filter((a) => a.state === 'stuck').length;
export const solid = () => [{ x: 60, y: 36, w: 208, h: 14 }, { x: 40, y: 78, w: 252, h: 28 }, { x: 302, y: 80, w: 24, h: 14 }];

export function ground(d, x, y, office, { rows = 2 } = {}) {
  const { g } = d;
  const deep = rows > 1 ? 272 : 188;
  g.save();
  g.beginPath();
  g.roundRect(x + 2, y + 22, 344, deep, 6);
  g.fillStyle = '#d3ddd0';
  g.fill();
  g.clip();
  for (let j = 0; j * 17 < deep; j++) for (let i = j % 2; i < 21; i += 2) d.rect(x + 2 + i * 17.2, y + 22 + j * 17, 17.2, 17, '#f3f0e2');
  g.restore();
  g.lineWidth = 3;
  g.strokeStyle = '#b4a585';
  g.beginPath();
  g.roundRect(x + 2, y + 22, 344, deep, 6);
  g.stroke();
  d.cast(x + 64, y + 48, 200, 9, 40, 0.28); d.cast(x + 44, y + 104, 244, 22, 32, 0.34);
  if (rows > 1 && waiting(office) <= LINE.length) { // where the line goes on, until somebody stands there
    const c = '#c0503f';
    d.faded(0.85, () => {
      d.line([[x + 318, y + 236], [x + 318, y + 258], [x + 62, y + 258]], c, 7);
      d.shape([[x + 36, y + 258], [x + 60, y + 245], [x + 60, y + 271]], c, 2);
    });
    d.rect(x + 92, y + 247, 164, 22, '#f3f0e2', 4);
    d.text('The line goes on here', x + 174, y + 262.6, 14, c);
  }
}

export function things(x, y, office) {
  const { wings } = office, inLine = waiting(office);
  const online = wings.map((w) => w.computer === 'online');
  return [
    { y: y + 48, box: [x + 56, y - 14, 218, 70], paint(d) { // a pigeonhole for each wing, with a light that says if its computer is on
      d.box(x + 64, y + 48, 200, 10, 52, '#a5714a', { soft: 2 });
      online.forEach((on, i) => {
        const [a, b] = d.at(x + 68 + i * 38.6, y + 48, 48);
        d.rect(a, b, 37, 45, '#5a3627', 2);
        d.rect(a, b, 37, 9, WINGS[i].a, 1.6);
        d.oval(a + 30.6, b + 4.5, 2.7, 2.7, on ? '#ffffff' : darker(WINGS[i].a, 0.35));
        if (on) d.oval(a + 30.6, b + 4.5, 1.9, 1.9, '#3fae6a');
        d.rect(a, b + 26, 37, 2.6, '#a5714a');
        for (let k = 0; k < (on ? 3 : 1); k++) {
          d.rect(a + 5 + k * 2, b + 22 - k * 3, 23, 2.4, k % 2 ? '#eadfd4' : PAPER, 0.6);
          d.rect(a + 8 - k, b + 41 - k * 3, 22, 2.4, k % 2 ? PAPER : '#eadfd4', 0.6);
        }
      });
    } },
    { y: y + 64, box: [x + 132, y - 24, 64, 110], rate: () => 2.4, paint(d, t) { // the hub: small, patient, and never on break
      const cx = d.lean(x + 164, 30), b = y + 64, nod = t % 13 < 0.5 ? 1.4 : 0, blink = t % 5.3 < 0.25, eye = Math.floor(t / 3.1) % 3 - 1;
      d.line([[cx - 13, b - 25], [cx - 21, b - 17], [cx - 15, b - 9]], INK, 8);
      d.line([[cx + 13, b - 25], [cx + 21, b - 17], [cx + 15, b - 9]], INK, 8);
      d.line([[cx - 13, b - 25], [cx - 21, b - 17], [cx - 15, b - 9]], '#a9b6c4', 5.4);
      d.line([[cx + 13, b - 25], [cx + 21, b - 17], [cx + 15, b - 9]], '#a9b6c4', 5.4);
      d.rect(cx - 15, b - 33, 30, 32, INK, 7);
      d.rect(cx - 13.6, b - 31.6, 27.2, 30, '#c9d3dd', 6);
      d.shape([[cx - 6, b - 32], [cx + 6, b - 32], [cx, b - 22]], PAPER);
      d.shape([[cx - 6, b - 31], [cx, b - 28], [cx - 6, b - 25]], '#c7263c');
      d.shape([[cx + 6, b - 31], [cx, b - 28], [cx + 6, b - 25]], '#c7263c');
      d.line([[cx, b - 60], [cx, b - 68]], INK, 2.4);
      d.oval(cx, b - 69 + nod, 4, 4, INK);
      d.oval(cx, b - 69 + nod, 2.7, 2.7, Math.floor(t * 1.2) % 2 ? '#ffd15c' : '#f08a3c');
      d.rect(cx - 19, b - 61 + nod, 38, 28, INK, 9);
      d.rect(cx - 17.6, b - 59.6 + nod, 35.2, 25.2, '#e3e9ee', 8);
      d.rect(cx - 13.6, b - 55 + nod, 27.2, 15.6, '#2b3557', 5);
      if (blink) for (const s of [-6, 6]) d.line([[cx + s - 2.4 + eye, b - 47 + nod], [cx + s + 2.4 + eye, b - 47 + nod]], '#9fe8ff', 1.8); else for (const s of [-6, 6]) d.rect(cx + s - 2.2 + eye * 1.6, b - 51 + nod, 4.4, 7, '#9fe8ff', 2);
    } },
    { y: y + 104, box: [x + 36, y + 24, 262, 88], rate: () => 1.5, paint(d, t) {
      d.box(x + 44, y + 104, 244, 24, 34, '#8c2f3f', { top: '#f0dcb8', side: '#6a2030', soft: 2.4 });
      const [a, b] = d.at(x + 44, y + 104, 34);
      d.rect(a + 5, b + 6, 234, 23, '#9f3b4b', 3);
      const [m] = d.at(x + 166, y + 104, 17);
      d.text('The hub', m, b + 23.4, 17, '#fff6e4');
      paperPile(d, x + 70, y + 97, 9, { z: 34, seed: 6, w: 22 });
      paperPile(d, x + 96, y + 98, 4, { z: 34, seed: 16, w: 20 });
      const [p, q] = d.at(x + 236, y + 95, 34);
      d.oval(p, q, 8.4, 3, '#8a6a2c');
      d.oval(p, q - 3, 7, 5.4, '#e9b949');
      d.oval(p, q - 8.4, 1.8, 1.4, '#8a6a2c'); // the bell. Please don't
      const stamp = t % 6 < 0.8;
      const [u, v] = d.at(x + 200, y + 96, 34);
      d.rect(u - 11, v - 3, 20, 5, PAPER, 0.6);
      d.rect(u - 6, v - (stamp ? 8 : 15), 10, 5, '#5a4a5e', 1);
      d.rect(u - 2.6, v - (stamp ? 14 : 21), 3.4, 7, '#8a5a44', 1);
    } },
    { y: y + 92, box: [x + 286, y + 6, 68, 94], paint(d) { // how many are waiting for a person
      const cx = x + 314, [a, b] = d.at(cx, y + 92, 68);
      d.shadow(cx + 2, y + 92, 14, 5, 0.3);
      d.line([d.at(cx, y + 92, 2), [a, b]], '#5a4a5e', 3.4);
      d.oval(cx, y + 92, 9, 3.6, '#5a4a5e');
      d.rect(a - 24, b - 8, 48, 38, INK, 4);
      d.rect(a - 22, b - 6, 44, 34, inLine ? '#8f1f33' : '#43203a', 3);
      d.text('in line', a, b + 4.4, 10.5, '#ffe9dc');
      d.text(String(inLine), a, b + 23, 19, inLine ? '#ffffff' : '#ff9b6b');
    } },
    { y: y + 92, box: [x + 2, y + 30, 44, 74], paint: (d) => plant(d, x + 22, y + 92, { size: 1.1, pot: '#f0dcb8' }) },
  ];
}
