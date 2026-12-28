// New cards from agents: what they find while they work goes on the Board. With a stand-in for Telegram and no AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST, newCards, wantsCards, withHow } from '../hub/found.js';
import { askCardsHelp, cardsAddedHelp, newCardsHelp } from '../hub/setup.js';
import { answerText, jobText } from '../link/office.mjs';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const ASK = 'Play it five times. Make a card for each problem you find.', TWO = 'New card: The Run button stays grey\nI tapped twice.\nIt stayed grey.\n\nNew card: Text is cut off on a phone\nThe last word is gone.';
/** Rob's agent Pam has a card with an approved plan. Dylan and Tess are in the project too. */
async function office(t, { repo = 'https://github.com/someone/trip', note = ASK } = {}) {
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base, get: async () => ({ ok: true, status: 200, json: async () => [], text: async () => '' }) }); await until(() => hub.pulls.timer);
  const { store, projects, jobs, floor, found, pulls } = { ...hub, found: hub.jobs.found }, [dylan, rob, tess] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Tess', 30]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) }));
  store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(rob.id, 'k', 1); const pc = store.computerOf(rob.id), real = store.now; let ahead = 0; store.now = () => real() + ahead;
  const beat = () => { jobs.heard(pc, 'yes', true, true); floor.report(pc.id, { app: 'open', agents: [{ name: 'Pam', boss: true, role: '', state: 'idle' }] }); }; beat();
  const id = projects.makeProject(dylan, { name: 'Trip', kind: 'code', repo, people: ['Rob', 'Tess'] }), c = projects.makeCard(dylan, id, { title: 'Try to break it', note }); projects.changeCard(rob, c, { action: 'take', agent: 'Pam' });
  const letter = jobs.next(pc.id), job = letter.id; jobs.answer(pc.id, job, 'given'); const okay = () => store.sql('UPDATE plan SET text = ?, ok = 1, answered = 1 WHERE job = ?').run('P', job);
  const texts = async (who) => { await tg.settled(); return tg.calls.filter((x) => x.method === 'sendMessage' && x.chat_id === who); }, last = async (who) => (await texts(who)).at(-1), buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
  const press = async (who, data) => { tg.press(tg.person(who, 'x'), data); await tg.settled(); await new Promise((r) => setTimeout(r, 80)); return last(who); };
  const cards = () => store.sql('SELECT * FROM card WHERE project_id = ? AND id <> ? ORDER BY number').all(id, c), given = () => { const j = jobs.next(pc.id); if (j) jobs.answer(pc.id, j.id, 'given'); return j; }, says = (text) => jobs.word(pc, job, text);
  await pulls.look();
  return { store, projects, jobs, found, pulls, logs, dylan, rob, tess, pc, id, c, letter, okay, texts, last, buttons, press, cards, given, says, later: (minutes) => { ahead += minutes * 60_000; beat(); }, see: (who) => projects.view(who)[0].cards.find((x) => x.id === c) };
}

test('new cards are read the way agents write them', () => {
  assert.deepEqual(newCards(TWO), { cards: [{ title: 'The Run button stays grey', what: 'I tapped twice. It stayed grey.' }, { title: 'Text is cut off on a phone', what: 'The last word is gone.' }], rest: '', lost: null });
  assert.deepEqual(newCards('Here they are:\n1. **New card:** One.\n- new card 2: Two\n## New card: Three\nLook in /home/rob/x/y.js.\nAfter: 4.\nNow: done'), { cards: [{ title: 'One', what: '' }, { title: 'Two', what: '' }, { title: 'Three', what: 'Look in a folder after 4.' }], rest: 'Here they are:\nNow: done', lost: null });
  assert.deepEqual(newCards('New card:\nThe title came after it\nMore'), { cards: [{ title: 'The title came after it', what: 'More' }], rest: '', lost: null }); for (const none of ['New card: none', 'New card:', 'A new card is needed?', 'Now: writing a new card: soon']) assert.deepEqual(newCards(none).cards, [], none);
  const long = newCards(`New card: ${'word '.repeat(40)}\n${'more '.repeat(200)}`).cards[0]; assert.ok(long.title.length <= 111 && long.title.endsWith('word…') && long.what.startsWith('word word') && long.what.length <= 441 && long.what.endsWith('…'), 'nothing is cut in the middle of a word, and the whole title is in the details');
  const cut = newCards(`New card: One\n${'x '.repeat(1480)}\nNew card: Two and the re`); assert.deepEqual([cut.cards.map((c) => c.title), cut.lost], [['One'], 'Two and the re'], 'the office program sends 3000 letters at most');
});

