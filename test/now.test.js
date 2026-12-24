// What the Floor says about each card: a few words at a glance, and the details, only for the people in that project.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nowLine } from '../hub/jobs.js';
import { nowOn, stepOf } from '../hub/next.js';
import { progressHelp } from '../hub/setup.js';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

test('a Now line is short, isn\'t a question, and loses anything private', () => {
  assert.equal(nowLine('Now: testing the login button.'), 'testing the login button'); assert.equal(nowLine('  now:   two   spaces \n'), 'two spaces');
  for (const other of ['Should it be blue?', 'Now: should it be blue?', 'Now: done.\nI need your OK for the next part.', 'Know: x', `Now: ${'x '.repeat(200)}`, 'Now it works', 'Now:']) assert.equal(nowLine(other), null, other);
  assert.equal(nowLine('Now: reading C:\\Users\\Dylan\\plans.txt again'), 'reading a folder again'); assert.equal(nowLine('Now: copying /home/rob/secret/x and ~/a/b'), 'copying a folder and a folder'); assert.equal(nowLine('Now: fixing and/or 3/4 at 10:30'), 'fixing and/or 3/4 at 10:30');
  assert.equal(nowLine('Now: mail to a.b@example.com'), 'mail to an address'); assert.equal(nowLine(`Now: key ghp_${'a1'.repeat(18)} works`), 'key a code works'); const long = nowLine(`Now: ${'word '.repeat(40)}`); assert.ok(long.length <= 121 && long.endsWith('word…'));
});

test('what it says at each step', () => {
  const on = () => undefined, c = { id: 5, number: 5, note: 'After: 1.', state: 'doing', agent: 'Pam', given: 1 }, cards = [{ id: 1, number: 1, state: 'doing' }, c], say = (plan, more = {}) => nowOn({ ...c, ...more.card }, { cards, owner: 'Rob', on, plan, ...more })?.text;
  assert.equal(say(null, { card: { given: null } }), 'waiting for Rob to pass it on'); assert.equal(say(null), 'getting started'); assert.equal(say({ text: '' }), 'writing a plan'); assert.equal(say({ text: 'P' }), 'waiting for Rob to OK the plan'); assert.equal(say({ text: 'P', answered: 1 }), 'changing the plan');
  const ok = { text: 'P', ok: 1, answered: 1 }, note = { text: 'x', added: 9 }; assert.equal(say(ok), 'waiting for card 1'); assert.equal(say(ok, { cards: [c] }), 'building it'); assert.equal(say(ok, { cards: [c], on: () => 'draft' }), 'finishing it'); assert.equal(say(ok, { note }), 'x'); assert.equal(say({ ...ok, answered: 0 }, { note }), 'waiting for an answer from Rob', 'a question comes before an older line');
  assert.equal(say(null, { card: { agent: null } }), 'Rob is doing this one'); assert.equal(say(null, { card: { state: 'checking' } }), undefined); assert.equal(say(null, { card: { state: 'checking' }, read: 'clash' }), 'fixing a clash with newer work');
  assert.equal(nowOn(c, { cards, owner: 'Rob', on, plan: ok, note: { text: 'Waiting for card 1', added: 9 } }).busy, false); assert.deepEqual([[{ state: 'doing', agent: 'P' }, null], [{ state: 'doing', agent: 'P' }, { text: 'P' }], [{ state: 'doing', agent: 'P' }, ok], [{ state: 'doing', agent: null }], [{ state: 'checking' }], [{ state: 'done' }]].map(([x, p]) => stepOf(x, p)), [0, 1, 2, 2, 3, 4]);
});

async function office(t) {
  const A = 'a'.repeat(40), g = { list: [] }, tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base, get: async (url) => ({ ok: true, status: 200, json: async () => (url.includes('/actions/') ? { workflow_runs: [] } : g.list), text: async () => '+1\n' }) }); await until(() => hub.pulls.timer);
  const { store, projects, jobs, floor } = hub, [dylan, rob, tess] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Tess', 30]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) }));
  store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(rob.id, 'k', 1); store.sql('INSERT INTO github VALUES (?, ?)').run('rob-hub', rob.id); const pc = store.computerOf(rob.id); jobs.heard(pc, 'yes', true, true); floor.report(pc.id, { app: 'open', agents: [{ name: 'Pam', boss: false, role: '', state: 'working' }] });
  const id = projects.makeProject(dylan, { name: 'Trip page', kind: 'code', repo: 'https://github.com/someone/trip', people: ['Rob'] }); projects.makeCard(dylan, id, { title: 'Photos', note: 'Big ones.' }); const card = projects.view(dylan)[0].cards[0].id, see = (who) => projects.view(who)[0]?.cards[0];
  projects.changeCard(rob, card, { action: 'take', agent: 'Pam' }); jobs.answer(pc.id, jobs.next(pc.id).id, 'given'); const job = store.sql('SELECT job FROM plan WHERE card_id = ?').get(card).job, says = (text) => jobs.word(pc, job, text), chat = async (who) => { await tg.settled(); return tg.said(who).length; };
  return { A, g, tg, hub, logs, store, projects, jobs, dylan, rob, tess, pc, id, card, see, job, says, chat, okay: () => store.sql('UPDATE plan SET ok = 1, answered = 1 WHERE card_id = ?').run(card) };
}

