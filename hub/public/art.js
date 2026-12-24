// Draws the office. All original pixel art, on a small grid that is scaled up. Words are drawn sharp on top.
const INK = '#241019', PAPER = '#fffdf6', CREAM = '#fff6e4';
export const ROOM = { w: 128, h: 106 };
export const BUILDING = { w: 408, h: 262 };

/** One look per wing, in wing order. `at` is where it sits in the building. */
export const WINGS = [
  { at: [6, 6], a: '#b9626a', b: '#b05962', wall: '#f4e6d8', sign: '#6e1423', boss: { skin: '#f0c7a0', hair: '#3a261c', shirt: '#3c4a78' } },
  { at: [140, 6], a: '#4f9a94', b: '#478f8a', wall: '#e3efe9', sign: '#17524e', boss: { skin: '#c98d5f', hair: '#1c1418', shirt: '#5a3d6b', long: 1 } },
  { at: [274, 6], a: '#d6a848', b: '#cb9d3e', wall: '#f6ecd2', sign: '#7a4d0c', flip: 1, boss: { skin: '#8a5a3c', hair: '#17110f', shirt: '#2f5d56' } },
  { at: [6, 150], a: '#5b8fc0', b: '#5386b6', wall: '#e4ecf4', sign: '#1f3f66', boss: { skin: '#f3d3b5', hair: '#c0562c', shirt: '#6b3344', long: 1 } },
  { at: [274, 150], a: '#8577b5', b: '#7b6dab', wall: '#ebe6f3', sign: '#43366f', flip: 1, boss: { skin: '#e2ab80', hair: '#4a4550', shirt: '#7a5a2f' } },
];
const PEOPLE = [
  { skin: '#e2ab80', hair: '#6b3d22', shirt: '#e07a5f', long: 1 }, { skin: '#7a4c32', hair: '#120d10', shirt: '#f4d35e', bun: 1 },
  { skin: '#f2cba7', hair: '#d9a441', shirt: '#4f9fc4' }, { skin: '#b87d54', hair: '#2a1a14', shirt: '#7fb069' },
  { skin: '#f0c7a0', hair: '#7d7f8c', shirt: '#c9547c' }, { skin: '#94613f', hair: '#241512', shirt: '#e8e0d0', long: 1 },
  { skin: '#c98d5f', hair: '#1c1418', shirt: '#8f6fc0', bun: 1 }, { skin: '#f3d3b5', hair: '#8a3b1e', shirt: '#3f7f6d' },
];
// Where desks stand, by how many there are. The boss stands top left.
const DESKS = [[], [[56, 54]], [[34, 66], [82, 50]], [[44, 36], [86, 36], [64, 70]], [[44, 36], [86, 36], [24, 70], [70, 70]], [[44, 36], [86, 36], [3, 70], [45, 70], [87, 70]]];

/** The same agent always gets the same face. */
function faceOf(name, taken) {
  let n = 7;
  for (const c of name) n = (n * 31 + c.codePointAt(0)) >>> 0;
  for (let i = 0; i < PEOPLE.length; i++) { const k = (n + i) % PEOPLE.length; if (!taken.has(k)) { taken.add(k); return PEOPLE[k]; } }
  return PEOPLE[n % PEOPLE.length];
}
const FONT = '"Pixelify Sans", monospace';
/** Breaks a text into lines of at most `width`. A word that is too long by itself goes on in the next line. */
function wrap(text, width, measure) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const last = lines.at(-1), longer = last ? `${last} ${word}` : word;
    if (measure(longer) <= width) { lines[lines.length - 1] = longer; continue; }
    if (last) lines.push('');
    for (const c of word) { if (lines.at(-1) && measure(lines.at(-1) + c) > width) lines.push(''); lines[lines.length - 1] += c; }
  }
  return lines;
}
/** The biggest size, and the lines, at which a whole text fits a space. Nothing is ever left out. `measure` gives a width at size 1. */
export function fit(text, { width, height, size, least = 3 }, measure) {
  for (let s = size; ; s = Math.max(least, s - .2)) {
    const lines = wrap(text, width / s, measure), whole = text.split(' ').every((w) => measure(w) <= width / s);
    if (lines.length * s <= height && (whole || s <= 3.6) || s === least) return { size: s, lines };
  }
}
/** "Office Manager" for "Dylan's Office Manager" in Dylan's wing, where the sign already says whose it is. */
export const inWing = (name, owner) => { const start = `${owner}'s `; return name.toLowerCase().startsWith(start.toLowerCase()) && name.length > start.length ? name.slice(start.length) : name; };