test('which cards ask for new cards, and the words fit in what the office program passes on', () => {
  for (const yes of [ASK, 'Done when every problem is its own new card that says what you did.', 'Write new cards for the rest.', 'One card for each bug.']) assert.ok(wantsCards(yes), yes); assert.ok(wantsCards('', 'done. 8 problems are on the Board')); assert.ok(wantsCards('', 'done. Six problems found, each now its own card'));
  for (const no of ['So this doesn\'t have to wait for card 3.', 'Make the cards on the Board bigger.', '(A part of card 2, "Too small".)', '']) assert.ok(!wantsCards(no, 'done. The page works'), no);
  assert.match(withHow(ASK), /New card:/); assert.equal(withHow('Add photos.'), 'Add photos.'); const full = `${ASK} ${'x'.repeat(535)}`; assert.equal(withHow(full), full, 'not if it would be cut off');
  for (const text of [newCardsHelp, askCardsHelp({ number: 21, done: true }), askCardsHelp({ number: 21, done: false }), cardsAddedHelp({ fresh: Array.from({ length: MOST }, (_, i) => ({ number: 100 + i })), there: [], lost: 'x'.repeat(110), full: null })]) { assert.ok(text.length < 1500, `${text.length}`); assert.ok(answerText({ title: 'X', ok: false, text }, { file: '/hive/a.txt', first: false }).includes(text), 'all of it arrives'); }
  assert.match(cardsAddedHelp({ fresh: [{ number: 22 }], there: [3, 4], lost: null, full: null }), /^Your new card is on our Board now, in the order you wrote them: card 22\.\n\nAlready on the Board, so not added again: cards 3 and 4\./);
});

