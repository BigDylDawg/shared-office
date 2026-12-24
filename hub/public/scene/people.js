// The agents. Each one gets a look from its name, so the same agent looks the same every day on every screen.
// Their clothes are always in the colour of the wing they belong to, so you can tell whose they are anywhere in the room.
// To add a hair style or something to wear, add it to the lists here.
import { INK, PAPER, chance, darker, lighter, mix } from './draw.js';

const SKIN = ['#f6d2b4', '#eebd94', '#d99c6c', '#b97a4e', '#8d5636', '#6b3f2a'];
const HAIR = ['#2b1c22', '#4a2d20', '#7a4526', '#b5642c', '#d9a24a', '#8f8a94', '#5b2f3f'];
const PANTS = ['#3b3a5a', '#54483f', '#2f4a52', '#5c4256', '#6a5d4a'];
const STYLES = ['short', 'bob', 'bun', 'curls', 'balding', 'tail', 'buzz', 'fringe', 'waves'];
const WEARS = ['plain', 'shirt', 'vest', 'stripes', 'cardigan', 'hoodie', 'dungarees'];
const EXTRAS = [null, 'glasses', null, 'beard', 'headset', null, 'moustache', 'glasses', 'pencil', 'cap', 'beanie'];

const pick = (list, ...seed) => list[Math.floor(chance(...seed) * list.length)];
/** Always the same look for the same name. `colour` is the wing's own. Whoever runs an office wears a suit, and a temp wears a badge. */
export function lookOf(name, colour, { boss = false, temp = false } = {}) {
  const style = pick(STYLES, name, 'style'), long = ['bob', 'bun', 'tail', 'waves'].includes(style);
  let extra = pick(EXTRAS, name, 'extra'); if (long && (extra === 'beard' || extra === 'moustache')) extra = 'glasses';
  return { skin: pick(SKIN, name, 'skin'), hair: pick(HAIR, name, 'hair'), pants: pick(PANTS, name, 'pants'), style, wears: boss ? 'suit' : pick(WEARS, name, 'wears'), badge: temp, extra, top: colour, seed: chance(name, 'seed'),
    tall: 0.93 + chance(name, 'tall') * 0.16, wide: 0.93 + chance(name, 'wide') * 0.2 };
}

const OUTLINE = 2.2, HEAD = 1.1;
/** Everybody has their own build. The feet stay where they are. */
const build = (g, look) => g.scale(look.wide, look.tall);
/** An arm or a leg: a thick line with a dark edge. */
const limb = (d, points, c, width) => { d.line(points, INK, width + OUTLINE); d.line(points, c, width); };
function blob(d, path, c) { const { g } = d; path(g); g.lineJoin = 'round'; g.lineWidth = OUTLINE; g.strokeStyle = INK; g.stroke(); g.fillStyle = c; g.fill(); }

