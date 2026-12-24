// When every card is taken, people can offer to help with one. With a stand-in for Telegram and no AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { helpPart } from '../hub/help.js';
import { answerText } from '../link/office.mjs';
import { splitHelp } from '../hub/setup.js';
import { TOKEN, testHub } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

/** Dylan and Rob each have a computer with an agent. Tess only has Telegram. */
async function office(t, { repo = 'https://github.com/someone/trip' } = {}) {
  const get = async () => ({ ok: true, status: 200, json: async () => [], text: async () => '' }), tg = await fakeTelegram(t), { hub, url } = await testHub(t, { token: TOKEN, telegramBase: tg.base, get });
  const { store, projects, jobs, floor, help } = hub, [dylan, rob, tess] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Tess', 30]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) }));
  const pcs = [dylan, rob].map((m) => { store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(m.id, `k${m.id}`, 1); return store.computerOf(m.id); }), real = store.now; let ahead = 0; store.now = () => real() + ahead;
  const beat = (who = [0, 1]) => who.forEach((i) => { jobs.heard(pcs[i], 'yes', true, true); floor.report(pcs[i].id, { app: 'open', agents: [{ name: ['Michael', 'Pam'][i], boss: true, role: '', state: 'idle' }] }); }); beat();
  const id = projects.makeProject(dylan, { name: 'Trip', kind: 'code', repo, people: ['Rob', 'Tess'] }), row = (title) => store.sql('SELECT * FROM card WHERE title = ?').get(title);
  /** Dylan's agent has this card, and its plan is approved. */
  const doing = (title, note = '') => { const c = projects.makeCard(dylan, id, { title, note }); projects.changeCard(dylan, c, { action: 'take', agent: 'Michael' }); const j = jobs.next(pcs[0].id); jobs.answer(pcs[0].id, j.id, 'given'); store.sql('UPDATE plan SET text = ?, ok = 1, answered = 1 WHERE card_id = ?').run('P', c); return { c, job: j.id }; };
  const texts = async (who) => { await tg.settled(); return tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === who); }, last = async (who) => (await texts(who)).at(-1), buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
  const wait = async () => { await tg.settled(); await new Promise((r) => setTimeout(r, 80)); await tg.settled(); }, press = async (who, data) => { tg.press(tg.person(who, 'x'), data); await wait(); return last(who); }, say = async (who, text) => { tg.write(tg.person(who, 'x'), text); await wait(); return last(who); };
  const answered = async (who, data) => { await press(who, data); return tg.calls.findLast((c) => c.method === 'answerCallbackQuery' || c.method === 'sendMessage' && c.chat_id === who).text; };
  const later = (minutes) => { ahead += minutes * 60_000; beat(); help.offer(); help.offer(); help.look(); }, given = (i) => { const j = jobs.next(pcs[i].id); jobs.answer(pcs[i].id, j.id, 'given'); return j; };
  return { url, store, projects, jobs, help, pcs, dylan, rob, tess, id, row, doing, texts, last, buttons, press, say, answered, later, given, beat };
}

test('an agent says which part, in words a friend can read', () => {
  assert.deepEqual(helpPart('Help: The sounds.\nMake a hit and a miss in /home/dylan/bird/sounds.js.\nAfter: the rules.\nNow: waiting'), { title: 'The sounds', what: 'Make a hit and a miss in a folder after the rules.' });
  for (const none of ['Help: none', 'help: None.', 'Help:', 'Help: no']) assert.deepEqual(helpPart(none), { none: true }); assert.deepEqual(helpPart('Help: No more lag'), { title: 'No more lag', what: '' }); for (const other of ['Now: help is here', 'I need help: which one?', '']) assert.equal(helpPart(other), null);
  const long = helpPart(`Help: Long\n${'word '.repeat(200)}`).what; assert.ok(long.length <= 461 && long.endsWith('word…'), 'a long one ends at a whole word');
  assert.ok(splitHelp('Bartholomew Longname').length < 1400); const letter = answerText({ title: 'X', ok: false, text: splitHelp('Rob') }, { file: '/hive/a.txt', first: false }); assert.match(letter, /Help: none\n[\s\S]+\/hive\/a\.txt/, 'the whole request fits, and the file comes after it');
});

