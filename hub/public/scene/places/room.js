// The room itself: the floor, the walls, the windows, the clock and what hangs between them. Painted once, behind everything.
import { WALL } from '../layout.js';
import { INK, PAPER, chance, darker, lighter } from '../draw.js';
import { pigeon } from '../props.js';

const BOARDS = ['#efdcbc', '#ebd5b2', '#f2e1c5', '#edd9b8'], PAINT = '#efe4d2', PANEL = '#a9bfae', FRAME = '#fbf4e6', RIM = '#4a2b3d';

/** The outline of the whole room in the picture, from the top of the walls to the front edge of the floor. */
export function outline(d, { floor }) {
  const l = floor.x, r = floor.x + floor.w, b = floor.y + floor.h;
  return [d.at(l, floor.y, WALL), d.at(r, floor.y, WALL), d.at(r, b, WALL), [r + 2, b], [r, b + 12], [l, b + 12], [l - 2, b], d.at(l, b, WALL)];
}

function window(d, x, y, evening) { // x is its middle
  const w = 84, low = 42, high = 101, { g } = d, quad = (a, b, p, q) => [d.at(x + a, y, p), d.at(x + b, y, p), d.at(x + b, y, q), d.at(x + a, y, q)];
  d.shape(quad(-w / 2 - 4, w / 2 + 4, low - 4, high + 4), darker(PAINT, 0.18), 2); d.shape(quad(-w / 2 - 3, w / 2 + 3, low - 2, high + 4), FRAME, 2);
  const [, top] = d.at(x, y, high), [, bottom] = d.at(x, y, low), sky = g.createLinearGradient(0, top, 0, bottom);
  (evening ? ['#1c2350', '#43407e', '#b0688a'] : ['#79bfe6', '#a9dcee', '#e8f4e6']).forEach((c, i) => sky.addColorStop(i / 2, c));
  g.save(); d.trace(quad(-w / 2, w / 2, low, high)); g.clip(); g.fillStyle = sky; g.fillRect(x - w, top, w * 2, bottom - top + 2);
  const [cx] = d.at(x, y, 70);
  if (evening) {
    for (let i = 0; i < 9; i++) d.faded(0.5 + chance(x, i) / 2, () => d.oval(cx - 40 + chance(i, x) * 80, top + 4 + chance(x, i, 'y') * 30, 0.9, 0.9, '#ffffff'));
  }
  else for (const [a, b, s] of [[-34 + chance(x, 'a') * 44, 11 + chance(x, 'b') * 14, 0.8 + chance(x, 'c') * 0.5], [6 + chance(x, 'd') * 34, 22 + chance(x, 'e') * 10, 0.55 + chance(x, 'f') * 0.3]]) d.faded(0.85, () => {
    d.oval(cx + a, top + b, 13 * s, 4.6 * s, '#ffffff');
    d.oval(cx + a - 4 * s, top + b - 4 * s, 7 * s, 5 * s, '#ffffff');
    d.oval(cx + a + 5 * s, top + b - 2.6 * s, 6 * s, 4 * s, '#ffffff');
  });
  for (let i = 0; i < 8; i++) {
    const h = 6 + chance(x, 'house', i) * 15, a = cx - 46 + i * 12;
    d.rect(a, bottom - h, 12.5, h + 2, evening ? '#2c2a58' : i % 2 ? '#8fb7bd' : '#9fc4c4');
    if (evening) for (let k = 0; k < 3; k++) if (chance(x, i, k) > 0.5) d.rect(a + 2.5 + (k % 2) * 4.4, bottom - h + 3 + k * 4, 2.2, 2.2, '#ffd98a');
  }
  g.restore(); d.line([d.at(x, y, low), d.at(x, y, high)], FRAME, 4); d.line([d.at(x - w / 2, y, 78), d.at(x + w / 2, y, 78)], FRAME, 3);
  d.box(x - w / 2 - 6, y + 5, w + 12, 5, 4, FRAME, { z: low - 6, soft: 0.6 });
}

function clock(d, x, y) {
  const [a, b] = d.at(x, y, 84);
  d.faded(0.25, () => d.oval(a + 2, b + 3, 16, 16, INK));
  d.oval(a, b, 16, 16, RIM);
  d.oval(a, b, 13, 13, PAPER);
  for (let i = 0; i < 12; i++) d.oval(a + Math.sin(i * Math.PI / 6) * 10.6, b - Math.cos(i * Math.PI / 6) * 10.6, i % 3 ? 0.7 : 1.3, i % 3 ? 0.7 : 1.3, INK);
}
/** The hands are painted apart, because they move. It's the real time. */
export function hands(d, x, y, now) {
  const [a, b] = d.at(x, y, 84), h = now.getHours() % 12 + now.getMinutes() / 60, m = now.getMinutes();
  d.line([[a, b], [a + Math.sin(h * Math.PI / 6) * 6.4, b - Math.cos(h * Math.PI / 6) * 6.4]], INK, 2.2);
  d.line([[a, b], [a + Math.sin(m * Math.PI / 30) * 9.6, b - Math.cos(m * Math.PI / 30) * 9.6]], INK, 1.5);
  d.oval(a, b, 1.7, 1.7, '#c7263c');
}

