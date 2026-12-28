// Finished work that isn't on GitHub: its agent writes the text, its owner reads it first, and one tap shows it. With a stand-in for Telegram and no AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resultIn } from '../hub/results.js';
import { askResultHelp, shownText } from '../hub/setup.js';
import { answerText } from '../link/office.mjs';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const GROUP = -100500, TEXT = 'Three ways to stop a wheel from slipping\n\n1. Gloves help the most.\n2. A cover costs 15 dollars: https://shop.example/covers/a-very-long-name-for-a-wheel-cover', NOON = Date.UTC(2027, 0, 5, 18);
/** Rob's agent Pam has a card. Dylan and Tess are in the project too, unless `people` says who. */
async function office(t, { repo = null, people = ['Rob', 'Tess'], group = true } = {}) {
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base, get: async () => ({ ok: true, status: 200, json: async () => [], text: async () => '' }) }); await until(() => hub.pulls.timer);
  const { store, projects, jobs, floor } = hub, { results, found } = jobs, [dylan, rob, tess] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Tess', 30]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) }));
  if (group) store.setSetting('telegram_group', GROUP); store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(rob.id, 'k', 1); const pc = store.computerOf(rob.id); let now = NOON; store.now = () => now;
  const beat = (wants = 'yes') => { jobs.heard(pc, wants, true, true); floor.report(pc.id, { app: 'open', agents: [{ name: 'Pam', boss: true, role: '', state: 'idle' }] }); }; beat(); store.setSetting(`cards-help:${pc.id}`, 'yes');
  const id = projects.makeProject(people.includes('Rob') ? dylan : rob, { name: 'Wheel', kind: 'research', repo, people: people.filter((n) => n !== 'Dylan') }), c = projects.makeCard(rob, id, { title: 'Too small' }); projects.changeCard(rob, c, { action: 'take', agent: 'Pam' });
  const job = jobs.next(pc.id).id; jobs.answer(pc.id, job, 'given'); store.sql('UPDATE plan SET text = ?, ok = 1, answered = 1 WHERE job = ?').run('P', job); const plan = store.sql('SELECT id FROM plan').get().id;
  const wait = async () => { await tg.settled(); await new Promise((r) => setTimeout(r, 60)); await tg.settled(); }, texts = async (who) => { await wait(); return tg.calls.filter((x) => x.method === 'sendMessage' && x.chat_id === who); }, last = async (who) => (await texts(who)).at(-1), buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
  const later = (minutes) => { now += minutes * 60_000; beat(); found.look(); results.look(); jobs.saidDone(); }, asked = () => { const j = jobs.next(pc.id); if (j) jobs.answer(pc.id, j.id, 'given'); return j; };
  return { tg, logs, store, projects, jobs, results, dylan, rob, tess, pc, id, c, job, plan, beat, texts, last, buttons, later, asked, says: (text) => jobs.word(pc, job, text), press: async (who, data) => { tg.press(tg.person(who, 'x'), data); await wait(); }, row: () => store.sql('SELECT * FROM card WHERE id = ?').get(c) };
}

test('a result is read the way agents write it, and private things are taken out', () => {
  assert.deepEqual(resultIn('Result: One\nTwo'), { text: 'One\nTwo', rest: '' }); assert.deepEqual(resultIn('Now: done\n\n**Result:**\n## One\n**Two** in /home/rob/x/y.txt\n--------------------------------\nThree\nNow: done. It is written'), { text: 'One\nTwo in a folder\n\nThree', rest: 'Now: done\n\nNow: done. It is written' });
  assert.equal(resultIn(`Result: ${TEXT}`).text, TEXT, 'web addresses stay whole'); assert.equal(resultIn('Result: ask rob@example.com, C:\\Users\\rob').text, 'ask an address, a folder'); for (const other of ['Now: writing the results', 'Which result: a or b?', '']) assert.equal(resultIn(other).text, null, other); for (const none of ['Result: none', 'Result:', 'Result: Nothing.']) assert.equal(resultIn(none).text, '', none);
  const cut = resultIn(`Result: ${'word '.repeat(600)}`.slice(0, 2999)).text; assert.match(cut, /word…\n\n\(The rest was too long for one message\.\)$/); assert.ok(shownText({ project: 'x'.repeat(80), title: 'y'.repeat(120), by: 'z'.repeat(50), text: cut, group: true }).length < 4096, 'it fits in one message');
  assert.ok(askResultHelp({ number: 1234 }).length < 1500, String(askResultHelp({ number: 1234 }).length)); assert.match(answerText({ title: 'X', ok: false, text: askResultHelp({ number: 2 }) }, { file: '/hive/a.txt', first: false }), /Result: none\n[\s\S]+\/hive\/a\.txt/, 'all of it arrives');
});

