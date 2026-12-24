// The light over everything: sun through the windows by day, and lamps in the evening when the page is dark.
// It goes on top of the people too, so that everybody is in the same room.
import { look } from './layout.js';
import { outline } from './places/room.js';

/** Paints the two layers of light. `dim` darkens what is under it, and `glow` brightens it. */
export function paintLight(dim, glow, room, wings, { evening, hour }) {
  for (const d of [dim, glow]) { d.g.save(); d.trace(outline(d, room)); d.g.clip(); }
  const { floor } = room, a = dim.g, b = glow.g, isle = (i) => room.islands.find((x) => x.wing === i);
  const pool = (g, x, y, rx, ry, color, strong) => {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const s = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    s.addColorStop(0, `rgba(${color},${strong})`);
    s.addColorStop(0.55, `rgba(${color},${strong * 0.62})`);
    s.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = s;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };

  a.fillStyle = evening ? '#5f5a96' : '#ffffff'; a.fillRect(0, 0, room.w, room.h);
  if (!evening) {
    const fall = a.createLinearGradient(0, floor.y, floor.x + floor.w * 0.3, floor.y + floor.h);
    fall.addColorStop(0, 'rgba(255,255,255,0)');
    fall.addColorStop(1, 'rgba(226,206,222,.34)');
    a.fillStyle = fall;
    a.fillRect(0, 0, room.w, room.h);
    // each window throws a patch of sun on the floor. It moves with the time of day
    const lean = (Math.min(18, Math.max(8, hour)) - 13) / 5, reach = 250;
    b.save(); b.globalCompositeOperation = 'lighter';
    for (const x of room.windows) for (const [grow, strong] of [[0, 0.42], [5, 0.22], [11, 0.14]]) {
      const l = x - grow, r = x + 84 + grow, slide = 70 + lean * 90, s = b.createLinearGradient(0, floor.y, 0, floor.y + reach);
      s.addColorStop(0, `rgba(255,222,140,${strong * 0.4})`);
      s.addColorStop(0.2, `rgba(255,222,140,${strong})`);
      s.addColorStop(1, 'rgba(255,222,140,0)');
      b.fillStyle = s;
      for (const half of [0, 1]) {
        const p = l + half * (r - l) / 2 + (half ? 3 : 0), q = p + (r - l) / 2 - 3;
        b.beginPath();
        b.moveTo(p, floor.y);
        b.lineTo(q, floor.y);
        b.lineTo(q + slide + 34, floor.y + reach);
        b.lineTo(p + slide + 6, floor.y + reach);
        b.fill();
      }
    }
    b.restore();
  }
  wings.forEach((w, i) => {
    const s = isle(i), how = look(w), cx = s.x + s.w / 2, cy = s.y + s.h / 2 + 8;
    if (evening) {
      if (how === 'open' || how === 'update') {
        pool(a, cx, cy, s.w * 0.72, s.h * 0.95, '255,240,214', 1);
        pool(b, cx, cy - 10, s.w * 0.55, s.h * 0.6, '255,176,92', 0.16);
      } else if (how !== 'free') pool(a, cx, cy, s.w * 0.6, s.h * 0.8, '58,56,110', 0.5);
    }
    else if (['away', 'closed', 'boxes'].includes(how)) {
      for (let k = 0; k < 6; k++) {
        a.fillStyle = 'rgba(120,114,170,.1)';
        a.beginPath();
        a.roundRect(s.x - 10 + k * 4, s.y - 4 + k * 4, s.w + 20 - k * 8, s.h + 14 - k * 8, 26);
        a.fill();
      }
    }
  });
  if (evening) {
    for (const [place, x, y] of room.places) {
      const tall = place.height ?? 230;
      pool(a, x + 174, y + tall * 0.45, 250, tall * 0.85, '255,238,212', 0.96);
      pool(b, x + 174, y + tall * 0.4, 190, tall * 0.6, '255,170,90', 0.13);
    }
    const c = room.link; pool(a, c.x + c.w / 2, c.y + c.h * 0.5, c.w * 0.72, c.h * 0.95, '255,242,220', 1); } // the board has its own lamp, so it can be read at night
  for (const d of [dim, glow]) d.g.restore();
}
