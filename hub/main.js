// Starts the hub. Settings come from .env (see .env.example).
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { OfficeError, Store, cleanName } from './store.js';
import { Floor } from './floor.js';
import { Projects } from './projects.js';
import { makeServer } from './server.js';
import { Found } from './found.js';
import { Help } from './help.js';
import { Newer } from './newer.js';
import { Releases } from './release.js';
import { Results } from './results.js';
import { Ideas } from './ideas.js';
import { Jobs } from './jobs.js';
import { Pulls } from './pulls.js';
import { checkedText, everybodyInText, mergeText, whyText } from './setup.js';
import { Bot } from './bot.js';
import { listen, makeTelegram } from './telegram.js';
import { holdOffice, startBackups } from './backup.js';
import { checkHub } from '../link/office.mjs';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** What people type to run an admin command. It is different on the server. */
export const COMMAND = process.env.OFFICE_COMMAND || 'npm run admin --';

/** Friends' links refuse an address that is neither private nor https, so a wrong one is caught here instead. */
function readAddress(text) {
  try { return checkHub(text); } catch { throw new Error(`PUBLIC_URL can't be ${text}. It has to start with https://, or be an address inside your private network.`); }
}

export function readSettings(env = process.env) {
  const port = Number(env.PORT ?? 4170);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be a number from 0 to 65535.');
  return {
    officeName: cleanName(env.OFFICE_NAME, 40) || 'The shared office',
    host: env.HOST || '127.0.0.1', port,
    publicUrl: readAddress(env.PUBLIC_URL || `http://127.0.0.1:${port}`),
    behindProxy: env.BEHIND_PROXY === '1',
    dataFolder: env.DATA_DIR || `${ROOT}data`,
    token: env.TELEGRAM_BOT_TOKEN?.trim() || null,
    mergeKey: env.GITHUB_MERGE_KEY?.trim() || null,
    telegramBase: env.TELEGRAM_API_BASE || undefined, // only the tests set this
  };
}