test('who has nothing to do can offer help, the owner is asked first, and a part becomes their card', async (t) => {
  const o = await office(t), { c, job } = o.doing('Battle'), free = o.projects.makeCard(o.dylan, o.id, { title: 'Free one' }), before = (await o.texts(20)).length;
  assert.deepEqual(o.help.open(o.rob), [], 'free cards go first'); assert.throws(() => o.help.ask(o.rob, c), /free card to take first/); o.projects.changeCard(o.dylan, free, { action: 'remove' }); o.later(5); assert.equal((await o.texts(20)).length, before, 'they only just started');
  o.later(6); const m = await o.last(20); assert.equal((await o.texts(20)).length, before + 1); assert.equal(m.text, 'Every card you could take is taken right now. Do you want to help with this one?\n\n- Battle (Dylan, Trip)\n\nTap it and I ask Dylan first. If they say yes, a part of it becomes a card for you.'); assert.deepEqual(o.buttons(m), [`help:offer:${c}`]);
  assert.ok(!(await o.texts(30)).some((x) => /want to help/.test(x.text)), 'Tess has no agent for work on GitHub'); assert.deepEqual([o.dylan, o.rob, o.tess].map((who) => o.projects.view(who)[0].cards[0].canHelp), [false, true, false]);
  const page = (who, action) => fetch(`${o.url}/api/card`, { method: 'POST', headers: { Cookie: `office=${o.store.makeSession(o[who].id).token}`, Origin: o.url, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c, action }) }).then(async (r) => [r.status, await r.json()]);
  assert.equal((await page('dylan', 'help'))[0], 400, 'not with your own card'); const [status, got] = await page('rob', 'help'); assert.deepEqual([status, got.owner, got.projects[0].cards[0].canHelp], [200, 'Dylan', false], 'the Board has the same button'); assert.equal((await page('rob', 'help'))[0], 400, 'once');
  const a = await o.last(10); assert.match(a.text, /^Rob offers to help with your card "Battle"\.\n\nIf you say yes, Michael picks a part that Rob's agent can do/); assert.deepEqual(o.buttons(a), ['help:yes:1', 'help:write:1', 'help:no:1']); assert.equal(o.jobs.next(o.pcs[0].id), null, 'no agent hears of it before the yes');
  await o.say(10, '/waiting'); assert.deepEqual(o.buttons(await o.last(10)), o.buttons(a)); await o.press(20, 'help:yes:1'); assert.equal(o.jobs.next(o.pcs[0].id), null, "Rob can't say yes for Dylan");
  await o.press(10, 'help:yes:1'); const j = o.given(0); assert.deepEqual([j.kind, j.about, j.ok, j.agent], ['answer', job, false, 'Michael']); assert.match(j.text, /^My friend Rob offers to help/); assert.match((await o.last(20)).text, /^Dylan says yes to your help with "Battle"\. Michael is picking a part/);
  const asked = (await o.texts(10)).length; o.jobs.word(o.pcs[0], job, 'Help: The sounds\nA hit and a miss.'); const part = o.row('The sounds'); assert.deepEqual([part.state, part.owner_id, part.agent, part.made_by, part.note], ['doing', o.rob.id, 'Pam', o.dylan.id, 'A hit and a miss. (A part of card 1, "Battle".)']);
  assert.equal(o.jobs.next(o.pcs[1].id).title, 'The sounds'); assert.match((await o.last(20)).text, /^Your part of "Battle" is card 2: The sounds\. Dylan keeps the rest\./); assert.deepEqual((await o.texts(10)).slice(asked).map((x) => x.text), ['Rob does a part of "Battle" now. It\'s card 2: The sounds']);
  o.jobs.word(o.pcs[0], job, 'Help: The sounds\nA hit and a miss, please.'); assert.equal(o.store.sql('SELECT count(*) AS n FROM card').get().n, 2, 'said twice makes one card'); o.jobs.word(o.pcs[0], job, 'Now: the health bars'); assert.equal(o.projects.view(o.rob)[0].cards[0].now.text, 'the health bars');
  o.given(1); o.later(1); assert.equal(o.jobs.next(o.pcs[0].id), null); o.store.sql("UPDATE card SET state = 'done' WHERE id = ?").run(part.id); o.later(1); assert.match(o.given(0).text, /^The part Rob did for this card is finished: "The sounds", card 2\./); o.later(1); assert.equal(o.jobs.next(o.pcs[0].id), null, 'told once');
});

