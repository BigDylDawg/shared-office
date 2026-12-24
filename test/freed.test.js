// A card that had to wait for others: its agent hears it when they are finished, and the Floor stops saying it's waiting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testHub } from './helpers.js';

async function office(t, note = 'After: 1 and 2. The rest.') {
  const { hub, logs } = await testHub(t), { store, projects, jobs, floor } = hub, dylan = store.addMember({ name: 'Dylan', role: 'admin' }), rob = store.addMember({ name: 'Rob' }), clock = { now: 1_800_000_000_000 }; store.now = () => clock.now;
  store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(dylan.id, 'k', 1); const pc = store.computerOf(dylan.id), here = (app = 'open') => { jobs.heard(pc, 'yes', true, true); floor.report(pc.id, { app, agents: app === 'open' ? [{ name: 'Pam', boss: true, role: '', state: 'idle' }] : [] }); }; here();
  const id = projects.makeProject(dylan, { name: 'Trip', kind: 'code', repo: null, people: ['Rob'] }); for (const [title, n] of [['One', ''], ['Two', ''], ['Three', note]]) projects.makeCard(dylan, id, { title, note: n });
  const gh = new Map(); projects.onGitHub = (p, c) => gh.get(c.number); hub.pulls.on = (p, c) => gh.get(c.number); const cards = projects.view(dylan)[0].cards.map((c) => c.id), see = () => projects.view(dylan)[0].cards[2];
  const finish = (i) => { clock.now += 60_000; projects.changeCard(rob, cards[i], { action: 'take' }); projects.changeCard(rob, cards[i], { action: 'ready' }); projects.changeCard(dylan, cards[i], { action: 'done' }); here(); };
  projects.changeCard(dylan, cards[2], { action: 'take', agent: 'Pam' }); jobs.answer(pc.id, jobs.next(pc.id).id, 'given'); const job = store.sql('SELECT job FROM plan').get().job, says = (text) => { clock.now += 1000; jobs.word(pc, job, text); }, okay = () => store.sql('UPDATE plan SET ok = 1, answered = 1').run();
  says('A plan.'); return { hub, logs, store, projects, jobs, pc, here, finish, see, says, okay, gh, clock, dylan, cards, next: () => { jobs.freed(); return jobs.next(pc.id); }, given: (j) => jobs.answer(pc.id, j.id, 'given') };
}

test('an agent hears once that the last card it waited for is finished', async (t) => {
  const o = await office(t); o.finish(0); o.finish(1); assert.equal(o.next(), null, 'not before its plan is approved'); o.okay(); o.projects.changeCard(o.dylan, o.cards[1], { action: 'reopen' }); assert.equal(o.next(), null, 'one is still open'); o.says('Now: waiting for card 2'); assert.equal(o.see().now.text, 'waiting for card 2');
  o.finish(1); assert.deepEqual([o.see().now.text, o.see().now.quiet], ['building it', 'approved, and next in line'], 'the old line is out of date'); assert.match(o.see().next.text, /^The plan is approved\. Dylan's Pam builds it next\.$/);
  const j = o.next(); assert.deepEqual([j.kind, j.agent, j.ok, j.first], ['answer', 'Pam', false, false]); assert.match(j.text, /^This card had to wait for card 1 \("One"\) and card 2 \("Two"\)\. They are finished now.*already said OK to your plan/); assert.equal(o.next().id, j.id, 'asked for again, it is the same letter'); o.given(j); assert.equal(o.next(), null); assert.ok(o.logs.includes('Told Pam that nothing is in the way of card 3 any more.'));
});

test('it waits for the app, and stays quiet when there is nothing to say', async (t) => {
  const away = await office(t); away.okay(); away.finish(0); away.finish(1); away.here('closed'); assert.equal(away.next(), null); away.here(); assert.ok(away.next(), 'it comes when the app is open again');
  const lost = await office(t); lost.okay(); lost.finish(0); lost.finish(1); lost.jobs.answer(lost.pc.id, lost.next().id, 'failed'); assert.ok(lost.next(), 'and again when it got lost');
  const merging = await office(t); merging.okay(); merging.finish(0); merging.finish(1); merging.gh.set(2, 'open'); assert.equal(merging.next(), null, 'good, but not merged yet'); merging.gh.set(2, 'merged'); assert.ok(merging.next());
  const busy = await office(t); busy.okay(); busy.finish(0); busy.finish(1); busy.gh.set(3, 'draft'); assert.equal(busy.next(), null, 'it has started'); busy.gh.delete(3); busy.says('Now: adding the list'); assert.equal(busy.next(), null, 'it noticed by itself'); assert.equal(busy.see().now.text, 'adding the list');
  const free = await office(t, 'Nothing first.'); free.okay(); free.finish(0); free.finish(1); assert.equal(free.next(), null, 'it never had to wait');
});
