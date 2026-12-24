// Names on the Floor are always there in full, whatever their length.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fit, inWing } from '../hub/public/art.js';

const measure = (text) => [...text].length * .55; // about as wide as the real letters

test('a name wraps and shrinks until all of it fits', () => {
  const spaces = [{ width: 29, height: 10.6, size: 5.8 }, { width: 33, height: 10.4, size: 5.2 }, { width: 72, height: 12, size: 9.2 }];
  for (const name of ['Bo', 'Office Manager', 'Wren Ashdown', "Dylan's Office Manager", 'Bartholomew Featherstone', 'ABCDEFGHIJKLMNOPQRSTUVWX', 'W', "Bartholomew Featherston's wing"]) for (const space of spaces) {
    const { size, lines } = fit(name, space, measure); assert.equal(lines.join('').replaceAll(' ', ''), name.replaceAll(' ', ''), name); assert.ok(size >= 3 && size <= space.size);
    if (name.length <= 24) assert.ok(lines.every((l) => measure(l) * size <= space.width + 1e-9) && lines.length * size <= space.height + 1e-9, `${name} fits in ${JSON.stringify(space)}`);
  }
  assert.deepEqual(fit('Office Manager', spaces[0], measure).lines, ['Office', 'Manager']); assert.deepEqual(fit('Orchestrator', spaces[0], measure).lines, ['Orchestrator'], 'a word is only split when nothing else helps'); assert.equal(fit('Pam', spaces[0], measure).size, 5.8, 'short names stay as big as they were');
});

test('the owner\'s name isn\'t said twice in their own wing', () => {
  assert.equal(inWing("Dylan's Office Manager", 'Dylan'), 'Office Manager'); assert.equal(inWing("dylan's Coder", 'Dylan'), 'Coder'); assert.equal(inWing("Rob's Coder", 'Dylan'), "Rob's Coder"); assert.equal(inWing("Dylan's ", 'Dylan'), "Dylan's "); assert.equal(inWing('Michael', 'Dylan'), 'Michael');
});
