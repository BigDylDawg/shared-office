// The drawing tools. Every place, prop and person is drawn with these, so they all sit in the same light and lean the same way.
//
// Positions are in the scene's own units (about one pixel on a normal computer screen).
//   x goes right and y goes down the floor, towards you. z is height above the floor.
// You look into the room from above, so tall things lean away from the middle a little and show one of their sides.

export const INK = '#33202b', PAPER = '#fffdf6', CREAM = '#fff6e4';
export const FONT = '"Atkinson Hyperlegible", Verdana, sans-serif';

const parts = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mixed = new Map();
/** A colour between two others. `t` is how much of the second one. */
export function mix(a, b, t) {
  const key = `${a}${b}${t}`;
  if (!mixed.has(key)) { const x = parts(a), y = parts(b); mixed.set(key, `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`); }
  return mixed.get(key);
}
export const lighter = (c, t = 0.2) => mix(c, '#fff8ea', t);
export const darker = (c, t = 0.2) => mix(c, '#2a1430', t); // shadows go to plum, never to grey

/** A number from 0 to 1 that is always the same for the same words or numbers. */
export function chance(...seed) {
  let n = 2166136261;
  for (const c of seed.join('/')) n = Math.imul(n ^ c.codePointAt(0), 16777619);
  n ^= n >>> 15; n = Math.imul(n, 2246822507); n ^= n >>> 13;
  return (n >>> 0) / 4294967296;
}

const told = new Set(), depths = new WeakMap();
/** Counts save() and restore() on a canvas, so that whatever a broken drawing left open can be closed again. */
function counted(g) {
  if (depths.has(g)) return depths.get(g);
  const now = { depth: 0 }, save = g.save.bind(g), restore = g.restore.bind(g);
  g.save = () => { now.depth++; save(); };
  g.restore = () => { if (now.depth) now.depth--; restore(); };
  depths.set(g, now);
  return now;
}

/** The tools for one canvas. `view` says where the middle of the room is and how much things lean. */
export function pen(g, view) {
  const lean = (x, z) => x + (x - view.middle) * z * view.lean;
  /** Where a point in the room ends up in the picture. */
  const at = (x, y, z = 0) => [lean(x, z), y - z];

  const rect = (x, y, w, h, c, r = 0) => { g.fillStyle = c; if (r) { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); } else g.fillRect(x, y, w, h); };
  const oval = (x, y, rx, ry, c, turn = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2); g.fill(); };
  const trace = (points, closed = true) => { g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (closed) g.closePath(); };
  /** A flat shape. `soft` rounds its corners a little. */
  const shape = (points, c, soft = 0) => {
    trace(points);
    g.fillStyle = c;
    g.fill();
    if (soft) { g.lineJoin = 'round'; g.lineWidth = soft; g.strokeStyle = c; g.stroke(); }
  };
  const line = (points, c, width = 1) => { trace(points, false); g.lineCap = g.lineJoin = 'round'; g.lineWidth = width; g.strokeStyle = c; g.stroke(); };
  const faded = (alpha, work) => { const before = g.globalAlpha; g.globalAlpha = before * alpha; work(); g.globalAlpha = before; };

  /**
   * A block standing on the floor: `x` is its left side, `y` the line where its front touches the floor, `d` how deep it goes back.
   * Give one colour and the top, front and side are shaded from it, or set them yourself.
   */
  const box = (x, y, w, d, h, c, { z = 0, top = lighter(c, 0.22), front = c, side = darker(c, 0.22), soft = 1.2, edge = true } = {}) => {
    const right = x + w, inner = x + w / 2 > view.middle ? x : right; // the side that faces the middle of the room
    shape([at(inner, y, z), at(inner, y - d, z), at(inner, y - d, z + h), at(inner, y, z + h)], side, soft);
    shape([at(x, y, z), at(right, y, z), at(right, y, z + h), at(x, y, z + h)], front, soft);
    shape([at(x, y, z + h), at(right, y, z + h), at(right, y - d, z + h), at(x, y - d, z + h)], top, soft);
    if (edge) line([at(x, y, z + h), at(right, y, z + h)], lighter(top, 0.5), 1);
  };
  /** Something round standing on the floor: a mug, a pot, a bin. `y` is the middle of its foot. */
  const drum = (x, y, r, h, c, { z = 0, top = lighter(c, 0.2), wide = r, dark = darker(c, 0.25) } = {}) => {
    const [bx, by] = at(x, y, z), [tx, ty] = at(x, y, z + h), flat = 0.45, body = g.createLinearGradient(bx - r, 0, bx + r, 0);
    body.addColorStop(0, lighter(c, 0.12)); body.addColorStop(0.45, c); body.addColorStop(1, dark);
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(tx - wide, ty);
    g.lineTo(bx - r, by);
    g.ellipse(bx, by, r, r * flat, 0, Math.PI, 0, true);
    g.lineTo(tx + wide, ty);
    g.closePath();
    g.fill();
    oval(tx, ty, wide, wide * flat, top);
  };
  /** The soft shadow under something. */
  const shadow = (x, y, rx, ry = rx * 0.4, alpha = 0.22) => {
    g.save(); g.translate(x, y); g.scale(rx, ry);
    const s = g.createRadialGradient(0, 0, 0.35, 0, 0, 1); s.addColorStop(0, `rgba(48,22,44,${alpha})`); s.addColorStop(1, 'rgba(48,22,44,0)');
    g.fillStyle = s; g.fillRect(-1, -1, 2, 2); g.restore();
  };
  /** The shadow a block throws on the floor, away from the windows. Only for things that never move, because it's slower. */
  const cast = (x, y, w, d, h, alpha = 0.3) => {
    const far = 4000, reach = Math.min(26, h * 0.42);
    g.save(); g.shadowColor = `rgba(58,26,48,${alpha})`; g.shadowBlur = view.sharp * 9; g.shadowOffsetX = view.sharp * far; g.fillStyle = '#000';
    trace([[x - 2 - far, y - d], [x + w - far, y - d], [x + w + reach - far, y - d + reach * 0.6], [x + w + reach - far, y + reach * 0.5], [x + reach * 0.4 - far, y + reach * 0.5], [x - 2 - far, y]]);
    g.fill();
    g.restore();
  };

  /** Draws something so that a mistake in it stays there. The rest of the office goes on, and the mistake is said once in the browser's console. */
  const safely = (what, work) => {
    const now = counted(g), before = now.depth;
    g.save();
    try { work(); } catch (e) {
      if (!told.has(what)) { told.add(what); console.error(`${what} can't be drawn: ${e.stack ?? e}`); }
    } finally { while (now.depth > before) g.restore(); }
  };

  const letters = (size) => `700 ${size}px ${FONT}`;
  const text = (words, x, y, size, c = INK, { align = 'center' } = {}) => {
    g.font = letters(size);
    g.textAlign = align;
    g.textBaseline = 'alphabetic';
    g.fillStyle = c;
    g.fillText(words, x, y);
  };
  const measure = (words) => { g.font = letters(100); return g.measureText(words).width / 100; };
  /** Lines of text around the middle of a space. */
  const lines = ({ lines: all, size }, x, y, c) => all.forEach((words, i) => text(words, x, y + size * (i + 0.86 - all.length / 2), size, c));

  return { g, view, at, lean, rect, oval, shape, line, box, drum, shadow, cast, faded, text, measure, lines, trace, safely };
}