test('lines go to the project\'s Floor and to nobody\'s chat, and the plan stays with its owner', async (t) => {
  const o = await office(t); o.says('First a strip, then big ones.'); assert.equal(o.see(o.dylan).now.text, 'waiting for Rob to OK the plan'); assert.equal(o.see(o.rob).plan, undefined, 'not before the OK'); o.okay(); const before = [await o.chat(10), await o.chat(20)];
  let told = 0; o.projects.on('change', () => { told += 1; }); o.says('Now: adding the strip'); o.says('Now: adding the strip'); o.says('Now: testing C:\\Users\\Rob\\x on a phone'); assert.deepEqual([await o.chat(10), await o.chat(20)], before);
  const c = o.see(o.dylan); assert.equal(c.now.text, 'testing a folder on a phone'); assert.equal(typeof c.now.at, 'number'); assert.deepEqual(c.notes.map((n) => n.text), ['testing a folder on a phone', 'adding the strip']); assert.equal(c.step, 2); assert.match(c.next.text, /Latest from Rob's Pam: testing a folder on a phone\./);
  assert.equal(c.plan, undefined); assert.equal(o.see(o.rob).plan, 'First a strip, then big ones.'); assert.deepEqual(o.projects.view(o.tess), [], 'not in the project'); assert.ok(!JSON.stringify(o.hub.floor.snapshot()).includes('phone'), 'and not in what everyone gets');
  o.says('Is a phone enough?'); assert.equal(await o.chat(20), before[1] + 1, 'a question still goes to its owner'); assert.equal(o.see(o.dylan).now.text, 'waiting for an answer from Rob'); for (let i = 0; i < 30; i++) o.says(`Now: step ${i}`); assert.equal(o.store.sql('SELECT count(*) AS n FROM progress').get().n, 20); assert.equal(o.see(o.dylan).now.text, 'waiting for an answer from Rob', 'and stays open until it is answered');
  o.projects.changeCard(o.rob, o.card, { action: 'put-back' }); assert.equal(o.see(o.dylan).now, null); assert.deepEqual(o.see(o.dylan).notes, []); o.says('Now: too late'); o.projects.changeCard(o.rob, o.card, { action: 'take', agent: 'Pam' }); assert.deepEqual(o.see(o.dylan).notes, [], 'a new start');
});

test('older programs get asked once, for a card that was approved', async (t) => {
  const o = await office(t), chat = await o.chat(20); o.jobs.progress(o.rob, o.pc); assert.equal(o.jobs.next(o.pc.id), null, 'not before a plan is approved'); o.says('P'); o.okay(); o.jobs.progress(o.rob, o.pc);
  const letter = o.jobs.next(o.pc.id); assert.deepEqual([letter.kind, letter.about, letter.ok, letter.text], ['answer', o.job, false, progressHelp]); assert.ok(progressHelp.length < 1500); o.jobs.answer(o.pc.id, letter.id, 'given'); o.jobs.progress(o.rob, o.pc); assert.equal(o.jobs.next(o.pc.id), null); assert.equal(await o.chat(20), chat + 1, 'only the plan'); assert.ok(o.logs.some((l) => l === 'Asked Pam to say how its cards are going.'));
});

test('the details link to the work on GitHub, and say when it last changed', async (t) => {
  const o = await office(t); assert.equal(o.see(o.dylan).work, null); o.g.list = [{ number: 7, state: 'open', merged_at: null, draft: true, title: 'x', body: '', updated_at: '2026-12-24T03:00:00Z', head: { ref: 'card-1-photos', sha: o.A }, base: { ref: 'main', repo: { default_branch: 'main' } }, user: { login: 'rob-hub' } }];
  await o.hub.pulls.look(); assert.deepEqual(o.see(o.dylan).work, { url: 'https://github.com/someone/trip/pull/7', at: Date.UTC(2026, 11, 24, 3), version: null }); o.hub.pulls.merged(o.id, 1); assert.equal(o.see(o.dylan).work.url, 'https://github.com/someone/trip/pull/7');
});