test('what an agent finds goes on the Board once, and its owner and the agent hear about it', async (t) => {
  const o = await office(t); assert.match(jobText(o.letter, { file: '/f' }), /Details: Play it five times.*write "New card:" and its title in your plan's file/); o.says(`My plan:\n${TWO}`); assert.deepEqual(o.cards(), [], 'before the OK it is only a plan'); assert.match((await o.last(20)).text, /My plan:/); o.okay();
  const before = [(await o.texts(20)).length, (await o.texts(30)).length]; o.says(`I found these:\n${TWO}\nNow: done. Two problems`);
  assert.deepEqual(o.cards().map((c) => [c.number, c.title, c.note, c.state, c.made_by]), [[2, 'The Run button stays grey', 'I tapped twice. It stayed grey. (Found while doing card 1, "Try to break it".)', 'todo', o.rob.id], [3, 'Text is cut off on a phone', 'The last word is gone. (Found while doing card 1, "Try to break it".)', 'todo', o.rob.id]]);
  assert.equal(o.see(o.dylan).now.text, 'done. Two problems', 'the Now line still counts'); const m = await o.texts(20); assert.equal(m.length, before[0] + 1, 'one message, and "I found these" is not a question'); assert.match(m.at(-1).text, /^Pam found 2 things to do while working on "Try to break it"\. They are cards in Trip now:\n\n2\. The Run button stays grey\n3\. Text is cut off on a phone\n\nI offer them/); assert.equal((await o.texts(30)).length, before[1]);
  const back = o.given(); assert.deepEqual([back.kind, back.about], ['answer', o.letter.id]); assert.match(back.text, /in the order you wrote them: cards 2 and 3\./);
  o.projects.changeCard(o.rob, o.cards()[0].id, { action: 'remove' }); o.says(`${TWO}\nNow: done`); assert.deepEqual(o.cards().map((c) => c.number), [3], 'the same file again changes nothing, and what was removed stays away'); assert.equal(o.jobs.next(o.pc.id), null);
  o.projects.makeCard(o.dylan, o.id, { title: 'Sounds are missing' }); o.says('New card: Sounds are missing!\nNew card: Fight 5 is too hard\nShould I also try the old game?'); assert.deepEqual(o.cards().map((c) => c.title), ['Text is cut off on a phone', 'Sounds are missing', 'Fight 5 is too hard']); assert.match(o.given().text, /are on our|card is on our[\s\S]*Already on the Board, so not added again: card 4\./);
});

test('only for the card its owner has, only in that project, and not without end', async (t) => {
  const o = await office(t); o.okay(); o.says(Array.from({ length: MOST + 3 }, (_, i) => `New card: Problem ${i + 1}`).join('\n')); assert.equal(o.cards().length, MOST); assert.match((await o.last(20)).text, /That's the most new cards one card can bring: 20\. 3 more didn't fit\.$/); assert.match(o.given().text, /cards 2, 3,[\s\S]*That's the most/);
  o.says('New card: One more'); assert.equal(o.cards().length, MOST); o.jobs.word(o.pc, 'f'.repeat(16), 'New card: Wrong job'); o.jobs.word({ id: 99, member_id: o.tess.id }, o.letter.id, 'New card: Not hers'); assert.equal(o.cards().length, MOST);
  const p = await office(t); p.okay(); p.projects.changeCard(p.rob, p.c, { action: 'put-back' }); p.projects.changeCard(p.dylan, p.c, { action: 'take', agent: null }); p.says('New card: Too late'); assert.deepEqual(p.cards(), []);
});

test('an agent that says its cards are on the Board when none came is asked for them first', async (t) => {
  const o = await office(t); o.okay(); o.says('Now: done. 2 problems are on the Board'); const n = (await o.texts(20)).length; o.later(6); o.jobs.saidDone(); assert.equal((await o.texts(20)).length, n, 'its owner isn\'t asked yet');
  o.found.look(); const ask = o.given(); assert.match(ask.text, /^You say this card is done, but no new cards from it have reached our office's Board/); o.found.look(); assert.equal(o.jobs.next(o.pc.id), null, 'once, and nothing else meanwhile'); o.jobs.saidDone(); assert.equal((await o.texts(20)).length, n);
  o.says(TWO); assert.equal(o.cards().length, 2); o.given(); o.jobs.saidDone(); const m = await o.last(20); assert.match(m.text, /^Pam says "Try to break it" in Trip is done/); assert.deepEqual(o.buttons(m), [`finish:card:${o.c}`, `plan:change:1`]);
  const p = await office(t); p.okay(); p.says('Now: done. Tried it all'); p.later(6); p.found.look(); p.given(); p.later(1); p.says('Now: done, there is nothing to add'); p.later(6); p.jobs.saidDone(); assert.match((await p.last(20)).text, /there is nothing to add/); assert.deepEqual(p.cards(), []);
  const q = await office(t); q.okay(); q.says('Now: done. All on the Board'); q.later(6); q.found.look(); q.given(); q.later(16); q.jobs.saidDone(); assert.match((await q.last(20)).text, /says "Try to break it" in Trip is done/, 'no answer is no reason to wait forever');
});

test('cards that were closed a moment ago can still bring theirs, and every agent hears once how it works', async (t) => {
  const o = await office(t); o.okay(); o.says('Now: done. 2 problems are on the Board'); await o.press(20, `finish:card:${o.c}`); assert.equal(o.see(o.rob).state, 'done'); o.found.look(); assert.match(o.given().text, /^Card 1 is closed, but no new cards/); o.says(TWO); assert.equal(o.cards().length, 2); assert.match(o.given().text, /cards 2 and 3/); assert.equal(o.see(o.rob).state, 'done');
  const p = await office(t); p.okay(); p.says('Now: done. 2 problems are on the Board'); await p.press(20, `finish:card:${p.c}`); p.later(9 * 60); p.found.look(); assert.equal(p.jobs.next(p.pc.id), null, 'not a day later');
  const q = await office(t, { note: 'Add photos.' }); q.found.look(); assert.equal(q.jobs.next(q.pc.id), null, 'not before a plan is approved'); q.okay(); q.found.look(); assert.equal(q.given().text, newCardsHelp); q.found.look(); assert.equal(q.jobs.next(q.pc.id), null); q.says('New card: The map is upside down'); assert.equal(q.cards()[0].title, 'The map is upside down');
});

test('a project that isn\'t on GitHub gets the same question when a card is done', async (t) => {
  const o = await office(t, { repo: null, note: 'Write it up.' }); o.okay(); o.says('Now: done. The write-up is ready'); assert.deepEqual([o.see(o.rob).next.text, o.see(o.rob).next.you, o.see(o.dylan).next.text], ["Your turn: Pam says it's done. Tell the bot in Telegram if it is.", true, "Rob's Pam says it's done. Waiting for Rob to agree."]);
  o.jobs.results.look(); assert.match(o.given().text, /^Card 1 is finished, but the result is only on this computer/); o.later(16); o.jobs.saidDone(); const n = (await o.texts(20)).length, m = await o.last(20); assert.match(m.text, /^Pam says "Try to break it" in Trip is done:\n\ndone\. The write-up is ready\n\nIf you're happy with it, tap It's done\. You can also ask a friend/); assert.deepEqual(o.buttons(m), [`finish:card:${o.c}`, `ready:card:${o.c}`, 'plan:change:1']);
  o.jobs.saidDone(); assert.equal((await o.texts(20)).length, n, 'once'); assert.equal(o.jobs.mine(o.rob).done.length, 1, 'and it stays in /waiting'); await o.press(20, `finish:card:${o.c}`); assert.equal(o.see(o.rob).state, 'done');
});
