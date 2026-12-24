// Where everything stands. Only numbers here, no drawing, so the tests can check that no two names ever share a space.
// There are three rooms: a wide one for a computer, a square one for half a screen or a tablet, and a tall one for a phone.
import * as coffee from './places/coffee.js';
import * as meeting from './places/meeting.js';
import * as copier from './places/copier.js';
import * as frontDesk from './places/front-desk.js';

const LEAN = 0.0006; // how much tall things lean away from the middle
export const WALL = 112; // how high the walls are
const TOP = 130; // where the back wall meets the floor
export const ISLAND = { w: 348, h: 214, low: 130 }; // a wing's own part of the floor, with two rows of desks or one
export const MOST = 8; // desks in one wing. Whoever doesn't fit borrows desks elsewhere, see `borrow`
export const DESK = { d: 20, h: 30 };
export const PANEL = { y: 40, d: 5, h: 40 }; // the low wall behind a wing. It holds the owner's sign and the note
const TAG = { w: 84, h: 27 }; // the name under somebody who isn't at a desk

// Which spot the first, second, third... desk of a wing gets. What stays empty gets the wing's own things.
const TWO_ROWS = [[0, 0], [1, 1], [2, 0], [0, 1], [1, 0], [2, 1]], ONE_ROW = [[0, 0], [1, 0], [2, 0]];

/** Is there anybody to show? A wing that is free or away has no agents on the floor. */
export const look = (w) => (!w?.name ? 'free' : w.computer === 'none' ? 'boxes' : w.computer !== 'online' ? 'away' : w.app === 'closed' ? 'closed' : w.app !== 'open' ? 'update' : 'open');

/**
 * Who borrows which wing, as a list with { wing, name, count, temps } or null for each wing.
 * An office with more people than desks gets the wings nobody has, then those whose owner never connected a computer. Friends who are only away keep theirs.
 * Everyone who needs space gets one wing before anybody gets a second.
 */
export function borrow(wings) {
  const guests = wings.map(() => null), spare = ['free', 'boxes'].flatMap((how) => wings.flatMap((w, i) => (look(w) === how ? [i] : [])));
  const full = wings.flatMap((w, i) => (look(w) === 'open' && w.agents.length > MOST ? [{ wing: i, name: w.name, left: w.agents.length - MOST, temps: seatOrder(w.agents).slice(MOST).every((a) => a.temp) }] : []));
  while (spare.length && full.some((f) => f.left > 0)) for (const f of full) if (f.left > 0 && spare.length) {
    const count = Math.min(MOST, f.left);
    guests[spare.shift()] = { wing: f.wing, name: f.name, count, temps: f.temps };
    f.left -= count;
  }
  return guests;
}
/** Who gets the first desk of a wing, the second, and so on: whoever runs it, then the others, and the temps last. */
export const seatOrder = (agents) => agents.map((a, i) => [a, a.order ?? i]).sort(([a, i], [b, j]) => !!b.boss - !!a.boss || !!a.temp - !!b.temp || i - j).map(([a]) => a);
/** What it says on a wing that is borrowed. */
export const guestSign = (guest) => `${guest.name}'s ${guest.temps ? 'temps' : 'extras'}`;

function island(wing, x, y, { tall, middle, guest, more }) {
  const agents = guest?.count ?? (look(wing) === 'open' ? wing.agents.length : 0), low = tall && agents <= 3, four = agents > 6;
  const w = four ? 80 : 104, seat = ([col, row]) => {
    const left = x + (four ? 8 : 10) + col * (four ? 84 : 112), base = y + 122 + row * 84, lean = (left + w / 2 - middle) * DESK.h / 2 * LEAN;
    return { x: left, y: base, w, name: { x: left + 4 + lean, y: base - DESK.h + 2, w: w - 8, h: DESK.h - 4 } };
  };
  const spots = four ? Array.from({ length: MOST }, (_, i) => [i % 4, Math.floor(i / 4)]) : low ? ONE_ROW : TWO_ROWS, desks = Math.min(MOST, agents);
  const shown = Math.max(desks, low ? 1 : 3), rest = spots.slice(shown).reverse().map(seat);
  return {
    x, y, w: ISLAND.w, h: low ? ISLAND.low : ISLAND.h, low,
    sign: { x: x + 4, y: y + 2, w: 126, h: 34 }, note: { x: x + 148, y: y + 1, w: 196, h: 36 }, mark: { x: x + 137, y: y + 13 },
    seats: spots.slice(0, shown).map(seat), used: desks, decor: rest.map((s) => ({ x: s.x + s.w / 2, y: s.y - 4 })), more, guest,
    how: guest ? 'open' : look(wing), like: guest && !wing.name ? guest.wing : wing.wing, // whose colours and things it has
  };
}