const jacket = (c) => mix(c, INK, 0.66);
function torso(d, look, back) {
  const { g } = d, c = look.top, w = look.wears;
  const body = (p) => {
    p.beginPath();
    p.moveTo(-6, -34);
    p.quadraticCurveTo(-11, -33.5, -11, -27);
    p.lineTo(-9.6, -14);
    p.quadraticCurveTo(0, -11.6, 9.6, -14);
    p.lineTo(11, -27);
    p.quadraticCurveTo(11, -33.5, 6, -34);
    p.closePath();
  };
  blob(d, body, w === 'shirt' ? mix(c, PAPER, 0.62) : w === 'suit' ? jacket(c) : w === 'dungarees' ? mix(c, PAPER, 0.78) : c);
  g.save(); body(g); g.clip();
  if (w === 'suit' && !back) {
    d.shape([[-5.4, -35], [5.4, -35], [0, -19]], PAPER);
    d.shape([[-1.7, -34], [1.7, -34], [2.4, -23], [0, -20], [-2.4, -23]], c);
    for (const s of [-1, 1]) d.line([[s * 5.6, -35], [0, -19]], lighter(jacket(c), 0.22), 1.6);
    d.oval(0, -15.4, 0.9, 0.9, lighter(jacket(c), 0.5));
  }
  if (w === 'dungarees') {
    d.rect(-13, -21, 26, 14, c);
    if (!back) d.rect(-5.6, -27, 11.2, 8, c, 1);
    for (const s of [-1, 1]) d.line([[s * 6.4, -35], [s * 4.8, -24]], c, 2.6);
  }
  if (w === 'stripes') for (const y of [-30, -24.6, -19.2]) d.rect(-12, y, 24, 2.5, lighter(c, 0.6));
  if (w === 'vest' && !back) { d.shape([[-5, -35], [5, -35], [0, -24]], PAPER); d.shape([[-1.3, -33], [1.3, -33], [1.7, -26], [0, -24], [-1.7, -26]], darker(c, 0.5)); }
  if (w === 'cardigan' && !back) {
    d.shape([[-3.4, -35], [3.4, -35], [2.4, -10], [-2.4, -10]], PAPER);
    d.line([[3.4, -34], [2.6, -12]], darker(c, 0.3), 1);
    d.line([[-3.4, -34], [-2.6, -12]], darker(c, 0.3), 1);
  }
  if (w === 'shirt' && !back) {
    d.shape([[-1.5, -33], [1.5, -33], [2.2, -19], [0, -16], [-2.2, -19]], c);
    d.line([[-5, -34], [-1, -30]], PAPER, 1.8);
    d.line([[5, -34], [1, -30]], PAPER, 1.8);
  }
  if (w === 'hoodie') {
    if (back) d.oval(0, -31, 7, 5, darker(c, 0.18)); else {
      d.line([[-2.4, -32], [-2.8, -26]], PAPER, 1);
      d.line([[2.4, -32], [2.8, -25]], PAPER, 1);
      d.line([[-6, -18], [6, -18]], darker(c, 0.25), 1.2);
    }
  }
  if (w === 'plain' && !back) d.line([[-3.6, -34], [0, -31.5], [3.6, -34]], darker(c, 0.3), 1.4);
  if (look.badge && !back) {
    d.line([[-5, -35], [0, -24], [5, -35]], '#f4d35e', 1.5);
    d.rect(-4.2, -25, 8.4, 7.4, INK, 1);
    d.rect(-3.4, -24.2, 6.8, 5.8, PAPER, 0.6);
    d.rect(-3.4, -24.2, 6.8, 2, '#f4d35e');
  }
  d.faded(0.16, () => d.shape([[4.5, -36], [13, -36], [13, -10], [7, -10]], INK)); // the side away from the windows
  g.restore();
}

/** Hair that hangs behind the head, painted before it. */
function hairBehind(d, look, f) {
  const c = look.hair;
  if (look.style === 'bob') blob(d, (p) => { p.beginPath(); p.roundRect(-13, -53, 26, 23, [12, 12, 7, 7]); }, darker(c, 0.15));
  if (look.style === 'waves') blob(d, (p) => {
    p.beginPath();
    p.moveTo(-11, -50);
    p.quadraticCurveTo(-16, -38, -12.5, -27);
    p.quadraticCurveTo(-6, -24, 0, -28);
    p.quadraticCurveTo(6, -24, 12.5, -27);
    p.quadraticCurveTo(16, -38, 11, -50);
    p.closePath();
  }, darker(c, 0.15));
  if (look.style === 'tail') blob(d, (p) => {
    const s = f > 0 ? -1 : 1;
    p.beginPath();
    p.moveTo(s * 8, -49);
    p.quadraticCurveTo(s * 20, -47, s * 16, -33);
    p.quadraticCurveTo(s * 13, -36, s * 9, -40);
    p.closePath();
  }, c);
  if (look.style === 'bun') blob(d, (p) => { p.beginPath(); p.arc(-f * 2, -56, 5.2, 0, 7); }, c);
}
function hairInFront(d, look, f) {
  const c = look.hair, x = f * 2, cap = (low, dips) => blob(d, (p) => {
    p.beginPath();
    p.moveTo(-11.8, low);
    p.bezierCurveTo(-13.5, -57.5, 13.5, -57.5, 11.8, low);
    dips(p);
    p.closePath();
  }, c);
  switch (look.style) {
    case 'short': cap(-42, (p) => {
      p.quadraticCurveTo(10, -46.5, 7 + x, -48);
      p.quadraticCurveTo(-1 + x, -45, -7 + x, -48.6);
      p.quadraticCurveTo(-10, -46, -11.8, -42);
    }); break;
    case 'buzz': cap(-45, (p) => { p.quadraticCurveTo(9, -48.5, x, -48.8); p.quadraticCurveTo(-9, -48.5, -11.8, -45); }); break;
    case 'fringe': cap(-40, (p) => { p.lineTo(9.6, -44.5); p.quadraticCurveTo(x, -42.5, -9.6, -45); }); break;
    case 'bob': case 'waves': cap(-38, (p) => { p.quadraticCurveTo(10.5, -46, 4 + x, -49.4); p.quadraticCurveTo(-3 + x, -45, -10, -43.5); p.lineTo(-11.8, -38); }); break;
    case 'bun': case 'tail': cap(-43, (p) => { p.quadraticCurveTo(8, -48, x, -49.4); p.quadraticCurveTo(-8, -48, -11.8, -43); }); break;
    case 'curls': blob(d, (p) => {
      p.beginPath();
      for (const [a, b, r] of [[-10, -44, 4.4], [-9.5, -50, 4.8], [-4, -54.4, 5], [3.4, -54.6, 5], [9, -50.4, 4.8], [10, -44, 4.4]]) {
        p.moveTo(a + r, b);
        p.arc(a, b, r, 0, 7);
      }
      p.moveTo(9, -48);
      p.ellipse(0, -50, 9.5, 4.4, 0, 0, 7);
    }, c);
      for (const [a, b, r] of [[-10, -44, 4.3], [-9.5, -50, 4.7], [-4, -54.4, 4.9], [3.4, -54.6, 4.9], [9, -50.4, 4.7], [10, -44, 4.3], [0, -50, 5]]) d.oval(a, b, r, r, c); break;
    case 'balding': for (const s of [-1, 1]) blob(d, (p) => {
      p.beginPath();
      p.ellipse(s * 10.8, -42.5, 2.6, 4.6, 0, 0, 7);
    }, c); d.line([[-4 + x, -53], [0 + x, -54.4], [5 + x, -52.6]], c, 1.3); break;
  }
  if (!['balding', 'curls'].includes(look.style)) d.faded(0.35, () => d.line([[-6.5, -51.4], [-2, -53.2], [3, -53]], lighter(c, 0.6), 1.7));
}

