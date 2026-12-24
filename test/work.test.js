// The buttons on the bot's messages about work, and noticing on GitHub when work is ready.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardNumber, Pulls } from '../hub/pulls.js';
import { update, whyText } from '../hub/setup.js';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const REPO = 'https://github.com/someone/bird-war';
async function office(t) {
  let github = async () => ({ ok: false, status: 404 });
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base, giveUpAfter: 1500, get: (...a) => github(...a) }); await until(() => hub.pulls.timer);
  const { store, floor, projects, jobs } = hub, [dylan, rob, riley, peter] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Riley', 30], ['Peter', 40]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) }));
  const id = projects.makeProject(dylan, { name: 'Bird War', kind: 'code', repo: REPO, people: ['Rob', 'Riley'] }); for (const title of ['One', 'Two', 'Three']) projects.makeCard(dylan, id, { title });
  const cards = projects.view(dylan)[0].cards.map((c) => c.id), state = (i) => projects.view(dylan)[0].cards[i].state;
  /** A computer for this person, whose program says `wants`. Hands back what it is asked to pass on. */
  const computer = (m, wants, agents = [{ name: 'Michael', boss: true, role: '', state: 'idle' }]) => {
    store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(m.id, 'k', 1); const c = store.computerOf(m.id);
    const beat = () => { jobs.heard(c, wants); floor.report(c.id, { app: 'open', agents }); }; beat();
    return { c, take: (result = 'given') => { const job = jobs.next(c.id); if (job) jobs.answer(c.id, job.id, result); return job; } };
  };
  const last = async (who) => { await tg.settled(); return tg.calls.findLast((c) => c.method === 'sendMessage' && c.chat_id === who); }, buttons = (m) => (m.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
  const press = async (who, data) => { tg.press(tg.person(who, 'x'), data); await tg.settled(); return tg.calls.findLast((c) => c.method === 'answerCallbackQuery')?.text; };
  return { github: (f) => { github = async (...a) => f(...a); }, pulls: hub.pulls, tg, hub, store, projects, jobs, dylan, rob, riley, peter, id, cards, state, computer, last, buttons, press };
}

