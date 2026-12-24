// The whole path as friends will use it: the real hub, the real link run from the command line, and a stand-in Telegram.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRIVATE, pretendOffice } from '../demo/pretend.js';
import { TOKEN, tempFolder, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const LINK = fileURLToPath(new URL('../link/office.mjs', import.meta.url));

test('invite, join, share, watch and leave, with a wing going live well inside ten seconds', { timeout: 50_000 }, async (t) => {
  const tg = await fakeTelegram(t), env = await testHub(t, { token: TOKEN, telegramBase: tg.base }), { hub, url } = env, temp = tempFolder(t);
  await until(() => env.logs.some((l) => l.includes('listening')));
  const dylan = tg.person(10, 'Dylan'), group = { id: -500, type: 'group' };
  hub.store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 });
  tg.move(dylan, group, 'member'); await tg.settled();
  const riley = hub.store.addMember({ name: 'Riley', telegramId: 20 });
  const app = pretendOffice(temp, [{ id: 'g', name: 'Michael', role: 'orchestrator', boss: true }, { id: 'c', name: 'Coder', role: 'builds', quiet: 300 }, { id: 'z', name: 'Diary', role: 'private' }]);

  const env2 = { ...process.env, OFFICE_DIR: join(temp, 'link') };
  const run = (...args) => { const p = spawn(process.execPath, [LINK, ...args], { env: env2 }); let out = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; }); return { p, text: () => out, done: new Promise((done) => p.on('close', (code) => done({ code, out }))) }; };
  const code = hub.store.makeCode('computer', { memberId: riley.id });
  const join1 = await run('join', url, code, '--app', app.folder).done;
  assert.equal(join1.code, 0, join1.out); assert.match(join1.out, /You're in Test office as Riley/);
  if (process.platform !== 'win32') assert.equal(statSync(join(temp, 'link', 'office.json')).mode & 0o077, 0, 'the key file is private');
  assert.equal((await run('share', '--agents', 'coder, michael').done).code, 0);
  assert.match((await run('share', '--agents', 'nobody').done).out, /No agent called nobody/);

  const began = Date.now(), live = run('run');
  t.after(() => live.p.kill('SIGKILL'));
  const wing = () => hub.floor.snapshot().wings[1];
  await until(() => wing().computer === 'online');
  assert.ok(Date.now() - began < 3000);
  assert.deepEqual(wing().agents.map((a) => `${a.name} ${a.state}`), ['Michael working', 'Coder idle']);
  const text = JSON.stringify(hub.floor.snapshot());
  for (const secret of [...PRIVATE, 'Diary']) assert.ok(!text.includes(String(secret)), `${secret} got out`);

  app.agents[1].quiet = 1; app.write();
  const changed = Date.now(); await until(() => wing().agents[1].state === 'working');
  assert.ok(Date.now() - changed < 2500, 'a change on the computer shows quickly');
  await tg.settled(); assert.ok(tg.said(-500).includes("Riley's wing is open."));
  tg.write(dylan, '/status', group); await tg.settled();
  assert.equal(tg.said(-500).at(-1), '1 of 2 online\nDylan: no computer connected yet\nRiley: Michael working, Coder working');

  assert.equal((await run('share', '--none').done).code, 0);
  await until(() => wing().agents.length === 0);
  app.write({ age: 90 }); await until(() => wing().app === 'closed');

  live.p.kill('SIGTERM'); const { code: ending } = await live.done; if (process.platform !== 'win32') assert.equal(ending, 0); // Windows just ends it, so the hub notices a little later
  await until(() => wing().computer === 'offline', 15_000);

  const again = run('run'); await until(() => wing().computer === 'online');
  hub.store.removeMember(riley.id);
  const ended = await again.done;
  assert.equal(ended.code, 3); assert.match(ended.out, /no longer has access/);
  assert.equal((await run('leave').done).code, 0);
  assert.throws(() => readFileSync(join(temp, 'link', 'office.json')));
});

test('the link waits out a hub restart, and copes with a clock that is wrong', { timeout: 40_000 }, async (t) => {
  const { joinOffice, runLink, speaker, load } = await import('../link/office.mjs'), { startHub } = await import('../hub/main.js');
  const temp = tempFolder(t), app = pretendOffice(temp, [{ id: 'c', name: 'Coder', role: 'builds' }]), dir = join(temp, 'link'), said = [];
  const settings = { officeName: 'O', host: '127.0.0.1', port: 0, publicUrl: 'http://127.0.0.1', dataFolder: join(temp, 'hub'), token: null };
  let hub = await startHub(settings, { log() {} });
  const m = hub.store.addMember({ name: 'Rob' }), port = hub.port;
  await joinOffice({ hub: `http://127.0.0.1:${port}`, code: hub.store.makeCode('computer', { memberId: m.id }), appFolder: app.folder, dir });
  const stop = new AbortController(), running = runLink({ dir, signal: stop.signal, say: (s) => said.push(s) });
  await until(() => hub.floor.snapshot().online === 1);
  await hub.stop();
  await until(() => said.some((s) => s.startsWith("Can't reach the hub")), 8000);
  hub = await startHub({ ...settings, port }, { log() {} });
  t.after(() => hub.stop());
  await until(() => hub.floor.snapshot().online === 1, 12_000);
  assert.equal(said.filter((s) => s.startsWith("Can't")).length, 1, 'says it once, not over and over');
  stop.abort(); assert.equal(await running, 'stopped');

  for (const offset of [-3_600_000, 3_600_000, 90_000]) assert.deepEqual(await speaker({ ...load(dir), offset })('/api/status', { app: 'open', agents: [] }), { ok: true }, `clock off by ${offset}`);
  assert.deepEqual(await speaker(load(dir))('/api/status', { app: 'open', agents: [] }), { ok: true }, 'and back to normal');
});

test('a hub that forgets everyone for a while, as when it moves to a new server, gets its links back', { timeout: 40_000 }, async (t) => {
  const { joinOffice, runLink } = await import('../link/office.mjs'), { startHub } = await import('../hub/main.js');
  const temp = tempFolder(t), app = pretendOffice(temp, [{ id: 'c', name: 'Coder', role: 'builds' }]), dir = join(temp, 'link'), said = [];
  const settings = { officeName: 'O', host: '127.0.0.1', port: 0, publicUrl: 'http://127.0.0.1', dataFolder: join(temp, 'hub'), token: null };
  let hub = await startHub(settings, { log() {} });
  t.after(() => hub.stop());
  const port = hub.port, m = hub.store.addMember({ name: 'Rob' });
  await joinOffice({ hub: `http://127.0.0.1:${port}`, code: hub.store.makeCode('computer', { memberId: m.id }), appFolder: app.folder, dir });
  const stop = new AbortController(), running = runLink({ dir, signal: stop.signal, say: (s) => said.push(s) });
  await until(() => hub.floor.snapshot().online === 1);
  await hub.stop();
  hub = await startHub({ ...settings, port, dataFolder: join(temp, 'empty') }, { log() {} });
  await until(() => said.some((s) => s.startsWith("The hub doesn't know this computer")), 8000);
  await hub.stop();
  hub = await startHub({ ...settings, port }, { log() {} });
  await until(() => hub.floor.snapshot().online === 1, 12_000);
  stop.abort(); assert.equal(await running, 'stopped');
});
