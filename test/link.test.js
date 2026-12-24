import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkHub, readOffice, stateOf } from '../link/office.mjs';
import { PRIVATE, pretendOffice } from '../demo/pretend.js';
import { tempFolder } from './helpers.js';

const AGENTS = [{ id: 'god', name: 'Michael', role: 'orchestrator', boss: true }, { id: 'c1', name: 'Coder', role: 'builds' }, { id: 'x9', name: 'Taxes', role: 'private money things' }];

test('only picked agents are read, and only four facts about each', (t) => {
  const office = pretendOffice(tempFolder(t), AGENTS), got = readOffice(office.folder, ['god', 'c1']);
  assert.deepEqual(got, { app: 'open', agents: [{ name: 'Michael', role: 'orchestrator', boss: true, state: 'working' }, { name: 'Coder', role: 'builds', boss: false, state: 'working' }] });
  const text = JSON.stringify(got);
  for (const secret of [...PRIVATE, 'Taxes', 'private money', 'x9', 'c1']) assert.ok(!text.includes(String(secret)), `${secret} got out`);
});

test('nothing is shared until something is picked', (t) => {
  assert.deepEqual(readOffice(pretendOffice(tempFolder(t), AGENTS).folder, []), { app: 'open', agents: [] });
});

test('working, idle, stuck, asleep and unknown', () => {
  const is = (agent, age) => stateOf({ status: 'idle', sleeping: false, breaker: 'healthy', lastActiveSecAgo: 5, ...agent }, age);
  assert.equal(is({}), 'working');
  assert.equal(is({ lastActiveSecAgo: 61 }), 'idle');
  assert.equal(is({ lastActiveSecAgo: 55 }, 8), 'idle', 'counts how old the file is');
  assert.equal(is({ lastActiveSecAgo: null }), 'unknown', 'not a Claude Code agent, or not started');
  assert.equal(is({ breaker: 'steering' }), 'stuck');
  assert.equal(is({ sleeping: true, breaker: 'stopped' }), 'asleep');
});

test('an app that is closed, missing or changed is reported, not guessed at', (t) => {
  const folder = tempFolder(t), office = pretendOffice(folder, AGENTS), file = join(office.folder, 'hive', 'fleet.json');
  office.write({ age: 62 });
  assert.equal(readOffice(office.folder, ['c1']).app, 'open', 'a quiet 0.6.6 office saves its list only about once a minute');
  office.write({ age: 76 });
  assert.deepEqual(readOffice(office.folder, ['c1']), { app: 'closed', agents: [] });
  for (const odd of ['', '{"ts":1', 'null', '[]', '{"agents":[]}', `{"ts":${Date.now()},"agents":{"c1":{}}}`, `{"ts":${Date.now()},"agents":[{"id":1}]}`]) {
    writeFileSync(file, odd);
    assert.deepEqual(readOffice(office.folder, ['c1']), { app: 'unreadable', agents: [] }, odd);
  }
  rmSync(file);
  assert.equal(readOffice(office.folder, ['c1']).app, 'closed');
  mkdirSync(join(folder, 'empty'));
  assert.equal(readOffice(join(folder, 'empty'), []).app, 'closed');
});

test('the link refuses hub addresses that are neither private nor encrypted', () => {
  for (const good of ['http://127.0.0.1:4170', 'http://localhost:1', 'http://100.101.2.3:4170', 'http://hub.tail1234.ts.net:4170', 'http://192.168.1.5', 'https://office.example.com']) assert.ok(checkHub(`${good}/some/path`).startsWith('http'));
  for (const bad of ['http://office.example.com', 'http://8.8.8.8', 'http://100.200.1.1', 'http://127.0.0.1.evil.com', 'ftp://127.0.0.1', 'not an address', 'http://evil.com/?x=.ts.net']) assert.throws(() => checkHub(bad), Error, bad);
});

test('the office manager\'s temps are counted without their names, and only if the manager is shared', (t) => {
  const office = pretendOffice(tempFolder(t), [{ ...AGENTS[0], quiet: 500 }, AGENTS[1], { id: 'worker-1', name: 'Tax return helper', role: 'temp' }, { id: 'worker-2', name: 'Doctor letters', role: 'temp', quiet: 300 }]);
  const got = readOffice(office.folder, ['god']); assert.deepEqual(got.agents.map((a) => `${a.name}, ${a.role}, ${a.state}`), ['Michael, orchestrator, idle', 'Temp, helps Michael, working', 'Temp 2, helps Michael, idle']); assert.doesNotMatch(JSON.stringify(got), /Tax|Doctor|worker-/);
  assert.deepEqual(readOffice(office.folder, ['c1']).agents.map((a) => a.name), ['Coder']); assert.deepEqual(readOffice(office.folder, [], { everything: true }).agents.map((a) => a.id), ['god', 'c1'], 'a temp can\'t be picked to share');
});
