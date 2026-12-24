// A wing: one friend's part of the floor. What is theirs alone (colours, rug, things) is in ../wings/, one file each.
import { boxOf, desk } from '../desk.js';
import { DESK, PANEL } from '../layout.js';
import { darker, lighter, mix } from '../draw.js';
import { carton, plant } from '../props.js';

const deskSpots = (isle) => [...isle.seats, ...isle.decor.map(({ x, y }) => ({ x: x - 52, y: y + 4, w: 104 }))];

export function solid(isle, wing, how) {
  if (how === 'free') return [];
  return [{ x: isle.x, y: isle.y + PANEL.y - PANEL.d, w: isle.w, h: PANEL.d }, ...isle.seats.map((s) => ({ x: s.x, y: s.y - DESK.d - 4, w: s.w, h: DESK.d + 4 })), ...isle.decor.map((s, i) => {
    const [w, h] = wing.things[i % 3].solid;
    return { x: s.x - w / 2, y: s.y - h, w, h };
  })];
}

/** The rug and the shadows, painted once. */
export function ground(d, isle, wing, how) {
  const { x, w } = isle, { g } = d; let { y, h } = isle;
  if (how === 'free') { // nothing here yet but tape where the desks would go
    const tape = mix(wing.a, '#ffffff', 0.25);
    g.save();
    g.setLineDash([13, 7]);
    g.lineWidth = 3.4;
    g.lineCap = 'butt';
    g.strokeStyle = tape;
    g.beginPath();
    g.roundRect(x + 3, y + 3, w - 6, h - 6, 6);
    g.stroke();
    g.restore();
    const used = isle.low ? [0, 2] : [2, 4]; // where the rug and the ladder are
    deskSpots(isle).forEach((s, n) => {
      const l = s.x + 7, r = s.x + s.w - 7, t = s.y - 40, b = s.y - 6;
      for (const [p, q, i, j] of [[l, t, 1, 1], [r, t, -1, 1], [l, b, 1, -1], [r, b, -1, -1]]) d.shape([[p, q], [p + i * 15, q], [p + i * 15, q + j * 4], [p + i * 4, q + j * 4], [p + i * 4, q + j * 12], [p, q + j * 12]], tape);
      if (!used.includes(n)) d.faded(0.8, () => d.text('desk?', s.x + s.w / 2, s.y - 19, 12, wing.deep));
    });
    return;
  }
  d.cast(x + 2, y + PANEL.y, w - 4, PANEL.d, PANEL.h, 0.3);
  y += PANEL.y - 4; h -= PANEL.y - 4;
  const out = how !== 'open' && how !== 'update', c = mix(mix(wing.a, '#f3e2c6', 0.4), '#8d7f98', out ? 0.35 : 0), g2 = g.createLinearGradient(x, y, x + w, y + h);
  for (let j = 5; j < h - 3; j += 5) d.line([[x - 4, y + j], [x + w + 4, y + j]], lighter(c, 0.5), 1.4); // the fringe
  g2.addColorStop(0, lighter(c, 0.12));
  g2.addColorStop(1, darker(c, 0.05));
  g.fillStyle = darker(c, 0.2);
  g.beginPath();
  g.roundRect(x, y + 2, w, h, 2);
  g.fill();
  g.fillStyle = g2;
  g.beginPath();
  g.roundRect(x, y, w, h, 2);
  g.fill();
  g.save();
  g.beginPath();
  g.roundRect(x + 9, y + 9, w - 18, h - 18, 1);
  g.clip();
  wing.rug(d, { x: x + 9, y: y + 9, w: w - 18, h: h - 18 }, mix(c, wing.a, 0.22));
  g.restore();
  g.lineWidth = 2; g.strokeStyle = lighter(c, 0.42); g.beginPath(); g.roundRect(x + 6, y + 6, w - 12, h - 12, 1); g.stroke();
  for (const s of isle.seats) if (how !== 'boxes') { d.cast(s.x, s.y, s.w, DESK.d, DESK.h, 0.34); d.shadow(s.x + s.w * 0.33, s.y - DESK.d - 1, 17, 6, 0.3); }
}

/** The board with the owner's name. It's painted last of all, so it can be read in any light and nobody ever stands in front of it. */
export function signBoard(d, { sign: s }, wing, free) {
  d.rect(s.x + 1.5, s.y + 3, s.w, s.h, 'rgba(50,20,45,.28)', 6); d.rect(s.x, s.y, s.w, s.h, free ? '#fff6e4' : wing.deep, 6);
  d.g.lineWidth = free ? 2 : 1.4;
  d.g.strokeStyle = free ? wing.a : mix(wing.a, '#ffffff', 0.3);
  d.g.beginPath();
  d.g.roundRect(s.x + 2.6, s.y + 2.6, s.w - 5.2, s.h - 5.2, 4);
  d.g.stroke();
}

/** The low wall behind the wing: three panels of cloth with a wooden rail on top. */
function panel(d, isle, wing) {
  const { x, w } = isle, y = isle.y + PANEL.y, cloth = mix(wing.a, wing.deep, 0.5), rail = '#ead4ad';
  d.box(x, y, w, PANEL.d, PANEL.h, cloth, { top: rail, side: darker(cloth, 0.3), soft: 1.6 });
  for (let i = 0; i < 3; i++) {
    const l = x + 5 + i * (w - 5) / 3, r = l + (w - 5) / 3 - 5;
    d.shape([d.at(l, y, 5), d.at(r, y, 5), d.at(r, y, PANEL.h - 4), d.at(l, y, PANEL.h - 4)], lighter(cloth, 0.12), 2);
    d.faded(0.35, () => { for (let z = 10; z < PANEL.h - 6; z += 6) d.line([d.at(l + 3, y, z), d.at(r - 3, y, z)], darker(cloth, 0.16), 1); });
  }
  d.line([d.at(x, y, PANEL.h), d.at(x + w, y, PANEL.h)], rail, 3.4);
  for (const p of [x + 3, x + w - 3]) d.line([d.at(p, y, 0), d.at(p, y, PANEL.h)], darker(rail, 0.18), 3.4);
}

