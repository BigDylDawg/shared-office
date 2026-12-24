import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const GROUP = { id: -500, type: 'group', title: 'Office' };

async function office(t) {
  const tg = await fakeTelegram(t), env = await testHub(t, { token: TOKEN, telegramBase: tg.base });
  await until(() => env.logs.some((l) => l.includes('listening')));
  const dylan = tg.person(10, 'Dylan'), stranger = tg.person(66, 'Mallory', 'dylan');
  const admin = env.hub.store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 });
  await tg.settled(); tg.calls.length = 0;
  return { ...env, tg, dylan, stranger, admin };
}
async function letIn(env, id, name) {
  const { tg, dylan } = env, friend = tg.person(id, name);
  tg.write(dylan, `/invite ${name}`); await tg.settled();
  tg.write(friend, `/start ${/start=(\S+)/.exec(tg.said(10).at(-1))[1]}`); await tg.settled();
  tg.press(dylan, tg.calls.findLast((c) => c.reply_markup).reply_markup.inline_keyboard[0][0].callback_data); await tg.settled();
  return friend;
}

test('a stranger gets no answer to anything, in private or in the group', async (t) => {
  const { tg, stranger, dylan, hub } = await office(t);
  tg.move(dylan, GROUP, 'member'); await tg.settled(); tg.calls.length = 0;
  for (const text of ['hi', '/start', '/start WRONG-CODE', '/help', '/status', '/floor', '/code', '/setup', '/invite Me', '/remove Dylan', '/tailscale', '/join', '/status@TestOfficeBot']) { tg.write(stranger, text); if (!['/start', '/start WRONG-CODE', '/code', '/setup', '/join'].includes(text)) tg.write(stranger, text, GROUP); }
  tg.write(stranger, '/start join'); tg.write(stranger, '/start setup'); tg.press(stranger, 'group:join'); tg.press(stranger, 'group:join', -9); // never pressed the button in the office's group
  for (const data of ['join:yes:1', 'remove:yes:1', 'setup:linux:2', 'setup:pick:0', '', 'x']) tg.press(stranger, data);
  tg.give({ message: { message_id: 1, chat: GROUP, text: '/status' } }); // no sender
  tg.give({ message: { message_id: 1, chat: GROUP, from: { id: 1087968824, is_bot: true }, text: '/status' } }); // hidden group admin
  tg.give({ poll: {} }); tg.give({ message: { message_id: 1, from: stranger, chat: { id: 66, type: 'private' }, photo: [] } });
  await tg.settled();
  assert.deepEqual(tg.calls, []);
  assert.equal(hub.store.members().length, 1);
});