/** `mood`: 'fine', 'cross' (stuck) or 'asleep'. `f` is which way the face points, from -1 (left) to 1 (right). */
function face(d, look, f, mood, blink) {
  const x = f * 4.2, soft = darker(look.skin, 0.45);
  d.faded(0.3, () => { d.oval(x - 7, -38.6, 2.2, 1.5, '#e0605a'); d.oval(x + 7, -38.6, 2.2, 1.5, '#e0605a'); });
  if (look.extra === 'beard') {
    const { g } = d;
    g.fillStyle = look.hair;
    g.beginPath();
    g.moveTo(-11.2, -42);
    g.bezierCurveTo(-11, -28.6, 11, -28.6, 11.2, -42);
    g.bezierCurveTo(8.6 + x * .4, -37.4, 5 + x, -39.4, x, -39);
    g.bezierCurveTo(-5 + x, -39.4, -8.6 + x * .4, -37.4, -11.2, -42);
    g.fill();
  }
  if (mood === 'asleep' || blink) for (const s of [-4.2, 4.2]) d.line([[x + s - 1.9, -42], [x + s, -41], [x + s + 1.9, -42]], INK, 1.4);
  else for (const s of [-4.2, 4.2]) { d.oval(x + s, -42.4, 1.55, 2.1, INK); d.oval(x + s + 0.5, -43.2, 0.55, 0.7, '#ffffff'); }
  if (mood === 'cross') {
    d.line([[x - 6.6, -47], [x - 2.4, -45.4]], INK, 1.5);
    d.line([[x + 6.6, -47], [x + 2.4, -45.4]], INK, 1.5);
    d.line([[x - 2.4, -35.4], [x, -36.8], [x + 2.4, -35.4]], INK, 1.4);
  }
  else if (mood === 'asleep') d.oval(x + 0.5, -36.4, 1.3, 1.5, soft);
  else d.line([[x - 2.2, -37], [x, -36], [x + 2.2, -37]], look.extra === 'beard' ? lighter(look.skin, 0.2) : soft, 1.4);
  if (look.extra === 'moustache') d.line([[x - 4, -37.4], [x - 1.6, -39], [x, -38.3], [x + 1.6, -39], [x + 4, -37.4]], look.hair, 2.4);
  else d.line([[x + f * 1.2 - 0.6, -40], [x + f * 1.2 + 0.7, -39.7]], soft, 1.3);
  if (look.extra === 'glasses') {
    const { g } = d;
    g.lineWidth = 1.2;
    g.strokeStyle = '#4b2f3f';
    for (const s of [-4.4, 4.4]) { d.faded(0.3, () => d.oval(x + s, -42.2, 3.4, 3.3, '#ffffff')); g.beginPath(); g.ellipse(x + s, -42.2, 3.5, 3.4, 0, 0, 7); g.stroke(); }
    d.line([[x - 1, -42.6], [x + 1, -42.6]], '#4b2f3f', 1.2);
  }
}

