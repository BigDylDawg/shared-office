// One desk, with whoever works there. The name is on the front, where nothing can stand in the way.
import { DESK } from './layout.js';
import { INK, PAPER, darker, lighter, mix } from './draw.js';
import { alarm, forearms, mug, sitting, snores } from './people.js';
import { paperPile } from './props.js';

const WOOD = '#f0dcb8';
const middleOf = (seat) => seat.x + seat.w * (seat.w > 90 ? 0.33 : 0.31);
/** The part of the picture that a desk and its person use. */
export const boxOf = (seat) => [seat.x - 8, seat.y - 96, seat.w + 16, 104];
/** Where somebody stands up from, and where a paper plane starts. */
export const chairOf = (seat) => [middleOf(seat), seat.y - DESK.d];

const CODE = [['#8fd0ff', 11], ['#ffe08a', 17], ['#ffffff', 8], ['#9ff0c0', 14], ['#ffffff', 19], ['#ffa9b8', 9], ['#8fd0ff', 15], ['#ffffff', 12]];
function screen(d, seat, state, t) {
  const [x, y] = d.at(seat.x + seat.w * 0.755, seat.y - 9, DESK.h), w = seat.w > 90 ? 38 : 29, h = 25;
  d.oval(x, y - 1, 9, 3, '#5a4a5e'); d.rect(x - 2.4, y - 9, 4.8, 8, '#5a4a5e');
  const top = y - h - 7, back = { working: '#27407f', stuck: '#b3263a', idle: '#7fb0ae', asleep: '#2e2946', unknown: '#46608a', off: '#3a3046' }[state] ?? '#3a3046';
  d.rect(x - w / 2 - 2, top - 2, w + 4, h + 4, INK, 4); d.rect(x - w / 2, top, w, h, back, 2);
  if (state === 'working') {
    const scroll = Math.floor(t * 2.2);
    d.g.save();
    d.g.beginPath();
    d.g.rect(x - w / 2, top, w, h);
    d.g.clip();
    for (let i = 0; i < 5; i++) {
      const [c, long] = CODE[(scroll + i) % CODE.length], now = i === 4 ? (t * 2.2) % 1 : 1;
      d.rect(x - w / 2 + 3 + ((scroll + i) % 3) * 3, top + 2.6 + i * 4.6, long * now * w / 36, 2.2, c, 1);
    }
    d.g.restore();
  }
  if (state === 'stuck') d.text('?', x, top + 19.4, 19, PAPER);
  if (state === 'idle') { d.g.save(); d.g.translate(x, top + 18); mug(d, 0, 0, '#ffffff'); d.g.restore(); }
  if (state === 'asleep') { d.oval(x - 1, top + 12, 6, 6, '#f6e7ae'); d.oval(x + 2, top + 10, 5, 5, back); }
  if (state === 'unknown') { d.rect(x - 9, top + 6, 18, 2.2, '#a9bddb', 1); d.rect(x - 9, top + 11, 13, 2.2, '#a9bddb', 1); }
  d.faded(0.16, () => d.shape([[x - w / 2, top], [x + w * 0.1, top], [x - w * 0.24, top + h], [x - w / 2, top + h]], '#ffffff'));
}
function chair(d, x, y, c) {
  d.rect(x - 11.5, y - 41, 23, 25, INK, 8);
  d.rect(x - 10, y - 39.6, 20, 23, c, 7);
  d.faded(0.3, () => d.line([[x - 5, y - 36], [x + 4, y - 36]], '#ffffff', 2));
}

/**
 * `who` is somebody from seating.js with their `looks`, or null for a spare desk. `here` is whether they're sitting at it right now.
 * `sheet` puts a dust sheet over it, for a wing that is away.
 */
