// The only file that talks to Telegram. It asks for new messages, so nothing has to reach the hub from outside.
export class TelegramError extends Error {
  constructor(method, code, description, retryAfter) {
    super(`Telegram said no to ${method}: ${description}`);
    Object.assign(this, { code, retryAfter });
  }
}

export function makeTelegram(token, base = 'https://api.telegram.org') {
  // The token is part of the address, so errors are rebuilt here without it.
  return async function telegram(method, params = {}, { seconds = 15, signal } = {}) {
    let res;
    try {
      res = await fetch(`${base}/bot${token}/${method}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(seconds * 1000)]) : AbortSignal.timeout(seconds * 1000),
      });
    } catch (error) {
      throw new Error(`Could not reach Telegram (${error.cause?.code ?? error.name})`);
    }
    const body = await res.json().catch(() => null);
    if (!body?.ok) throw new TelegramError(method, body?.error_code ?? res.status, body?.description ?? 'no reason given', body?.parameters?.retry_after);
    return body.result;
  };
}

const POLL_SECONDS = 50;

/** Fetches messages one batch at a time until stopped. Its place is saved, so a restart doesn't repeat or lose any. */
export async function listen({ telegram, bot, store, signal, log }) {
  const pause = (ms) => new Promise((done) => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); done(); };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
  });
  let wait = 1000;
  while (!signal.aborted) {
    let updates;
    try {
      updates = await telegram('getUpdates', {
        offset: Number(store.setting('telegram_offset') ?? 0), timeout: POLL_SECONDS,
        allowed_updates: ['message', 'callback_query', 'my_chat_member'],
      }, { seconds: POLL_SECONDS + 10, signal });
      wait = 1000;
    } catch (error) {
      if (signal.aborted) return;
      if (error.code === 401 || error.code === 404) { log('Telegram does not accept this bot token. Check TELEGRAM_BOT_TOKEN in .env, then restart the hub.'); return; }
      if (error.code === 409) log('Another program is already reading messages for this bot. Give the office its own bot.');
      else log(`${error.message}. Trying again.`);
      await pause(error.retryAfter ? error.retryAfter * 1000 : wait);
      wait = Math.min(wait * 2, 30_000);
      continue;
    }
    for (const update of updates) {
      try { await bot.handle(update); } catch (error) { log(`Could not handle a Telegram message: ${error.message}`); }
      store.setSetting('telegram_offset', update.update_id + 1);
    }
  }
}
