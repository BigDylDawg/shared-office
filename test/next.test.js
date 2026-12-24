// The line on every card: what happens next, and whose turn it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { comesAfter, inOrder, nextStep } from '../hub/next.js';
import { Pulls } from '../hub/pulls.js';
import { testHub } from './helpers.js';

const [dylan, rob, tess] = [{ id: 1, name: 'Dylan' }, { id: 2, name: 'Rob' }, { id: 3, name: 'Tess' }], all = [dylan, rob, tess];
const card = (more) => ({ id: 9, number: 9, note: '', state: 'todo', owner_id: null, agent: null, given: null, changed: 0, ...more });
const says = (c, more = {}) => { const got = nextStep(c, { me: dylan, people: all, lead: dylan, cards: [c], owner: all.find((m) => m.id === c.owner_id)?.name ?? null, plan: null, on: () => undefined, ...more }); return got && [got.text, got.you]; };

test('each step has its own line, and "Your turn" is only for whoever can act', () => {
  const doing = (more) => card({ state: 'doing', owner_id: 1, agent: 'Michael', given: 5, ...more }), plan = (text, ok, answered) => ({ plan: { text, ok, answered } }), forRob = { me: rob };
  assert.deepEqual(says(card()), ['Free to take.', false]);
  assert.deepEqual(says(doing({ agent: null })), ["You're doing this one yourself.", false]); assert.deepEqual(says(doing({ agent: null }), forRob), ['Dylan is doing it.', false]);
  assert.deepEqual(says(doing({ given: null })), ['Your turn: pass it on to Michael. The bot sent you how.', true]); assert.deepEqual(says(doing()), ["Dylan's Michael has it. A plan comes first.", false]);
  assert.deepEqual(says(doing(), plan('', 0, 0)), ["Dylan's Michael is writing a plan.", false]);
  assert.deepEqual(says(doing(), plan('P', 0, 0)), ['Your turn: OK the plan in Telegram.', true]); assert.deepEqual(says(doing(), { ...plan('P', 0, 0), ...forRob }), ['Waiting for Dylan to OK the plan.', false]);
  assert.deepEqual(says(doing(), plan('P', 0, 1)), ["Dylan's Michael is changing the plan.", false]); assert.deepEqual(says(doing(), plan('P', 1, 1)), ["The plan is approved. Dylan's Michael builds it next.", false]);
  assert.deepEqual(says(doing(), plan('Q?', 1, 0)), ['Your turn: answer Michael in Telegram.', true]); assert.deepEqual(says(doing(), { ...plan('Q?', 1, 0), ...forRob }), ["Waiting for Dylan to answer Dylan's Michael.", false]);
  assert.deepEqual(says(doing({ agent: "Dylan's Office Manager" }), { on: () => 'draft' }), ["Dylan's Office Manager is still finishing it. Some of the work is on GitHub.", false]);
  const check = card({ state: 'checking', owner_id: 1, agent: 'Michael' });
  assert.deepEqual(says(check), ['Waiting for Rob or Tess to check it.', false]); assert.deepEqual(says(check, forRob), ['Your turn: check it. Tess can do it too.', true]); assert.deepEqual(says(check, { people: [dylan] }), ['Your turn: check it.', true]);
  assert.deepEqual(says(check, { on: () => 'none' }), ["There's no finished work on GitHub yet. Tap Not yet to go on with it.", true]); assert.deepEqual(says(check, { on: () => 'draft', ...forRob }), ["There's no finished work on GitHub yet. Tap Not yet to send it back to Dylan.", false]);
  const done = card({ state: 'done', owner_id: 2 }), open = { on: () => 'open' };
  assert.equal(says(done), null); assert.equal(says(done, { on: () => 'merged' }), null); assert.deepEqual(says(done, open), ['Your turn: merge it. The bot sent you a message about it.', true]); assert.deepEqual(says(done, { ...open, ...forRob }), ['Waiting for Dylan to merge it.', false]); assert.deepEqual(says(done, { ...open, lead: null }), ['Waiting for someone to merge it.', false]);
});

