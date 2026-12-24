// Puts the office together and keeps it moving. The pieces are in the files around this one:
//   layout.js where everything stands    seating.js who goes where    paths.js how they walk there
//   places/   the room, a wing, the coffee corner, the shared board, the copier, the front desk
//   wings/    one file for each friend's own colours and things       people.js, desk.js, props.js, light.js, draw.js
//
// Every place gives a list of things. A thing is { y, box, paint(d, t), rate }:
//   y      the line where it touches the floor. Things further down are painted later, so they stand in front
//   box    the part of the picture it uses: [left, top, width, height]. Anything outside may not show
//   paint  draws it with the tools from draw.js. `t` is the time in seconds
//   rate   only for things that move: a function that says how many times a second to paint it again
//
// It has one clock. It stops when nobody can see the picture, and it only repaints the parts that changed.
import { PAPER, darker, mix, pen } from './draw.js';
import { SPACES, kindFor, look, nameSpaces, plan, spaceFor } from './layout.js';
import { fit, inWing } from './names.js';
import { paintLight } from './light.js';
import { floorPlan } from './paths.js';
import { alarm, lookOf, person, sleeper, snores } from './people.js';
import { boxOf, chairOf } from './desk.js';
import { pigeon, plane } from './props.js';
import { hands, paintRoom } from './places/room.js';
import * as wingPlace from './places/wing.js';
import { seat } from './seating.js';
import { WINGS } from './wings.js';

const WALK = 88; // how far somebody gets in a second
const HANG = 2.6; // how long a copy takes
const QUIET = 250, LIVELY = 42; // the wait between two looks at the clock, in milliseconds, without and with somebody walking
const meets = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
/** Joins areas that overlap, so that light is never laid on the same spot twice. */
function apart(areas) {
  const all = areas.map((a) => [...a]);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (meets(all[i], all[j])) {
    const [a, b] = [all[i], all[j]], x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
    all[i] = [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y];
    all.splice(j, 1);
    i = -1;
    break;
  }
  return all;
}
const boxed = (r, by = 0) => [r.x - by, r.y - by, r.w + by * 2, r.h + by * 2];

