import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';
import { Bot } from '../hub/bot.js';
import { NEWS, PROGRAM, newsMessage } from '../hub/news.js';
import { VERSION } from '../link/office.mjs';

const newsText = (entries) => newsMessage(entries).text;

const TWO = [{ id: 1, items: ['One thing.'] }, { id: 2, items: ['Another thing.'] }];
async function office(t, people = true) {
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base });
  await until(() => hub.pulls.timer);
  hub.store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 });
  if (people) { hub.store.addMember({ name: 'Rob', telegramId: 20 }); hub.store.addMember({ name: 'Brendan', telegramId: 30 }); hub.store.addMember({ name: 'Peter' }); }
  await tg.settled(); hub.store.setSetting('news_done', null); hub.store.setSetting('news_shown', null); tg.calls.length = 0;
  const lost = new Set(), telegram = async (method, params) => { if (lost.has(params.chat_id)) throw new Error('blocked'); return (await (await fetch(`${tg.base}/bot${TOKEN}/${method}`, { method: 'POST', body: JSON.stringify(params) })).json()).result; };
  const start = (news) => new Bot({ store: hub.store, floor: hub.floor, projects: hub.projects, telegram, publicUrl: 'http://127.0.0.1', username: 'TestOfficeBot', news });
  return { tg, hub, start, lost };
}

test('news goes to everyone by itself, once, and Dylan sees who got it', async (t) => {
  const { tg, start, lost } = await office(t);
  await start(TWO).sendNews(); await start(TWO).sendNews(); // a restart doesn't send it again
  for (const id of [20, 30]) assert.deepEqual(tg.said(id), [newsText(TWO)]);
  assert.equal(tg.said(10).length, 1); assert.match(tg.said(10)[0], /^I sent this to Rob, Brendan\.\n\nNew in the office:/); assert.equal(tg.calls.some((c) => c.reply_markup), false, 'nothing to approve');
  lost.add(30); await start([...TWO, { id: 3, items: ['Third.'] }]).sendNews(); assert.match(tg.said(10).at(-1), /^I sent this to Rob\. I couldn't reach Brendan\.[\s\S]*- Third\.$/); assert.doesNotMatch(tg.said(20).at(-1), /One thing/);
});

test('with nobody else in the office nothing is sent, and newcomers start up to date', async (t) => {
  const { tg, hub, start } = await office(t, false); await start(TWO).sendNews(); hub.store.addMember({ name: 'Rob', telegramId: 20 }); await start(TWO).sendNews(); assert.equal(tg.said(10).length + tg.said(20).length, 0);
});

test('the real news is numbered in order and fits in a message', () => {
  NEWS.forEach((e, i) => assert.equal(e.id, i + 1)); const { text, entities } = newsMessage(NEWS.slice(NEWS.findLastIndex((e) => e.then)), 'https://office.example.ts.net'); assert.ok(text.length < 3500); assert.equal(entities.length, 1, 'one set of steps');
  const all = newsMessage(NEWS, 'https://office.example.ts.net').text; assert.ok(all.length < 3500 && all.includes(NEWS.at(-1).items.at(-1)) && !all.includes(NEWS[0].items[0]), 'far behind, the newest is what counts'); assert.match(all, /^New in the office:\n\n- /);
  assert.match(text.slice(entities[0].offset, entities[0].offset + entities[0].length), /^cd ~\nnode -e "fetch\('https:\/\/office\.example\.ts\.net\/office\.mjs'\)[^\n]+\nnode office\.mjs run$/);
});

test('whoever has an old office program gets the steps, with what is new for them, and one reminder', async (t) => {
  const { tg, hub, start, lost } = await office(t), { store } = hub, id = (name) => store.members().find((m) => m.name === name).id, DAY = 24 * 3600_000;
  store.addMember({ name: 'Riley', telegramId: 40 }); // no computer
  const has = (name, version) => { store.sql('DELETE FROM computer WHERE member_id = ?').run(id(name)); store.sql('INSERT INTO computer (member_id, public_key, link_version, added) VALUES (?, ?, ?, 1)').run(id(name), name, version); };
  has('Rob', '0.5.0'); has('Brendan', '0.7.0'); has('Dylan', '0.8.0'); has('Peter', '0.5.0'); // Peter isn't on Telegram
  const bot = start([]); bot.program = '0.8.0'; await bot.tellOutdated(); await bot.tellOutdated();
  assert.deepEqual([20, 30, 40, 10].map((x) => tg.said(x).length), [1, 1, 0, 1]); assert.equal(tg.said(10)[0], 'I sent the steps to update the office program to Rob, Brendan.');
  assert.match(tg.said(20)[0], /^There is a newer office program for your computer\. You have 0\.5\.0, and the newest is 0\.8\.0\. With it:\n\n- Your office manager's own questions[^\n]+\n- When you ask the group[^\n]+\n\nPress Ctrl\+C[\s\S]+office\.mjs run$/); assert.doesNotMatch(tg.said(30)[0], /own questions/); assert.match(tg.said(30)[0], /ask the group/);
  const real = store.now, noon = Math.ceil(real() / DAY) * DAY + 4 * DAY + 18 * 3600_000; let now = noon - 12 * 3600_000; store.now = () => now; t.after(() => { store.now = real; });
  await bot.tellOutdated(); assert.equal(tg.said(20).length, 1, 'not at night'); has('Brendan', '0.8.0'); now = noon; await bot.tellOutdated(); now += 9 * DAY; await bot.tellOutdated();
  assert.deepEqual([20, 30].map((x) => tg.said(x).length), [2, 1]); assert.match(tg.said(20)[1], /^Your office program is still an old one\.[\s\S]+I won't remind you about this one again\.$/);
  bot.program = '0.9.0'; lost.add(20); await bot.tellOutdated(); assert.equal(tg.said(30).length, 2); assert.equal(tg.said(10).at(-1), "I sent the steps to update the office program to Brendan. I couldn't reach Rob about updating the office program."); assert.match(tg.said(10).at(-2), /You have 0\.8\.0, and the newest is 0\.9\.0\.\n\nPress/);
  assert.ok(PROGRAM.every((p) => p.version.split('.').map(Number).reduce((a, n) => a * 100 + n) <= VERSION.split('.').map(Number).reduce((a, n) => a * 100 + n)), 'nothing is promised that the program does not have');
});