/** The head on its own, for people lying down or behind something. Its chin is at y = -32, its middle at x = 0. */
export function head(d, look, { f = 0, mood = 'fine', blink = false, back = false } = {}) {
  const { g } = d;
  g.save();
  g.translate(0, -32);
  g.scale(HEAD, HEAD);
  g.translate(0, 32);
  hairBehind(d, look, f);
  if (!back) for (const s of [-1, 1]) blob(d, (p) => { p.beginPath(); p.ellipse(s * 11 - f * 1.5, -41, 2.4, 3, 0, 0, 7); }, look.skin);
  blob(d, (p) => { p.beginPath(); p.roundRect(-11.2, -53.6, 22.4, 22, [11, 11, 9.4, 9.4]); }, back ? look.hair : look.skin);
  if (back) {
    if (look.style === 'balding') d.oval(0, -48, 9.4, 5.6, look.skin);
    if (look.style === 'curls') hairInFront(d, look, 0);
    d.rect(-4.5, -32.6, 9, 1.6, look.skin);
  }
  else { face(d, look, f, mood, blink); hairInFront(d, look, f); }
  if (look.extra === 'headset') {
    g.beginPath();
    g.arc(0, -43, 12.6, Math.PI * 1.02, -0.06);
    g.lineWidth = 2.4;
    g.strokeStyle = '#4b3a4a';
    g.stroke();
    d.oval(-12.4, -41.6, 2.6, 3.8, '#4b3a4a');
    d.oval(12.4, -41.6, 2.6, 3.8, '#4b3a4a');
  }
  if (look.extra === 'pencil' && !back) { d.line([[9, -49.6], [15, -46]], INK, 3); d.line([[9, -49.6], [14.6, -46.2]], '#f0b43c', 1.7); }
  if (look.extra === 'cap' || look.extra === 'beanie') {
    const c = look.extra === 'cap' ? lighter(look.top, 0.25) : darker(look.top, 0.28);
    blob(d, (p) => {
      p.beginPath();
      p.moveTo(-12.2, -46.6);
      p.bezierCurveTo(-13, -60.5, 13, -60.5, 12.2, -46.6);
      p.closePath();
    }, c);
    if (look.extra === 'beanie') blob(d, (p) => { p.beginPath(); p.roundRect(-13, -49.4, 26, 5, 2.4); }, lighter(c, 0.24));
    else if (!back) blob(d, (p) => { p.beginPath(); p.roundRect(f * 5 - 10, -48.6, 20, 3.6, 1.8); }, darker(c, 0.2));
  }
  g.restore();
}

const hand = (d, look, x, y, r = 2.9) => blob(d, (p) => { p.beginPath(); p.arc(x, y, r, 0, 7); }, look.skin);
const sleeve = (look) => (look.wears === 'suit' ? jacket(look.top) : look.wears === 'dungarees' ? mix(look.top, PAPER, 0.78) : look.wears === 'shirt' || look.wears === 'vest' ? mix(look.top, PAPER, look.wears === 'vest' ? 0.86 : 0.62) : darker(look.top, 0.12));
function arm(d, look, side, elbow, to) { limb(d, [[side * 9.4, -30], elbow, to], sleeve(look), 5); hand(d, look, ...to); }
export function mug(d, x, y, c = '#fffaf0') {
  d.line([[x + 3, y - 3.6], [x + 5.4, y - 2.4], [x + 3, y - 1]], INK, 2.6);
  d.rect(x - 4.2, y - 6.8, 8.4, 8.2, INK, 2);
  d.line([[x + 3, y - 3.6], [x + 5, y - 2.4], [x + 3, y - 1]], c, 1.2);
  d.rect(x - 3.2, y - 5.8, 6.4, 6.2, c, 1.4);
  d.oval(x, y - 5.4, 2.7, 1, '#7a4a30');
}