/** `onPlan` is told where everything is whenever that changes, so the page can put its buttons there. `space` says how wide the room may be. */
export function openScene(canvas, { onPlan = () => {}, space = () => canvas.clientWidth } = {}) {
  const g = canvas.getContext('2d'), layers = { ground: null, dim: null, glow: null };
  let office = null, room = null, kind = null, scale = 1, evening = false, still = false, awake = true, owed = false, timer = null;
  let items = [], route = null, before = new Map(), clock = 0, last = 0, built = '', signs = [];
  const people = new Map(); // key -> { who, x, y, way, spot, desk, leaving }
  const bird = { x: 0, y: 0, to: null, until: 0, left: false }, flight = { from: null, next: 1.1 }, stroll = { next: 6 };

  const d = () => pen(g, { middle: room.middle, lean: room.lean, sharp: scale });
  const fitted = new Map();
  const words = (tools, text, of, space) => {
    const key = `${of}/${space.w}/${text}`;
    if (!fitted.has(key)) fitted.set(key, fit(text, spaceFor(of, space), tools.measure));
    return fitted.get(key);
  };

  // ---- what there is to paint
  const sitterOf = (wing) => (n) => {
    for (const p of people.values()) if (p.who.wing === wing && p.desk && p.seat === n && !p.leaving) return { who: p.who, here: !p.way && !p.spot };
    return null;
  };
  function furnish() {
    items = [];
    const from = (what, list) => items.push(...list.map((item) => ({ ...item, what })));
    room.islands.forEach((isle) => from(`Wing ${isle.wing + 1}`, wingPlace.things(isle, WINGS[isle.wing], look(office.wings[isle.wing]), sitterOf(isle.wing))));
    room.places.forEach(([place, x, y, options], i) => from(`Place ${i + 1}`, place.things(x, y, office, options)));
    if (room.clock) items.push({ y: room.floor.y - 1, box: [room.clock - 12, room.floor.y - 104, 24, 40], rate: () => 0.05, paint: (tools) => hands(tools, room.clock, room.floor.y, new Date()) });
    for (const item of items) { item.still = !item.rate; const [x, y, w, h] = item.box; item.box = [x - 6, y - 6, w + 12, h + 12]; } // a little air, because things lean
    items.sort((a, b) => a.y - b.y);
    const solid = [...room.islands.flatMap((isle) => wingPlace.solid(isle, WINGS[isle.wing], look(office.wings[isle.wing]))), ...room.places.flatMap(([place, x, y, options]) => place.solid(options).map((s) => ({ ...s, x: s.x + x, y: s.y + y })))];
    route = floorPlan(room.floor, solid, nameSpaces(room));
  }
  function layer(name, work, part = 1) {
    const c = layers[name] ??= document.createElement('canvas'); c.width = Math.ceil(canvas.width * part); c.height = Math.ceil(canvas.height * part);
    const h = c.getContext('2d'); h.scale(scale * part, scale * part); work(pen(h, { middle: room.middle, lean: room.lean, sharp: scale * part }));
  }
  function build() {
    canvas.width = Math.round(room.w * scale); canvas.height = Math.round(room.h * scale);
    layer('ground', (tools) => {
      paintRoom(tools, room, { evening });
      room.places.forEach(([place, x, y, options], i) => tools.safely(`Place ${i + 1}`, () => place.ground?.(tools, x, y, office, options)));
      room.islands.forEach((isle) => tools.safely(`Wing ${isle.wing + 1}`, () => wingPlace.ground(tools, isle, WINGS[isle.wing], look(office.wings[isle.wing]))));
    });
    layer('glow', (glow) => layer('dim', (dim) => paintLight(dim, glow, room, office.wings, { evening, hour: new Date().getHours() + new Date().getMinutes() / 60 }), 0.5), 0.5);
    signs = room.islands.flatMap((isle) => {
      const w = office.wings[isle.wing], look_ = WINGS[isle.wing];
      return [{ isle, wing: look_, free: !w.name, text: w.name ?? 'Free' }];
    });
  }

  // ---- who is where
  function settle(jump) {
    const now = seat(room, office.wings, before);
    for (const [key, p] of now) {
      const colour = WINGS[p.wing].a, known = people.get(key), to = p.spot ? [p.spot.x, p.spot.y] : p.desk ? chairOf(p.desk) : null, isle = room.islands.find((i) => i.wing === p.wing);
      if (!to) { people.delete(key); continue; } // counted on the sign of the wing
      const same = known && !!known.who.boss === !!p.boss && !!known.who.temp === !!p.temp;
      const who = { ...p, looks: same ? known.who.looks : lookOf(p.name, colour, p) }, next = { who, spot: p.spot, desk: p.desk, seat: isle.seats.indexOf(p.desk), leaving: false };
      if (jump) { people.set(key, { ...next, x: to[0], y: to[1], way: null }); continue; }
      if (known?.errand && known.way && !p.spot && known.who.state === p.state && known.desk?.x === p.desk.x && known.desk.y === p.desk.y) { people.set(key, { ...next, x: known.x, y: known.y, way: known.way, errand: known.errand, f: known.f }); continue; } // let them finish
      const from = known ? [known.x, known.y] : [isle.door.x, isle.door.y], moved = !known || known.leaving || known.spot?.id !== p.spot?.id || Math.hypot((known.way?.at(-1) ?? from)[0] - to[0], (known.way?.at(-1) ?? from)[1] - to[1]) > 2;
      people.set(key, { ...next, x: from[0], y: from[1], way: moved ? route(from, to).slice(1) : known.way });
    }
    for (const [key, p] of people) if (!now.has(key)) {
      if (jump || p.leaving) { if (jump) people.delete(key); continue; }
      const { door } = room.islands.find((i) => i.wing === p.who.wing);
      p.leaving = true;
      p.spot = p.desk = null;
      p.way = route([p.x, p.y], [door.x, door.y]).slice(1);
    }
    before = now;
  }
  /** Moves everybody who is on their way. Answers with the places people have just left for good. */
  function walk(seconds) {
    const left = [];
    for (const [key, p] of people) {
      if (!p.way) continue;
      p.old = boxOfPerson(p);
      if (p.errand?.wait > 0) { p.errand.wait -= seconds; continue; }
      let steps = WALK * seconds;
      while (steps > 0 && p.way.length) {
        const [x, y] = p.way[0], far = Math.hypot(x - p.x, y - p.y);
        p.f = far > 0.5 ? (x - p.x) / far : p.f;
        p.up = y < p.y - 0.5 && Math.abs(x - p.x) < Math.abs(y - p.y) * 0.9;
        if (far <= steps) { p.x = x; p.y = y; p.way.shift(); steps -= far; } else { p.x += (x - p.x) / far * steps; p.y += (y - p.y) / far * steps; steps = 0; }
      }
      if (!p.way.length && p.errand?.back) { p.way = p.errand.back; p.errand = { wait: HANG }; continue; }
      if (!p.way.length) { p.way = p.errand = null; p.landed = true; if (p.leaving) { people.delete(key); left.push(p.old); } }
    }
    return left;
  }
  const lying = (p) => p.spot?.lying && !p.way;
  const boxOfPerson = (p) => (lying(p) ? [p.spot.x - 50, p.spot.y - p.spot.z - 66, 100, 84] : [p.x - 44, p.y - 92, 88, 128]);
  const tagOf = (p) => (p.way ? { x: p.x - 42, y: p.y + 4, w: 84, h: 27 } : p.spot.tag);

  /** Now and then somebody stretches their legs: from the coffee to the board and back, or from a desk to the copier. Answers with what to paint again. */
  function wander() {
    if (clock < stroll.next || [...people.values()].some((p) => p.way)) return [];
    stroll.next = clock + 24 + Math.random() * 30;
    const pick = (list) => list[Math.floor(Math.random() * list.length)], all = [...people.entries()];
    const taken = new Set(all.map(([, p]) => p.spot?.id)), idle = all.filter(([, p]) => p.spot?.for === 'idle'), free = room.spots.filter((s) => s.for === 'idle' && !taken.has(s.id));
    const [place, x, y] = room.places.find(([q]) => q.errand), copier = [x + place.errand.x, y + place.errand.y];
    const busy = all.filter(([, p]) => p.desk && !p.spot && p.who.state === 'working' && Math.hypot(p.x - copier[0], p.y - copier[1]) < 900);
    if (idle.length && free.length && (!busy.length || Math.random() < 0.5)) {
      const [key, p] = pick(idle), spot = pick(free), dirty = [boxOfPerson(p), boxed(p.spot.tag, 4)];
      p.way = route([p.x, p.y], [spot.x, spot.y]).slice(1);
      p.spot = p.who.spot = before.get(key).spot = spot;
      return dirty;
    }
    if (!busy.length) return [];
    const [, p] = pick(busy), there = route([p.x, p.y], copier);
    p.way = there.slice(1);
    p.errand = { back: [...there].reverse().slice(1) };
    return [boxOf(p.desk)];
  }

  // ---- the pigeon and the paper plane
  function ambient(seconds) {
    const dirty = [], birdBox = () => [bird.x - 24, bird.y - 34, 48, 42];
    if (!bird.x) { [bird.x, bird.y] = room.pigeon[0]; bird.until = 1.4; }
    if (bird.to) {
      dirty.push(birdBox()); const [x, y] = bird.to, far = Math.hypot(x - bird.x, y - bird.y), go = 26 * seconds; bird.left = x < bird.x;
      if (far <= go) { bird.to = null; bird.until = clock + 5 + Math.random() * 9; } else { bird.x += (x - bird.x) / far * go; bird.y += (y - bird.y) / far * go; }
      dirty.push(birdBox());
    } else {
      const peck = Math.floor(clock * 2.6) % 7 < 2; if (peck !== bird.peck) { bird.peck = peck; dirty.push(birdBox()); }
      if (clock > bird.until) {
        const near = room.pigeon.filter(([x, y]) => Math.abs(y - bird.y) < 12 && Math.abs(x - bird.x) > 20);
        if (near.length) bird.to = near[Math.floor(Math.random() * near.length)]; else bird.until = clock + 20;
      }
    }
    if (!flight.from && clock > flight.next) {
      const desks = [...people.values()].filter((p) => p.desk && !p.way && !p.spot && p.who.state === 'working'), a = desks[Math.floor(Math.random() * desks.length)], b = a && desks.filter((p) => p !== a && Math.abs(p.y - a.y) < 420);
      if (b?.length) {
        const c = b[Math.floor(Math.random() * b.length)];
        Object.assign(flight, { from: [a.x, a.y - 30], to: [c.x, c.y - 34], start: clock, long: Math.max(1.5, Math.hypot(c.x - a.x, c.y - a.y) / 190) });
      } else flight.next = clock + 20;
    }
    if (flight.from) {
      if (flight.at) dirty.push([flight.at.x - 20, flight.at.y - 20, 40, 140]);
      const p = (clock - flight.start) / flight.long;
      if (p >= 1) {
        flight.from = flight.at = null;
        flight.next = clock + 35 + Math.random() * 50;
      } else {
        const spot = (q) => [flight.from[0] + (flight.to[0] - flight.from[0]) * q, flight.from[1] + (flight.to[1] - flight.from[1]) * q - Math.sin(q * Math.PI) * 74 - Math.sin(q * Math.PI * 3) * 7], [x, y] = spot(p), [u, v] = spot(Math.min(1, p + 0.02));
        flight.at = { x, y, turn: Math.atan2(v - y, u - x), low: 30 + Math.sin(p * Math.PI) * 60 };
        dirty.push([x - 20, y - 20, 40, 140]);
      }
    }
    return dirty;
  }

  // ---- painting
  function paint(dirty = null) {
    if (!office || !canvas.width || !layers.ground) return;
    const tools = d(), area = apart(dirty ? dirty.map((b) => {
      const x = Math.max(0, Math.floor(b[0] * scale / 2) * 2), y = Math.max(0, Math.floor(b[1] * scale / 2) * 2);
      return [x, y, Math.min(canvas.width, Math.ceil((b[0] + b[2]) * scale / 2) * 2) - x, Math.min(canvas.height, Math.ceil((b[1] + b[3]) * scale / 2) * 2) - y];
    }).filter((b) => b[2] > 0 && b[3] > 0) : [[0, 0, canvas.width, canvas.height]]), units = area.map((b) => b.map((v) => v / scale)), hit = (box) => units.some((u) => meets(u, box));
    const layered = (name, how) => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = how;
      const part = layers[name].width / canvas.width;
      for (const [x, y, w, h] of area) g.drawImage(layers[name], x * part, y * part, w * part, h * part, x, y, w, h);
      g.globalCompositeOperation = 'source-over';
      g.setTransform(scale, 0, 0, scale, 0, 0);
    };
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); for (const b of area) g.rect(...b); g.clip(); for (const b of area) g.clearRect(...b);
    layered('ground', 'source-over');
    const standing = [...people.values()].filter((p) => p.way || p.spot).map((p) => ({ y: lying(p) ? p.spot.lies : p.y, box: boxOfPerson(p), paint: () => paintPerson(tools, p) }));
    if (bird.x) standing.push({ y: bird.y, box: [bird.x - 24, bird.y - 34, 48, 42], paint: () => pigeon(tools, bird.x, bird.y, { left: bird.left, step: bird.to ? clock : 0, peck: !bird.to && bird.peck }) });
    for (const item of [...items, ...standing].sort((a, b) => a.y - b.y)) if (hit(item.box)) {
      if (item.still) stamp(item); else tools.safely(item.what ?? 'Somebody', () => item.paint(tools, clock));
    }
    if (flight.at) { tools.shadow(flight.at.x, flight.at.y + flight.at.low, 11, 4, 0.2); plane(tools, flight.at.x, flight.at.y, flight.at.turn, 0.95); }
    layered('dim', 'multiply'); layered('glow', evening ? 'screen' : 'soft-light');
    paintNames(tools, hit); g.restore();
  }
  /** Things that never change are painted once, and stamped after that. */
  function stamp(item) {
    const [x, y, w, h] = item.box.map((v) => Math.round(v * scale));
    if (!item.stamp) {
      const c = item.stamp = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const s = c.getContext('2d');
      s.setTransform(scale, 0, 0, scale, -x, -y);
      const tools = pen(s, { middle: room.middle, lean: room.lean, sharp: scale });
      tools.safely(item.what, () => item.paint(tools, 0));
    }
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(item.stamp, x, y); g.setTransform(scale, 0, 0, scale, 0, 0);
  }
  function paintPerson(tools, p) {
    const { looks, state } = p.who, { spot } = p;
    if (p.errand?.wait > 0) return person(tools, p.x, p.y, looks, { pose: 'look', t: clock });
    if (p.way) return person(tools, p.x, p.y, looks, { pose: 'walk', t: clock, f: Math.abs(p.f ?? 0) < 0.35 ? 0 : p.f, away: p.up });
    if (spot.lying) {
      const [x, y] = tools.at(spot.x, spot.y, spot.z);
      if (!spot.inside) tools.faded(0.2, () => tools.oval(x + 4, y + 1, 34, 6, '#33202b'));
      sleeper(tools, x, y, looks, clock, { cover: mix(WINGS[p.who.wing].a, PAPER, 0.72) });
      return snores(tools, x - 24, y - 26, clock + looks.seed * 9);
    }
    person(tools, p.x, p.y, looks, { pose: spot.pose, t: clock, f: spot.f }); if (state === 'stuck' && !spot.behind) alarm(tools, p.x + 1, p.y - 60 * looks.tall, clock + looks.seed);
  }
  /** The names go on last, over the light and over everybody, so nothing is ever in front of one. */
  function paintNames(tools, hit) {
    for (const { isle, wing, free, text } of signs) if (hit(boxed(isle.sign, 5))) {
      wingPlace.signBoard(tools, isle, wing, free);
      tools.lines(words(tools, text, 'sign', isle.sign), isle.sign.x + isle.sign.w / 2, isle.sign.y + isle.sign.h / 2, free ? wing.deep : '#ffffff');
    }
    for (const { isle } of signs) { // a red mark beside the sign of a wing where somebody is stuck, so it's seen without looking for the line
      const { x, y } = isle.mark;
      if (look(office.wings[isle.wing]) === 'open' && office.wings[isle.wing].agents.some((a) => a.state === 'stuck') && hit([x - 12, y - 12, 24, 24])) {
        tools.oval(x, y, 10.6, 10.6, PAPER);
        tools.oval(x, y, 9, 9, '#c7263c');
        tools.text('!', x, y + 5.6, 16, PAPER);
      }
    }
    for (const isle of room.islands) if (isle.more && hit([isle.x, isle.y + isle.h - 6, isle.w, 24])) {
      const said = `+${isle.more} more`, w = tools.measure(said) * 11 + 18, x = isle.x + 6, y = isle.y + isle.h - 4;
      tools.rect(x + 1, y + 1.6, w, 17, 'rgba(50,20,45,.25)', 8.5);
      tools.rect(x, y, w, 17, PAPER, 8.5);
      tools.text(said, x + w / 2, y + 12.4, 11, WINGS[isle.wing].deep);
    }
    const taken = [];
    for (const p of people.values()) {
      const { who } = p, colours = WINGS[who.wing];
      if (p.desk && !p.leaving) {
        const isle = room.islands.find((i) => i.wing === who.wing), space = p.desk.name;
        const said = () => tools.lines(words(tools, inWing(who.name, who.owner), 'desk', space), space.x + space.w / 2, space.y + space.h / 2, who.boss ? darker(colours.deep, 0.2) : '#ffffff');
        if (isle && hit(boxed(space))) p.spot || p.way ? tools.faded(0.72, said) : said(); // quieter while they're somewhere else, because their name is there too
      }
      if (p.spot && !p.way) { taken.push(boxed(p.spot.tag)); if (hit(boxed(p.spot.tag, 3))) tag(tools, who, p.spot.tag); }
    }
    const fixed = [...taken, ...nameSpaces(room).filter((s) => s.of !== 'tag').map((s) => boxed(s, 1))];
    for (const p of people.values()) if (p.way) {
      const t = tagOf(p), box = boxed(t);
      if (fixed.some((f) => meets(f, box))) continue;
      fixed.push(box);
      if (hit(box)) tag(tools, p.who, t);
    } // somebody walking past other names keeps theirs to themselves for a moment
  }
  function tag(tools, who, t) {
    const colours = WINGS[who.wing], fit_ = words(tools, who.name, 'tag', t), w = Math.min(t.w, Math.max(...fit_.lines.map(tools.measure)) * fit_.size + SPACES.tag.pad), h = fit_.lines.length * fit_.size + 5, x = t.x + (t.w - w) / 2;
    tools.rect(x + 1, t.y + 1.6, w, h, 'rgba(50,20,45,.25)', 5);
    tools.rect(x, t.y, w, h, who.boss ? '#fff1cf' : colours.deep, 5);
    if (who.boss) {
      tools.g.lineWidth = 1.4;
      tools.g.strokeStyle = colours.deep;
      tools.g.beginPath();
      tools.g.roundRect(x + 0.7, t.y + 0.7, w - 1.4, h - 1.4, 4.4);
      tools.g.stroke();
    }
    tools.lines(fit_, x + w / 2, t.y + h / 2 - 0.4, who.boss ? darker(colours.deep, 0.2) : '#ffffff');
  }

  // ---- the clock
  const due = (rate, from, to) => rate > 0 && Math.floor(from * rate) !== Math.floor(to * rate);
  function tick() {
    timer = null; if (!running()) return;
    const now = performance.now() / 1000, seconds = Math.min(0.3, now - last), then = clock; last = now; clock += seconds;
    if (Math.floor(then / 300) !== Math.floor(clock / 300)) return arrange(); // the sun has moved on
    const dirty = [...ambient(seconds), ...wander(), ...walk(seconds)];
    for (const item of items) if (item.rate && due(item.rate(clock), then, clock)) dirty.push(item.box);
    for (const p of people.values()) if (p.way || p.landed) {
      dirty.push(p.old, boxOfPerson(p));
      if (p.landed) { p.landed = false; if (p.spot) dirty.push(boxed(p.spot.tag, 4)); if (p.desk) dirty.push(boxOf(p.desk)); }
    } else if (p.spot && due(lying(p) ? 3 : p.who.state === 'stuck' ? 2.4 : 1.6, then + p.who.looks.seed, clock + p.who.looks.seed)) dirty.push(boxOfPerson(p));
    if (dirty.length) paint(dirty.filter(Boolean));
    timer = setTimeout(tick, flight.from || [...people.values()].some((p) => p.way) ? LIVELY : QUIET);
  }
  const running = () => awake && !still && office && !document.hidden;
  function go() { clearTimeout(timer); timer = null; if (running()) { last = performance.now() / 1000; timer = setTimeout(tick, QUIET); } }

  const sharp = () => Math.min(3, Math.max(1, window.devicePixelRatio || 1)), scaleNow = () => Math.min(canvas.clientWidth * sharp() / room.w, 2.6);
  /** Plans the room for the space there is, and builds everything again when something about it is different. `jump` puts people in their places at once. */
  function arrange(jump = false) {
    if (document.hidden) { owed = true; return; } // it can wait until somebody looks
    if (!office || !space()) return;
    owed = false;
    const next = kindFor(space()), high = room?.h, was = kind;
    kind = next; room = plan(kind, office.wings); onPlan(room); scale = scaleNow();
    const moved = kind !== was || room.h !== high; // everything stands somewhere else now, so nobody should walk there
    const key = JSON.stringify([kind, scale, evening, office.wings.map((w) => [w.name, look(w), Math.min(9, w.agents?.length ?? 0)]), room.h, room.places.some(([p]) => p.waiting?.(office) > 4), office.board, new Date().getHours()]);
    if (moved) { bird.x = 0; before = new Map(); }
    furnish(); settle(jump || moved || !running());
    if (key !== built) { built = key; build(); }
    paint(); go();
  }

  return {
    /** The latest from the hub: { wings, board }. */
    show(now) { const first = !office; office = now; if (awake) arrange(first); else owed = true; },
    evening(on) { if (on !== evening) { evening = on; arrange(true); } },
    still(on) { still = on; arrange(true); },
    /** Stops the clock while the picture is out of date or out of sight. */
    awake(on) { const slept = !awake; awake = on; if (on && (slept || owed)) arrange(true); else go(); },
    /** After the page changed size, or once the letters have arrived (`fresh`), because then every word has to be fitted again. */
    again(fresh = false) {
      if (fresh) { fitted.clear(); built = ''; }
      if (fresh || room && space() && (kindFor(space()) !== kind || scaleNow() !== scale)) arrange(true);
    },
    /** The wing of whoever is at this point of the picture, or null. */
    at(x, y) {
      if (!room) return null;
      const u = x * room.w, v = y * room.h;
      for (const p of people.values()) if ((p.spot || p.way) && meets(boxOfPerson(p).map((n, i) => (i === 0 ? n + 18 : i === 2 ? n - 36 : n)), [u, v, 1, 1])) return p.who.wing;
      return null;
    },
  };
}
