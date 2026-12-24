import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../hub/store.js';
import { Projects } from '../hub/projects.js';
import { startHub } from '../hub/main.js';
import { KEEP, copyOffice, dailyBackup, holdOffice, listBackups, restoreOffice, startBackups } from '../hub/backup.js';
import { TOKEN, tempFolder, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const DAY = 86_400_000;
const ADMIN = fileURLToPath(new URL('../hub/admin.js', import.meta.url));
const admin = (folder, args, input) => { const r = spawnSync(process.execPath, [ADMIN, ...args], { env: { ...process.env, DATA_DIR: folder, PUBLIC_URL: 'http://127.0.0.1:4170' }, input }); return { code: r.status, out: r.stdout, text: `${r.stdout}${r.stderr}` }; };
function office(t) {
  const folder = tempFolder(t), clock = { now: Date.UTC(2027, 0, 1, 12) }, store = new Store(folder, () => clock.now);
  const dylan = store.addMember({ name: 'Dylan', role: 'admin' }), riley = store.addMember({ name: 'Riley' });
  const projects = new Projects(store), trip = projects.makeProject(dylan, { name: 'Trip page', kind: 'code', people: ['Riley'] });
  projects.makeCard(dylan, trip, { title: 'Packing list' });
  return { folder, clock, store, dylan, riley };
}

test('one copy a day, the last fourteen kept, and other copies left alone', (t) => {
  const { folder, clock, store } = office(t); t.after(() => store.close());
  assert.equal(dailyBackup(store, folder), 'office-2027-01-01.db');
  assert.equal(dailyBackup(store, folder), null, 'only one a day');
  writeFileSync(join(folder, 'backups', 'before-restore-20260101t000000.db'), 'x');
  for (let i = 0; i < 20; i++) { clock.now += DAY; dailyBackup(store, folder); }
  const daily = listBackups(folder).filter((f) => f.startsWith('office-'));
  assert.equal(daily.length, KEEP); assert.equal(daily[0], 'office-2027-01-08.db'); assert.equal(daily.at(-1), 'office-2027-01-21.db');
  assert.ok(listBackups(folder).includes('before-restore-20260101t000000.db'));
  if (process.platform !== 'win32') { assert.equal(statSync(join(folder, 'backups', daily[0])).mode & 0o077, 0); assert.equal(statSync(join(folder, 'backups')).mode & 0o077, 0); }
});

test('a copy has the people and cards, but no way in', (t) => {
  const { folder, store, dylan } = office(t), file = join(folder, 'copy.db');
  store.makeSession(dylan.id); store.makeCode('floor', { memberId: dylan.id });
  copyOffice(store, file); store.close();
  const raw = new DatabaseSync(file); // looked at directly, because restoring clears these too
  for (const table of ['session', 'code']) assert.equal(raw.prepare(`SELECT count(*) n FROM ${table}`).get().n, 0, `${table} in the copy`);
  raw.close();
  const again = tempFolder(t); restoreOffice(again, readFileSync(file));
  const back = new Store(again); t.after(() => back.close());
  assert.deepEqual(back.members().map((m) => m.name), ['Dylan', 'Riley']);
  assert.equal(new Projects(back).view(back.memberByName('Riley'))[0].cards[0].title, 'Packing list');
  for (const table of ['session', 'code']) assert.equal(back.db.prepare(`SELECT count(*) n FROM ${table}`).get().n, 0, table);
});

test('restoring says who can get in again, who is missing, and keeps what was there', (t) => {
  const { folder, store, riley } = office(t);
  dailyBackup(store, folder); store.makeSession(store.memberByName('Dylan').id);
  store.removeMember(riley.id); store.addMember({ name: 'Rob' }); store.close();
  const result = admin(folder, ['restore', 'office-2027-01-01.db']);
  assert.equal(result.code, 0, result.text);
  assert.match(result.text, /CHECK THIS: Riley can get in again/); assert.match(result.text, /need a new invite: Rob\./);
  const now = new Store(folder); assert.deepEqual(now.members().map((m) => m.name), ['Dylan', 'Riley']); now.close();
  const kept = listBackups(folder).find((f) => f.startsWith('before-restore-')); assert.ok(kept);
  assert.equal(admin(folder, ['restore', kept]).code, 0);
  const undone = new Store(folder); assert.deepEqual(undone.members().map((m) => m.name), ['Dylan', 'Rob']); undone.close();
});

test('a bad copy changes nothing, and a damaged office can still be replaced', (t) => {
  const { folder, store } = office(t); dailyBackup(store, folder); store.close();
  const live = join(folder, 'office.db'), before = readFileSync(live), good = readFileSync(join(folder, 'backups', 'office-2027-01-01.db'));
  // Only the cards are damaged, so everything else still opens and reads as normal.
  const look = new DatabaseSync(join(folder, 'backups', 'office-2027-01-01.db')), page = look.prepare("SELECT rootpage p FROM sqlite_master WHERE name = 'card'").get().p, size = look.prepare('PRAGMA page_size').get().page_size; look.close();
  const torn = Buffer.from(good); torn.fill(7, (page - 1) * size, page * size);
  for (const bytes of [Buffer.from('hello'), Buffer.alloc(0), torn]) { const r = admin(folder, ['restore', '-'], bytes); assert.equal(r.code, 1); assert.match(r.text, /damaged, or is not a copy/); }
  assert.match(admin(folder, ['restore', '../office.db']).text, /no saved copy called/);
  assert.deepEqual(readFileSync(live), before);
  assert.ok(!readdirSync(folder).some((f) => f.includes('.part')));
  writeFileSync(live, Buffer.from('ruined ruined ruined ruined'));
  assert.equal(admin(folder, ['restore', 'office-2027-01-01.db']).code, 0);
  assert.ok(listBackups(folder).some((f) => f.startsWith('damaged-')));
  const now = new Store(folder); assert.equal(now.members().length, 2); now.close();
});

test('the hub makes a copy when it starts, and nothing else can take its data while it runs', async (t) => {
  const { hub, folder } = await testHub(t);
  hub.store.addMember({ name: 'Dylan', role: 'admin' });
  assert.equal(listBackups(folder).length, 1);
  assert.match(admin(folder, ['restore', listBackups(folder)[0]]).text, /already running/);
  await assert.rejects(startHub({ officeName: 'O', host: '127.0.0.1', port: 0, publicUrl: 'http://127.0.0.1', dataFolder: folder, token: null }, { log() {} }), /already running/);
  assert.match(admin(folder, ['list']).text, /Dylan \(runs the office\)/, 'everyday commands still work');
  const copy = admin(folder, ['copy']); assert.equal(copy.out.subarray(0, 15).toString(), 'SQLite format 3');
  assert.ok(!readdirSync(folder).some((f) => f.startsWith('copy-')));
  await hub.stop(); hub.stop = async () => {};
  holdOffice(folder)();
});

test('a hub that cannot start lets go of the data', async (t) => {
  const { hub } = await testHub(t), folder = tempFolder(t);
  await assert.rejects(startHub({ officeName: 'O', host: '127.0.0.1', port: hub.port, publicUrl: 'http://127.0.0.1', dataFolder: folder, token: null }, { log() {} }), { code: 'EADDRINUSE' });
  holdOffice(folder)();
});

test('when copies fail, whoever runs the office hears about it once', async (t) => {
  const tg = await fakeTelegram(t), { hub, logs, folder } = await testHub(t, { token: TOKEN, telegramBase: tg.base });
  hub.store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 });
  await until(() => logs.some((l) => l.includes('listening')));
  rmSync(join(folder, 'backups'), { recursive: true }); writeFileSync(join(folder, 'backups'), 'in the way');
  hub.backups.look(); hub.backups.look(); await tg.settled();
  assert.equal(tg.said(10).filter((s) => s.includes("couldn't save today's copy")).length, 1);
  rmSync(join(folder, 'backups')); hub.backups.look(); assert.ok(existsSync(join(folder, 'backups')));
  rmSync(join(folder, 'backups'), { recursive: true }); writeFileSync(join(folder, 'backups'), 'again');
  hub.backups.look(); await tg.settled();
  assert.equal(tg.said(10).filter((s) => s.includes("couldn't save")).length, 2, 'and again if it breaks again later');
});

test('a warning that reached nobody is tried again', (t) => {
  const { folder, store } = office(t); t.after(() => store.close());
  mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, 'backups'), 'in the way');
  let tries = 0; const b = startBackups({ store, folder, log() {}, onTrouble: () => ++tries > 1 }); t.after(() => b.stop());
  b.look(); b.look(); assert.equal(tries, 2);
});

test('a wrongly confirmed GitHub account can be forgotten, and only that one', (t) => {
  const { folder, store, dylan, riley } = office(t); t.after(() => store.close());
  for (const [login, m] of [['somebody-else', riley], ['dylan-hub', dylan]]) store.sql('INSERT INTO github (login, member_id) VALUES (?, ?)').run(login, m.id);
  assert.match(admin(folder, ['forget']).text, /Say whose GitHub account/); assert.match(admin(folder, ['forget', 'Riley']).text, /^Forgotten: somebody-else\. The bot asks Riley again/);
  assert.deepEqual(store.sql('SELECT login FROM github').all().map((g) => g.login), ['dylan-hub']); assert.match(admin(folder, ['forget', 'Riley']).text, /don't have a GitHub account for Riley/);
});
