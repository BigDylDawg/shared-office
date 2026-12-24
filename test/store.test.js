import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CODE_LIFE, OfficeError, Store, cleanName } from '../hub/store.js';
import { tempFolder } from './helpers.js';

const make = (t) => { let now = 1_700_000_000_000; const store = new Store(null, () => now); t.after(() => store.close()); return { store, later: (ms) => { now += ms; } }; };

test('a code works once, only for its own purpose, and runs out', (t) => {
  const { store, later } = make(t), m = store.addMember({ name: 'Dylan', role: 'admin' });
  const code = store.makeCode('computer', { memberId: m.id });
  assert.equal(store.takeCode('floor', code), null, 'wrong purpose');
  assert.equal(store.takeCode('computer', code.toLowerCase().replaceAll('-', ' ')).member_id, m.id, 'typed loosely still works');
  assert.equal(store.takeCode('computer', code), null, 'second use');
  const old = store.makeCode('computer', { memberId: m.id });
  later(CODE_LIFE.computer + 1);
  assert.equal(store.takeCode('computer', old), null, 'too old');
  for (const junk of [null, undefined, '', '%', {}, 5]) assert.equal(store.takeCode('computer', junk), null);
});

test('asking for a new code cancels the last one', (t) => {
  const { store } = make(t), m = store.addMember({ name: 'Dylan' });
  const first = store.makeCode('computer', { memberId: m.id }), second = store.makeCode('computer', { memberId: m.id });
  assert.equal(store.takeCode('computer', first), null);
  assert.ok(store.takeCode('computer', second));
});

test('removing someone ends their Telegram access, key, page sign-ins and codes together', (t) => {
  const { store } = make(t), m = store.addMember({ name: 'Riley', telegramId: 42 });
  const computer = store.addComputer({ memberId: m.id, publicKey: 'k', linkVersion: '1' });
  const { token } = store.makeSession(m.id), code = store.makeCode('computer', { memberId: m.id });
  assert.equal(store.sessionMember(token).name, 'Riley');
  store.removeMember(m.id);
  assert.equal(store.memberByTelegram(42), null);
  assert.equal(store.sessionMember(token), null);
  assert.equal(store.takeCode('computer', code), null);
  assert.notEqual(store.computer(computer.id).removed, null);
  assert.equal(store.addMember({ name: 'Riley', telegramId: 42 }).wing, m.wing, 'they can be invited back');
});

test('five wings, and names and Telegram accounts are not shared', (t) => {
  const { store } = make(t);
  ['A', 'B', 'C', 'D', 'E'].forEach((name, i) => assert.equal(store.addMember({ name, telegramId: i + 1 }).wing, i));
  assert.throws(() => store.addMember({ name: 'F' }), OfficeError);
  store.removeMember(store.memberByName('b').id);
  assert.throws(() => store.addMember({ name: 'c' }), /already a c/);
  assert.throws(() => store.addMember({ name: 'New', telegramId: 1 }), /already in the office/);
  assert.equal(store.addMember({ name: 'New' }).wing, 1, 'takes the free wing');
});

test('a second computer replaces the first, and the clock only moves forward', (t) => {
  const { store } = make(t), m = store.addMember({ name: 'Riley' });
  const one = store.addComputer({ memberId: m.id, publicKey: 'a', linkVersion: '1' });
  assert.equal(store.moveClock(one.id, 100), true);
  assert.equal(store.moveClock(one.id, 100), false);
  assert.equal(store.moveClock(one.id, 99), false);
  const two = store.addComputer({ memberId: m.id, publicKey: 'b', linkVersion: '1' });
  assert.equal(store.computerOf(m.id).id, two.id);
  assert.equal(store.moveClock(one.id, 200), false);
});

test('names lose anything that could be a link, a mention or code', () => {
  assert.equal(cleanName('  <b>@evil</b> https://x.y/z  '), 'bevilb httpsx.yz');
  assert.equal(cleanName('Zoë O\'Neil-Smith Jr.'), "Zoë O'Neil-Smith Jr.");
  assert.equal(cleanName('a\nb\u202Ec'), 'abc');
  assert.equal(cleanName({}).includes('['), false);
  assert.equal(cleanName('x'.repeat(99)).length, 24);
});

test('the database keeps only hashes of codes and sign-ins, and is private to this account', (t) => {
  const folder = tempFolder(t), store = new Store(folder), m = store.addMember({ name: 'Dylan' });
  const code = store.makeCode('floor', { memberId: m.id }).replaceAll('-', ''), { token } = store.makeSession(m.id);
  store.close();
  const bytes = readFileSync(join(folder, 'office.db')).toString('latin1');
  assert.ok(bytes.includes('Dylan'));
  assert.ok(!bytes.includes(code) && !bytes.includes(token));
  if (process.platform !== 'win32') assert.equal(statSync(join(folder, 'office.db')).mode & 0o077, 0);
});
