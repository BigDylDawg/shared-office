// Ideas from the group: who can suggest, where an idea goes, and what the group sees of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';
import { cardFrom } from '../hub/ideas.js';

const GROUP = { id: -500, type: 'supergroup', title: 'Friends' };
/** Dylan leads Trip with Rob in it. Tess is in the office but not in Trip. Zed is only in the group. */
async function office(t) {
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base });
  await until(() => logs.some((l) => l.includes('listening')));
  const { store, projects } = hub, [dylan, rob] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Tess', 30]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) }));
  store.setSetting('telegram_group', GROUP.id);
  const trip = projects.makeProject(dylan, { name: 'Trip', kind: 'research', people: ['Rob'] });
  const who = { dylan: tg.person(10, 'Dylan'), rob: tg.person(20, 'Rob'), tess: tg.person(30, 'Tess'), zed: tg.person(77, 'Zed') };
  const settle = async () => { await tg.settled(); }, group = () => tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === GROUP.id), buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
  const ask = async (id = trip) => { tg.press(who.dylan, `ideas:ask:${id}`); await settle(); return tg.numberOf(group().at(-1)); };
  const reply = async (from, text, to, more = {}) => { const n = tg.write(from, text, GROUP, { reply_to_message: { message_id: to }, ...more }); await settle(); return n; };
  const marks = () => tg.calls.filter((c) => c.method === 'setMessageReaction').map((c) => [c.message_id, c.reaction[0].emoji]), cards = () => projects.view(dylan).find((p) => p.id === trip).cards;
  const toLead = () => tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === 10 && /has an idea for/.test(c.text));
  await settle(); return { tg, hub, store, projects, dylan, rob, trip, who, settle, group, buttons, ask, reply, marks, cards, toLead };
}

test('the lead asks the group with one tap, and an idea from the project goes on the Board', async (t) => {
  const o = await office(t); o.tg.write(o.who.dylan, '/ideas'); await o.settle();
  assert.deepEqual(o.buttons(o.tg.calls.findLast((c) => c.chat_id === 10 && c.reply_markup)), [`ideas:ask:${o.trip}`]);
  const asked = await o.ask(); assert.match(o.group().at(-1).text, /^What would you like in Trip\? Reply to this message/);
  const n = await o.reply(o.who.rob, 'A map of the beaches', asked);
  assert.deepEqual(o.cards().map((c) => [c.title, c.note, c.state]), [['A map of the beaches', 'Idea from Rob.', 'todo']]);
  assert.deepEqual(o.marks(), [[n, '👍']]); assert.equal(o.group().length, 1, 'no words in the group'); assert.equal(o.toLead().length, 0);
});

test('an idea from anyone else waits for the lead, who can say yes or no once', async (t) => {
  const o = await office(t), asked = await o.ask(), a = await o.reply(o.who.zed, 'Go by train', asked), b = await o.reply(o.who.tess, 'Bring a boat', asked);
  assert.equal(o.cards().length, 0); assert.deepEqual(o.marks(), [[a, '👀'], [b, '👀']]);
  assert.deepEqual(o.toLead().map((c) => c.text), ['Zed has an idea for Trip:\n\nGo by train', 'Tess has an idea for Trip:\n\nBring a boat']);
  const [yes] = o.buttons(o.toLead()[0]), no = o.buttons(o.toLead()[1])[1];
  o.tg.press(o.who.rob, yes); o.tg.press(o.who.zed, yes); await o.settle(); assert.equal(o.cards().length, 0, 'only the lead decides');
  o.tg.write(o.who.dylan, '/waiting'); await o.settle(); assert.equal(o.toLead().length, 4, '/waiting shows both again');
  o.tg.press(o.who.dylan, yes); o.tg.press(o.who.dylan, yes); o.tg.press(o.who.dylan, no); await o.settle();
  assert.deepEqual(o.cards().map((c) => [c.title, c.note]), [['Go by train', 'Idea from Zed.']]); assert.deepEqual(o.marks().at(-1), [a, '👍']);
  o.tg.write(o.who.dylan, '/waiting'); await o.settle(); assert.equal(o.toLead().length, 4, 'nothing is left');
});

