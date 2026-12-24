import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';
import { copyOffice } from '../hub/backup.js';

const GROUP = { id: -500, type: 'group', title: 'Office' }, SHARE = 'https://login.tailscale.com/admin/invite/TestInvite123';

async function office(t, more = {}) {
  const tg = await fakeTelegram(t), env = await testHub(t, { token: TOKEN, telegramBase: tg.base, publicUrl: 'https://office.tail1234.ts.net', ...more });
  await until(() => env.logs.some((l) => l.includes('listening')));
  const dylan = tg.person(10, 'Dylan'); env.hub.store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 });
  tg.move(dylan, GROUP, 'member'); await tg.settled();
  const answers = () => tg.calls.filter((c) => c.method === 'answerCallbackQuery'), asks = () => tg.calls.filter((c) => c.chat_id === 10 && /Let them in as/.test(c.text));
  const press = async (who, data = 'group:join', chat = -500) => { tg.press(who, data, chat); await tg.settled(); return answers().at(-1); };
  const write = async (who, text, chat) => { tg.write(who, text, chat); await tg.settled(); };
  /** Presses Start, then the button with their name on it. */
  const start = async (who) => { await write(who, '/start join'); const shown = tg.calls.findLast((c) => c.chat_id === who.id && c.reply_markup); if (shown) await press(who, shown.reply_markup.inline_keyboard[0][0].callback_data, who.id); };
  return { ...env, tg, dylan, answers, asks, press, write, start };
}

