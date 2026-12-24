// The Floor's picture: where people go, how they get there, and that every file of it reaches the browser. What it looks like is up to your own eyes: npm run picture
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { borrow, guestSign, nameSpaces, plan } from '../hub/public/scene/layout.js';
import { pen } from '../hub/public/scene/draw.js';
import * as wingPlace from '../hub/public/scene/places/wing.js';
import { floorPlan } from '../hub/public/scene/paths.js';
import { lookOf } from '../hub/public/scene/people.js';
import { everyone, seat } from '../hub/public/scene/seating.js';
import { WINGS } from '../hub/public/scene/wings.js';
import { testHub } from './helpers.js';

const KINDS = ['wide', 'square', 'tall'], STATES = ['working', 'idle', 'stuck', 'asleep', 'unknown'];
const wing = (i, states) => ({ wing: i, name: `Friend ${i}`, computer: 'online', app: 'open', agents: states.map((state, n) => ({ name: `Agent ${n}`, state, boss: n === 0 })) });
const office = (...counts) => Array.from({ length: 5 }, (_, i) => (counts[i] === undefined ? { wing: i, name: null } : wing(i, Array.from({ length: counts[i] }, (_, n) => STATES[n % 5]))));
const meet = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

test('no two names share a space, and none is outside the room, however full it is', () => {
  for (const kind of KINDS) for (const wings of [office(), office(0, 1, 2, 3, 4), office(5, 6, 7, 8, 9), office(24, 24, 24, 24, 24), office(3, 5, 2), office(24), office(11, 20), office(3, 9, 0, 14)]) {
    const room = plan(kind, wings), all = nameSpaces(room), { floor } = room;
    all.forEach((a, i) => { for (const b of all.slice(i + 1)) assert.ok(!meet(a, b), `${kind}: ${JSON.stringify(a)} and ${JSON.stringify(b)}`); });
    for (const s of all) assert.ok(s.x >= floor.x - 6 && s.x + s.w <= floor.x + floor.w + 6 && s.y >= 0 && s.y + s.h <= room.h, `${kind}: ${JSON.stringify(s)} is in the room`);
    for (const [x, y] of room.pigeon) { const bird = { x: x - 16, y: y - 27, w: 32, h: 27 }; assert.ok(all.every((s) => !meet(s, bird)), `${kind}: the pigeon at ${x}, ${y} is behind a name`); assert.ok(y < floor.y + floor.h && x > floor.x && x < floor.x + floor.w); }
    room.islands.forEach((a, i) => { assert.ok(a.x >= floor.x && a.x + a.w <= floor.x + floor.w && a.y + a.h <= floor.y + floor.h); for (const b of room.islands.slice(i + 1)) assert.ok(!meet(a, b)); });
  }
});

test('what an agent does decides where it is', () => {
  const wings = office(5), room = plan('wide', wings), who = Object.fromEntries([...seat(room, wings).values()].map((p) => [p.state, p]));
  assert.equal(who.working.spot, null); assert.equal(who.unknown.spot, null); assert.ok(who.working.desk && who.unknown.desk);
  assert.deepEqual([who.idle.spot.for, who.stuck.spot.for, who.asleep.spot.for], ['idle', 'stuck', 'asleep']);
  assert.deepEqual(everyone([{ wing: 0, name: null }, { ...wing(1, ['idle']), computer: 'offline', agents: [] }, { ...wing(2, []), app: 'closed' }]), [], 'nobody is in a wing that is free or away');
});

test('with 24 agents everywhere, nobody shares a place, and who has no desk is counted', () => {
  for (const kind of KINDS) {
    const wings = office(24, 24, 24, 24, 24), room = plan(kind, wings), all = [...seat(room, wings).values()], places = all.map((p) => p.spot ?? p.desk).filter(Boolean);
    assert.equal(all.length, 120); assert.equal(new Set(places).size, places.length); assert.deepEqual(room.islands.map((i) => i.more), [16, 16, 16, 16, 16]);
    assert.ok(all.filter((p) => p.boss).every((p) => p.desk === room.islands[p.wing].seats[0]), 'whoever runs the office always has the first desk');
  }
});