export async function startHub(settings, { log = console.log } = {}) {
  const release = holdOffice(settings.dataFolder); // two hubs on one office would fight over it
  let store;
  try { store = new Store(settings.dataFolder); } catch (error) { release(); throw error; }
  const floor = new Floor(store, settings.officeName).start();
  const projects = new Projects(store);
  const stopping = new AbortController();
  let bot = null, listening = null;
  /** A private message with its buttons one under the other, because an agent's name can be long. */
  const tell = (member, content, buttons, { quiet = false } = {}) => { if (member?.telegram_id) bot?.trySay(member.telegram_id, content, buttons, { stacked: true, quiet }); };
  const pulls = new Pulls({ store, projects, tell, log, get: settings.get, key: settings.mergeKey }); // only the tests set `get`
  const jobs = new Jobs({ store, floor, projects, tell, pulls, workFor: (cardId) => pulls.work(cardId), url: settings.publicUrl, log, giveUpAfter: settings.giveUpAfter });
  const ideas = jobs.ideas = new Ideas({ store, projects, jobs, url: settings.publicUrl, tell, mark: async (...where) => bot?.mark(...where) ?? false });
  const help = jobs.help = new Help({ store, projects, jobs, tell, log });
  projects.helpable = (me) => help.open(me);
  const found = jobs.found = new Found({ store, projects, jobs, tell, log });
  const releases = jobs.releases = new Releases({ store, projects, pulls, tell, post: async (text) => bot?.sayToGroup(text) ?? false, log });
  const results = jobs.results = new Results({ store, projects, jobs, tell, log, group: async (text) => bot?.sayToGroup(text) ?? false, inGroup: () => bot !== null && bot.groupId() !== null, everyone: (p) => releases.everyone(p) });
  const newer = jobs.notLive = new Newer({ store, pulls, tell, log, commit: settings.commit, repo: settings.repo, folder: settings.folder }); // only the tests set these
  projects.onGitHub = (projectId, card) => pulls.on(projectId, card);
  projects.workOf = (projectId, card) => pulls.pageOf(projectId, card);
  projects.readingOf = (card) => jobs.verdict(card);
  projects.canMerge = (me, p, card) => pulls.canMerge(me, p, card);
  projects.selfOf = (p, card) => jobs.selfOf(p, card);
  pulls.decides = (cardId) => { const c = store.sql('SELECT * FROM card WHERE id = ?').get(cardId); return Boolean(jobs.selfOf(store.sql('SELECT * FROM project WHERE id = ?').get(c.project_id), c)); };
  projects.mergerOf = (p, card) => jobs.mergerOf(p, card);
  pulls.onLook = () => { jobs.mergedThere(); jobs.ownCards().catch((error) => log(`Reading someone's own cards failed: ${error.message}`)); };
  const freeing = setInterval(() => { try { jobs.freed(); if (bot) { jobs.offerCards(); help.offer(); help.look(); } jobs.setUps(); found.look(); results.look(); jobs.saidDone(); ideas.look(); } catch (error) { log(`Telling agents they can start failed: ${error.message}`); } }, 15_000); freeing.unref();
  const releasing = setInterval(() => { if (bot) releases.look().catch((error) => log(`Looking for new versions failed: ${error.message}`)); if (bot) newer.look().catch((error) => log(`Looking for a newer office failed: ${error.message}`)); }, 120_000); releasing.unref();
  const reminders = setInterval(() => { try { jobs.remind(); } catch (error) { log(`Reminders failed: ${error.message}`); } bot?.tellOutdated().catch((error) => log(`Reminders failed: ${error.message}`)); }, 10 * 60_000); reminders.unref();
  const web = makeServer({ store, floor, projects, jobs, publicUrl: settings.publicUrl, behindProxy: settings.behindProxy, log, onJoined: (m, { first }) => { bot?.sayToGroup(`${m.name}'s wing is open.`); if (first) jobs.firstTime(m); }, onBlocked: (m, why) => tell(m, whyText(why, settings.publicUrl)) });
  try {
    await new Promise((done, failed) => { web.server.once('error', failed); web.server.listen(settings.port, settings.host, done); });
  } catch (error) { floor.stop(); store.close(); release(); throw error; }
  projects.on('added', ({ projectId, by, members, everybody }) => { for (const m of members) jobs.setup(m, projectId, { by, everybody }); });
  projects.on('taken', ({ member, cardId }) => jobs.card(member, cardId));
  const workFor = (cardId) => pulls.work(cardId).catch((error) => { log(`Looking at GitHub failed: ${error.message}`); return null; });
  projects.on('ready', ({ cardId }) => { // whoever has the card decides about it, if they can. Then nobody else is asked
    const c = store.sql('SELECT * FROM card WHERE id = ?').get(cardId), p = store.sql('SELECT * FROM project WHERE id = ?').get(c.project_id);
    if (!jobs.selfOf(p, c)) jobs.askOthers(cardId, { again: true }).catch((error) => log(`Asking for a check failed: ${error.message}`));
  });
  projects.on('checked', async ({ owner, cardId, lead, ...about }) => {
    if (owner?.removed === null) tell(owner, checkedText(about), about.good ? undefined : [['Ready to check', `ready:card:${cardId}`]]);
    const work = about.good && !about.merged ? await workFor(cardId) : null, c = work && !work.merged ? store.sql("SELECT * FROM card WHERE id = ? AND state = 'done'").get(cardId) : null;
    const to = c && store.member(jobs.mergerOf(store.sql('SELECT * FROM project WHERE id = ?').get(c.project_id), c, work.sha) ?? 0);
    try { if (to) offerMerge(to, cardId, { ...about, work }); } catch (error) { if (!(error instanceof OfficeError)) throw error; } // it was removed while GitHub answered
  });
  const offerMerge = (to, cardId, about) => {
    const { c, p } = projects.card(to, cardId), button = jobs.mergeButton(to, p, c, about.work);
    tell(to, mergeText({ ...about, button: Boolean(button) }), button ? [button] : undefined);
  };
  /** Says whether the key works. The first time it does, its owner gets a button for everything that was still waiting. */
  const startMerging = async () => {
    if (!settings.mergeKey) return;
    const trouble = await pulls.tryKey(), mark = createHash('sha256').update(settings.mergeKey).digest('hex').slice(0, 16);
    log(trouble ? `GitHub key: ${trouble}` : 'GitHub key: the bot can merge.');
    if (trouble || store.setting('merge_key') === mark) return;
    store.setSetting('merge_key', mark);
    for (const me of store.admins()) {
      tell(me, 'I can merge for you now. When a card is ready to check, tap Looks good, merge it, and you\'re done.');
      for (const { id, ...about } of await pulls.unmerged(me)) offerMerge(me, id, about);
    }
  };
  projects.on('dropped', (cardId) => jobs.cancel(cardId));
  log(`${settings.officeName} is open at ${settings.publicUrl}`);
  const backups = startBackups({ store, folder: settings.dataFolder, log, onTrouble: (text) => {
    const reachable = bot ? store.admins().filter((m) => m.telegram_id) : [];
    for (const m of reachable) bot.trySay(m.telegram_id, text);
    return reachable.length > 0;
  } });

  if (settings.token) {
    const telegram = makeTelegram(settings.token, settings.telegramBase);
    // Telegram being down must not keep the floor closed, so this runs on its own.
    listening = (async () => {
      let me = null;
      while (!me && !stopping.signal.aborted) {
        try { me = await telegram('getMe'); } catch (error) {
          if (error.code === 401 || error.code === 404) return log('Telegram does not accept this bot token. Check TELEGRAM_BOT_TOKEN in .env, then restart the hub.');
          log(`${error.message}. Trying again in 10 seconds.`);
          await new Promise((done) => setTimeout(done, 10_000).unref());
        }
      }
      if (!me) return;
      store.setSetting('telegram_username', me.username);
      bot = new Bot({ store, floor, projects, jobs, pulls, ideas, telegram, publicUrl: settings.publicUrl, floorLink: web.floorLink, username: me.username, log });
      await bot.sendNews(); // before anyone new can join, so they don't get old news
      await bot.tellOutdated();
      await bot.tellCutNames();
      for (const { lead, project, members } of projects.catchUp()) { tell(lead, everybodyInText({ project, names: members.map((m) => m.name) })); log(`${members.map((m) => m.name).join(', ')} came later than ${project}, and is in it now.`); }
      log(`The bot is listening as @${me.username}`);
      await bot.setMenus();
      pulls.start();
      startMerging().catch((error) => log(`GitHub key: ${error.message}`));
      await listen({ telegram, bot, store, signal: stopping.signal, log });
    })();
  } else log('No Telegram token is set, so the bot is off.');

  return {
    tellCutNames: () => bot?.tellCutNames(), store, floor, projects, jobs, pulls, ideas, help, releases, newer, backups, floorLink: web.floorLink, port: web.server.address().port,
    async stop() {
      stopping.abort();
      backups.stop();
      floor.stop();
      jobs.stop();
      pulls.stop();
      clearInterval(reminders);
      clearInterval(releasing);
      clearInterval(freeing);
      web.closePages();
      web.server.closeAllConnections();
      await new Promise((done) => web.server.close(done));
      await Promise.race([listening, new Promise((done) => setTimeout(done, 2000).unref())]);
      store.close();
      release();
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const hub = await startHub(readSettings());
    if (!hub.store.members().length) console.log(`Nobody is in the office yet. Start with: ${COMMAND} start <your name>`);
    for (const name of ['SIGINT', 'SIGTERM']) process.once(name, async () => { await hub.stop(); process.exit(0); });
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? 'That port is already in use. Is the hub already running?' : error.message);
    process.exitCode = 1;
  }
}