test('no stays no, nothing to split is said, and nobody is asked twice', async (t) => {
  const o = await office(t), one = o.doing('One'), two = o.doing('Two'); await o.press(20, `help:offer:${one.c}`); await o.press(10, 'help:no:1'); assert.equal((await o.last(20)).text, 'Dylan doesn\'t need help with "One" right now. Thanks for offering.'); assert.deepEqual(o.help.open(o.rob).map((c) => c.title), ['Two']); assert.throws(() => o.help.ask(o.rob, one.c), /doesn't need help any more/);
  await o.press(20, `help:offer:${two.c}`); await o.press(10, 'help:yes:2'); o.given(0); o.jobs.word(o.pcs[0], two.job, 'Help: none'); assert.match((await o.last(20)).text, /^There's no part of "Two" for you right now/); assert.match((await o.last(10)).text, /^Nothing of "Two" can be split off/); assert.equal((await o.last(10)).disable_notification, true);
  assert.deepEqual(o.help.open(o.rob), []); const n = (await o.texts(20)).length; o.later(3 * 24 * 60); assert.equal((await o.texts(20)).length, n); o.projects.changeCard(o.dylan, one.c, { action: 'put-back' }); assert.deepEqual(o.help.open(o.rob), [], 'now it is free to take instead');
  o.projects.changeCard(o.dylan, one.c, { action: 'take', agent: 'Michael' }); assert.deepEqual(o.help.open(o.rob).map((c) => c.title), ['One'], 'a new start');
});

test('the owner can say the part in their own words, also when no agent can be reached', async (t) => {
  const o = await office(t, { repo: null }), { c } = o.doing('Menu'); await o.press(30, `help:offer:${c}`); assert.match(o.buttons(await o.last(10)).join(), /help:yes:1/); o.jobs.wants.set(o.pcs[0].id, 'off');
  assert.match((await o.press(10, 'help:yes:1')).text, /^I can't reach your agent now, so tell me yourself\. Which part should Tess do\?/); assert.match((await o.press(10, 'help:write:1')).text, /^Which part should Tess do\? Your next message here becomes a card for Tess/);
  o.jobs.wants.set(o.pcs[0].id, 'yes'); await o.say(10, 'Pick the desserts. Three of them, with prices.'); const part = o.row('Pick the desserts'); assert.deepEqual([part.owner_id, part.agent, part.note], [o.tess.id, null, 'Pick the desserts. Three of them, with prices. (A part of card 1, "Menu".)']); assert.match(o.given(0).text, /^Tess's agent does a part of this card now: "Pick the desserts"\. It's card 2/);
  await o.say(10, 'hello'); assert.equal(o.store.sql('SELECT count(*) AS n FROM card').get().n, 2, 'only the next message counts'); o.projects.changeCard(o.dylan, part.id, { action: 'remove' }); o.later(1); assert.match(o.given(0).text, /is off the Board, so nobody is doing it/);
});

test('an answer that never comes, an agent that is slow, and a card that moves on', async (t) => {
  const o = await office(t), one = o.doing('One'), two = o.doing('Two'), three = o.doing('Three', 'After: 1.'); assert.deepEqual(o.help.open(o.rob).map((c) => c.title), ['One', 'Two'], 'Three waits itself');
  await o.press(20, `help:offer:${one.c}`); await o.press(10, 'help:yes:1'); o.given(0); o.later(31); const m = await o.last(10); assert.match(m.text, /^Michael hasn't picked a part for Rob yet, from "One"\./); assert.deepEqual(o.buttons(m), ['help:write:1', 'help:no:1']);
  o.later(24 * 60 + 1); assert.match((await o.texts(20)).map((x) => x.text).join('\n'), /There's no part of "One" for you/); await o.press(20, `help:offer:${two.c}`); o.projects.changeCard(o.dylan, two.c, { action: 'put-back' }); const said = await o.answered(10, 'help:yes:2'); assert.match(said, /settled already/); assert.equal(o.jobs.next(o.pcs[0].id), null);
  o.jobs.word(o.pcs[0], three.job, 'Help: me. Which colour?'); assert.match((await o.last(10)).text, /Help: me\. Which colour\?/, 'with no offer it is a question like any other');
});