test('an office with too many temps borrows the wings nobody uses, and leaves friends who are away theirs', () => {
  const temps = (i, n) => ({ ...wing(i, []), agents: [{ name: 'Boss', state: 'working', boss: true }, ...Array.from({ length: n }, (_, k) => ({ name: k ? `Temp ${k + 1}` : 'Temp', state: 'working', temp: true })), { name: 'Coder', state: 'working' }] }), free = (i) => ({ wing: i, name: null });
  const boxes = { wing: 1, name: 'Riley', computer: 'none', agents: [] }, away = { wing: 2, name: 'Rob', computer: 'offline', agents: [] }, wings = [temps(0, 14), boxes, away, free(3), wing(4, ['working'])];
  assert.deepEqual(borrow(wings), [null, null, null, { wing: 0, name: 'Friend 0', count: 8, temps: true }, null]); assert.deepEqual(borrow([temps(0, 6), ...wings.slice(1)]), [null, null, null, null, null], 'eight fit');
  assert.deepEqual(borrow([temps(0, 22), ...wings.slice(1)]).map((g) => g?.count ?? 0), [0, 8, 0, 8, 0], 'a wing nobody has first, then the one without a computer'); assert.equal(guestSign(borrow(wings)[3]), "Friend 0's temps");
  assert.deepEqual(borrow([temps(0, 22), temps(1, 22), free(2), free(3), away]).map((g) => g?.wing ?? null), [null, null, 0, 1, null], 'one wing each before anybody gets a second');
  for (const kind of KINDS) {
    const room = plan(kind, wings), all = [...seat(room, wings).values()], isle = (i) => room.islands.find((x) => x.wing === i), at = (name) => all.find((p) => p.name === name && p.wing === 0);
    assert.equal(new Set(all.map((p) => p.desk)).size, 17); assert.ok(all.every((p) => p.desk && isle(p.at).seats.includes(p.desk))); assert.deepEqual([at('Boss').at, at('Coder').at, at('Temp').at, at('Temp 14').at], [0, 0, 0, 3], 'only temps move out'); assert.deepEqual(room.islands.map((x) => x.more), [0, 0, 0, 0, 0]);
    assert.deepEqual([isle(3).how, isle(3).like, isle(1).how, isle(2).how], ['open', 0, 'boxes', 'away']); const much = plan(kind, [temps(0, 22), ...wings.slice(1)]); assert.equal(much.islands.find((x) => x.wing === 1).like, 1, "Riley's wing keeps Riley's colours"); assert.equal(plan(kind, [temps(0, 22), away, away, away, away].map((w, i) => ({ ...w, wing: i }))).islands.find((x) => x.wing === 0).more, 16, 'with nothing free they are counted, as before');
  }
  const home = [temps(0, 14), boxes, away, { ...wing(3, ['working']), name: 'New' }, wing(4, ['working'])], room = plan('wide', wings), then = seat(plan('wide', home), home, seat(room, wings)); assert.equal([...then.values()].find((p) => p.name === 'New' || p.wing === 3).at, 3, 'whoever moves in gets the wing'); assert.equal([...then.values()].filter((p) => p.wing === 0 && p.at === 1).length, 8);
});

test('nobody moves because of somebody else, except that the line moves up', () => {
  const wings = [wing(0, ['idle', 'idle', 'stuck', 'stuck', 'asleep']), ...office().slice(1)], room = plan('wide', wings), first = seat(room, wings);
  const at = (all, n) => all.get(`0/Agent ${n}/1`); const front = at(first, 2).spot.id;
  wings[0].agents[0].state = 'working'; wings[0].agents[2].state = 'working';
  const then = seat(room, wings, first);
  assert.equal(at(then, 0).spot, null); assert.equal(at(then, 1).spot.id, at(first, 1).spot.id); assert.equal(at(then, 4).spot.id, at(first, 4).spot.id); assert.equal(at(then, 3).spot.id, front);
  assert.deepEqual([...then.values()].map((p) => p.desk), [...first.values()].map((p) => p.desk));
  const twins = [{ ...wing(0, []), agents: [{ name: 'Temp', state: 'working' }, { name: 'Temp', state: 'idle' }] }, ...office().slice(1)]; assert.equal(seat(plan('wide', twins), twins).size, 2, 'two with one name are two people');
});

test('a wing says when somebody there is stuck, and the room grows with the line', () => {
  for (const kind of KINDS) for (const isle of plan(kind, office(3, 3, 3, 3, 3)).islands) {
    const mark = { x: isle.mark.x - 6, y: isle.mark.y - 9, w: 12, h: 18 }, words = { x: isle.sign.x + 7, y: isle.sign.y, w: isle.sign.w - 14, h: isle.sign.h };
    assert.ok(!meet(mark, words) && !meet(mark, isle.note), `${kind}: the mark covers no words`);
  }
  const few = plan('wide', office(5, 5)), many = plan('wide', [wing(0, Array(6).fill('stuck')), ...office().slice(1)]), line = (room) => room.spots.filter((s) => s.for === 'stuck').length;
  assert.deepEqual([line(few), line(many)], [4, 8]); assert.ok(many.h > few.h);
});

test('whoever runs an office wears a suit, a temp wears a badge, and everybody keeps their own look', () => {
  const plain = lookOf('Coder', '#cf5a63'); assert.deepEqual(plain, lookOf('Coder', '#cf5a63')); assert.equal(lookOf('Coder', '#cf5a63', { boss: true }).wears, 'suit'); assert.equal(lookOf('Coder', '#cf5a63', { temp: true }).badge, true); assert.equal(plain.badge, false);
  for (let i = 0; i < 200; i++) { const { tall, wide } = lookOf(`Agent ${i}`, '#cf5a63'); assert.ok(tall >= 0.93 && tall <= 1.1 && wide >= 0.93 && wide <= 1.14); }
  assert.deepEqual(everyone([{ ...wing(0, []), agents: [{ name: 'Temp', state: 'idle', temp: true }] }]).map((p) => p.temp), [true]);
});

