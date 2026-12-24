// The parts that only matter once the hub is on a server, behind Tailscale's proxy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSettings } from '../hub/main.js';
import { Bot } from '../hub/bot.js';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const guess = async (url, from) => (await fetch(`${url}/api/enter`, { method: 'POST', body: '{"code":"NOPE"}', headers: { 'x-forwarded-for': from } })).status;

test('behind the proxy, one person guessing codes does not lock out everyone else', async (t) => {
  const { url } = await testHub(t, { behindProxy: true });
  for (let i = 0; i < 10; i++) assert.equal(await guess(url, '100.64.0.1'), 403);
  assert.equal(await guess(url, '100.64.0.1'), 429);
  assert.equal(await guess(url, 'made-up, 100.64.0.1'), 429, 'only the address the proxy added counts');
  assert.equal(await guess(url, '100.64.0.2'), 403);
});

test('without a proxy, a made-up address does not buy more guesses', async (t) => {
  const { url } = await testHub(t), seen = [];
  for (let i = 0; i < 11; i++) seen.push(await guess(url, `100.64.0.${i}`));
  assert.equal(seen.at(-1), 429);
});

test('an address that friends could not use is refused at the start', () => {
  assert.equal(readSettings({ PUBLIC_URL: 'https://office.tail1234.ts.net/' }).publicUrl, 'https://office.tail1234.ts.net');
  assert.equal(readSettings({}).publicUrl, 'http://127.0.0.1:4170');
  assert.equal(readSettings({}).behindProxy, false);
  for (const bad of ['http://example.com', 'office.tail1234.ts.net', 'ftp://127.0.0.1', 'nonsense']) assert.throws(() => readSettings({ PUBLIC_URL: bad }), /PUBLIC_URL can't be/, bad);
});

test('over https the sign-in is only ever sent over https', async (t) => {
  const { hub, url } = await testHub(t, { publicUrl: 'https://office.tail1234.ts.net' }), m = hub.store.addMember({ name: 'Rob' });
  const link = hub.floorLink(m.id); assert.ok(link.startsWith('https://office.tail1234.ts.net/enter#'));
  const res = await fetch(`${url}/api/enter`, { method: 'POST', body: JSON.stringify({ code: link.split('#')[1] }) });
  assert.match(res.headers.get('set-cookie'), /; Secure/);
});

test('the bot explains Tailscale when the hub is on the server, and not before', async (t) => {
  const tg = await fakeTelegram(t);
  const { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base, publicUrl: 'https://office.tail1234.ts.net' });
  hub.store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 });
  await until(() => hub.pulls.timer);
  const dylan = tg.person(10, 'Dylan');
  tg.write(dylan, '/invite Riley'); await tg.settled(); assert.match(tg.said(10).at(-1), /Riley also needs a Tailscale invite/);
  assert.ok(!tg.said(10).at(-1).includes('login.tailscale.com'));
  tg.press(dylan, 'setup:linux:0'); await tg.settled();
  assert.match(tg.calls.at(-1).text, /^Linux, step 1 of 4: Join the private network[\s\S]*https:\/\/office\.tail1234\.ts\.net\n/);
  assert.equal(new Bot({ publicUrl: 'https://office.tail1234.ts.net' }).needsTailscale(), true);
  assert.equal(new Bot({ publicUrl: 'http://127.0.0.1:4170' }).needsTailscale(), false);
});