const legs = (d, look, a, b) => {
  for (const [side, foot, lift] of [[-1, ...a], [1, ...b]]) {
    limb(d, [[side * 4.4, -15], [side * 4.6 + foot * 0.4, -8 - lift * 0.6], [side * 4.8 + foot, -3 - lift]], look.pants, 6.4);
    blob(d, (p) => { p.beginPath(); p.roundRect(side * 4.8 + foot - 4.2, -4.2 - lift, 8.6, 4.8, 2.4); }, '#4a3038');
  }
};

/**
 * Somebody on their feet, standing with their feet at (x, y).
 * pose: 'walk', 'mug' (having a coffee), 'wait' (in the line, not happy), 'look' (seen from behind) or 'stand'.
 */
export function person(d, x, y, look, { pose = 'stand', t = 0, f = 0, away = false } = {}) {
  const { g } = d, own = t + look.seed * 60, blink = own % 4.3 < 0.17, back = pose === 'look' || (pose === 'walk' && away);
  d.shadow(x + 2, y, 15, 5.4, 0.34);
  g.save(); g.translate(x, y); build(g, look);
  if (pose === 'walk') {
    const s = Math.sin(own * 9.5), bob = Math.abs(Math.cos(own * 9.5)) * 1.6;
    legs(d, look, [s * (3 + 3 * Math.abs(f)), Math.max(0, s) * 3.4], [-s * (3 + 3 * Math.abs(f)), Math.max(0, -s) * 3.4]);
    g.translate(0, -bob); g.rotate(f * 0.05);
    if (back) { arm(d, look, -1, [-12.6, -24], [-12 - s, -17 + s * 2.4]); arm(d, look, 1, [12.6, -24], [12 + s, -17 - s * 2.4]); torso(d, look, true); }
    else {
      torso(d, look, false);
      arm(d, look, -1, [-12, -24], [-11 - s * 4 * (0.4 + Math.abs(f)), -17]);
      arm(d, look, 1, [12, -24], [11 - s * 4 * (0.4 + Math.abs(f)), -17]);
    }
    head(d, look, { f, blink, back });
  } else if (pose === 'look') {
    legs(d, look, [0, 0], [0, 0]);
    arm(d, look, -1, [-13, -25], [-8, -18]);
    arm(d, look, 1, [13, -25], [8, -18]);
    torso(d, look, true);
    g.rotate(Math.floor(own / 5) % 2 ? 0.03 : -0.03);
    head(d, look, { back: true });
  } else if (pose === 'mug') {
    const beat = own % 9, sip = beat > 7.4, turn = Math.floor(own / 3.7) % 3 - 1;
    legs(d, look, [-0.6, 0], [1.2, 0]); torso(d, look, false); arm(d, look, -1, [-13.4, -24], [-8.6, -17.6]);
    if (sip) {
      g.save();
      g.translate(0, 0.4);
      head(d, look, { f: 0, blink: true });
      g.restore();
      limb(d, [[9.4, -30], [13.6, -26], [5.4, -33.4]], sleeve(look), 5);
      mug(d, 1.4, -33.6);
      hand(d, look, 6, -33.6);
    }
    else { head(d, look, { f: turn * 0.8, blink }); arm(d, look, 1, [13, -24.5], [6.4, -23.6]); mug(d, 2.4, -22.4); hand(d, look, 6.6, -22.6, 2.6); }
  } else if (pose === 'wait') {
    const tap = Math.floor(own * 3) % 6 === 0 ? 1.8 : 0, turn = Math.floor(own / 2.9) % 3 - 1;
    legs(d, look, [0, 0], [1.6, tap]); torso(d, look, false); head(d, look, { f: turn * 0.7, mood: 'cross', blink });
    arm(d, look, -1, [-14.6, -25], [-8.6, -18.4]);
    limb(d, [[9.4, -30], [14, -25.4], [10.4, -20]], sleeve(look), 5);
    d.rect(6.6, -28.4, 9.8, 7.8, INK, 1.4);
    d.rect(7.6, -27.4, 7.8, 5.8, '#ffd9d2', 0.6);
    d.line([[9.2, -24.5], [13.6, -24.5]], '#b3263a', 1.4);
    hand(d, look, 11, -20);
  } else {
    legs(d, look, [0, 0], [0, 0]);
    torso(d, look, false);
    arm(d, look, -1, [-12.4, -24], [-11.6, -17]);
    arm(d, look, 1, [12.4, -24], [11.6, -17]);
    head(d, look, { f, blink });
  }
  g.restore();
}