/** Everything that stands on the rug. `sitter(n)` says who has desk n and whether they're there. */
export function things(isle, wing, how, sitter) {
  const { sign } = isle;
  if (how === 'free') { // a sign on a stick, a rolled-up rug and the paint, ready for whoever comes next
    const rug = (d, x, y) => {
      d.shadow(x, y, 46, 9, 0.3);
      d.line([[x - 34, y - 9], [x + 32, y - 9]], darker(wing.a, 0.32), 19);
      d.line([[x - 34, y - 11], [x + 32, y - 11]], wing.a, 14);
      d.oval(x + 33, y - 9.4, 7, 9.4, lighter(wing.a, 0.35));
      d.oval(x + 33, y - 9.4, 4.4, 6, wing.a);
      d.oval(x + 33, y - 9.4, 2, 3, wing.deep);
      d.line([[x - 14, y - 18], [x - 14, y]], '#f3e3c7', 2);
    };
    const tin = (d, x, y, c) => { d.shadow(x + 2, y, 11, 4, 0.3); d.drum(x, y, 8, 13, '#c3c9d2', { top: c }); d.drum(x, y, 8.2, 5, c, { z: 5, top: c }); };
    const ladder = (d, x, y) => {
      d.shadow(x, y - 4, 26, 8, 0.28);
      for (const s of [-1, 1]) { d.line([d.at(x + s * 15, y - 13, 0), d.at(x + s * 9, y - 9, 62)], '#b98a5a', 3.4); }
      for (const s of [-1, 1]) d.line([d.at(x + s * 18, y, 0), d.at(x + s * 10, y - 6, 62)], '#e8c48f', 4);
      for (const z of [12, 25, 38, 51]) { const w = 17 - z * 0.13; d.line([d.at(x - w, y - z * 0.1, z), d.at(x + w, y - z * 0.1, z)], '#d9ad73', 3.4); }
      d.box(x - 12, y - 5, 24, 7, 3, '#e8c48f', { z: 62 });
    };
    const end = isle.seats.at(-1);
    return [{ y: isle.y + 6, box: [sign.x, sign.y + sign.h - 4, sign.w, 24], paint: (d) => d.line([[sign.x + sign.w / 2, sign.y + sign.h], [sign.x + sign.w / 2, sign.y + sign.h + 14]], '#8a5a44', 5) },
      { y: end.y, box: [end.x - 10, end.y - 50, 130, 60], paint: (d) => {
        rug(d, end.x + end.w / 2 - 4, end.y - 9);
        tin(d, end.x + end.w - 6, end.y + 2, wing.a);
      } }, ...isle.decor.slice(isle.low ? -1 : -2, isle.low ? undefined : -1).map(({ x, y }) => ({ y, box: [x - 60, y - 84, 120, 94], paint: (d) => {
        ladder(d, x - 14, y - 2);
        tin(d, x + 22, y - 6, '#fff6e4');
        tin(d, x + 40, y + 1, wing.a);
      } }))];
  }
  const all = [{ y: isle.y + PANEL.y, box: [isle.x - 16, isle.y - 12, isle.w + 32, PANEL.y + 16], paint: (d) => panel(d, isle, wing) }];
  isle.seats.forEach((seat, n) => {
    if (how === 'boxes') {
      const x = seat.x + seat.w / 2;
      all.push({ y: seat.y, box: [seat.x - 4, seat.y - 78, seat.w + 12, 86], paint: (d) => {
        d.shadow(x + 4, seat.y - 2, 52, 12, 0.32);
        carton(d, x - 22, seat.y - 3, { w: 46, h: 28, deep: 24, words: ['Desk', 'Chair', 'Lamp?'][n % 3] });
        carton(d, x + 26, seat.y - 1, { w: 38, h: 22, words: ['Mug', 'Bits', 'More'][n % 3] });
        carton(d, x - 18, seat.y - 6, { w: 36, h: 18, z: 28, deep: 18 });
      } });
      return;
    }
    const who = () => sitter?.(n) ?? { who: null, here: false };
    all.push({ y: seat.y, box: boxOf(seat), rate: () => {
      const p = who();
      return !p.here ? 0 : { working: 4, asleep: 3, stuck: 2.4 }[p.who.state] ?? 1;
    }, paint: (d, t) => desk(d, seat, wing, { ...who(), t, lit: how === 'open', sheet: how === 'away' }) });
  });
  isle.decor.forEach((s, i) => all.push({ y: s.y, box: [s.x - 66, s.y - 92, 132, 102], paint: (d) => wing.things[i % 3].paint(d, s.x, s.y) }));
  if (how === 'closed') isle.seats.slice(0, 1).forEach((s) => all.push({ y: s.y + 1, box: [s.x, s.y - 60, s.w, 62], paint: (d) => plant(d, s.x + s.w - 12, s.y - 4 - DESK.h, { size: 0.5 }) }));
  return all;
}