test('someone in the group gets in with the button, once Dylan says yes, and gets their steps', async (t) => {
  const { tg, hub, dylan, asks, press, write, start } = await office(t), riley = tg.person(20, 'Riley 🐙', 'ry');
  const menu = tg.calls.findLast((c) => c.method === 'setMyCommands' && c.scope.chat_id === -500);
  assert.deepEqual(menu.commands.map((c) => c.command), ['join', 'idea', 'status', 'help']);
  await write(riley, '/join@TestOfficeBot', GROUP);
  const shown = tg.calls.findLast((c) => c.chat_id === -500);
  assert.deepEqual(shown.reply_markup.inline_keyboard[0], [{ text: 'Get my invite', callback_data: 'group:join' }]);
  assert.equal((await press(riley)).url, 'https://t.me/TestOfficeBot?start=join');
  assert.equal(asks().length, 0, 'Dylan is not asked yet');
  assert.equal(hub.store.members().length, 1);

  await start(riley); await write(riley, '/start join');
  assert.equal(asks().length, 1, 'asked once'); assert.match(asks()[0].text, /Riley asked to join from the group[\s\S]*ID number: 20[\s\S]*Let them in as Riley\?/);
  assert.match(tg.said(20).at(-1), /already asked Dylan/);
  const wait = await press(riley); assert.match(wait.text, /already asked Dylan/); assert.equal(wait.show_alert, true); assert.equal(wait.url, undefined);
  assert.equal(hub.store.memberByTelegram(20), null, 'still not in');

  await press(dylan, asks()[0].reply_markup.inline_keyboard[0][0].callback_data, 10);
  assert.equal(hub.store.memberByTelegram(20).name, 'Riley');
  assert.match(tg.said(20).at(-1), /You're in, Riley[\s\S]*Which computer/);
  assert.match(tg.calls.findLast((c) => c.method === 'editMessageText' && c.chat_id === 10).text, /Riley still needs a Tailscale invite/);
  assert.equal((await press(riley)).url, 'https://t.me/TestOfficeBot?start=setup');
  await write(riley, '/start setup'); assert.match(tg.said(20).at(-1), /^Which computer/);
  assert.equal(asks().length, 1);
});

test('the group button works for each person who presses it, and only in the office group', async (t) => {
  const { tg, hub, asks, press, start } = await office(t), rob = tg.person(30, 'Rob'), other = tg.person(31, 'Rob', 'robert_b'), before = tg.calls.length;
  tg.press(rob, 'group:join', -7); tg.press(rob, 'group:join'); await tg.settled();
  assert.equal(tg.calls.length, before, 'no answer anywhere else'); assert.equal(hub.store.lastRequest(30), null);
  await press(rob); await press(other); await start(rob); await start(other);
  assert.deepEqual(asks().map((a) => /ID number: (\d+)/.exec(a.text)[1]), ['30', '31']);
  hub.store.addMember({ name: 'Peter', telegramId: 40 });
  const peter = tg.person(41, 'Peter', 'pete2'); await press(peter); await start(peter);
  assert.match(asks().at(-1).text, /Let them in as pete2\?/, 'a name that is taken is not offered');
});

test('someone turned down or removed cannot keep asking, but Dylan can still invite them', async (t) => {
  const { tg, hub, dylan, asks, press, write, start } = await office(t), rob = tg.person(30, 'Rob');
  await press(rob); await start(rob); await press(dylan, asks()[0].reply_markup.inline_keyboard[0][1].callback_data, 10);
  assert.match((await press(rob)).text, /Check with Dylan/);
  await write(rob, '/start join'); assert.equal(asks().length, 1);
  await write(dylan, '/invite Rob'); await write(rob, `/start ${/start=(\S+)/.exec(tg.said(10).at(-1))[1]}`);
  assert.equal(asks().length, 2); await press(dylan, asks()[1].reply_markup.inline_keyboard[0][0].callback_data, 10);
  assert.equal(hub.store.memberByTelegram(30).name, 'Rob');
  hub.store.removeMember(hub.store.memberByTelegram(30).id);
  assert.match((await press(rob)).text, /Check with Dylan/); assert.equal(asks().length, 2);
});

test('a full office says so, and an old press runs out', async (t) => {
  const { tg, hub, asks, press, write, start } = await office(t), eve = tg.person(50, 'Eve'), store = hub.store;
  await press(eve); store.sql('UPDATE request SET made = made - 90000000').run(); await write(eve, '/start join'); assert.equal(asks().length, 0);
  await press(eve); await start(eve); assert.equal(asks().length, 1, 'pressing again starts fresh');
  for (const n of ['A', 'B', 'C', 'D']) store.addMember({ name: n });
  assert.match((await press(tg.person(51, 'Mo'))).text, /All 5 places/); assert.equal(store.lastRequest(51), null);
});

test("the Tailscale invite is Dylan's to set, only members see it, and copies leave it out", async (t) => {
  const { tg, hub, folder, dylan, press, write } = await office(t), riley = tg.person(20, 'Riley'); hub.store.addMember({ name: 'Riley', telegramId: 20 });
  const step1 = async () => { await press(riley, 'setup:linux:0', 20); return tg.calls.findLast((c) => c.method === 'editMessageText').text; };
  assert.match(await step1(), /invite that Dylan sent you/);
  await write(riley, `/tailscale ${SHARE}`); assert.match(tg.said(20).at(-1), /Only the person who runs/);
  for (const bad of ['http://login.tailscale.com/x', 'https://login.tailscale.com.evil.example/x', 'https://login.tailscale.com', 'hello', `${SHARE} extra`]) { await write(dylan, `/tailscale ${bad}`); assert.match(tg.said(10).at(-1), /isn't a Tailscale invite/); }
  assert.equal(hub.store.setting('tailscale_invite'), null);
  await write(dylan, `/tailscale ${SHARE}`, GROUP); assert.equal(hub.store.setting('tailscale_invite'), null, 'not from the group');
  await write(dylan, `/tailscale ${SHARE}`); assert.match(tg.said(10).at(-1), /^Saved/);
  assert.ok((await step1()).includes(SHARE)); assert.ok(!tg.said(-500).some((s) => s.includes(SHARE)));
  await write(dylan, '/invite Rob'); assert.doesNotMatch(tg.said(10).at(-1), /Tailscale/);
  const file = copyOffice(hub.store, join(folder, 'copy.db')); assert.ok(!readFileSync(file).includes('TestInvite123'));
  await write(dylan, '/tailscale off'); assert.match(await step1(), /invite that Dylan sent you/);
});

test('naming the bot in the group works too, but ordinary chat is left alone', async (t) => {
  const { tg, write } = await office(t), riley = tg.person(20, 'Riley'), n = tg.said(-500).length;
  await write(riley, 'morning all', GROUP); await write(riley, 'ask @TestOfficeBot2', GROUP); await write(riley, '/join@OtherBot', GROUP); assert.equal(tg.said(-500).length, n);
  await write(riley, 'hey @testofficebot, invite me?', GROUP); assert.equal(tg.said(-500).length, n + 1);
});

test('they pick their own name before Dylan is asked', async (t) => {
  const { tg, hub, dylan, asks, press, write } = await office(t), rob = tg.person(30, 'RobbieX', 'rx'), button = () => tg.calls.findLast((c) => c.chat_id === 30 && c.reply_markup).reply_markup.inline_keyboard[0][0];
  await write(rob, 'Rob'); assert.equal(tg.said(30).length, 0, 'no answer before they press the button in the group');
  await press(rob); await write(rob, '/start join');
  assert.match(tg.said(30).at(-1), /What name should Test office show/); assert.equal(button().text, 'Use RobbieX'); const old = button().callback_data;
  for (const [typed, reply] of [['🐙', /letters or numbers/], ['x'.repeat(25), /too long/], ['dylan', /already a Dylan/]]) { await write(rob, typed); assert.match(tg.said(30).at(-1), reply); }
  await write(rob, 'Rob 🎸'); assert.equal(button().text, 'Use Rob'); assert.equal(asks().length, 0);
  assert.match((await press(rob, old, 30)).text, /newest button/); assert.equal(asks().length, 0);
  tg.press(tg.person(31, 'Eve'), button().callback_data, 31); tg.press(rob, button().callback_data, -500); await tg.settled(); assert.equal(asks().length, 0, 'only theirs, only in private');
  await press(rob, button().callback_data, 30); await press(rob, button().callback_data, 30);
  assert.equal(asks().length, 1); assert.match(asks()[0].text, /Telegram name: RobbieX[\s\S]*Let them in as Rob\?/);
  const n = tg.said(30).length; await write(rob, 'Robert'); assert.equal(tg.said(30).length, n, 'the name is set once Dylan has been asked');
  await press(dylan, asks()[0].reply_markup.inline_keyboard[0][0].callback_data, 10);
  assert.equal(hub.store.memberByTelegram(30).name, 'Rob');
});

test('a member can change their name later, and it changes everywhere', async (t) => {
  const { tg, hub, dylan, write } = await office(t), rob = tg.person(30, 'Rob'), m = hub.store.addMember({ name: 'Rob', telegramId: 30 });
  await write(rob, '/name'); assert.match(tg.said(30).at(-1), /You're Rob in the office/);
  await write(rob, '/name Dylan'); assert.match(tg.said(30).at(-1), /already a Dylan/);
  await write(rob, '/name rob'); assert.equal(hub.store.member(m.id).name, 'rob', 'fixing capitals is fine');
  await write(rob, '/name Robert'); assert.match(tg.said(30).at(-1), /You're Robert/);
  assert.ok(hub.floor.snapshot().wings.some((w) => w.name === 'Robert')); assert.match(tg.said(10).at(-1), /rob changed their name to Robert/);
  await write(dylan, '/status'); assert.match(tg.said(10).at(-1), /Robert: /); assert.equal(hub.store.memberByName('Rob'), null);
});