test('people walk around the furniture', () => {
  const wall = { x: 100, y: 0, w: 20, h: 160 }, route = floorPlan({ x: 0, y: 0, w: 220, h: 200 }, [wall]), way = route([30, 50], [190, 50]);
  assert.deepEqual([way[0], way.at(-1)], [[30, 50], [190, 50]]); assert.ok(way.some(([, y]) => y > 160));
  for (let i = 1; i < way.length; i++) for (let t = 0; t <= 1; t += 0.05) { const x = way[i - 1][0] + (way[i][0] - way[i - 1][0]) * t, y = way[i - 1][1] + (way[i][1] - way[i - 1][1]) * t; assert.ok(!(x > 100 && x < 120 && y < 160), `(${x}, ${y}) is inside the wall`); }
  assert.deepEqual(floorPlan({ x: 0, y: 0, w: 220, h: 200 }, [{ ...wall, h: 220 }])([30, 50], [190, 50]), [[30, 50], [190, 50]], 'with no way round, they still get there');
});

test('each wing has all it needs', () => {
  assert.equal(WINGS.length, 5);
  const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const w of WINGS) { assert.match(w.a, /^#[0-9a-f]{6}$/); assert.match(w.deep, /^#[0-9a-f]{6}$/); assert.equal(typeof w.rug, 'function'); assert.equal(w.things.length, 3); assert.ok(w.things.every((t) => typeof t.paint === 'function' && t.solid.length === 2)); assert.ok(1.05 / (light(w.deep) + 0.05) >= 7, `white names can be read on ${w.deep}`); }
});

/** A pretend canvas. It draws nothing, and fails on a number that isn't one. */
function paper() {
  const own = { depth: 0, save() { own.depth++; }, restore() { own.depth--; }, measureText: (t) => ({ width: t.length * 50 }) };
  const shade = { addColorStop(_, c) { assert.match(c, /^(#[0-9a-f]{6}|rgba?\([\d., ]+\))$/i); } };
  return new Proxy(own, {
    get: (o, k) => (k in o ? o[k] : /^create/.test(k) ? () => shade : (...all) => { for (const v of all) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${String(k)}(${all.join(', ')})`); }),
    set(o, k, v) { if (/Style$/.test(k) && typeof v === 'string') assert.match(v, /^(#[0-9a-f]{3,8}|rgba?\([\d., ]+\))$/i, `${k} is ${v}`); o[k] = v; return true; },
  });
}

test('everything in every wing can be drawn, whoever is in and whatever stands there', () => {
  const people = STATES.map((state, i) => ({ state, looks: lookOf(`Agent ${i}`, '#cf5a63', { boss: i === 0, temp: i === 1 }), key: `k${i}`, boss: i === 0 }));
  for (const kind of ['wide', 'tall']) for (const n of [0, 5, 24]) for (const isle of plan(kind, office(n, n, n, n, n)).islands) for (const how of ['open', 'free', 'away', 'closed', 'boxes', 'update']) for (const here of [true, false]) {
    const g = paper(), d = pen(g, { middle: 600, lean: 0.0006, sharp: 1 }), look = WINGS[isle.wing];
    wingPlace.ground(d, isle, look, how);
    for (const item of wingPlace.things(isle, look, how, (i) => ({ who: people[i % 5], here }))) for (const t of [0, 21.9]) { item.rate?.(t); item.paint(d, t); }
    for (const thing of look.things) thing.paint(d, isle.x + 100, isle.y + 100); // also the ones that only stand there when a desk is free
    assert.equal(g.depth, 0, `wing ${isle.wing + 1} puts the canvas back as it was`);
  }
});

test('a mistake in one wing stays there, and is said once', () => {
  const said = [], real = console.error; console.error = (text) => said.push(text);
  try {
    const g = paper(), d = pen(g, { middle: 600, lean: 0, sharp: 1 }); let after = 0;
    for (let i = 0; i < 3; i++) { d.safely('Wing 9', () => { d.g.save(); d.g.save(); d.g.globalAlpha = 0.1; notThere(); }); after++; }
    assert.equal(after, 3); assert.equal(g.depth, 0, 'nothing is left open for the next wing'); assert.equal(said.length, 1); assert.match(said[0], /^Wing 9 can't be drawn: ReferenceError: notThere/);
  } finally { console.error = real; }
});

test('the hub hands out every file of the scene, and nothing that is gone', async (t) => {
  const { url } = await testHub(t), folder = new URL('../hub/public/scene/', import.meta.url), files = readdirSync(folder, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => f.replaceAll('\\', '/'));
  assert.ok(files.length > 10);
  for (const file of files) { const res = await fetch(`${url}/scene/${file}`); assert.equal(res.status, 200, `/scene/${file}`); assert.match(res.headers.get('content-type'), /javascript/); await res.text(); }
  for (const gone of ['/art.js', '/scene/', '/scene/../floor.js/x']) assert.equal((await fetch(`${url}${gone}`)).status, 404);
});
