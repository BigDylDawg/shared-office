// Who is where. What an agent does decides its place: at the desk, by the coffee, in the line, or asleep somewhere silly.
import { look } from './layout.js';

const WANTS = { idle: 'idle', stuck: 'stuck', asleep: 'asleep' };

/** Every agent, with a key that stays the same as long as its name does. Two with the same name are told apart by their order. */
export function everyone(wings) {
  return wings.flatMap((w) => {
    if (look(w) !== 'open') return [];
    const seen = new Map();
    return w.agents.map((a, i) => {
      const n = (seen.get(a.name) ?? 0) + 1;
      seen.set(a.name, n);
      return { key: `${w.wing}/${a.name}/${n}`, wing: w.wing, owner: w.name, name: a.name, state: a.state, boss: a.boss, temp: a.temp, order: i };
    });
  });
}

/**
 * Gives everyone a place, as a map from key to { ...agent, desk, spot }.
 * `desk` is their own desk, if the wing has room for one. `spot` is a place in a shared corner, or null while they are at their desk.
 * Pass the last answer in, so that nobody has to move because of somebody else. Only the line moves up.
 */
export function seat(room, wings, before = new Map()) {
  const people = everyone(wings), free = new Map(room.spots.map((s) => [s.id, s])), result = new Map();
  const desks = room.islands.map(() => 0), order = [...people].sort((a, b) => a.wing - b.wing || !!b.boss - !!a.boss || a.order - b.order);
  for (const p of order) {
    const isle = room.islands.find((i) => i.wing === p.wing), n = desks[p.wing]++;
    result.set(p.key, { ...p, desk: isle.used > n ? isle.seats[n] : null, spot: null });
  }
  const wanting = (kind) => [...result.values()].filter((p) => WANTS[p.state] === kind);
  const take = (p, spot) => { p.spot = spot; free.delete(spot.id); };
  for (const kind of ['idle', 'asleep']) { // first everybody who is already somewhere, then the new ones
    for (const p of wanting(kind)) { const old = before.get(p.key); if (old?.state === p.state && old.spot && free.has(old.spot.id)) take(p, free.get(old.spot.id)); }
    for (const p of wanting(kind)) if (!p.spot) { const spot = [...free.values()].find((s) => s.for === kind); if (spot) take(p, spot); }
  }
  const place = (p) => { const old = before.get(p.key); return old?.state === 'stuck' && old.spot ? room.spots.findIndex((s) => s.id === old.spot.id) : 1e6; };
  const line = room.spots.filter((s) => s.for === 'stuck');
  wanting('stuck').map((p, i) => [place(p), i, p]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach(([, , p], i) => { if (line[i]) take(p, line[i]); });
  return result;
}