function pen(g, texts) {
  const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const shade = (alpha, x, y, w, h, c = '#000') => { g.globalAlpha = alpha; R(x, y, w, h, c); g.globalAlpha = 1; };
  const T = (text, x, y, size, c = CREAM) => texts.push({ text, x, y, size, c });
  g.font = `600 100px ${FONT}`;
  const measure = (text) => g.measureText(text).width / 100, fitted = (text, space) => fit(text, space, measure);
  /** Lines around the middle of a space (`y`), or standing on it when `up` is set. */
  const label = ({ lines, size }, x, y, c, up = false) => lines.forEach((text, i) => T(text, x, y + size * (up ? i + 1 - lines.length : i + .84 - lines.length / 2), size, c));
  const floor = (x, y, w, h, a, b) => { R(x, y, w, h, a); for (let j = 0; j < h; j += 12) for (let i = (j / 12 % 2) * 12; i < w; i += 24) R(x + i, y + j, Math.min(12, w - i), Math.min(12, h - j), b); };
  const plant = (x, y) => {
    R(x + 2, y + 9, 7, 6, INK); R(x + 3, y + 9, 5, 5, '#c96f3b'); R(x + 3, y + 9, 5, 1, '#e59a63');
    for (const [a, b, w, h] of [[4, 1, 3, 8], [1, 3, 3, 4], [7, 3, 3, 4], [2, 5, 7, 3]]) R(x + a, y + b, w, h, '#2f7a45');
    R(x + 5, y + 2, 1, 5, '#63b36c'); R(x + 2, y + 4, 1, 2, '#63b36c'); R(x + 8, y + 4, 1, 2, '#63b36c');
  };
  const glass = (x, y, night) => {
    R(x, y, 20, 12, INK); R(x + 1, y + 1, 18, 10, night ? '#26315c' : '#9ed3ea'); R(x + 10, y + 1, 1, 10, INK);
    if (night) { R(x + 4, y + 3, 3, 3, '#f6e9b8'); R(x + 14, y + 7, 1, 1, '#fff'); } else { R(x + 3, y + 3, 4, 1, '#fff'); R(x + 2, y + 5, 3, 1, '#fff'); R(x + 13, y + 6, 4, 1, '#fff'); }
  };
  const shelf = (x, y) => {
    R(x, y, 18, 16, INK); R(x + 1, y + 1, 16, 14, '#8a5a35');
    for (const r of [0, 1]) { R(x + 2, y + 2 + r * 7, 14, 5, '#4b2c1c'); ['#d9534f', '#f4d35e', '#4f9fc4', '#e8e0d0', '#6cab6a', '#d98cb0'].forEach((c, i) => R(x + 2 + i * 2 + (i > 3 ? 1 : 0), y + 3 + r * 7 - (i % 2 ? 0 : 1), 2, 4 + (i % 2 ? 0 : 1), c)); }
  };
  const person = (x, y, { skin, hair, shirt, long, bun, pants = '#2c3350' }) => {
    shade(.25, x, y + 21, 12, 2);
    R(x + 1, y, 10, 11, INK); R(x + 2, y + 1, 8, 9, skin); R(x + 2, y + 1, 8, 3, hair); R(x + 1, y + 1, 1, long ? 11 : 5, hair); R(x + 10, y + 1, 1, long ? 11 : 5, hair); if (bun) R(x + 4, y - 2, 4, 3, hair);
    R(x + 3, y + 5, 2, 2, '#fff'); R(x + 7, y + 5, 2, 2, '#fff'); R(x + 4, y + 5, 1, 2, INK); R(x + 7, y + 5, 1, 2, INK); R(x + 5, y + 8, 2, 1, '#a34a45');
    R(x, y + 10, 12, 8, INK); R(x + 1, y + 11, 10, 6, shirt); R(x + 1, y + 14, 1, 3, skin); R(x + 10, y + 14, 1, 3, skin); R(x + 5, y + 11, 2, 1, skin);
    R(x + 2, y + 17, 8, 5, INK); R(x + 3, y + 17, 3, 4, pants); R(x + 7, y + 17, 2, 4, pants);
  };
  const bubble = (x, y, mark, c) => { R(x + 1, y, 9, 11, INK); R(x, y + 1, 11, 9, INK); R(x + 1, y + 1, 9, 9, PAPER); R(x + 3, y + 10, 3, 3, INK); R(x + 4, y + 9, 1, 3, PAPER); T(mark, x + 5.5, y + 8.7, 9, c); };
  const SCREEN = { working: '#3f7be0', idle: '#33406b', unknown: '#33406b', stuck: '#b3263a' };
  const desk = (x, y, who, state, name, beat) => {
    let words = name ? fitted(name, { width: 33, height: 7, size: 5.8, least: 4.8 }) : null, more = 0;
    if (words && words.lines.length > 1) { more = 3; words = fitted(name, { width: 33, height: 10.4, size: 5.2 }); } // a longer name gets a taller desk
    shade(.22, x + 1, y + 31 + more, 38, 3);
    if (who && state !== 'asleep') person(x + 7, y + 1 + (state === 'working' ? beat % 2 : 0), who); else { R(x + 8, y + 7, 11, 11, INK); R(x + 9, y + 8, 9, 9, '#8d4a63'); }
    R(x, y + 16, 38, 16 + more, INK); R(x + 1, y + 17, 36, 6, '#d9a566'); R(x + 1, y + 17, 36, 1, '#f0c78d'); R(x + 1, y + 23, 36, 8 + more, '#a8713d'); R(x + 1, y + 23, 36, 1, '#7f5029');
    R(x + 22, y + 5, 14, 12, INK); R(x + 23, y + 6, 12, 8, SCREEN[state] ?? '#1d1630'); R(x + 27, y + 16, 4, 3, INK);
    if (state === 'working') [[6, 9, 4], [9, 4, 7], [4, 7, 9]][beat % 3].forEach((w, i) => R(x + 24, y + 8 + i * 2, w, 1, '#fff'));
    R(x + 3, y + 18, 6, 3, '#f7f1e3'); R(x + 4, y + 19, 4, 1, '#9a8f86'); R(x + 15, y + 18, 3, 3, '#fff'); R(x + 18, y + 19, 1, 1, '#fff');
    if (state === 'stuck') T('!', x + 29, y + 12.9, 8.4, '#fff'); // on its red screen, where it can't cover the name on the desk behind
    if (state === 'asleep') T('z z', x + 14, y + 4 - (beat % 2), 7, PAPER);
    if (words) label(words, x + 19, y + 27.6 + more / 2);
  };

  /** One wing, drawn from what the hub says about it. */
  const room = (x, y, look, wing, beat) => {
    const { w, h } = ROOM, dark = !wing.name || wing.computer !== 'online' || wing.app !== 'open';
    floor(x, y + 24, w, h - 24, look.a, look.b); R(x, y, w, 24, look.wall); R(x, y, w, 2, PAPER); R(x, y + 22, w, 2, INK); shade(.16, x, y + 24, w, 4);
    glass(x + (look.flip ? 2 : 106), y + 5, dark); shelf(x + (look.flip ? 106 : 4), y + 17);
    const boss = wing.agents?.find((a) => a.boss), rest = (wing.agents ?? []).filter((a) => a !== boss), shown = rest.slice(0, 5);
    if (shown.length < 5) plant(x + (look.flip ? 2 : 115), y + 88);
    if (dark) { desk(x + 24, y + 50, null, null, ''); desk(x + 70, y + 60, null, null, ''); } else {
      if (boss) { person(x + 12, y + 45, look.boss); label(fitted(inWing(boss.name, wing.name), { width: 29, height: 10.6, size: 5.8 }), x + 18, y + 42.6, INK, true); if (boss.state === 'stuck') bubble(x + 28, y + 45, '!', '#b3263a'); }
      const taken = new Set();
      shown.forEach((a, i) => { const [dx, dy] = DESKS[shown.length][i]; desk(x + dx, y + dy, faceOf(a.name, taken), a.state, inWing(a.name, wing.name), beat + i); });
      if (rest.length > 5) T(`+${rest.length - 5} more`, x + 84, y + 33.5, 6.4, INK);
    }
    if (dark) {
      shade(wing.name ? .55 : .42, x, y, w, h, '#120a2a');
      T(!wing.name ? 'Free wing' : wing.computer === 'none' ? 'No computer yet' : wing.computer === 'offline' ? 'Offline' : wing.app === 'closed' ? 'App closed' : 'Link needs an update', x + 64, y + 41, 9.6, '#efe9ff');
    } else if (!wing.agents.length) T('No agents shared', x + 64, y + 62, 9.6, INK);
    if (wing.name) { R(x + 25, y + 4, 78, 15, INK); R(x + 26, y + 5, 76, 13, look.sign); label(fitted(`${wing.name}'s wing`, { width: 72, height: 12, size: 9.2 }), x + 64, y + 11.2, CREAM); }
  };
  return { R, shade, T, floor, plant, room };
}