/** The upper half of somebody on a chair. (x, y) is where their feet would be, so a desk painted later hides the rest. */
export function sitting(d, x, y, look, { f = 0, mood = 'fine', blink = false, down = 0 } = {}) {
  const { g } = d; g.save(); g.translate(x, y + down * 0.4); build(g, look); torso(d, look, false); g.translate(0, down * 0.6); head(d, look, { f, mood, blink }); g.restore();
}
/** Both forearms and hands, painted after the desk they rest on. The points are where the hands are. */
export function forearms(d, x, y, look, left, right) {
  const { g } = d; g.save(); g.translate(x, y); build(g, look);
  limb(d, [[-10, -27.5], [-11.4, -22.6], left], sleeve(look), 5);
  limb(d, [[10, -27.5], [11.4, -22.6], right], sleeve(look), 5);
  hand(d, look, ...left);
  hand(d, look, ...right);
  g.restore();
}

/** Somebody lying down for a nap under a sheet of paper, head to the left. (x, y) is the middle of what they lie on. */
export function sleeper(d, x, y, look, t, { cover = PAPER } = {}) {
  const { g } = d, breath = Math.round(Math.sin(t * 1.7 + look.seed * 9) * 2) / 2 * 0.9;
  g.save(); g.translate(x, y);
  for (const s of [0, 1]) blob(d, (p) => { p.beginPath(); p.ellipse(27 + s * 3.4, -5 - s * 4, 3.6, 5, 0.3, 0, 7); }, s ? '#5b3c46' : '#4a3038');
  blob(d, (p) => {
    p.beginPath();
    p.moveTo(-12, 0);
    p.quadraticCurveTo(-13, -14 - breath, 0, -15 - breath);
    p.quadraticCurveTo(16, -14 - breath * 0.6, 26, -10);
    p.quadraticCurveTo(29, -4, 25, 1.4);
    p.quadraticCurveTo(6, 4, -12, 0);
    p.closePath();
  }, cover);
  for (const [a, b, c, e] of [[-4, -9.6, 14, -9], [-3, -6, 17, -5.4], [-3, -2.4, 9, -2]]) d.line([[a, b - breath * 0.6], [c, e - breath * 0.5]], '#b9aeb2', 1.2);
  d.line([[21, -11.4], [25, -4], [23.6, 1]], '#d9cfc6', 1.2);
  g.save(); g.translate(-20, -9); g.rotate(-0.32); g.translate(0, 43); head(d, look, { mood: 'asleep' }); g.restore();
  g.restore();
}
/** The z's that float up from somebody asleep. */
export function snores(d, x, y, t, high = 24) {
  for (let i = 0; i < 3; i++) {
    const p = (t * 0.28 + i / 3) % 1, size = 8 + p * high * 0.22;
    d.faded(Math.min(1, p * 5, (1 - p) * 2.4), () => {
      const a = x + Math.sin(p * 5 + i) * 3 + p * 9, b = y - p * high;
      d.g.lineWidth = 3;
      d.g.strokeStyle = PAPER;
      d.g.lineJoin = 'round';
      d.g.font = `700 ${size}px "Atkinson Hyperlegible", Verdana, sans-serif`;
      d.g.textAlign = 'center';
      d.g.strokeText('z', a, b);
      d.text('z', a, b, size, '#5a4a86');
    });
  }
}
/** The red mark over somebody who is stuck. Its tip is at (x, y). */
export function alarm(d, x, y, t) {
  const up = Math.floor(t * 2.4) % 2, c = '#c7263c';
  d.g.save();
  d.g.translate(x, y - up * 1.6);
  d.shape([[-3.6, -5], [3.6, -5], [0, 0]], PAPER, 3.4);
  d.oval(0, -12, 9.6, 9.6, PAPER);
  d.shape([[-3, -5], [3, -5], [0, -0.6]], c);
  d.oval(0, -12, 8, 8, c);
  d.rect(-1.5, -17.2, 3, 6.6, PAPER, 1.4);
  d.oval(0, -7.9, 1.75, 1.75, PAPER);
  d.g.restore();
}
