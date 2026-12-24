// Names on the Floor are always there in full, whatever their length.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nameSpaces, plan, spaceFor } from '../hub/public/scene/layout.js';
import { fit, inWing } from '../hub/public/scene/names.js';

const measure = (text) => [...text].reduce((w, c) => w + (/[WMwm@]/.test(c) ? 0.96 : /[A-Z0-9]/.test(c) ? 0.68 : /[il.,' ]/.test(c) ? 0.31 : 0.58), 0); // about as wide as the real letters, or a little wider
const NAMES = ['Bo', 'Office Manager', 'Wren Ashdown', "Dylan's Office Manager", 'Documentation Writer', 'Bartholomew Featherstone', 'ABCDEFGHIJKLMNOPQRSTUVWX', 'W'.repeat(24), 'm'.repeat(24), 'W', 'A B C D E F G H I J K L M'];
const wings = (n) => Array.from({ length: 5 }, (_, i) => ({ wing: i, name: 'A', computer: 'online', app: 'open', agents: Array.from({ length: n }, (_, k) => ({ name: `${k}`, state: 'idle' })) }));

test('a name wraps and shrinks until all of it fits, in every space there is', () => {
  const spaces = new Map(); for (const kind of ['wide', 'square', 'tall']) for (const n of [1, 3, 6, 24]) for (const s of nameSpaces(plan(kind, wings(n)))) if (s.of !== 'note') spaces.set(`${s.of} ${s.w}x${s.h}`, spaceFor(s.of, s));
  assert.ok(spaces.size >= 4, 'signs, tags, and desks of two sizes');
  for (const [which, space] of spaces) for (const name of NAMES) {
    const { size, lines } = fit(name, space, measure);
    assert.equal(lines.join('').replaceAll(' ', ''), name.replaceAll(' ', ''), `all of ${name}`);
    assert.ok(size >= 6 && size <= space.size, `${name} is ${size} on a ${which}`);
    assert.ok(lines.every((l) => measure(l) * size <= space.width + 1e-9) && lines.length * size <= space.height + 1e-9, `${name} fits on a ${which}: ${lines.length} lines of ${size}`);
  }
});

test('a word is only split when nothing else helps, and short names stay big', () => {
  const desk = spaceFor('desk', { w: 96, h: 26 });
  assert.deepEqual(fit('Office Manager', desk, measure).lines, ['Office', 'Manager']); assert.deepEqual(fit('Orchestrator', desk, measure).lines, ['Orchestrator']); assert.deepEqual(fit('Documentation Writer', desk, measure).lines, ['Documentation', 'Writer']); assert.equal(fit('Pam', desk, measure).size, desk.size);
});

test('the owner\'s name isn\'t said twice in their own wing', () => {
  assert.equal(inWing("Dylan's Office Manager", 'Dylan'), 'Office Manager'); assert.equal(inWing("dylan's Coder", 'Dylan'), 'Coder'); assert.equal(inWing("Rob's Coder", 'Dylan'), "Rob's Coder"); assert.equal(inWing("Dylan's ", 'Dylan'), "Dylan's "); assert.equal(inWing('Michael', 'Dylan'), 'Michael');
});
