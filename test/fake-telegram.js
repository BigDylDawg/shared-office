// Stands in for Telegram: keeps what the bot sends, and hands it the messages a test makes up.
import { createServer } from 'node:http';
import { TOKEN, until } from './helpers.js';

export async function fakeTelegram(t, { username = 'TestOfficeBot' } = {}) {
  const calls = [], queue = [];
  let nextUpdate = 1, nextMessage = 1, waiting = null;
  const flush = () => { if (waiting && queue.length) { waiting(queue.splice(0)); waiting = null; } };
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    const params = JSON.parse(raw || '{}'), [, bot, method] = req.url.split('/');
    const reply = (result) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, result })); };
    if (bot !== `bot${TOKEN}`) { res.statusCode = 401; return res.end('{"ok":false,"error_code":401,"description":"Unauthorized"}'); }
    if (method === 'getMe') return reply({ id: 1, is_bot: true, username });
    if (method === 'getUpdates') { waiting?.([]); waiting = reply; return flush(); }
    calls.push({ method, ...params });
    reply(method === 'sendMessage' ? { message_id: nextMessage++ } : true);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });

  const person = (id, first_name, username) => ({ id, is_bot: false, first_name, username });
  const give = (update) => { queue.push({ update_id: nextUpdate++, ...update }); flush(); };
  return {
    base: `http://127.0.0.1:${server.address().port}`, calls, person, give,
    said: (chat) => calls.filter((c) => c.method === 'sendMessage' && c.chat_id === chat).map((c) => c.text),
    write: (from, text, chat = { id: from.id, type: 'private' }) => give({ message: { message_id: nextMessage++, from, chat, text } }),
    press: (from, data, chat = from.id) => give({ callback_query: { id: `q${nextUpdate}`, from, data, message: { message_id: 1, chat: { id: chat } } } }),
    move: (from, chat, status) => give({ my_chat_member: { chat, from, new_chat_member: { status } } }),
    /** Waits until everything given so far was picked up and answered. */
    async settled() {
      await until(() => queue.length === 0 && waiting);
      let n; do { n = calls.length; await new Promise((done) => setTimeout(done, 150)); } while (n !== calls.length || !waiting);
    },
  };
}
