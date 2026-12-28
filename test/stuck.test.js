// Cards that would wait forever: merged on GitHub itself, work friends can't see, and a part nobody needs any more. With a stand-in for Telegram and GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const REPO = 'https://github.com/someone/trip', HOUR = 3600_000, NOON = Date.UTC(2027, 0, 5, 18);
/** Dylan leads the project. Rob has a computer with an agent, Pam. Tess only has Telegram. */
async function office(t, { repo = REPO } = {}) {
  const g = { list: [] }, ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => body });
  const get = async (url) => (url.includes('/actions/runs?') ? ok({ workflow_runs: [{ id: 1, workflow_id: 1, status: 'completed', conclusion: 'success', event: 'pull_request', head_sha: 'a'.repeat(40) }] }) : url.endsWith('.diff') ? ok('+1\n') : ok(g.list));
  const tg = await fakeTelegram(t), { hub, url } = await testHub(t, { token: TOKEN, telegramBase: tg.base, get }); await until(() => hub.pulls.timer);
  const { store, projects, jobs, floor, pulls } = hub, [dylan, rob, tess] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Tess', 30]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) }));
  store.sql('INSERT INTO github VALUES (?, ?)').run('rob-hub', rob.id); store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(rob.id, 'k', 1); const pc = store.computerOf(rob.id);
  jobs.heard(pc, 'yes', false, true); floor.report(pc.id, { app: 'open', agents: [{ name: 'Pam', boss: true, role: '', state: 'idle' }] });
  const id = projects.makeProject(dylan, { name: 'Trip', kind: 'code', repo, people: ['Rob', 'Tess'] }), row = (c) => store.sql('SELECT * FROM card WHERE id = ?').get(c), wait = async () => { await tg.settled(); await new Promise((r) => setTimeout(r, 80)); await tg.settled(); };
  /** Rob's agent has this card, and its plan is there. */
  const doing = (title, { ok: yes = 1, note = '' } = {}) => { const c = projects.makeCard(dylan, id, { title, note }); projects.changeCard(rob, c, { action: 'take', agent: 'Pam' }); jobs.answer(pc.id, jobs.next(pc.id).id, 'given'); store.sql('UPDATE plan SET text = ?, ok = ?, answered = ? WHERE card_id = ?').run('My plan.', yes, yes, c); return c; };
  const texts = async (who) => { await wait(); return tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === who); }, buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
  const press = async (who, data, message) => { tg.press(tg.person(who, 'x'), data, message); await wait(); };
  const pull = (number, n, more = {}) => ({ number, state: 'open', merged_at: null, draft: false, title: `Card ${n}: x`, body: 'It works.', head: { ref: 'x', sha: 'a'.repeat(40) }, base: { ref: 'main', repo: { default_branch: 'main' } }, user: { login: 'rob-hub' }, ...more });
  const page = (who, body) => fetch(`${url}/api/card`, { method: 'POST', headers: { Cookie: `office=${store.makeSession(who.id).token}`, Origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.status);
  const old = (at = NOON) => { store.now = () => at; store.sql('UPDATE card SET changed = ?').run(at - 6 * HOUR); store.sql('UPDATE plan SET added = ?').run(at - 6 * HOUR); };
  return { g, tg, store, projects, jobs, pulls, dylan, rob, tess, id, row, doing, texts, buttons, press, pull, page, old, look: async () => { await new Promise((r) => setTimeout(r, 5)); await pulls.look(); await wait(); }, see: (who, c) => projects.view(who)[0].cards.find((x) => x.id === c) };
}
const MERGED = { state: 'closed', merged_at: '2027-01-05T12:00:00Z' };

test('work that was merged on GitHub itself takes its card to Done', async (t) => {
  const o = await office(t), c = o.doing('One'); o.g.list = [o.pull(7, 1)]; await o.look(); assert.equal(o.row(c).state, 'checking'); await o.look(); assert.equal(o.row(c).state, 'checking', 'not before it is merged');
  o.g.list = [o.pull(7, 1, MERGED)]; await o.look(); assert.deepEqual([o.row(c).state, o.row(c).checked_by], ['done', null]); const m = (await o.texts(20)).at(-1); assert.equal(m.text, '"One" was merged on GitHub, so its card is done now.'); assert.equal(m.disable_notification, true);
  const n = (await o.texts(20)).length; await o.look(); assert.equal((await o.texts(20)).length, n, 'said once'); assert.equal(await o.page(o.rob, { id: c, action: 'merged' }), 400, 'nobody can say it from the Board');
});

test('older work that was merged doesn\'t finish a card that was opened again, and closed work never does', async (t) => {
  const o = await office(t), c = o.doing('One'); o.g.list = [o.pull(7, 1)]; await o.look(); o.g.list = [o.pull(7, 1, { state: 'closed' })]; await o.look(); assert.equal(o.row(c).state, 'checking'); o.g.list = [o.pull(7, 1, MERGED)]; await o.look(); assert.equal(o.row(c).state, 'done');
  o.projects.changeCard(o.dylan, c, { action: 'reopen' }); o.projects.changeCard(o.rob, c, { action: 'take', agent: 'Pam' }); await o.look(); assert.equal(o.row(c).state, 'doing');
  o.g.list = [o.pull(8, 1), o.pull(7, 1, MERGED)]; await o.look(); assert.equal(o.row(c).state, 'checking'); o.g.list = [o.pull(8, 1, { state: 'closed' }), o.pull(7, 1, MERGED)]; await o.look(); assert.equal(o.row(c).state, 'checking', 'the new work was not merged');
  o.g.list = [o.pull(8, 1, MERGED), o.pull(7, 1, MERGED)]; await o.look(); assert.equal(o.row(c).state, 'done');
});

test('when friends can\'t see the work, whoever made it decides, and only they are reminded', async (t) => {
  const o = await office(t, { repo: null }), [a, b] = ['Wheel', 'Grip'].map((x) => o.doing(x)); for (const c of [a, b]) o.projects.changeCard(o.rob, c, { action: 'ready' });
  assert.deepEqual([o.see(o.rob, a).next.text, o.see(o.rob, a).next.you], ["Your turn: say it's done if you're happy with it. Or wait for Dylan or Tess to check it.", true]); assert.match(o.see(o.tess, a).next.text, /^Your turn: check it\./);
  o.old(); const before = [(await o.texts(20)).length, (await o.texts(10)).length, (await o.texts(30)).length]; o.jobs.remind(); o.jobs.remind(); const mine = (await o.texts(20)).slice(before[0]); assert.equal(mine.length, 1);
  assert.equal(mine[0].text, "2 of your cards are waiting for a check:\n\n1. Wheel (Trip)\n2. Grip (Trip)\n\nThe work isn't on GitHub, so friends only see it if you show it to them. You can decide this yourself. Tap each one you're happy with, and it's done."); assert.deepEqual(o.buttons(mine[0]), [`finish:card:${a}`, `finish:card:${b}`]);
  assert.deepEqual([(await o.texts(10)).length, (await o.texts(30)).length], before.slice(1), 'friends are not reminded of what they cannot see');
  await o.press(30, `finish:card:${a}`); assert.equal(o.row(a).state, 'checking', "not a friend's to finish"); await o.press(20, `finish:card:${a}`); assert.deepEqual([o.row(a).state, o.row(b).state], ['done', 'checking']);
  const jobs = o.jobs.mine(o.rob); assert.deepEqual(jobs.unseen.map((c) => c.id), [b]); const [one] = await o.jobs.asks(o.rob); assert.match(one[0].text, /^Your card is waiting for a check:\n\n- Grip \(Trip\)[\s\S]+tap It's done\.$/); assert.deepEqual(one[1].map((x) => x[1]), [`finish:card:${b}`, `not-yet:card:${b}`]);
  assert.equal(await o.page(o.tess, { id: b, action: 'finish' }), 400); assert.equal(await o.page(o.rob, { id: b, action: 'finish' }), 200, 'the Board has the same button'); assert.equal(o.row(b).state, 'done');
});

test('on GitHub, someone else still checks it, and saying it\'s done doesn\'t skip that', async (t) => {
  const o = await office(t), c = o.doing('One'); o.g.list = [o.pull(7, 1)]; await o.look(); await o.press(20, `finish:card:${c}`); assert.equal(o.row(c).state, 'checking'); assert.equal(await o.page(o.rob, { id: c, action: 'finish' }), 400); assert.deepEqual(o.jobs.mine(o.rob).unseen, []);
  o.old(); const n = (await o.texts(30)).length; o.jobs.remind(); assert.equal((await o.texts(30)).length, n + 1, 'and friends are reminded, because they can see it');
});

test('a part whose card is finished can go, with one tap', async (t) => {
  const o = await office(t), main = o.projects.makeCard(o.dylan, o.id, { title: 'Battle' }), part = o.doing('Sounds', { ok: 0 }), going = o.doing('Music'), plan = () => o.jobs.planAsk({ ...o.store.sql('SELECT * FROM plan WHERE card_id = ?').get(part), title: 'Sounds' });
  o.store.sql("INSERT INTO help (card_id, helper_id, owner_id, state, part_id, part_made, added, changed) VALUES (?, ?, ?, 'over', ?, ?, 1, 1)").run(main, o.rob.id, o.dylan.id, part, o.row(part).made);
  assert.equal(plan()[1].length, 2); assert.doesNotMatch(plan()[0].text, /Not needed/); await o.press(20, `drop:card:${part}`); assert.ok(o.row(part), 'not while the card it belongs to is going on');
  o.store.sql("UPDATE card SET state = 'done' WHERE id = ?").run(main); o.old(); o.jobs.remind(); const m = (await o.texts(20)).at(-1); assert.match(m.text, /^Pam's plan for "Sounds":\n\nMy plan\.\n\nThis is a part of card 1, "Battle", and that card is finished now\. If nobody needs this part any more, tap Not needed\.\n\nOK starts it\./); assert.equal(o.buttons(m).at(-1), `drop:card:${part}`);
  await o.press(30, `drop:card:${part}`); assert.ok(o.row(part), "not a friend's to drop"); await o.press(20, `drop:card:${part}`); assert.equal(o.row(part), undefined); assert.equal((await o.texts(10)).at(-1).text, 'Rob says "Sounds" in Trip isn\'t needed any more, so it\'s off the Board.');
  o.store.sql("INSERT INTO help (card_id, helper_id, owner_id, state, part_id, part_made, added, changed) VALUES (?, ?, ?, 'over', ?, ?, 1, 1)").run(main, o.rob.id, o.dylan.id, going, o.row(going).made); await o.press(20, `drop:card:${going}`); assert.ok(o.row(going), 'not once it has started');
});

test('more than a few things come as one message', async (t) => {
  const o = await office(t); for (let i = 0; i < 4; i += 1) o.doing(`Card ${i}`, { ok: 0 }); o.old(); const n = (await o.texts(20)).length; o.jobs.remind(); const got = (await o.texts(20)).slice(n);
  assert.deepEqual([got.length, got[0].text, o.buttons(got[0])], [1, '4 things have been waiting for you for a while.', ['waiting:all:0']]); await o.press(20, 'waiting:all:0'); assert.equal((await o.texts(20)).length, n + 5);
});