const arrange = {
  wide: (wings, isle, { stuck }) => {
    const rows = stuck > 4 ? 2 : 1, deep = rows > 1 ? 672 : 618; // a longer line needs a longer room
    return {
      w: 1200, h: TOP + deep + 16, floor: { x: 48, y: TOP, w: 1104, h: deep }, door: { x: 1112, y: TOP + 4, wall: true },
      islands: [isle(0, 58, 262), isle(1, 426, 262), isle(2, 794, 262), isle(3, 58, 520), isle(4, 794, 520)],
      places: [[coffee, 58, TOP], [meeting, 426, TOP], [copier, 770, TOP], [frontDesk, 426, 492, { rows }]],
      windows: [124, 226, 806, 908], clock: 772, posters: [336, 1030],
      pigeon: [[96, 509], [250, 512], [380, 509], [820, 511], [980, 509], [1110, 512]],
    };
  },
  square: (wings, isle) => ({
    w: 830, h: 1146, floor: { x: 36, y: TOP, w: 758, h: 1000 },
    islands: [isle(0, 56, 262), isle(1, 426, 262), isle(2, 56, 502), isle(3, 56, 886), isle(4, 426, 886)],
    places: [[coffee, 56, TOP], [meeting, 426, TOP], [copier, 56, 768], [frontDesk, 426, 508]],
    windows: [124, 226], clock: 772, posters: [334],
    pigeon: [[440, 848], [560, 854], [700, 850], [90, 1120], [300, 1123], [520, 1120], [720, 1123]],
  }),
  tall: (wings, isle, { stuck }) => {
    const islands = [], places = []; let y = TOP;
    const put = (place, options, above = 0) => { places.push([place, 28, y + above, options]); y += above + (place.height ?? place.size(options)) + 10; };
    const wing = (i) => { islands.push(isle(i, 28, y + 4)); y += islands.at(-1).h + 20; };
    put(coffee);
    wing(0);
    wing(1);
    put(frontDesk, { rows: stuck > 4 ? 2 : 1 }, 10);
    wing(2);
    put(meeting, {}, meeting.above);
    wing(3);
    wing(4);
    put(copier, {}, copier.above);
    return { w: 420, h: y + 42, floor: { x: 22, y: TOP, w: 376, h: y - TOP + 28 }, islands, places, windows: [92, 194], clock: 46, posters: [306], pigeon: [[60, y + 18], [130, y + 21], [210, y + 18], [280, y + 21], [350, y + 18]] };
  },
};

/** The room for a page this wide. */
export const kindFor = (width) => (width >= 1000 ? 'wide' : width >= 600 ? 'square' : 'tall');

/** Everything about the room: where the wings, places, desks, names and people go. */
export function plan(kind, wings) {
  const stuck = wings.flatMap((w) => w.agents ?? []).filter((a) => a.state === 'stuck').length, middle = { wide: 600, square: 415, tall: 210 }[kind];
  const guests = borrow(wings), more = (i) => (look(wings[i]) === 'open' ? Math.max(0, wings[i].agents.length - MOST - guests.reduce((n, g) => n + (g?.wing === i ? g.count : 0), 0)) : 0);
  const room = arrange[kind](wings, (i, x, y) => ({ wing: i, ...island(wings[i], x, y, { tall: kind === 'tall', middle, guest: guests[i], more: more(i) }) }), { stuck });
  const spots = room.places.flatMap(([place, x, y, options], n) => place.spots(options).map((s, i) => {
    const px = x + s.x, py = y + s.y, tag = { x: x + (s.tag?.x ?? s.x) - TAG.w / 2, y: y + (s.tag?.y ?? s.y + 4), ...TAG };
    return { ...s, id: `${n}.${i}`, x: px, y: py, tag, ...(s.lying ? { lies: y + s.over } : {}) }; // `lies` is the front of the thing they sleep on
  }));
  const right = room.floor.x + room.floor.w;
  for (const isle of room.islands) isle.door = room.door ?? { x: isle.x + isle.w / 2 > middle && kind !== 'tall' || kind === 'tall' ? right - 4 : room.floor.x + 4, y: isle.y + isle.h + 6 };
  const [, mx, my] = room.places.find(([place]) => place === meeting);
  return { kind, middle, lean: LEAN, ...room, spots, link: meeting.link(mx, my) };
}

/** Every space with a name in it: the wings' signs, the desks and the tags in the shared corners. */
export const nameSpaces = (p) => [...p.islands.flatMap((i) => [{ of: 'sign', ...i.sign }, { of: 'note', ...i.note }, ...i.seats.map((s) => ({ of: 'desk', ...s.name }))]), ...p.spots.map((s) => ({ of: 'tag', ...s.tag }))];
/** How a name goes into each kind of space: some air at the sides, and how big it can get. */
export const SPACES = {
  sign: { size: 19, pad: 14, air: 7 }, desk: { size: 13.5, pad: 6, air: 1.5 }, tag: { size: 12.5, pad: 9, air: 2 },
};
export const spaceFor = (kind, { w, h }) => ({ width: w - SPACES[kind].pad, height: h - SPACES[kind].air, size: SPACES[kind].size });