/** Draws small, then copies it up to the canvas's real size, then writes the words. */
function paint(canvas, size, draw) {
  const width = canvas.clientWidth;
  if (!width) return;
  const scale = Math.max(2, Math.min(8, Math.ceil(width * (window.devicePixelRatio || 1) / size.w)));
  const small = paint.small ??= document.createElement('canvas');
  small.width = size.w; small.height = size.h;
  const texts = [];
  draw(pen(small.getContext('2d'), texts));
  if (canvas.width !== size.w * scale) { canvas.width = size.w * scale; canvas.height = size.h * scale; }
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(small, 0, 0, canvas.width, canvas.height);
  g.textAlign = 'center';
  for (const t of texts) { g.font = `600 ${t.size * scale}px ${FONT}`; g.fillStyle = t.c; g.fillText(t.text.replace(/f(?=[fil])/g, 'f\u200c'), t.x * scale, t.y * scale); } // the font joins "ff" and "fi" into one shape that is hard to read
}

export function drawWing(canvas, wing, beat) { paint(canvas, ROOM, ({ room }) => room(0, 0, WINGS[wing.wing], wing, beat)); }

/** `board` is what this member may see: how many projects, and who has each open card (a wing number, or null). */
export function drawBuilding(canvas, wings, beat, board = null) {
  paint(canvas, BUILDING, ({ R, shade, T, floor, plant, room }) => {
    const WALL = '#1b0d12', TILE = ['#efe0c4', '#e8d7b8'], WOOD = '#d9a566';
    R(0, 0, BUILDING.w, BUILDING.h, WALL);
    for (const wing of wings) room(...WINGS[wing.wing].at, WINGS[wing.wing], wing, beat);
    // the corridor, the middle room and the doorways
    floor(6, 116, 396, 30, ...TILE); floor(138, 140, 132, 116, ...TILE); shade(.14, 6, 116, 396, 4);
    for (const x of [56, 146, 324]) { R(x, 112, 28, 5, TILE[0]); R(x - 2, 112, 2, 4, WOOD); R(x + 28, 112, 2, 4, WOOD); }
    for (const x of [134, 270]) { R(x, 150, 4, 106, WALL); R(x, 206, 4, 28, TILE[0]); R(x, 204, 4, 2, WOOD); R(x, 234, 4, 2, WOOD); }
    // the shared board
    shade(.2, 166, 160, 80, 3); R(172, 150, 4, 12, INK); R(232, 150, 4, 12, INK);
    R(161, 117, 86, 36, INK); R(162, 118, 84, 34, '#c89458'); R(162, 118, 84, 11, '#6e1423'); T('Shared board', 204, 126.8, 9); 
    if (!board?.projects) T(board ? 'No projects yet' : '', 204, 143.6, 7.6, INK);
    else if (!board.open.length) T('All done', 204, 143.6, 7.6, INK);
    else board.open.slice(0, board.open.length > 6 ? 5 : 6).forEach((wing, i) => { const x = 165 + (i % 3) * 27, y = 131 + Math.floor(i / 3) * 10; R(x, y, 24, 9, INK); R(x + 1, y + 1, 22, 7, PAPER); R(x + 1, y + 1, 5, 7, wing === null ? '#cfc4b8' : WINGS[wing].a); R(x + 8, y + 3, 12, 1, '#8b7d77'); R(x + 8, y + 5, 8, 1, '#8b7d77'); });
    if (board?.open.length > 6) T(`+${board.open.length - 5}`, 231, 148.4, 7.6, INK);
    // the hub: a pigeonhole for each wing, a clerk and a counter
    R(161, 168, 86, 26, INK); R(162, 169, 84, 24, '#8a5a35');
    wings.forEach((wing, i) => { const x = Math.floor(164 + i * 16.4); R(x, 171, 15, 20, '#3c2015'); R(x, 171, 15, 4, WINGS[i].a); if (wing.computer === 'online') { R(x + 6, 181, 3, 3, INK); R(x + 6, 181, 2, 2, '#8fe388'); } });
    R(197, 190, 14, 12, INK); R(198, 191, 12, 10, '#cfd6dc'); if (beat % 9) { R(200, 194, 3, 3, '#1d6fb8'); R(205, 194, 3, 3, '#1d6fb8'); } else { R(200, 195, 3, 1, INK); R(205, 195, 3, 1, INK); }
    R(202, 198, 4, 1, INK); R(203, 186, 2, 4, INK); R(202, 184, 4, 3, '#e8483f'); R(194, 201, 20, 14, INK); R(195, 202, 18, 12, '#9fb0bc');
    shade(.2, 163, 228, 86, 4); R(161, 210, 86, 20, INK); R(162, 211, 84, 5, WOOD); R(162, 211, 84, 1, '#f0c78d'); R(162, 216, 84, 13, '#6e1423'); T('The hub', 204, 226.4, 11);
    plant(140, 240); plant(257, 240);
  });
}