export function desk(d, seat, wing, { who = null, here = false, t = 0, lit = true, sheet = false } = {}) {
  const { x, y, w } = seat, cx = middleOf(seat), floor = y - DESK.d, own = t + (who?.looks.seed ?? 0) * 40, state = who?.state;
  if (sheet) return dustSheet(d, seat, wing);
  if (!here) chair(d, cx, floor, mix(wing.a, '#6a5566', 0.35));
  else {
    const rest = own % 23 > 20.5, busy = state === 'working' && !rest, nap = state === 'asleep';
    chair(d, cx, floor + 3, darker(wing.a, 0.3));
    sitting(d, cx, floor, who.looks, { f: busy ? 0.7 : state === 'idle' ? Math.floor(own / 4) % 2 * 0.8 - 0.4 : 0, mood: nap ? 'asleep' : state === 'stuck' ? 'cross' : 'fine', blink: own % 3.9 < 0.17, down: nap ? 9 : busy ? Math.floor(own * 3) % 2 * 0.7 : 0 });
  }
  d.box(x, y, w, DESK.d, DESK.h, wing.deep, { top: WOOD, side: darker(wing.deep, 0.3), soft: 2 });
  if (who?.boss) {
    const n = seat.name, away = here ? 1 : 0.55;
    d.faded(away, () => d.rect(n.x - 1, n.y - 0.6, n.w + 2, n.h + 0.8, '#e9b949', 3.6));
    d.rect(n.x + 0.4, n.y + 0.8, n.w - 0.8, n.h - 2, here ? '#fff1cf' : mix('#fff1cf', wing.a, 0.3), 2.4);
  }
  const [tx, ty] = d.at(x, y - 8, DESK.h); // the top of the desk
  if (w > 90) { paperPile(d, x + 9, y - 6, who ? 5 + (who.looks.seed * 9) : 2.6, { w: 13, deep: 9, z: DESK.h, seed: who?.key ?? 1 }); }
  screen(d, seat, who && lit ? state : 'off', own);
  if (!here) d.rect(d.lean(cx, DESK.h) - 11, ty - 2, 22, 6, '#fffaf0', 2);
  if (here) {
    const lx = d.lean(cx, DESK.h) - cx;
    d.g.save(); d.g.translate(lx, 0);
    if (state === 'working') {
      const rest = own % 23 > 20.5, a = Math.floor(own * 7) % 2, b = Math.floor(own * 7 + 0.5) % 3 === 0;
      d.rect(cx - 13, y - DESK.h - 11, 28, 7, '#cdbccb', 2);
      d.rect(cx - 13, y - DESK.h - 11.8, 28, 6.4, '#fffaf4', 2);
      for (const o of [-9, -5, -1, 3, 7, 11]) d.rect(cx + o - 0.8, y - DESK.h - 10, 2.2, 2.6, '#d9cbd6', 0.6);
      if (rest) {
        forearms(d, cx, floor, who.looks, [-7, -16.5], [9, -26]);
        mug(d, cx + 5, floor - 25, lighter(wing.a, 0.55));
      } else forearms(d, cx, floor, who.looks, [-6 + a, -17 - a * 1.8], [8 - b, -17 - b * 1.8]);
    } else if (state === 'asleep') { forearms(d, cx, floor, who.looks, [-3, -15.6], [3, -15]); snores(d, cx + 15, floor - 34, own, 17); }
    else if (state === 'idle') { forearms(d, cx, floor, who.looks, [-8, -16.5], [6, -22]); mug(d, cx + 1, floor - 20, lighter(wing.a, 0.55)); }
    else if (state === 'stuck') { forearms(d, cx, floor, who.looks, [-7, -17], [7, -17]); alarm(d, cx - 19, floor - 40, t); }
    else {
      d.shape([[cx - 10, floor - 28], [cx + 9, floor - 29], [cx + 11, floor - 15], [cx - 11, floor - 14]], PAPER, 2);
      for (const o of [0, 3.4, 6.8]) d.line([[cx - 6, floor - 25 + o], [cx + 5, floor - 25.6 + o]], '#b9aeb2', 1.2);
      forearms(d, cx, floor, who.looks, [-11, -18], [11, -19]);
    }
    d.g.restore();
  }
}

/** The owner's computer is off, so the furniture has been put to bed. */
function dustSheet(d, seat, wing) {
  const { x, y, w } = seat, { g } = d, c = '#f4efe9', l = d.lean(x, 28), r = d.lean(x + w, 28), m = x + w * 0.755;
  g.beginPath();
  g.moveTo(x - 4, y + 1);
  g.lineTo(l - 2, y - 42);
  g.quadraticCurveTo(l + w * 0.1, y - 53, l + w * 0.28, y - 50);
  g.quadraticCurveTo(m - 28, y - 50, m - 21, y - 72);
  g.quadraticCurveTo(m, y - 80, m + 21, y - 72);
  g.quadraticCurveTo(m + 24, y - 54, r + 2, y - 46);
  g.lineTo(x + w + 4, y + 1);
  for (let i = 8; i > 0; i--) g.quadraticCurveTo(x - 4 + (w + 8) * (i - 0.5) / 8, y - 5 + (i % 2) * 3, x - 4 + (w + 8) * (i - 1) / 8, y + 1);
  g.closePath(); g.fillStyle = c; g.fill();
  g.save();
  g.clip();
  d.faded(0.5, () => {
    d.shape([[x - 8, y - 27], [r + 8, y - 27], [x + w + 9, y + 5], [x - 8, y + 5]], '#cfc3d3');
    for (let i = 0; i < 5; i++) { const a = x + w * (0.1 + i * 0.2); d.line([[a, y - 26], [a - 2 + (i % 2) * 4, y + 2]], '#a898b2', 1.6); }
    d.line([[m - 20, y - 70], [m - 19, y - 36]], '#cbbfd0', 2);
    d.line([[m + 20, y - 70], [m + 17, y - 36]], '#cbbfd0', 2);
  });
  d.rect(x - 8, y - 29, w + 16, 1.6, '#ffffff');
  g.restore();
  const [a, b] = [x + w * 0.3, y - 14];
  d.g.save();
  d.g.translate(a, b);
  d.g.rotate(-0.06);
  d.rect(-13, -7, 26, 13, mix(wing.a, '#ffffff', 0.35), 1.5);
  d.text('zzz', 0, 3.4, 11, wing.deep);
  d.g.restore();
}