test('/idea works without a reply, and says what to do when it is empty', async (t) => {
  const o = await office(t); o.tg.write(o.who.zed, '/idea Snacks', GROUP); await o.settle(); assert.equal(o.toLead().length, 0, 'nobody asked yet');
  await o.ask(); o.tg.write(o.who.zed, '/idea@TestOfficeBot Snacks', GROUP); await o.settle(); assert.match(o.toLead().at(-1).text, /Snacks$/);
  o.tg.write(o.who.zed, '/idea', GROUP); await o.settle(); assert.match(o.group().at(-1).text, /^Write your idea for Trip after it/); assert.equal(o.toLead().length, 1);
});

test('only replies to that question count, in that group, while the project is open', async (t) => {
  const o = await office(t), asked = await o.ask(), before = o.tg.calls.length;
  await o.reply(o.who.zed, 'to something else', asked + 500); o.tg.write(o.who.zed, 'just talking', GROUP);
  o.tg.write(o.who.zed, 'in private', undefined, { reply_to_message: { message_id: asked } }); o.tg.write(o.who.zed, 'elsewhere', { id: -9, type: 'group' }, { reply_to_message: { message_id: asked } });
  await o.reply({ id: 5, is_bot: true, first_name: 'Bot' }, 'beep', asked); await o.settle(); assert.equal(o.tg.calls.length, before);
  o.store.setSetting('telegram_group', -600); o.tg.write(o.who.zed, 'same number, new group', { ...GROUP, id: -600 }, { reply_to_message: { message_id: asked } }); await o.settle(); assert.equal(o.tg.calls.length, before); o.store.setSetting('telegram_group', GROUP.id);
  o.projects.changeProject(o.dylan, o.trip, { action: 'close' }); await o.reply(o.who.zed, 'too late', asked); assert.equal(o.tg.calls.length, before);
});

test('one person cannot bury the lead, and nothing too long is cut in silence', async (t) => {
  const o = await office(t), asked = await o.ask(); for (let i = 1; i <= 6; i++) await o.reply(o.who.zed, `Idea ${i}`, asked);
  assert.equal(o.toLead().length, 5); assert.match(o.group().at(-1).text, /plenty to look at/);
  await o.reply(o.who.rob, 'x'.repeat(501), asked); assert.match(o.group().at(-1).text, /500 characters/); await o.reply(o.who.rob, '🎉', asked); assert.match(o.group().at(-1).text, /a few words/); assert.equal(o.cards().length, 0);
});

test('a photo counts by its caption, and words stand in when the group allows no reactions', async (t) => {
  const o = await office(t), asked = await o.ask(); await o.reply(o.who.rob, undefined, asked, { photo: [], caption: 'Like this one' }); assert.equal(o.cards()[0].title, 'Like this one');
  o.tg.refuses.add('setMessageReaction'); await o.reply(o.who.zed, 'Kites', asked); assert.equal(o.group().at(-1).text, 'Thanks. Dylan will have a look.');
});

test('only a lead can ask, and only about their own project', async (t) => {
  const o = await office(t); o.tg.write(o.who.rob, '/ideas'); await o.settle(); assert.match(o.tg.said(20).at(-1), /You don't lead a project/);
  o.tg.press(o.who.rob, `ideas:ask:${o.trip}`); o.tg.press(o.who.dylan, 'ideas:ask:999'); await o.settle(); assert.equal(o.group().length, 0);
});

test('a card keeps every word of a long idea', () => {
  assert.deepEqual(cardFrom('Add a pond', 'Rob'), { title: 'Add a pond', note: 'Idea from Rob.' });
  const long = 'Put a pond by the door. It should have ducks, and the ducks should follow whoever walks past with coffee.';
  assert.deepEqual(cardFrom(long, 'Rob'), { title: 'Put a pond by the door', note: `${long} (Idea from Rob.)` });
  const flat = 'ducks '.repeat(80).trim(), card = cardFrom(flat, 'Rob'); assert.ok(card.title.length <= 80 && card.title.endsWith('...')); assert.ok(card.note.startsWith(flat));
  assert.ok(cardFrom('y'.repeat(500), 'n'.repeat(60)).note.length <= 600);
});
