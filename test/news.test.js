import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';
import { Bot } from '../hub/bot.js';
import { NEWS, newsMessage } from '../hub/news.js';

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
  NEWS.forEach((e, i) => assert.equal(e.id, i + 1)); const { text, entities } = newsMessage(NEWS.slice(-5), 'https://office.example.ts.net'); assert.ok(text.length < 3500); assert.equal(entities.length, 1, 'one set of steps');
  assert.match(text.slice(entities[0].offset, entities[0].offset + entities[0].length), /^cd ~\nnode -e "fetch\('https:\/\/office\.example\.ts\.net\/office\.mjs'\)[^\n]+\nnode office\.mjs run$/);
});
