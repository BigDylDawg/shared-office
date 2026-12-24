// Runs the office from its own computer, with or without Telegram.
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Projects } from './projects.js';
import { Store } from './store.js';
import { COMMAND, readSettings } from './main.js';
import { copyOffice, listBackups, restoreOffice } from './backup.js';

const HELP = `Use: ${COMMAND} <command>

  start <your name>   open the office, with you running it
  telegram [name]     get a link that connects a member's Telegram account (yours, if you leave the name out)
  add <name>          add a friend without Telegram
  code <name>         get a code to connect someone's computer
  floor [name]        get a link that opens the live floor
  list                who is in the office
  remove <name>       take away someone's access
  forget <name>       forget which GitHub account is theirs, so the bot asks again

  backups             list the saved copies of the office
  copy > office.db    save a fresh copy of the office to a file
  restore <copy>      put a saved copy back (the hub must be stopped)`;

const [command, ...words] = process.argv.slice(2);
const name = words.join(' ');
let settings, store;
const need = (who) => { const m = who ? store.memberByName(who) : store.admins()[0]; if (!m) throw new Error(who ? `Nobody called ${who} is in the office.` : `Open the office first: ${COMMAND} start <your name>`); return m; };
const steps = (m) => `Code for ${m.name}'s computer (works once, for a day):\n  node office.mjs join ${settings.publicUrl} ${store.makeCode('computer', { memberId: m.id })}`;
const floorLink = (m) => `Live floor for ${m.name} (works once, for 10 minutes; the hub must be running):\n  ${settings.publicUrl}/enter#${store.makeCode('floor', { memberId: m.id })}`;
const list = (names) => names.join(', ');

const commands = {
  start() {
    if (store.members().length) throw new Error(`The office is already open. See who is in it with: ${COMMAND} list`);
    const m = store.addMember({ name, role: 'admin' });
    return `${settings.officeName} is open, and ${m.name} runs it.\n\n${steps(m)}\n\nNext: ${COMMAND} floor`;
  },
  telegram() {
    const m = need(name), bot = store.setting('telegram_username');
    if (!settings.token || !bot) throw new Error('The bot is not running yet. Put TELEGRAM_BOT_TOKEN in .env and start the hub first.');
    if (m.telegram_id) throw new Error(`${m.name} already has a Telegram account connected.`);
    return `Open this on the phone or computer where ${m.name} uses Telegram, then press Start (works once, for a day):\n  https://t.me/${bot}?start=${store.makeCode('telegram', { memberId: m.id })}`;
  },
  add() { const m = store.addMember({ name }), also = new Projects(store).welcome(m); return `${m.name} is in.${also.length ? ` Also in: ${also.join(', ')}.` : ''}\n\n${steps(need(name))}`; },
  code() { if (!name) throw new Error(`Say whose computer: ${COMMAND} code Riley`); return steps(need(name)); },
  floor() { return floorLink(need(name)); },
  list() {
    return store.members().map((m) => `${m.name}${m.role === 'admin' ? ' (runs the office)' : ''}: ${store.computerOf(m.id) ? 'computer connected' : 'no computer'}, ${m.telegram_id ? 'Telegram connected' : 'no Telegram'}`).join('\n') || 'Nobody yet.';
  },
  remove() {
    if (!name) throw new Error(`Say who: ${COMMAND} remove Riley`);
    const m = need(name);
    if (m.role === 'admin') throw new Error("You can't remove the person who runs the office.");
    store.removeMember(m.id);
    return `${m.name} is out. Their access and their computer's key no longer work.`;
  },
  forget() { // for a wrong tap on "Yes, it's mine", or a new GitHub name
    if (!name) throw new Error(`Say whose GitHub account: ${COMMAND} forget Riley`);
    const m = need(name), logins = store.sql('SELECT login FROM github WHERE member_id = ?').all(m.id).map((g) => g.login);
    if (!logins.length) return `I don't have a GitHub account for ${m.name}.`;
    store.sql('DELETE FROM github WHERE member_id = ?').run(m.id);
    return `Forgotten: ${list(logins)}. The bot asks ${m.name} again when it finds their next work.`;
  },
  copy() {
    if (process.stdout.isTTY) throw new Error(`Say where to save it: ${COMMAND} copy > office.db`);
    const file = join(settings.dataFolder, `copy-${process.pid}.db`);
    try { copyOffice(store, file); return readFileSync(file); } finally { rmSync(file, { force: true }); }
  },
};
// These work without opening the office, because it may be missing or damaged.
const withoutOffice = {
  backups() { return listBackups(settings.dataFolder).join('\n') || 'No copies yet. The hub saves one each day while it runs.'; },
  restore() {
    if (!name) throw new Error(`Say which copy: ${COMMAND} restore office-2027-01-31.db\nSee them all with: ${COMMAND} backups`);
    const { people, kept, back, gone } = restoreOffice(settings.dataFolder, name === '-' ? readFileSync(0) : name);
    return [
      `The office is back as it was in that copy. In it: ${list(people) || 'nobody'}.`,
      back.length && `CHECK THIS: ${list(back)} can get in again. They weren't in the office just before you did this, so remove them if you had taken them out: ${COMMAND} remove <name>`,
      gone.length && `Not in that copy, so they need a new invite: ${list(gone)}.`,
      kept && `What was there before is saved as ${kept}.`,
      'Everyone has to open a new floor link.',
    ].filter(Boolean).join('\n');
  },
};

try {
  const has = (group) => Object.hasOwn(group, command ?? '');
  if (!has(commands) && !has(withoutOffice)) console.log(HELP);
  else {
    settings = readSettings();
    if (has(withoutOffice)) console.log(withoutOffice[command]());
    else {
      store = new Store(settings.dataFolder);
      const result = commands[command]();
      if (Buffer.isBuffer(result)) process.stdout.write(result); else console.log(result);
    }
  }
} catch (error) { console.error(error.message); process.exitCode = 1; } finally { store?.close(); }