test('an invited friend is let in only after Dylan says yes, then gets a working computer code', async (t) => {
  const env = await office(t), { tg, dylan, hub } = env, riley = tg.person(20, 'Riley <b>', 'ry');
  tg.write(dylan, '/invite Riley'); await tg.settled();
  const link = /https:\/\/t\.me\/TestOfficeBot\?start=([A-Za-z0-9_-]{1,64})$/.exec(tg.said(10).at(-1));
  assert.ok(link, 'the invite link fits what Telegram allows');
  tg.write(riley, `/start ${link[1]}`); await tg.settled();
  assert.equal(hub.store.memberByTelegram(20), null, 'not in yet');
  tg.write(riley, '/status'); await tg.settled();
  assert.equal(tg.said(20).length, 1, 'still silence while waiting');
  const ask = tg.calls.findLast((c) => c.reply_markup);
  assert.equal(ask.chat_id, 10); assert.match(ask.text, /ID number: 20/);
  const yes = ask.reply_markup.inline_keyboard[0][0].callback_data;
  tg.press(riley, yes); await tg.settled();
  assert.equal(hub.store.memberByTelegram(20), null, "can't approve themselves");
  tg.press(dylan, yes); tg.press(dylan, yes); await tg.settled();
  assert.equal(hub.store.memberByTelegram(20).name, 'Riley');
  assert.equal(hub.store.members().length, 2);
  assert.match(tg.said(20).at(-1), /You're in, Riley[\s\S]*Which computer/);
  assert.deepEqual(tg.calls.findLast((c) => c.reply_markup).reply_markup.inline_keyboard[0].map((b) => b.text), ['Windows', 'Mac', 'Linux']);
  tg.press(riley, 'setup:windows:2'); await tg.settled();
  const code = /join http:\S+ (\S+)/.exec(tg.calls.at(-1).text)[1];
  assert.equal(hub.store.takeCode('computer', code).member_id, hub.store.memberByTelegram(20).id);
  tg.calls.length = 0; tg.write(tg.person(21, 'Copycat'), `/start ${link[1]}`); await tg.settled();
  assert.deepEqual(tg.calls, [], 'the invite is used up');
});

test('saying no keeps them out', async (t) => {
  const { tg, dylan, hub } = await office(t);
  tg.write(dylan, '/invite Rob'); await tg.settled();
  tg.write(tg.person(30, 'Rob'), `/start ${/start=(\S+)/.exec(tg.said(10).at(-1))[1]}`); await tg.settled();
  const [yes, no] = tg.calls.findLast((c) => c.reply_markup).reply_markup.inline_keyboard[0].map((b) => b.callback_data);
  tg.press(dylan, no); await tg.settled(); tg.press(dylan, yes); await tg.settled();
  assert.equal(hub.store.memberByTelegram(30), null);
  assert.match(tg.said(30).at(-1), /wasn't approved/);
});

test('members can look, but only Dylan can invite or remove', async (t) => {
  const env = await office(t), { tg, hub, dylan } = env, riley = await letIn(env, 20, 'Riley'), rob = await letIn(env, 30, 'Rob');
  tg.calls.length = 0;
  tg.write(riley, '/invite Friend'); tg.write(riley, '/remove Rob'); tg.press(riley, `remove:yes:${hub.store.memberByName('Rob').id}`); await tg.settled();
  assert.equal(hub.store.members().length, 3);
  assert.equal(tg.said(20).filter((s) => /Only the person who runs/.test(s)).length, 2);
  tg.write(riley, '/status'); await tg.settled();
  assert.equal(tg.said(20).at(-1), '0 of 3 online\nDylan: no computer connected yet\nRiley: no computer connected yet\nRob: no computer connected yet');
  tg.write(riley, '/floor'); await tg.settled();
  assert.match(tg.said(20).at(-1), /\/enter#[A-Z0-9-]+$/);
  assert.ok(tg.calls.filter((c) => c.method === 'sendMessage').every((c) => c.link_preview_options.is_disabled && !c.parse_mode));

  tg.write(dylan, '/remove rob'); await tg.settled();
  assert.ok(hub.store.memberByName('Rob'), 'asks first');
  tg.press(dylan, `remove:yes:${hub.store.memberByName('Rob').id}`); await tg.settled();
  assert.equal(hub.store.memberByName('Rob'), null);
  tg.calls.length = 0; tg.write(rob, '/status'); await tg.settled();
  assert.deepEqual(tg.calls, []);
  tg.write(dylan, '/remove Dylan'); await tg.settled();
  assert.equal(hub.store.memberByName('Dylan').role, 'admin');
});

test('one group only: Dylan picks it, anyone else\'s is left at once', async (t) => {
  const { tg, dylan, stranger, hub } = await office(t), left = () => tg.calls.filter((c) => c.method === 'leaveChat').map((c) => c.chat_id);
  tg.move(stranger, { id: -1, type: 'group' }, 'member'); await tg.settled();
  assert.deepEqual(left(), [-1]); assert.equal(hub.store.setting('telegram_group'), null);
  tg.move(dylan, GROUP, 'member'); await tg.settled();
  assert.equal(hub.store.setting('telegram_group'), '-500');
  tg.move(dylan, { id: -2, type: 'supergroup' }, 'member'); await tg.settled();
  assert.deepEqual(left(), [-1, -2]);
  tg.write(dylan, '/status', { id: -3, type: 'group' }); tg.write(dylan, '/status@OtherBot', GROUP); await tg.settled();
  assert.equal(tg.said(-3).length, 0); assert.equal(tg.said(-500).length, 1, 'only the hello');
  tg.write(dylan, '/status@testofficebot', GROUP); tg.write(dylan, '/floor', GROUP); await tg.settled();
  assert.match(tg.said(-500)[0], /Get my invite|tap the button/); assert.match(tg.said(-500)[1], /^0 of 1 online/);
  assert.ok(!tg.said(-500).some((s) => s.includes('/enter#')), 'no sign-in links in the group');
  tg.give({ message: { message_id: 1, from: dylan, chat: GROUP, migrate_to_chat_id: -100500 } }); await tg.settled();
  assert.equal(hub.store.setting('telegram_group'), '-100500');
  const lists = () => tg.calls.filter((c) => c.method === 'setMyCommands' && c.scope.chat_id === -100500);
  assert.equal(lists().length, 1); assert.equal(lists()[0].commands[0].command, 'join', 'the upgraded group gets the command list too');
  tg.give({ message: { message_id: 2, from: dylan, chat: { id: -100500, type: 'supergroup' }, migrate_from_chat_id: -500 } }); await tg.settled();
  assert.equal(lists().length, 1, 'the second notice changes nothing');
  tg.give({ message: { message_id: 3, from: stranger, chat: { id: -9, type: 'supergroup' }, migrate_from_chat_id: -8 } }); await tg.settled();
  assert.equal(hub.store.setting('telegram_group'), '-100500', "another group's move is ignored");
  tg.move(dylan, { id: -100500, type: 'supergroup' }, 'left'); await tg.settled();
  assert.equal(hub.store.setting('telegram_group'), null);
});

test('Dylan connects Telegram to the place made on the computer', async (t) => {
  const { tg, hub } = await office(t), m = hub.store.addMember({ name: 'Peter' }), code = hub.store.makeCode('telegram', { memberId: m.id });
  tg.write(tg.person(40, 'P'), `/start ${code}`); await tg.settled();
  assert.equal(hub.store.memberByTelegram(40).name, 'Peter');
  assert.equal(hub.store.members().length, 2);
});

test('the bot token never reaches the log, and a bad one is explained', async (t) => {
  const tg = await fakeTelegram(t), bad = await testHub(t, { token: 'wrong:token-value', telegramBase: tg.base }), gone = await testHub(t, { token: TOKEN, telegramBase: 'http://127.0.0.1:9' });
  await until(() => bad.logs.some((l) => l.includes('does not accept this bot token')));
  await until(() => gone.logs.some((l) => l.includes('Could not reach Telegram')));
  assert.ok(![...bad.logs, ...gone.logs].some((l) => l.includes('token-value') || l.includes(TOKEN)));
  assert.equal((await fetch(`${gone.url}/healthz`)).status, 200, 'the floor works without Telegram');
});
