// Sending: messages arrive in the order the office sent them. With a stand-in for Telegram that is slow with some of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { makeTelegram } from '../hub/telegram.js';
import { TOKEN } from './helpers.js';

/** Answers "slow" late and turns "bad" down. `got` has what was said, in the order it was finished. */
async function slowTelegram(t) {
  const got = [];
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    const { chat_id, text } = JSON.parse(raw);
    if (text.startsWith('slow')) await new Promise((done) => setTimeout(done, 200));
    got.push(`${chat_id}: ${text}`);
    res.statusCode = text === 'bad' ? 403 : 200;
    res.end(JSON.stringify(text === 'bad' ? { ok: false, error_code: 403, description: 'Forbidden' } : { ok: true, result: { text } }));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { got, telegram: makeTelegram(TOKEN, `http://127.0.0.1:${server.address().port}`) };
}

test('messages to one chat arrive in the order they were sent, and other chats don\'t wait for them', async (t) => {
  const { got, telegram } = await slowTelegram(t), say = (chat_id, text) => telegram('sendMessage', { chat_id, text });
  const answers = await Promise.all([say(1, 'slow welcome'), say(1, 'your plan'), say(2, 'hello'), say(1, 'done')]);
  assert.deepEqual(got, ['2: hello', '1: slow welcome', '1: your plan', '1: done']);
  assert.deepEqual(answers.map((a) => a.text), ['slow welcome', 'your plan', 'hello', 'done'], 'each gets its own answer');
});

test('a message that is turned down says so, and the next one still goes', async (t) => {
  const { got, telegram } = await slowTelegram(t), say = (text) => telegram('sendMessage', { chat_id: 1, text });
  const [bad, next] = await Promise.allSettled([say('bad'), say('next')]);
  assert.equal(bad.reason.code, 403); assert.equal(next.value.text, 'next'); assert.deepEqual(got, ['1: bad', '1: next']);
});