test('one tap sends a job to your own agent, or says exactly what is in the way', async (t) => {
  const o = await office(t), { cards } = o;
  o.projects.changeCard(o.rob, cards[0], { action: 'take' }); assert.deepEqual(o.buttons(await o.last(20)), [`send:card:${cards[0]}`]);
  await o.press(20, `send:card:${cards[0]}`); assert.match((await o.last(20)).text, /haven't connected a computer yet/);
  const old = o.computer(o.rob, undefined); await o.press(20, `send:card:${cards[0]}`); const fix = await o.last(20);
  assert.match(fix.text, /update the office program/); assert.equal(fix.text.slice(fix.entities[0].offset, fix.entities[0].offset + fix.entities[0].length), update('http://127.0.0.1').run);
  o.jobs.heard(old.c, 'yes'); assert.equal(await o.press(20, `send:card:${cards[0]}`), 'Sending it to Michael.'); await o.press(20, `send:card:${cards[0]}`);
  const job = old.take(); assert.equal(job.title, 'One'); assert.equal(old.take(), null, 'two taps send it once'); assert.match((await o.last(20)).text, /^I gave your card to Michael: One/); assert.equal(o.projects.view(o.rob)[0].cards[0].given, true);
  await o.press(20, `send:card:${cards[0]}`); assert.equal(old.take('auto').title, 'One'); assert.match((await o.last(20)).text, /copy this[\s\S]*choose ask-first/);
  for (const [who, data] of [[30, `send:card:${cards[0]}`], [40, `send:card:${cards[0]}`], [40, `ready:card:${cards[0]}`], [40, `send:setup:${o.id}`], [20, 'send:card:999'], [20, 'send:constructor:1']]) await o.press(who, data);
  assert.equal(o.state(0), 'doing'); assert.equal(old.take(), null); assert.ok(o.tg.said(40).every((s) => !s.includes('Bird War')), 'someone outside the project learns nothing');
});

test('everyone else hears when a card is ready, and only them', async (t) => {
  const o = await office(t), { cards } = o, told = async () => { await o.tg.settled(); return [10, 20, 30, 40].map((who) => o.tg.said(who).filter((x) => x.includes('ready to check in')).length); };
  o.projects.changeCard(o.rob, cards[0], { action: 'take' }); assert.throws(() => o.projects.changeCard(o.riley, cards[0], { action: 'ready' })); assert.deepEqual(await told(), [0, 0, 0, 0]);
  o.projects.changeCard(o.rob, cards[0], { action: 'ready' }); assert.deepEqual(await told(), [1, 0, 1, 0]); const m = await o.last(10); assert.match(m.text, /couldn't find its pull request on GitHub, so ask Rob/); assert.deepEqual(o.buttons(m), [`not-yet:card:${cards[0]}`]);
  assert.match(await o.press(10, `send:check:${cards[0]}`), /can't find the pull request/);
});

test('checking happens in the chat: what it does, what Claude thinks, and the answer', async (t) => {
  const o = await office(t), { cards } = o; o.store.sql('INSERT INTO github VALUES (?, ?)').run('rob-hub', o.rob.id); let diff = 'diff --git a/game/x.js b/game/x.js\n+one\ndiff --git a/test/x.test.js b/test/x.test.js\n+two\n', body = '## What it does\n\nAdds `game/x.js`, which **counts** [birds](https://x.example).\n\n🤖 Generated';
  o.github((url) => (url.endsWith('.diff') ? { ok: true, status: 200, text: async () => diff } : { ok: true, status: 200, json: async () => [{ number: 7, draft: false, title: 'Card 1: One', body, head: { ref: 'card-1-one' }, user: { login: 'rob-hub' } }] }));
  const pc = o.computer(o.dylan, 'yes'), readers = (reads) => o.jobs.heard(pc.c, 'yes', reads);
  o.projects.changeCard(o.rob, cards[0], { action: 'take' }); assert.equal(await o.press(20, `ready:card:${cards[0]}`), 'Done. I asked for a check.');
  const ask = await o.last(10); assert.match(ask.text, /^Rob's card is ready to check in Bird War: One\n\nWhat Rob says it does:\n"Adds game\/x\.js, which counts birds\."\n\nTests: I couldn't see how they went\.\nFiles: game\/x\.js, test\/x\.test\.js\nBy rob-hub on GitHub: https:\/\/github\.com\/someone\/bird-war\/pull\/7\n/); assert.deepEqual(o.buttons(ask), [`send:check:${cards[0]}`, `done:card:${cards[0]}`, `not-yet:card:${cards[0]}`]);
  assert.equal(pc.take(), null, 'nothing is read before Dylan says so');
  await o.press(10, `send:check:${cards[0]}`); assert.match((await o.last(10)).text, /update the office program/); readers(false); await o.press(10, `send:check:${cards[0]}`); assert.match((await o.last(10)).text, /can't find Claude Code/);
  readers(true); assert.match(await o.press(10, `send:check:${cards[0]}`), /^Claude is reading it/); const job = o.jobs.next(pc.c.id); assert.deepEqual([job.kind, job.title, job.owner, job.diff], ['read', 'One', 'Rob', diff]);
  o.jobs.answer(pc.c.id, job.id, 'reading'); assert.equal(o.jobs.next(pc.c.id), null); await new Promise((r) => setTimeout(r, 600)); assert.doesNotMatch((await o.last(10)).text, /couldn't read/, 'it gets longer than a card does');
  o.jobs.answer(pc.c.id, job.id, 'read', `I'd approve it.\r\n\n\n\nIt counts birds.\u202e\u0007 ${'z'.repeat(3000)}`); const said = await o.last(10); assert.match(said.text, /^Claude read Rob's work: One\n\nI'd approve it\.\n\nIt counts birds\. z+\n\nClaude only read it\./); assert.ok(said.text.length < 1800); assert.deepEqual(o.buttons(said), [`done:card:${cards[0]}`, `not-yet:card:${cards[0]}`]);
  await o.press(10, `send:check:${cards[0]}`); o.jobs.answer(pc.c.id, o.jobs.next(pc.c.id).id, 'failed'); const no = await o.last(10); assert.match(no.text, /^Claude couldn't read Rob's work this time/); assert.equal(o.buttons(no).length, 3);
  assert.match(await o.press(20, `done:card:${cards[0]}`), /Someone else has to check/);
  await o.press(10, `not-yet:card:${cards[0]}`); assert.equal(o.state(0), 'doing'); const back = await o.last(20); assert.match(back.text, /^Dylan checked "One" in Bird War and says not yet/); assert.deepEqual(o.buttons(back), [`ready:card:${cards[0]}`]);
  await o.press(20, `ready:card:${cards[0]}`); await o.press(30, `done:card:${cards[0]}`); assert.equal(o.state(0), 'done'); assert.match((await o.last(20)).text, /^Riley checked "One" in Bird War, and it looks good/); assert.match((await o.last(10)).text, /^"One" is checked\. To add it to the project, open this and press Merge pull request:\nhttps:\/\/github\.com\/someone\/bird-war\/pull\/7\nTests: I couldn't see how they went\.$/);
  assert.match(await o.press(10, `done:card:${cards[0]}`), /has moved since you looked/);
});

test('the chat can\'t call work finished or good while it is missing or a draft on GitHub', async (t) => {
  const o = await office(t); o.store.sql('INSERT INTO github VALUES (?, ?)').run('rob-hub', o.rob.id); const { cards } = o, pr = { number: 7, state: 'open', merged_at: null, draft: true, title: 'x', body: '', head: { ref: 'card-1-one' }, user: { login: 'rob-hub' } }; let list = [];
  o.github((url) => (url.endsWith('.diff') ? { ok: true, status: 200, text: async () => '' } : { ok: true, status: 200, json: async () => list })); o.projects.changeCard(o.rob, cards[0], { action: 'take' });
  await o.press(20, `ready:card:${cards[0]}`); assert.equal(o.state(0), 'doing'); assert.match((await o.last(20)).text, /^I can't see any work for "One" on GitHub yet/);
  list = [pr]; await o.press(20, `ready:card:${cards[0]}`); assert.equal(o.state(0), 'doing'); assert.match((await o.last(20)).text, /still marked as a draft/);
  o.projects.changeCard(o.rob, cards[0], { action: 'ready' }); const m = await o.last(10); assert.match(m.text, /isn't finished\. There's nothing for you to check yet/); assert.deepEqual(o.buttons(m), [`not-yet:card:${cards[0]}`]);
  await o.press(10, `done:card:${cards[0]}`); assert.equal(o.state(0), 'checking'); list = [{ ...pr, draft: false, state: 'closed' }]; await o.press(10, `done:card:${cards[0]}`); assert.equal(o.state(0), 'checking', 'closed without being added');
  list = [{ ...pr, draft: false, state: 'closed', merged_at: '2026-12-24T02:00:00Z' }]; await o.press(10, `done:card:${cards[0]}`); assert.equal(o.state(0), 'done', 'merging first is fine'); await o.tg.settled(); assert.ok(!o.tg.said(10).some((x) => x.includes('press Merge')));
});

test('when it isn\'t clear whose pull request it is, none is shown', async (t) => {
  const o = await office(t), pr = (number, login, ref = 'card-1-one') => ({ number, draft: false, title: 'x', body: '', head: { ref }, user: { login } }); let list = [];
  o.github((url) => (url.endsWith('.diff') ? { ok: true, status: 200, text: async () => 'x'.repeat(200_000) } : { ok: true, status: 200, json: async () => list })); o.projects.changeCard(o.rob, o.cards[0], { action: 'take' });
  const found = async () => (await o.pulls.work(o.cards[0]))?.url.split('/').at(-1);
  assert.equal(await found(), undefined); list = [pr(1, 'a'), pr(2, 'b')]; assert.equal(await found(), undefined, 'two strangers'); o.store.sql('INSERT INTO github VALUES (?, ?)').run('b', o.rob.id); assert.equal(await found(), '2', 'known to be Rob');
  o.store.sql('INSERT INTO github VALUES (?, ?)').run('a', o.dylan.id); list = [pr(1, 'a'), pr(3, 'b', 'card-2')]; assert.equal(await found(), undefined, 'someone else\'s'); list = [pr(2, 'b')]; const { diff } = await o.pulls.work(o.cards[0]); assert.ok(diff.length < 121_000 && /haven't seen all of it/.test(diff));
});

test('being added to a project comes with a button that has your agent set it up', async (t) => {
  const o = await office(t), pc = o.computer(o.riley, 'yes'), m = await o.last(30); assert.deepEqual(o.buttons(m), [`send:setup:${o.id}`]);
  await o.press(30, `send:setup:${o.id}`); const job = pc.take(); assert.equal(job.title, 'Set me up to work on Bird War'); assert.equal(job.note, `${REPO} - Read START.md there and follow the part for agents. Ask me before you install anything.`); assert.equal(job.repo, null);
});

test('every reason has words, and commands start on their own line', () => {
  for (const why of ['old', 'off', 'auto', 'offline', 'closed', 'none', 'agent', 'noclaude']) { const { text, entities } = whyText(why, 'https://office.example.ts.net'); assert.ok(text.length > 40, why); for (const e of entities) assert.equal(text[e.offset - 1], '\n'); }
});

test('the card number comes from the branch, then the title', () => {
  const is = (ref, title) => cardNumber({ head: { ref }, title });
  assert.equal(is('card-3-fight', 'x'), 3); assert.equal(is('card_12', ''), 12); assert.equal(is('patch-1', 'Card 7: The turn'), 7); assert.equal(is('patch-1', 'Fix card 7'), null); assert.equal(is('card-12345', ''), null); assert.equal(cardNumber({}), null);
});

test('work marked ready on GitHub moves the card, once its owner has said which GitHub name is theirs', async (t) => {
  const o = await office(t), { cards } = o; let list = [], status = 200, now = 1e12; const asked = [];
  const pulls = new Pulls({ store: { sql: (q) => o.store.sql(q), member: (i) => o.store.member(i), now: () => now }, projects: o.projects, tell: (m, text, b) => asked.push([m.name, text, b?.map((x) => x[1])]), get: async (url) => { calls.push(url); return { status, ok: status === 200, json: async () => list }; } }), calls = [];
  const pull = (number, ref, draft, login = 'rob-hub') => ({ number, draft, title: 'Work\n\nTap yes!', head: { ref }, user: { login }, html_url: 'https://evil.example' });
  await pulls.look(); assert.equal(calls.length, 0, 'nobody has a card, so GitHub is left alone');
  for (const [m, i] of [[o.rob, 0], [o.dylan, 1]]) o.projects.changeCard(m, cards[i], { action: 'take' });
  list = [pull(1, 'card-1-one', true)]; await pulls.look(); assert.deepEqual(calls, ['https://api.github.com/repos/someone/bird-war/pulls?state=all&sort=updated&direction=desc&per_page=100']); assert.equal(asked.length, 0, 'a draft is not ready');
  list = [pull(1, 'card-1-one', false)]; await pulls.look(); await pulls.look(); assert.equal(asked.length, 1, 'asked once'); const [who, text, b] = asked[0]; assert.equal(who, 'Rob'); assert.match(text, /by rob-hub on GitHub\nhttps:\/\/github\.com\/someone\/bird-war\/pull\/1\n/); assert.doesNotMatch(text, /evil/); assert.equal(o.state(0), 'doing');
  const row = Number(b[0].split(':')[2]); assert.equal(pulls.answer(o.dylan, row, true), null, 'only the person who was asked'); assert.match(pulls.answer(o.rob, row, true), /^Thanks\. "One" is finished, so I asked the others to check it\./); assert.equal(pulls.answer(o.rob, row, true), null); assert.equal(o.state(0), 'checking');
  o.projects.changeCard(o.dylan, cards[0], { action: 'not-yet' }); await pulls.look(); assert.equal(o.state(0), 'doing', 'it stays back until the work is marked ready again');
  list = [pull(1, 'card-1-one', true)]; await pulls.look(); list = [pull(1, 'card-1-one', false)]; await pulls.look(); assert.equal(o.state(0), 'checking'); assert.match(asked.at(-1)[1], /^"One" is finished, so I asked the others to check it\./);
  list = [pull(2, 'card-2-two', false, 'stranger')]; await pulls.look(); assert.equal(asked.at(-1)[0], 'Dylan'); assert.match(pulls.answer(o.dylan, Number(asked.at(-1)[2][1].split(':')[2]), false), /don't open or run it/); assert.equal(o.state(1), 'doing');
  const n = asked.length; list = [pull(3, 'card-2-two', false), pull(4, 'card-3-three', false), { number: 'x' }, {}, pull(5, 'card-2', false, '../x')]; await pulls.look(); assert.equal(asked.length, n, "Rob's work doesn't count for Dylan's card, and a card nobody has is left alone"); assert.equal(o.state(1), 'doing');
  status = 403; await pulls.look(); const c = calls.length; await pulls.look(); assert.equal(calls.length, c, 'told to slow down'); now += 21 * 60_000; status = 404; await pulls.look(); await pulls.look(); assert.equal(calls.length, c + 1);
});

test('of two programs that both take jobs, only the newest counts, and their owner hears it once', async (t) => {
  const o = await office(t), { c } = o.computer(o.dylan, 'yes'), heard = (v) => o.jobs.heard(c, 'yes', true, true, v), told = async () => { await o.tg.settled(); return o.tg.said(10).filter((s) => s.startsWith('Two office programs')); };
  assert.equal(heard('0.5.0'), true); assert.equal(heard('0.10.0'), true, 'ten is newer than nine and five'); for (let i = 0; i < 3; i++) { assert.equal(heard('0.5.0'), false); assert.equal(heard('0.9.9'), false); assert.equal(heard('0.10.0'), true); }
  const all = await told(); assert.match(all[0], /0\.5\.0 and 0\.10\.0\. I only listen to the newest one/); assert.equal(all.length, 1);
  const now = o.store.now; o.store.now = () => now() + 11_000; assert.equal(heard('0.5.0'), true, 'when the new one is closed, the old one counts again'); o.store.now = now;
});

test('an old office program left running beside a new one is ignored', async (t) => {
  const o = await office(t), pc = o.computer(o.dylan, 'yes'); assert.equal(o.jobs.heard(pc.c, undefined), false); assert.equal(o.jobs.blocked(o.dylan, 'Michael'), null);
  o.projects.changeCard(o.dylan, o.cards[0], { action: 'take', agent: 'Michael' }); assert.equal(o.jobs.heard(pc.c, undefined), false); assert.equal(pc.take().title, 'One');
  const now = o.store.now; o.store.now = () => now() + 11_000; assert.equal(o.jobs.heard(pc.c, undefined), true, 'on its own, it counts again'); assert.equal(o.jobs.wants.get(pc.c.id), 'old'); o.store.now = now;
});
