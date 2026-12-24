// People who join the office are added to the projects that have everybody in them, and only to those.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const REPO = 'https://github.com/someone/trip';
async function office(t) {
  const tg = await fakeTelegram(t), { hub, url, logs, folder } = await testHub(t, { token: TOKEN, telegramBase: tg.base, get: async () => ({ ok: true, status: 200, json: async () => [], text: async () => '' }) }); await until(() => hub.pulls.timer);
  const { store, projects, jobs, floor } = hub, [dylan, rob] = [['Dylan', 10, 'admin'], ['Rob', 20]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) })), quiet = async () => { await tg.settled(); await new Promise((r) => setTimeout(r, 80)); await tg.settled(); };
  const texts = async (who) => { await quiet(); return tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === who); }, buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data), press = async (who, data) => { tg.press(tg.person(who, 'x'), data); await quiet(); };
  /** Someone asks for a place, and Dylan lets them in. */
  const joins = async (id, name) => { const r = store.makeRequest({ telegramId: id, shownName: name, name }); await press(10, `join:yes:${r.id}`); return store.memberByName(name); }, sees = (who) => projects.view(who).map((p) => p.name);
  const make = (name, more) => projects.makeProject(dylan, { name, kind: 'code', repo: null, ...more });
  return { tg, hub, url, logs, folder, store, projects, jobs, floor, dylan, rob, texts, buttons, press, joins, sees, make };
}

test('someone new is in every project that has everybody in it, and in no other', async (t) => {
  const o = await office(t); o.make('Trip', { repo: REPO, people: ['Rob'] }); o.make('Gift', { people: [] }); const club = o.make('Club', { people: ['Rob'] }); o.projects.changeProject(o.dylan, club, { action: 'everybody', on: false }); const closed = o.make('Old', { people: ['Rob'] }); o.projects.changeProject(o.dylan, closed, { action: 'close' });
  const told = []; o.projects.on('change', (ids) => told.push(...ids)); const riley = await o.joins(30, 'Riley'); assert.deepEqual(o.sees(riley), ['Trip']); assert.ok(told.includes(o.rob.id), 'open pages show it');
  assert.ok((await o.texts(30)).some((m) => /You can already see Trip: send \/board\./.test(m.text))); assert.ok(!(await o.texts(30)).some((m) => /Gift|Club/.test(m.text)), 'the others stay hidden'); assert.ok(o.tg.calls.some((c) => c.method === 'editMessageText' && /Riley is in[\s\S]*I also added them to Trip\./.test(c.text)));
  o.projects.changeProject(o.dylan, 1, { action: 'drop', person: 'Riley' }); assert.deepEqual(o.sees(await o.joins(40, 'Tess')), [], 'the lead took someone out, so not everybody is in it any more');
});

test('the lead says that everybody is in it, or not', async (t) => {
  const o = await office(t), gift = o.make('Gift', { people: [] }), see = (who) => o.projects.view(who).find((p) => p.id === gift); assert.equal(see(o.dylan).everybody, false); assert.throws(() => o.projects.changeProject(o.rob, gift, { action: 'everybody', on: true })); assert.throws(() => o.projects.changeProject(o.dylan, gift, { action: 'everybody' }), /Say if/);
  o.projects.changeProject(o.dylan, gift, { action: 'everybody', on: true }); assert.equal(see(o.rob).everybody, true); assert.match((await o.texts(20)).at(-1).text, /^Dylan added you to Gift\./); assert.ok(o.sees(await o.joins(30, 'Riley')).includes('Gift'));
  o.projects.changeProject(o.dylan, gift, { action: 'everybody', on: false }); assert.ok(o.sees(o.rob).includes('Gift'), 'nobody is taken out'); assert.deepEqual(o.sees(await o.joins(40, 'Tess')), []);
  o.make('Picnic', { everybody: true, people: [] }); assert.ok([o.rob, o.store.memberByName('Tess')].every((m) => o.sees(m).includes('Picnic')), 'Everybody in the form is enough');
});

test('an office from before this catches up once', async (t) => {
  const o = await office(t), real = o.store.now; let ahead = 0; o.store.now = () => real() + ahead; o.make('Trip', { repo: REPO, people: ['Rob'] }); o.make('Gift', { people: [] }); ahead = 1000; const riley = o.store.addMember({ name: 'Riley', telegramId: 30 }); ahead = 2000; o.make('Pair', { people: ['Rob'] });
  assert.deepEqual(o.projects.catchUp(), [], 'only at the start of a new version'); o.store.setSetting('everybody_in', null); const done = o.projects.catchUp(); assert.deepEqual(done.map((d) => [d.project, d.lead.name, d.members.map((m) => m.name)]), [['Trip', 'Dylan', ['Riley']]], 'Riley was there when Pair was made, so that was a choice'); assert.deepEqual(o.sees(riley), ['Trip']);
  const m = (await o.texts(30)).at(-1); assert.match(m.text, /^You're in Trip now, like everybody in the office\.\n\nTo get set up, tap the button/); assert.deepEqual(o.buttons(m), ['send:setup:1']); assert.deepEqual(o.projects.catchUp(), []);
  o.store.setSetting('everybody_in', null); ahead = 3000; o.store.addMember({ name: 'Tess', telegramId: 40 }); ahead = 4000; o.projects.changeProject(o.dylan, 1, { action: 'drop', person: 'Riley' }); o.projects.changeProject(o.dylan, 1, { action: 'add', person: 'Tess' }); assert.deepEqual(o.projects.catchUp(), [], 'its lead picked who of the new people is in');
});

test('a new friend can get set up for those projects as soon as their computer is there', async (t) => {
  const o = await office(t); o.make('Trip', { repo: REPO, people: ['Rob'] }); o.make('Plan', { people: ['Rob'] }); const riley = await o.joins(30, 'Riley'), key = () => generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), before = (await o.texts(30)).length;
  const connect = async () => { const r = await fetch(`${o.url}/api/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: o.store.makeCode('computer', { memberId: riley.id }), publicKey: key(), version: '0.8.0' }) }); assert.equal(r.status, 200, await r.text()); }; await connect(); o.projects.makeProject(o.dylan, { name: 'Later', kind: 'code', repo: REPO, people: ['Riley'] }); await o.texts(30); const later = 1; o.jobs.setUps(); assert.equal((await o.texts(30)).length, before + later, 'not before it has said something');
  const beat = () => { const pc = o.store.computerOf(riley.id); o.jobs.heard(pc, 'yes', true, true); o.floor.report(pc.id, { app: 'open', agents: [{ name: 'Kim', boss: true, role: '', state: 'idle' }] }); return pc; }; const pc = beat(); o.jobs.setUps(); o.jobs.setUps();
  const m = (await o.texts(30)).at(-1); assert.equal((await o.texts(30)).length, before + later + 1, 'once'); assert.match(m.text, /^Your computer is connected, so you can get set up for Trip\. Tap the button/, 'Plan has no files anywhere, and Later sent its own message'); assert.deepEqual(o.buttons(m), ['send:setup:1']); await o.press(30, 'send:setup:1'); assert.equal(o.jobs.next(pc.id).title, 'Set me up to work on Trip');
  await connect(); beat(); const n = (await o.texts(30)).length; o.jobs.setUps(); assert.equal((await o.texts(30)).length, n, 'a new computer later is something else');
});