test('the owner reads it first, and one tap finishes the card and shows the group', async (t) => {
  const o = await office(t); o.later(1); assert.equal(o.asked(), null, 'not while it is being made'); o.says('Now: done. The write-up is ready'); o.later(1); const j = o.asked(); assert.deepEqual([j.kind, j.about, j.ok, j.agent], ['answer', o.job, false, 'Pam']); assert.match(j.text, /^Card 1 is finished, but the result is only on this computer/); o.later(6); assert.equal(o.asked(), null, 'asked once');
  const before = await o.texts(20); assert.ok(!before.some((m) => /is done/.test(m.text)), 'the question waits for the text'); o.says(`Result: ${TEXT}`); assert.equal((await o.texts(20)).length, before.length, 'and it is not a question'); o.later(1); const m = await o.last(20);
  assert.equal(m.text, `Pam finished "Too small" in Wheel. Here it is:\n\n${TEXT}\n\nIf you're happy with it, I can show it to the group right away. If something is missing, tap Not yet and tell Pam what.`); const [show, keep, ...rest] = o.buttons(m); assert.match(show, /^show:[a-f0-9]{8}:1$/); assert.match(keep, /^keep:/); assert.deepEqual(rest, [`ready:card:${o.c}`, `plan:change:${o.plan}`]); o.later(1); assert.equal((await o.texts(20)).length, before.length + 1, 'once');
  assert.equal((await o.texts(GROUP)).length, 0); await o.press(30, show); assert.deepEqual([(await o.texts(GROUP)).length, o.row().state], [0, 'doing'], "not a friend's to show"); await Promise.all([o.press(20, show), o.press(20, show)]); const posts = await o.texts(GROUP); assert.equal(posts.length, 1, 'two taps, one message');
  assert.equal(posts[0].text, `Finished in Wheel: Too small\nMade by Rob's Pam\n\n${TEXT}\n\nDo you want something changed? Reply to this message.`); assert.equal(o.row().state, 'done'); const n = (await o.texts(20)).length; o.later(60); assert.equal((await o.texts(20)).length, n); assert.deepEqual(o.jobs.mine(o.rob).show, []);
});

test('lines around the result are no question, and a new "done" does not send the same text again', async (t) => {
  const o = await office(t); o.says('Now: done'); o.later(1); o.asked(); const n = (await o.texts(20)).length; o.says(`Now: writing it\nHere it is.\n\nResult: ${TEXT}\n\nNow: done, the result is in`); assert.equal((await o.texts(20)).length, n); assert.equal(o.results.from(o.plan).text, TEXT); assert.equal(o.store.sql('SELECT text FROM progress ORDER BY id DESC LIMIT 1').get().text, 'done, the result is in');
  o.later(6); assert.equal((await o.texts(20)).length, n + 1); o.says('Now: done and sent'); o.later(6); o.says(`Result: ${TEXT}`); o.later(6); assert.equal((await o.texts(20)).length, n + 1, 'the same text comes once'); o.says(`Which color do you like?\nResult: ${TEXT}`); assert.match((await o.last(20)).text, /^Pam needs you for "Too small":\n\nWhich color do you like\?/);
});

test('it can stay private, and then nobody asks again', async (t) => {
  const o = await office(t); o.says('Now: done'); o.later(1); o.asked(); o.says(`Result: ${TEXT}`); o.later(6); await o.press(20, o.buttons(await o.last(20))[1]); assert.equal(o.row().state, 'done'); const n = (await o.texts(20)).length; o.later(600); assert.deepEqual([(await o.texts(20)).length, (await o.texts(GROUP)).length, (await o.texts(30)).filter((m) => /Gloves/.test(m.text)).length], [n, 0, 0]);
});

