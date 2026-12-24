// Stands in for Telegram: keeps what the bot sends, and hands it the messages a test makes up.
import { createServer } from 'node:http';
import { TOKEN, until } from './helpers.js';

export async function fakeTelegram(t, { username = 'TestOfficeBot' } = {}) {
  const calls = [], queue = [], numbers = new WeakMap(), refuses = new Set();
  let nextUpdate = 1, nextMessage = 1, waiting = null;
  const flush = () => { if (waiting && queue.length) { waiting(queue.splice(0)); waiting = null; } };
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    const params = JSON.parse(raw || '{}'), [, bot, method] = req.url.split('/');
    const reply = (result) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, result })); };
    if (bot !== `bot${TOKEN}`) { res.statusCode = 401; return res.end('{"ok":false,"error_code":401,"description":"Unauthorized"}'); }
    if (method === 'getMe') return reply({ id: 1, is_bot: true, username });
    if (method === 'getUpdates') { waiting?.([]); waiting = reply; return flush(); }
    const call = { method, ...params }; calls.push(call);
    if (refuses.has(method)) { res.statusCode = 400; return res.end('{"ok":false,"error_code":400,"description":"Bad Request"}'); }
    if (method !== 'sendMessage') return reply(true);
    numbers.set(call, nextMessage); reply({ message_id: nextMessage++ });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });

  const person = (id, first_name, username) => ({ id, is_bot: false, first_name, username });
  const give = (update) => { queue.push({ update_id: nextUpdate++, ...update }); flush(); };
  return {
    base: `http://127.0.0.1:${server.address().port}`, calls, person, give, refuses,
    /** The number Telegram gave a message the bot sent. */
    numberOf: (call) => numbers.get(call),
    said: (chat) => calls.filter((c) => c.method === 'sendMessage' && c.chat_id === chat).map((c) => c.text),
    write: (from, text, chat = { id: from.id, type: 'private' }, more = {}) => { const message_id = nextMessage++; give({ message: { message_id, from, chat, text, ...more } }); return message_id; },
    press: (from, data, chat = from.id) => give({ callback_query: { id: `q${nextUpdate}`, from, data, message: { message_id: 1, chat: { id: chat } } } }),
    move: (from, chat, status) => give({ my_chat_member: { chat, from, new_chat_member: { status } } }),
    /** Waits until everything given so far was picked up and answered. */
    async settled() {
      await until(() => queue.length === 0 && waiting);
      let n; do { n = calls.length; await new Promise((done) => setTimeout(done, 150)); } while (n !== calls.length || !waiting);
    },
  };
}