test('a card says which others come first, until they are really in', () => {
  assert.deepEqual(comesAfter('Suggested: Dylan. After: 3, 4 and 16. Join up 2 things.'), [3, 4, 16]); assert.deepEqual(comesAfter('After: nothing. Make 5 birds.'), []); assert.deepEqual(comesAfter('Look after: it'), []); assert.deepEqual(comesAfter(null), []);
  const c = card({ note: 'After: 1, 2 and 9, 77.' }), cards = [card({ id: 1, number: 1, state: 'done' }), card({ id: 2, number: 2, state: 'doing' }), c];
  assert.deepEqual(says(c, { cards }), ['Needs card 2 first.', false]); assert.deepEqual(says(c, { cards, on: (x) => (x.id === 1 ? 'open' : undefined) }), ['Needs cards 1 and 2 first.', false], 'checked but not merged');
  const now = { ...c, state: 'doing', owner_id: 2, agent: 'Pam', given: 1 }; assert.match(says(now, { cards, plan: { text: 'P', ok: 1, answered: 1 } })[0], /It needs card 2 first\.$/);
});

test('GitHub is only quoted when it was looked at since the card moved, and other people\'s work doesn\'t count', async (t) => {
  const { hub } = await testHub(t), { store, projects } = hub, d = store.addMember({ name: 'Dylan', role: 'admin' }), r = store.addMember({ name: 'Rob' }); let list = [], calls = 0, told = 0;
  const id = projects.makeProject(d, { name: 'P', kind: 'code', repo: 'https://github.com/someone/thing', people: ['Rob'] }); for (const title of ['One', 'Two']) projects.makeCard(d, id, { title }); const [one] = projects.view(d)[0].cards.map((c) => c.id);
  const pulls = new Pulls({ store, projects, tell: () => {}, get: async (url) => { if (url.includes('/pulls?')) calls += 1; return { ok: true, status: 200, json: async () => (url.includes('/pulls?') ? list : { workflow_runs: [] }) }; } }); projects.onGitHub = (p, c) => pulls.on(p, c); projects.on('change', () => { told += 1; });
  const line = (me = d) => projects.view(me)[0].cards[0].next?.text, pr = (more) => ({ number: 5, title: 'Card 1: One', draft: false, state: 'open', user: { login: 'rob-hub' }, ...more }); store.sql('INSERT INTO github VALUES (?, ?)').run('rob-hub', r.id); store.sql('INSERT INTO github VALUES (?, ?)').run('dylan-hub', d.id);
  projects.changeCard(r, one, { action: 'take' }); projects.changeCard(r, one, { action: 'ready' }); assert.equal(line(), 'Your turn: check it.', 'nothing is known yet, so nothing is claimed');
  await pulls.look(); assert.match(line(), /no finished work on GitHub yet\. Tap Not yet to send it back to Rob/); list = [pr({ user: { login: 'dylan-hub' } })]; await pulls.look(); assert.match(line(), /no finished work/, "Dylan's pull request isn't Rob's work");
  told = 0; list = [pr()]; await pulls.look(); assert.equal(line(), 'Your turn: check it.'); assert.equal(told, 1, 'open Boards hear about it'); await pulls.look(); assert.equal(told, 1, 'once');
  projects.changeCard(d, one, { action: 'done' }); assert.match(line(), /^Your turn: merge it/); assert.equal(line(r), 'Waiting for Dylan to merge it.'); const before = calls; await pulls.look(); assert.equal(calls, before + 1, 'it keeps looking until the work is in');
  list = [pr({ state: 'closed', merged_at: '2026-12-24T00:00:00Z' })]; await pulls.look(); assert.equal(line(), undefined); const after = calls; await pulls.look(); assert.equal(calls, after, 'and then leaves GitHub alone');
});

test('cards to take are in the order to take them: first what can start and holds up the most', () => {
  const card = (number, after = [], state = 'todo') => ({ id: 100 + number, number, state, note: after.length ? `After: ${after.join(', ')}. x` : 'x' }), order = (cards) => inOrder(cards, () => 'none').map((c) => c.number);
  const real = [card(11, [], 'doing'), card(12), card(13), card(14), card(15), card(16), card(17, [13]), card(18, [12, 17]), card(19, [12]), card(20, [14, 15, 16, 18, 19]), card(21, [20])];
  assert.deepEqual(order(real), [11, 13, 12, 14, 15, 16, 17, 18, 19, 20, 21]); assert.deepEqual(inOrder(real, () => 'none').slice(1, 4).map((c) => c.behind), [4, 4, 2]);
  assert.deepEqual(order([card(1), card(2), card(3, [2]), card(4, [3], 'done')]), [2, 1, 3, 4]); assert.deepEqual(order([card(1), card(2), card(3)]), [1, 2, 3]);
  assert.deepEqual(order([card(1, [2]), card(2, [1]), card(3, [3]), card(4)]), [3, 4, 1, 2], 'cards that wait for each other do not hang it');
});