test('a card that waits for a check, or is done already, gets the same offer when the text comes', async (t) => {
  const o = await office(t); o.says('Now: done'); o.projects.changeCard(o.rob, o.c, { action: 'ready' }); assert.equal(o.results.readable(o.c), null); o.later(1); assert.ok(o.asked()); o.says(`Result: ${TEXT}`); await o.jobs.check(o.tess, o.c); assert.doesNotMatch((await o.last(30)).text, /Gloves/, 'its owner sees it first');
  o.later(1); const m = await o.last(20); assert.match(m.text, /^Pam finished "Too small"/); assert.equal(o.buttons(m).at(-1), `back:card:${o.c}`); await o.jobs.check(o.tess, o.c); assert.match((await o.last(30)).text, /^Rob's card is ready to check in Wheel: Too small\n\nThree ways[\s\S]+One person checking is enough\.$/);
  await o.press(30, `done:card:${o.c}`); assert.equal(o.row().state, 'done'); o.later(1); const again = await o.last(20); assert.equal(again.text, '"Too small" in Wheel is done. Do you want me to show it to the group?', 'they have read it, so it is short'); await o.press(20, o.buttons(again)[0]); assert.equal((await o.texts(GROUP)).length, 1);
});

test('done before the text came: the bot still offers to show it, for a few days', async (t) => {
  const o = await office(t); o.says('Now: done'); await o.press(20, `finish:card:${o.c}`); assert.equal(o.row().state, 'done'); o.later(60); assert.ok(o.asked()); o.says(`Result: ${TEXT}`); o.later(1); const m = await o.last(20); assert.match(m.text, /^Pam finished "Too small" in Wheel\. Here it is:[\s\S]+The card is done already\. Do you want me to show it to the group\?$/); assert.equal(o.buttons(m).length, 2);
  await o.press(20, o.buttons(m)[1]); o.later(1); assert.equal(o.row().state, 'done'); assert.deepEqual(o.results.waitingFor(o.rob), []); const late = await office(t); late.says('Now: done'); await late.press(20, `finish:card:${late.c}`); late.later(4 * 24 * 60); assert.equal(late.asked(), null);
});

test('sent back to its agent, the office asks for the new text and not the old one', async (t) => {
  const o = await office(t); o.says('Now: done'); o.projects.changeCard(o.rob, o.c, { action: 'ready' }); o.later(1); o.asked(); o.says(`Result: ${TEXT}`); o.later(1); const old = o.buttons(await o.last(20))[0]; await o.press(20, `back:card:${o.c}`); assert.equal(o.row().state, 'doing'); assert.match((await o.last(20)).text, /^What should I tell Pam about "Too small"\?/); const n = (await o.texts(20)).length; o.later(1); assert.equal((await o.texts(20)).length, n, 'the same text is not sent again');
  o.tg.write(o.tg.person(20, 'x'), 'Add prices.'); await o.texts(20); assert.equal(o.asked().text, 'Add prices.'); o.later(30); assert.equal(o.asked(), null, 'not while it is being changed'); await o.press(20, old); assert.equal((await o.texts(GROUP)).length, 0);
  o.says('Now: done'); o.later(1); assert.match(o.asked().text, /only on this computer/); o.says('Result: Gloves, 15 dollars.'); o.later(6); const m = await o.last(20); assert.match(m.text, /Gloves, 15 dollars\./); o.says('Result: Gloves, 20 dollars.'); await o.press(20, o.buttons(m)[0]); assert.equal((await o.texts(GROUP)).length, 0, 'not a version they have not read'); await o.press(20, o.buttons(await o.last(20))[0]); assert.match((await o.last(GROUP)).text, /20 dollars/);
});

test('without the whole office in the project, only the people in it get it', async (t) => {
  const o = await office(t, { people: ['Rob'] }); o.says('Now: done'); o.later(1); o.asked(); o.says(`Result: ${TEXT}`); o.later(6); const m = await o.last(20); assert.match(m.text, /I can show it to the others right away/); await o.press(20, o.buttons(m)[0]); assert.deepEqual([(await o.texts(GROUP)).length, (await o.texts(30)).filter((x) => /Gloves/.test(x.text)).length], [0, 0]); assert.match((await o.last(10)).text, /^Finished in Wheel: Too small\nMade by Rob's Pam\n\n[\s\S]+wheel-cover$/);
  const alone = await office(t, { people: ['Dylan'] }); alone.says('Now: done'); alone.later(1); alone.asked(); alone.says('Result: Gloves.'); alone.later(6); assert.deepEqual(alone.buttons(await alone.last(20)), [`finish:card:${alone.c}`, `plan:change:${alone.plan}`], 'nobody to show it to');
});

test('no answer, nothing to read, or work on GitHub: the old question comes as before', async (t) => {
  const o = await office(t); o.says('Now: done'); o.later(1); o.asked(); o.later(10); assert.doesNotMatch((await o.last(20)).text, /is done/); o.later(6); assert.match((await o.last(20)).text, /^Pam says "Too small" in Wheel is done:/); o.says(`Result: ${TEXT}`); o.later(1); assert.match((await o.last(20)).text, /^Pam finished "Too small"/, 'and a late answer still comes');
  const none = await office(t); none.says('Now: done'); none.later(6); none.asked(); none.says('Result: none'); none.later(1); assert.match((await none.last(20)).text, /^Pam says "Too small"/); const git = await office(t, { repo: 'https://github.com/someone/trip' }); git.says('Now: done'); git.later(6); assert.equal(git.asked(), null);
  const refuses = await office(t); refuses.says('Now: done'); for (let i = 0; i < 3; i += 1) { refuses.later(2); refuses.jobs.answer(refuses.pc.id, refuses.jobs.next(refuses.pc.id).id, 'failed'); } refuses.later(1); assert.equal(refuses.asked(), null); assert.match((await refuses.last(20)).text, /^Pam says "Too small"/, 'three tries, and then it goes on');
});

test('if the group can\'t be reached, the card is done and the button stays', async (t) => {
  const o = await office(t); o.says('Now: done'); o.later(1); o.asked(); o.says(`Result: ${TEXT}`); o.later(6); const [show] = o.buttons(await o.last(20)), real = o.results.group; o.results.group = async () => false; await o.press(20, show); assert.equal(o.row().state, 'done'); assert.match((await o.last(20)).text, /^The card is done, but I couldn't post in the group/); o.results.group = real; await o.press(20, show); assert.equal((await o.texts(GROUP)).length, 1);
});