function poster(d, x, y, which) {
  const [a, b] = d.at(x, y, 77), w = 54, h = 62;
  d.faded(0.22, () => d.rect(a - w / 2 + 2, b - h / 2 + 3, w, h, INK, 2));
  d.rect(a - w / 2, b - h / 2, w, h, which ? RIM : '#e9b949', 2);
  if (which) {
    d.rect(a - 23, b - 29, 46, 40, '#cfe3e0', 1);
    d.g.save();
    d.g.beginPath();
    d.g.rect(a - 23, b - 29, 46, 40);
    d.g.clip();
    d.g.translate(a - 1, b + 17);
    d.g.scale(1.9, 1.9);
    pigeon(d, 0, 0);
    d.g.restore();
    d.rect(a - 23, b + 13, 46, 17, PAPER, 1);
    d.text('Staff of', a, b + 20.6, 7.6);
    d.text('the month', a, b + 28, 7.6);
  }
  else {
    d.g.save();
    d.g.translate(a, b - 9);
    d.g.rotate(-0.09);
    d.rect(-11, -15, 24, 31, darker('#e9b949', 0.25), 0.6);
    d.rect(-13, -17, 24, 31, PAPER, 0.6);
    d.g.restore();
    d.text('PAPER', a, b + 20, 11.5, INK);
    d.text('Still flat', a, b + 29, 8, INK);
  }
}

function door(d, { x, y }) {
  const w = 46, h = 88, quad = (a, b, p, q) => [d.at(x + a, y - 4, p), d.at(x + b, y - 4, p), d.at(x + b, y - 4, q), d.at(x + a, y - 4, q)];
  d.shape(quad(-w / 2 - 4, w / 2 + 4, 0, h + 4), FRAME, 1.5);
  d.shape(quad(-w / 2, w / 2, 0, h), '#7b4a4c', 1);
  d.shape(quad(-w / 2 + 6, w / 2 - 6, 46, h - 6), '#bfe0e2', 1);
  d.faded(0.6, () => d.line([d.at(x - 10, y - 4, 54), d.at(x + 4, y - 4, 76)], '#ffffff', 3));
  d.shape(quad(-w / 2 + 6, w / 2 - 6, 8, 36), '#6b3d42', 1);
  const [a, b] = d.at(x + 15, y - 4, 41);
  d.oval(a, b, 2.4, 2.4, '#e9b949');
}

export function paintRoom(d, room, { evening }) {
  const { floor } = room, l = floor.x, r = floor.x + floor.w, t = floor.y, b = floor.y + floor.h, { g } = d;
  // the floor is one thick slab, so the room sits on the page like a model
  d.shape([[l, b - 4], [r, b - 4], [r, b + 12], [l, b + 12]], '#a9805a', 3); d.rect(l, b + 5, r - l, 1.5, '#8f6846');
  d.rect(l, t, floor.w, floor.h, BOARDS[0]);
  for (let j = 0, y = t; y < b; j++, y += 16) for (let x = l - chance('start', j) * 150, i = 0; x < r; i++) {
    const long = 110 + chance(j, i) * 90, a = Math.max(l, x), e = Math.min(r, x + long);
    if (e > a) { d.rect(a, y, e - a, Math.min(16, b - y), BOARDS[Math.floor(chance(i, j, 'tone') * 4)]); d.rect(e - 0.8, y, 0.8, Math.min(16, b - y), '#d9c09a'); }
    x += long;
  }
  for (let y = t + 16; y < b; y += 16) d.rect(l, y - 0.5, floor.w, 1, '#dfc8a4');
  // the walls, and the side walls you see from the inside
  const wall = (p, q, low, high, c) => d.shape([d.at(p, t, low), d.at(q, t, low), d.at(q, t, high), d.at(p, t, high)], c, 0.8);
  wall(l, r, 0, WALL, PAINT);
  wall(l, r, 0, 36, PANEL);
  for (let x = l + 20; x < r; x += 34) d.line([d.at(x, t, 3), d.at(x, t, 33)], darker(PANEL, 0.1), 1.2);
  wall(l, r, 35, 38.5, FRAME);
  wall(l, r, 0, 4, darker(PANEL, 0.3));
  for (const x of [l, r]) {
    const side = (low, high, c) => d.shape([d.at(x, t, low), d.at(x, b, low), d.at(x, b, high), d.at(x, t, high)], c, 0.8);
    side(0, WALL, darker(PAINT, x === l ? 0.2 : 0.06));
    side(0, 36, darker(PANEL, x === l ? 0.24 : 0.08));
    side(35, 38.5, darker(FRAME, x === l ? 0.14 : 0));
    d.line([d.at(x, t, WALL), d.at(x, b, WALL), [x, b + 2]], RIM, 6);
  }
  d.line([d.at(l, t, WALL), d.at(r, t, WALL)], RIM, 8); d.line([[d.at(l, t, WALL)[0], t - WALL - 2], [d.at(r, t, WALL)[0], t - WALL - 2]], lighter(RIM, 0.25), 1.4);
  const under = g.createLinearGradient(0, t, 0, t + 34);
  under.addColorStop(0, 'rgba(60,28,50,.3)');
  under.addColorStop(1, 'rgba(60,28,50,0)');
  g.fillStyle = under;
  g.fillRect(l, t, floor.w, 34);
  const beside = g.createLinearGradient(l, 0, l + 26, 0);
  beside.addColorStop(0, 'rgba(60,28,50,.22)');
  beside.addColorStop(1, 'rgba(60,28,50,0)');
  g.fillStyle = beside;
  g.fillRect(l, t, 26, floor.h);
  room.windows.forEach((x) => window(d, x + 42, t, evening));
  if (room.clock) clock(d, room.clock, t);
  room.posters.forEach((x, i) => poster(d, x, t, i % 2));
  if (room.door?.wall) door(d, room.door);
}
