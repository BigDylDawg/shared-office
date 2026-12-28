// What the office bot understands. Rules it follows everywhere:
//   - Members are known by their Telegram ID number, never by username.
//   - Anyone else gets no answer at all, unless they arrive with a fresh invite or ask to join from the office's group.
//   - Nobody gets in until the person who runs the office says yes.
//   - In the office's group, anyone can reply to the bot with an idea. That's the one thing strangers there can do besides asking to join.
//   - It works in private chats with members and in one group. It leaves any other group.
import { createHash } from 'node:crypto';
import { OfficeError, WINGS, cleanName } from './store.js';
import { boardText } from './projects.js';
import { NEWS, cardNews, newsMessage, outdatedMessage } from './news.js';
import { LOOKING } from './ideas.js';
import { olderThan } from './jobs.js';
import { VERSION } from '../link/office.mjs';
import { COMPUTERS, askWhatText, brief, listed, nameCutText, notPassedText, stepText, stepsFor, whichComputer, whyText } from './setup.js';

const WORDS = { working: 'working', idle: 'idle', stuck: 'stuck', asleep: 'asleep', unknown: 'here' };
const STATUS = { command: 'status', description: 'Who is online, working or stuck' };
const JOIN = { command: 'join', description: 'Get your invite and setup steps' };
const IDEA = { command: 'idea', description: 'Suggest something: /idea and your idea' };
const HELP = { command: 'help', description: 'What I can do' };
const MEMBER_COMMANDS = [
  STATUS,
  { command: 'waiting', description: 'What is waiting for you, and cards you can take' },
  { command: 'board', description: 'Pick a project and see its cards' },
  { command: 'floor', description: 'Get a link to the live floor' },
  { command: 'ideas', description: 'Ask the group for ideas for a project you lead' },
  { command: 'setup', description: 'Connect your computer, step by step' },
  { command: 'name', description: 'Change your name in the office: /name Riley' },
];
const ADMIN_COMMANDS = [
  { command: 'invite', description: 'Invite a friend: /invite Riley' },
  { command: 'remove', description: 'Take away someone\'s access: /remove Riley' },
  { command: 'tailscale', description: 'Save the Tailscale invite I give to friends' },
];

const JOIN_TEXT = 'To get your invite and setup steps, tap the button, then press Start in the chat that opens. It works for everyone here.';
const JOIN_BUTTON = [['Get my invite', 'group:join']];

/** Tied to the name on it, so an older button can't send a name the person has since changed. */
const nameTag = (name) => createHash('sha256').update(name).digest('hex').slice(0, 12);
const nameButton = (name) => [[`Use ${name}`, `name:${nameTag(name)}`]];

export function statusText(floor) {
  const lines = floor.wings.filter((w) => w.name).map((w) => {
    if (w.computer === 'none') return `${w.name}: no computer connected yet`;
    if (w.computer === 'offline') return `${w.name}: offline`;
    if (w.app === 'closed') return `${w.name}: online, app closed`;
    if (w.app === 'unreadable') return `${w.name}: online, but the link needs an update`;
    return `${w.name}: ${w.agents.map((a) => `${a.name} ${WORDS[a.state]}`).join(', ') || 'online, no agents shared'}`;
  });
  return [`${floor.online} of ${floor.people} online`, ...lines].join('\n');
}

export class Bot {
  constructor({ store, floor, projects, telegram, publicUrl, floorLink, username, jobs = null, pulls = null, ideas = null, news = NEWS, fromCards = cardNews(), program = VERSION, log = () => {} }) {
    Object.assign(this, { store, floor, projects, telegram, publicUrl, floorLink, username, jobs, pulls, ideas, news, fromCards, program, log });
  }

  groupId() { const id = this.store.setting('telegram_group'); return id === null ? null : Number(id); }
  inviteLink(code) { return `https://t.me/${this.username}?start=${code}`; }

  /** `content` is plain text, or { text, entities } when parts of it are commands to copy. */
  dress(content, buttons, { stacked = false, quiet = false } = {}) {
    return {
      ...(typeof content === 'string' ? { text: content } : content), link_preview_options: { is_disabled: true }, ...(quiet ? { disable_notification: true } : {}),
      ...(buttons ? { reply_markup: { inline_keyboard: ((all) => (stacked ? all.map((b) => [b]) : [all]))(buttons.map(([label, data]) => ({ text: label, callback_data: data }))) } } : {}),
    };
  }
  say(chatId, content, buttons, how) { return this.telegram('sendMessage', { chat_id: chatId, ...this.dress(content, buttons, how) }); }
  /** For messages that are nice to have: someone may have blocked the bot. */
  async trySay(...args) { try { return await this.say(...args); } catch (error) { this.log(error.message); return null; } }
  async sayToGroup(text) { const id = this.groupId(); return id !== null && await this.trySay(id, text) !== null; }

  // ---- news. It goes out by itself when the hub starts, once. Whoever runs the office gets it too, and sees who else did.
  async sendNews() {
    const done = Number(this.store.setting('news_done') ?? 0), listed = this.news.filter((e) => e.id > done), before = JSON.parse(this.store.setting('news_cards') ?? '[]'), cards = this.fromCards.filter((e) => !before.includes(e.file)), fresh = [...listed, ...cards], told = [], missed = [];
    if (!fresh.length) return;
    if (listed.length) this.store.setSetting('news_done', listed.at(-1).id); // first, so a restart half way can't send it twice
    if (cards.length) this.store.setSetting('news_cards', JSON.stringify([...before, ...cards.map((e) => e.file)]));
    const people = this.store.members().filter((m) => m.telegram_id);
    for (const m of people.filter((x) => x.role !== 'admin')) (await this.trySay(m.telegram_id, newsMessage(fresh, this.publicUrl)) ? told : missed).push(m.name);
    if (!told.length && !missed.length) return; // nobody else is in yet, and new people start up to date
    const lead = `${told.length ? `I sent this to ${told.join(', ')}.` : 'I tried to send this out.'}${missed.length ? ` I couldn't reach ${missed.join(', ')}.` : ''}\n\n`;
    for (const m of people.filter((x) => x.role === 'admin')) await this.trySay(m.telegram_id, newsMessage(fresh, this.publicUrl, lead));
  }

  /**
   * Everyone whose office program is older than the one the office offers gets the steps to update it, and what they get for it.
   * Once for each new version, and once more after three days, in the daytime. Whoever runs the office sees who got them.
   */
  async tellOutdated() {
    const now = this.store.now(), told = [], missed = [];
    for (const m of this.store.members()) {
      const has = this.store.computerOf(m.id)?.link_version, key = `update:${m.id}`, [version, times, at] = (this.store.setting(key) ?? '').split(' ');
      if (!m.telegram_id || !/^\d+\.\d+\.\d+$/.test(has ?? '') || !olderThan(has, this.program)) continue;
      const again = version === this.program;
      if (again && (Number(times) > 1 || now - Number(at) < 3 * 24 * 3600_000 || new Date(now).getUTCHours() < 15)) continue;
      this.store.setSetting(key, `${this.program} ${again ? 2 : 1} ${now}`); // first, so a restart half way can't send it twice
      const sent = await this.trySay(m.telegram_id, outdatedMessage({ has, newest: this.program, url: this.publicUrl, again }));
      if (m.role !== 'admin') (sent ? told : missed).push(m.name);
    }
    if (!told.length && !missed.length) return;
    const text = [told.length && `I sent the steps to update the office program to ${told.join(', ')}.`, missed.length && `I couldn't reach ${missed.join(', ')} about updating the office program.`].filter(Boolean).join(' ');
    for (const m of this.store.admins()) if (m.telegram_id) await this.trySay(m.telegram_id, text);
  }

  /** Until 2026-12-24 a project's name was cut at 40 letters without a word. Whoever leads one with exactly that many can write the rest, and hears of it once. */
  async tellCutNames() {
    for (const p of this.store.sql('SELECT * FROM project WHERE closed IS NULL AND lead_id IS NOT NULL AND length(name) = 40').all()) {
      const key = `name-cut:${p.id}`, me = this.store.member(p.lead_id);
      if (this.store.setting(key) || !me?.telegram_id || p.name.includes(' ') === false) continue;
      this.store.setSetting(key, 'told');
      await this.trySay(me.telegram_id, nameCutText({ project: p.name }), [['Write the whole name', `rename:ask:${p.id}`]]);
    }
  }

  /** The command menu is set per member, so strangers who open the bot see none. */
  async setMenus() {
    const quietly = (method, params) => this.telegram(method, params).catch((error) => this.log(error.message));
    await quietly('deleteMyCommands', {});
    for (const m of this.store.members()) await this.setMenu(m);
    if (this.groupId() !== null) await quietly('setMyCommands', { commands: [JOIN, IDEA, STATUS, HELP], scope: { type: 'chat', chat_id: this.groupId() } });
  }
  async setMenu(m) {
    if (!m.telegram_id) return;
    const commands = [...MEMBER_COMMANDS, ...(m.role === 'admin' ? ADMIN_COMMANDS : []), HELP];
    await this.telegram('setMyCommands', { commands, scope: { type: 'chat', chat_id: m.telegram_id } }).catch((error) => this.log(error.message));
  }

  async handle(update) {
    if (update.my_chat_member) return this.onMoved(update.my_chat_member);
    if (update.callback_query) return this.onButton(update.callback_query);
    if (update.message) return this.onMessage(update.message);
  }

  /** The bot was added to a group, or taken out of one. */
  async onMoved({ chat, from, new_chat_member: now }) {
    if (chat.type === 'private') return;
    const isIn = ['member', 'administrator'].includes(now?.status);
    if (!isIn) { if (chat.id === this.groupId()) this.store.setSetting('telegram_group', null); return; }
    if (chat.id === this.groupId()) return;
    const admin = this.store.memberByTelegram(from?.id)?.role === 'admin';
    if (!admin || this.groupId() !== null || chat.type === 'channel') {
      await this.telegram('leaveChat', { chat_id: chat.id });
      if (admin) await this.trySay(from.id, 'I already have an office group. Take me out of that one first, then add me to the new one.');
      return;
    }
    this.store.setSetting('telegram_group', chat.id);
    await this.trySay(chat.id, `This is now the group for ${this.floor.officeName}. Members can send /status here. Everything else happens in a private chat with me.\n\n${JOIN_TEXT}`, JOIN_BUTTON);
    await this.setMenus();
  }

  async onMessage(message) {
    const { chat, from, text } = message;
    // Telegram gives a group a new ID number when it grows into a "supergroup".
    // It says so in the old group and in the new one. The command list belongs to the ID, so it has to be set again.
    const moved = message.migrate_to_chat_id ? [chat.id, message.migrate_to_chat_id] : message.migrate_from_chat_id ? [message.migrate_from_chat_id, chat.id] : null;
    if (moved) {
      if (moved[0] !== this.groupId()) return;
      this.store.setSetting('telegram_group', moved[1]);
      return this.setMenus();
    }
    const to = this.ideas && from && !from.is_bot && chat.id === this.groupId() ? message.reply_to_message : null, forIdeas = to ? this.ideas.about(chat.id, to.message_id) : null;
    if (forIdeas && !text?.startsWith('/')) return this.onIdea(message, forIdeas, text ?? message.caption ?? '');
    if (to && this.isMe(to.from) && !text?.startsWith('/')) { // an answer to anything else I said in the group
      const words = text ?? message.caption ?? '', named = this.isNamedIn(words);
      if (!named || this.store.memberByTelegram(from.id)) return this.onIdea(message, this.projects.shelf(), named ? words.replace(new RegExp(`@${this.username}\\b`, 'gi'), ' ') : words, 'reply', to.text ?? to.caption);
    }
    if (!text || !from || from.is_bot) return;
    const isPrivate = chat.type === 'private';
    if (!isPrivate && chat.id !== this.groupId()) return;
    const match = /^\/([a-z]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/i.exec(text.trim());
    const command = match?.[1].toLowerCase(), words = match?.[3]?.trim() ?? '';
    if (match?.[2] && match[2].toLowerCase() !== this.username?.toLowerCase()) return; // meant for another bot
    if (isPrivate && command === 'start') return this.onStart(from, words);

    if (!isPrivate && command === 'idea') { const p = forIdeas ?? this.ideas?.newest(); if (p) return this.onIdea(message, p, words, 'command'); }
    if (!isPrivate && (['join', 'setup', 'code', 'start'].includes(command) || (!match && this.isNamedIn(text)))) return this.say(chat.id, JOIN_TEXT, JOIN_BUTTON);
    const member = this.store.memberByTelegram(from.id);
    if (!member) { // strangers get silence, unless they came from the group and are picking a name
      const asked = isPrivate && this.store.openRequest(from.id), typed = match ? (command === 'name' ? words : '') : text;
      return asked && typed ? this.onPickName(from, asked, typed) : undefined;
    }
    if (!isPrivate) {
      if (command === 'status') await this.say(chat.id, statusText(this.floor.snapshot()));
      else if (command === 'help') await this.say(chat.id, 'Here I answer /status and /join. Got an idea? Reply to any of my messages with it. For everything else, message me privately.');
      else if (['invite', 'remove', 'floor', 'board', 'name', 'tailscale', 'ideas'].includes(command)) await this.say(chat.id, 'Send me that in our private chat, so nobody else sees the answer.');
      return;
    }
    const admin = member.role === 'admin', about = this.jobs?.takeWriting(member) ?? null; // any command calls it off
    if (about !== null && !match) {
      try {
        if (about.help) return void this.jobs.help.write(member, about.id, text);
        if (about.project) { this.projects.changeProject(member, about.id, { action: 'rename', name: text }); return this.say(chat.id, `Done. It's called ${this.projects.project(member, about.id).name} now.`); }
        const said = text.slice(0, 1500), x = about.question ? this.jobs.question(member, about.id) : this.jobs.plan(member, about.id);
        const { why } = about.question ? this.jobs.answerQuestion(member, about.id, { text: said }) : this.jobs.reply(member, about.id, { text: said });
        return why ? this.say(chat.id, notPassedText({ ...x, ok: false, text: said, why, url: this.publicUrl }), [['Try again', about.question ? `reply:own:${about.id}` : `plan:change:${about.id}`]]) : undefined;
      } catch (error) { if (!(error instanceof OfficeError)) throw error; return this.say(chat.id, error.message); }
    }
    if (command === 'status') return this.say(chat.id, statusText(this.floor.snapshot()));
    if (command === 'floor') return this.say(chat.id, `Your link to the live floor. It works once, for 10 minutes:\n${this.floorLink(member.id)}`);
    if (command === 'waiting') return this.onWaiting(chat.id, member);
    if (command === 'ideas') return this.onAskIdeas(chat.id, member);
    if (command === 'idea') return this.say(chat.id, `Send /idea and your idea in the group, or add a card on the Board yourself. /floor gives you a link.`);
    if (command === 'board') return this.onBoard(chat.id, member, words);
    if (['setup', 'join', 'code'].includes(command)) return this.askComputer(chat.id); // it was called /code at first
    if (command === 'name') return this.onRename(chat.id, member, words);
    if (command === 'invite' && admin) return this.onInvite(chat.id, words);
    if (command === 'remove' && admin) return this.onRemove(chat.id, member, words);
    if (command === 'tailscale' && admin) return this.onTailscale(chat.id, words);
    if (['invite', 'remove', 'tailscale'].includes(command)) return this.say(chat.id, 'Only the person who runs the office can do that.');
    return this.say(chat.id, this.help(admin, command && command !== 'help'));
  }

  help(admin, unknown) {
    const list = admin ? [...MEMBER_COMMANDS, ...ADMIN_COMMANDS] : MEMBER_COMMANDS;
    return `${unknown ? "I don't know that one. " : ''}Here is what I can do:\n${list.map((c) => `/${c.command}  ${c.description}`).join('\n')}\n\nWhen you have a card, your agent's plan comes here for your OK.`;
  }

  async onWaiting(chatId, member) {
    const asks = await this.jobs.asks(member);
    const { take, help, ...yours } = this.jobs.mine(member), others = Object.values(yours).some((x) => x.length) ? [] : this.projects.view(member).flatMap((p) => p.cards.filter((c) => c.yours && c.state !== 'done').map((c) => `- ${c.title}: ${c.next?.text ?? ''}`));
    if (!asks.length || others.length) await this.say(chatId, `Nothing is waiting for you.${others.length ? `\n\nYour cards:\n${others.join('\n')}` : ''}`);
    for (const [content, buttons] of asks) await this.trySay(chatId, content, buttons, { stacked: true });
  }
  /** Somebody in the group has an idea. The answer is a mark on their message, and words only if something is wrong. */
  /** `how` is 'asked', 'command', or 'reply' for an answer to something that wasn't a question for ideas. Those are mostly chat, so the bot says nothing back unless it has to. */
  async onIdea({ chat, from, message_id }, p, text, how = 'asked', post = null) {
    const answer = (words) => this.telegram('sendMessage', { chat_id: chat.id, text: words, reply_parameters: { message_id, allow_sending_without_reply: true } }).catch((error) => this.log(error.message));
    const quiet = how === 'reply';
    if (!text.trim()) return quiet ? undefined : answer('Write your idea after it, like this: /idea and then what you\'d like.');
    const { id, why } = this.ideas.take(p, { member: this.store.memberByTelegram(from.id), from, text, chatId: chat.id, messageId: message_id, how, post });
    if (why) return quiet && text.length <= 500 ? undefined : answer(why);
    if (!await this.mark(chat.id, message_id, LOOKING) && !quiet) await answer("Thanks. I'll find the right project for it.");
    this.ideas.sort(id); // after the mark, so the one for the Board can't be overtaken by it
  }
  /** Puts a mark on a message, or takes it away with null. Some groups don't allow that, and then it answers false. */
  async mark(chatId, messageId, emoji) {
    try { await this.telegram('setMessageReaction', { chat_id: chatId, message_id: messageId, reaction: emoji ? [{ type: 'emoji', emoji }] : [] }); return true; } catch (error) { this.log(error.message); return false; }
  }
  /** Whoever leads a project asks the group. Everyone there sees the project's name, so it always takes a tap. */
  onAskIdeas(chatId, member) {
    const led = this.ideas?.led(member) ?? [], admin = member.role === 'admin';
    if (this.groupId() === null) return this.say(chatId, "I'm not in a group yet.");
    if (!led.length && !admin) return this.say(chatId, "You don't lead a project. Whoever leads one can ask the group about it.");
    return this.say(chatId, `What should I ask the group about? Everyone there sees the project's name, and can reply with ideas.`, [...led.filter((p) => !this.ideas.isShelf(p.id)).slice(0, 8).map((p) => [brief(p.name), `ideas:ask:${p.id}`]), ...(admin ? [['Something new', 'ideas:new:0']] : [])], { stacked: true });
  }
  /** Asks the group about one project. */
  async askGroup(member, projectId) {
    const p = this.ideas.led(member).find((x) => x.id === projectId), group = this.groupId();
    if (!p || group === null) return false;
    const { message_id } = await this.say(group, this.ideas.askText(p));
    this.ideas.asked(p.id, group, message_id);
    return true;
  }

  onBoard(chatId, member, words) {
    const mine = this.projects.view(member);
    if (!mine.length) return this.say(chatId, "You're not in any projects yet. You can start one on the Board page: send /floor for a link.");
    const wanted = words ? this.projects.byName(member, words) : mine.length === 1 ? mine[0] : null;
    return this.say(chatId, ...this.boardOf(member, wanted?.id ?? null, words ? "I can't find that one. Which project?" : undefined), { stacked: true });
  }
  /** One project's cards, or with no `id` a button for each project. A tap turns one into the other, in the same message. */
  boardOf(member, id, which = 'Which project?') {
    const mine = this.projects.view(member);
    if (id === null) return [which, mine.map((p) => [brief(p.name), `board:show:${p.id}`])];
    const { id: found } = this.projects.project(member, id); // they may have left it since
    return [boardText(mine.find((p) => p.id === found)), mine.length > 1 ? [['Other projects', 'board:all:0']] : undefined];
  }

  /** On the server, the hub only answers inside Tailscale, so people need that before anything else works. */
  needsTailscale() { return new URL(this.publicUrl).hostname.endsWith('.ts.net'); }

  host() { return this.store.admins()[0]?.name ?? 'whoever runs the office'; }
  isMe(from) { return Boolean(this.username) && from?.is_bot === true && from.username?.toLowerCase() === this.username.toLowerCase(); }
  isNamedIn(text) { return Boolean(this.username) && text.toLowerCase().split(/[^a-z0-9_@]+/).includes(`@${this.username.toLowerCase()}`); }

  missingTailscale() { return this.needsTailscale() && !this.store.setting('tailscale_invite'); }
  /** One Tailscale invite that works for several people. Only approved members see it, in step 1 of their setup. */
  onTailscale(chatId, words) {
    const saved = this.store.setting('tailscale_invite');
    if (words.toLowerCase() === 'off') { this.store.setSetting('tailscale_invite', null); return this.say(chatId, 'Deleted. Friends will be told to ask you for a Tailscale invite.'); }
    if (!words) return this.say(chatId, `${saved ? 'I have a Tailscale invite saved.' : "I don't have a Tailscale invite yet, so friends have to ask you for one."}\n\nTo save one: in Tailscale, open Machines, then the server's menu, then Share. Pick Copy invite link, turn on Reusable link, and copy it. Then send me /tailscale and the link.\n\nIt stops working after 30 days without use. To delete it here, send /tailscale off.`);
    let url = null; try { url = new URL(words); } catch { /* said below */ }
    if (url?.protocol !== 'https:' || url.hostname !== 'login.tailscale.com' || url.pathname.length < 2 || /\s/.test(words)) return this.say(chatId, "That isn't a Tailscale invite. It should start with https://login.tailscale.com/");
    this.store.setSetting('tailscale_invite', url.href);
    return this.say(chatId, "Saved. I'll only show it to people you've let in, in their private chat with me.");
  }

  askComputer(chatId, hello) { return this.say(chatId, whichComputer(hello), this.computerButtons()); }
  computerButtons() { return Object.entries(COMPUTERS).map(([os, label]) => [label, `setup:${os}:0`]); }

  /** Someone picked their computer, or pressed Next or Back. The same message changes, so the chat stays short. */
  async onSetup(member, query, os, at, note) {
    const chatId = query.message?.chat.id, steps = stepsFor(this.needsTailscale());
    if (chatId !== query.from.id) return note('Send me /setup in our private chat.'); // a code must never show in a group
    let content, buttons;
    if (os === 'pick') { content = whichComputer(); buttons = this.computerButtons(); } else {
      if (!Object.hasOwn(COMPUTERS, os) || !steps[at]) return note('Send /setup to start again.');
      content = stepText({ os, at, steps, url: this.publicUrl, host: this.host(), share: this.store.setting('tailscale_invite'), makeCode: () => this.store.makeCode('computer', { memberId: member.id }) });
      buttons = [['Back', at ? `setup:${os}:${at - 1}` : 'setup:pick:0'], ...(steps[at + 1] ? [['Next', `setup:${os}:${at + 1}`]] : [])];
    }
    await note();
    try { await this.telegram('editMessageText', { chat_id: chatId, message_id: query.message.message_id, ...this.dress(content, buttons) }); } catch (error) {
      if (/not modified/.test(error.message)) return; // the same button, pressed twice
      this.log(error.message);
      await this.trySay(chatId, content, buttons); // too old to change, or deleted
    }
  }

  async onStart(from, words) {
    const member = this.store.memberByTelegram(from.id);
    if (member && ['setup', 'join'].includes(words)) return this.askComputer(from.id);
    if (member) return this.say(from.id, `You're already in, ${member.name}.\n\n${this.help(member.role === 'admin')}`);
    if (!words) return;
    const shownName = cleanName([from.first_name, from.last_name].filter(Boolean).join(' '), 60) || 'someone with no readable name';

    if (words === 'join') { // from the button in the group, which made the request
      if (this.store.lastRequest(from.id)?.state === 'waiting') return this.say(from.id, this.alreadyAsked());
      const asked = this.store.openRequest(from.id);
      if (!asked) return;
      const free = !this.checkName(asked.name).problem;
      return this.say(from.id, `Hello. What name should ${this.floor.officeName} show for you?\n\n${free ? `Tap the button to be ${asked.name}, or send me a different name.` : 'Send me the name you want.'}`, free ? nameButton(asked.name) : undefined);
    }
    const own = this.store.takeCode('telegram', words); // someone who is already a member, adding their Telegram
    if (own && this.store.member(own.member_id)) {
      const m = this.store.linkTelegram(own.member_id, from.id);
      await this.setMenu(m);
      return this.say(from.id, `Hello ${m.name}. This Telegram account now runs with your place in ${this.floor.officeName}.\n\n${this.help(m.role === 'admin')}`);
    }
    const invite = this.store.takeCode('invite', words);
    if (!invite) return;
    const request = this.store.makeRequest({ telegramId: from.id, shownName, name: invite.name });
    await this.askAdmins(from, request, `Someone used ${invite.name}'s invite.`);
  }

  /** Tidies a name someone typed, and says what is wrong with it if it can't be used. */
  checkName(typed, own = null) {
    const name = cleanName(typed), there = name && this.store.memberByName(name);
    if (!/[\p{L}\p{N}]/u.test(name)) return { problem: 'I need a name with letters or numbers in it. Send me another one.' };
    if (cleanName(typed, 200).length > name.length) return { problem: "That's too long. Send me one with 24 characters or fewer." };
    if (there && there.id !== own) return { problem: `There's already a ${there.name} in the office. Send me another name.` };
    return { name };
  }
  onPickName(from, asked, typed) {
    const { name, problem } = this.checkName(typed);
    if (problem) return this.say(from.id, problem);
    this.store.nameRequest(asked.id, name);
    return this.say(from.id, `Tap the button to be ${name}, and I'll ask ${this.host()} to let you in. Or send me a different name.`, nameButton(name));
  }
  async onNameButton(query, tag) {
    const { from, message } = query, answer = (text) => this.telegram('answerCallbackQuery', { callback_query_id: query.id, ...(text ? { text, show_alert: true } : {}) }).catch((error) => this.log(error.message));
    if (this.store.lastRequest(from.id)?.state === 'waiting') return answer(this.alreadyAsked());
    const asked = this.store.openRequest(from.id);
    if (!asked) return;
    if (tag !== nameTag(asked.name)) return answer('You sent me a different name after this one. Use the newest button.');
    const { problem } = this.checkName(asked.name); // someone may have taken it since
    if (problem) { await answer(); return this.say(from.id, problem); }
    if (!this.store.sendRequest(asked.id)) return;
    await answer();
    await this.telegram('editMessageText', { chat_id: message.chat.id, message_id: message.message_id, text: `You picked ${asked.name}.` }).catch((error) => this.log(error.message));
    await this.askAdmins(from, asked, `${asked.shown_name} asked to join from the group.`);
  }

  async onRename(chatId, member, words) {
    if (!words) return this.say(chatId, `You're ${member.name} in the office. To change that, send /name and the new one, like this: /name Riley`);
    const { name, problem } = this.checkName(words, member.id);
    if (problem) return this.say(chatId, problem);
    if (name === member.name) return this.say(chatId, `You're already ${name}.`);
    this.store.renameMember(member.id, name);
    this.floor.check();
    this.projects.emit('change', new Set(this.store.members().map((m) => m.id))); // open boards show names too
    await this.say(chatId, `Done. You're ${name} in the office now.`);
    for (const admin of this.store.admins()) if (admin.telegram_id && admin.id !== member.id) await this.trySay(admin.telegram_id, `${member.name} changed their name to ${name}.`);
  }

  alreadyAsked() { return `I've already asked ${this.host()}. I'll message you in our private chat when there's an answer.`; }
  async askAdmins(from, request, how) {
    await this.trySay(from.id, `Thanks. I've asked for your place in ${this.floor.officeName}, and I'll message you here when it's approved.`);
    for (const admin of this.store.admins()) {
      if (admin.telegram_id) await this.trySay(admin.telegram_id, `${how}\n\nTelegram name: ${request.shown_name}\nUsername: ${from.username ? `@${from.username}` : 'none'}\nID number: ${from.id}\n\nLet them in as ${request.name}?`, [['Let them in', `join:yes:${request.id}`], ['No', `join:no:${request.id}`]]);
    }
  }

  /** The button in the group. Telegram says who pressed it, and opens their private chat with the bot. */
  async onGroupButton(query) {
    const { from } = query, answer = (extra) => this.telegram('answerCallbackQuery', { callback_query_id: query.id, ...extra }).catch((error) => this.log(error.message));
    const open = (words) => answer({ url: this.inviteLink(words) }), tell = (text) => answer({ text, show_alert: true }); // only they see it
    if (this.store.memberByTelegram(from.id)) return open('setup');
    const last = this.store.lastRequest(from.id);
    if (last?.state === 'waiting') return tell(this.alreadyAsked());
    if (last && last.state !== 'new') return tell(`Check with ${this.host()} about joining.`); // turned down, or removed since
    if (this.store.members().length >= WINGS) return tell(`All ${WINGS} places in the office are taken.`);
    const full = cleanName([from.first_name, from.last_name].filter(Boolean).join(' '), 60);
    const names = [cleanName(from.first_name), cleanName(full), cleanName(from.username)].filter(Boolean);
    this.store.makeRequest({ telegramId: from.id, shownName: full || 'someone with no readable name', name: names.find((n) => !this.store.memberByName(n)) ?? '', state: 'new' });
    return open('join');
  }

  async onInvite(chatId, words) {
    const name = cleanName(words);
    if (!name) return this.say(chatId, 'Tell me who it is for, like this: /invite Riley');
    if (this.store.memberByName(name)) return this.say(chatId, `${name} is already in the office. To let them connect a computer, they can send me /setup.`);
    const link = this.inviteLink(this.store.makeCode('invite', { name }));
    return this.say(chatId, `Send this to ${name}. It works once, for a day, and I'll ask you before I let anyone in:\n${link}${this.missingTailscale() ? `\n\n${name} also needs a Tailscale invite to the server. Send /tailscale to see how I can hand it out for you.` : ''}`);
  }

  async onRemove(chatId, member, words) {
    const target = words && this.store.memberByName(words);
    if (!target) return this.say(chatId, `Tell me who, like this: /remove Riley\n\nIn the office now: ${this.store.members().map((m) => m.name).join(', ')}`);
    if (target.role === 'admin') return this.say(chatId, "I can't remove someone who runs the office.");
    return this.say(chatId, `Remove ${target.name}? Their Telegram access and their computer's key stop working at once. Their app, agents and files stay theirs.`, [[`Remove ${target.name}`, `remove:yes:${target.id}`], ['Keep', `remove:no:${target.id}`]]);
  }

  async onButton(query) {
    if (query.data === 'group:join') return query.from && !query.from.is_bot && query.message?.chat.id === this.groupId() ? this.onGroupButton(query) : undefined;
    if (String(query.data).startsWith('name:')) return query.from && query.message?.chat.id === query.from.id ? this.onNameButton(query, query.data.slice(5)) : undefined;
    const member = this.store.memberByTelegram(query.from?.id);
    if (!member) return; // strangers get silence, even on buttons
    const [what, answer, number] = String(query.data ?? '').split(':');
    const id = Number(number), message = query.message;
    const note = (text) => this.telegram('answerCallbackQuery', { callback_query_id: query.id, ...(text ? { text } : {}) }).catch((error) => this.log(error.message));
    const settle = (content, buttons) => (message ? this.telegram('editMessageText', { chat_id: message.chat.id, message_id: message.message_id, ...this.dress(content, buttons, { stacked: true }) }).catch((error) => this.log(error.message)) : null);
    if (what === 'setup') return this.onSetup(member, query, answer, id, note);
    if (['send', 'ready', 'done', 'not-yet', 'pull', 'merge', 'plan', 'look', 'ask', 'take', 'finish', 'drop', 'show', 'keep', 'back', 'anyway', 'waiting', 'reply', 'idea', 'ideas', 'start', 'help', 'release', 'rename', 'board'].includes(what) && message?.chat.id === query.from.id && Number.isSafeInteger(id)) return this.onWork(member, query, what, answer, id, note, settle);
    if (member.role !== 'admin' || !['join', 'remove'].includes(what) || !['yes', 'no'].includes(answer) || !Number.isSafeInteger(id)) return note("That button isn't yours.");
    if (what === 'join') return this.answerJoin(id, answer === 'yes', note, settle);

    const target = this.store.member(id);
    if (!target || target.role === 'admin') return note('They are not in the office any more.');
    if (answer === 'no') { await note(); return settle(`${target.name} stays.`); }
    this.store.removeMember(target.id);
    this.floor.check();
    await note('Done');
    await settle(`${target.name} is out. Their access and their computer's key no longer work.${this.needsTailscale() ? ' You can also stop sharing the server with them in Tailscale. If I hand out your invite link, make a new one there too, so they can\'t use it again.' : ''}`);
    if (target.telegram_id) await this.telegram('deleteMyCommands', { scope: { type: 'chat', chat_id: target.telegram_id } }).catch((error) => this.log(error.message));
  }

  /** The buttons on messages about work. Each one is checked again when it is pressed, because the message may be old. */
  async onWork(member, query, what, kind, id, note, settle) {
    const { chat, message_id, reply_markup } = query.message;
    const keep = (test) => this.telegram('editMessageReplyMarkup', { chat_id: chat.id, message_id, reply_markup: { inline_keyboard: (reply_markup?.inline_keyboard ?? []).map((row) => row.filter((b) => test(b.callback_data))).filter((row) => row.length) } }).catch((error) => this.log(error.message));
    try {
      if (what === 'pull') {
        const text = this.pulls.answer(member, id, kind === 'yes');
        await note(text ? undefined : 'That was already answered.');
        return text ? settle(text) : undefined;
      }
      if (what === 'plan') {
        if (kind === 'change') { const x = this.jobs.startWriting(member, id); await note(); return this.trySay(chat.id, askWhatText(x)); }
        if (!/^ok-[a-f0-9]{8}$/.test(kind)) return note();
        const { going, why } = this.jobs.reply(member, id, { ok: kind });
        await note(going ? `Telling ${going}.` : undefined);
        return why ? this.trySay(chat.id, whyText(why, this.publicUrl)) : keep(() => false);
      }
      if (what === 'reply') {
        if (kind === 'own') { const x = this.jobs.startWriting(member, id, 'question'); await note(); return this.trySay(chat.id, askWhatText({ agent: x.agent, title: x.title || 'this' })); }
        if (!/^[0-7]$/.test(kind)) return note();
        const { going, why } = this.jobs.answerQuestion(member, id, { choice: Number(kind) });
        await note(going ? `Telling ${going}.` : undefined);
        return why ? this.trySay(chat.id, whyText(why, this.publicUrl)) : keep(() => false);
      }
      if (what === 'ideas') {
        const about = kind === 'new' && member.role === 'admin' ? this.projects.shelf().id : id, asked = ['ask', 'new'].includes(kind) && await this.askGroup(member, about);
        await note(asked ? 'Done. I asked the group.' : 'Only whoever leads a project can ask about it.'); return asked ? keep(() => false) : undefined;
      }
      if (what === 'idea') {
        const done = this.ideas.answer(member, id, kind);
        if (!done) { await note('That was already answered.'); return keep(() => false); }
        if (done.ask) { await note(); const [content, buttons] = done.ask; await this.trySay(chat.id, content, buttons, { stacked: true }); return keep(() => false); }
        await note(done.title ? `It's on the Board, in ${done.project}.` : done.lead ? `${done.lead} leads that one, so I asked them.` : 'OK.');
        return keep(() => false);
      }
      if (what === 'start') {
        const p = this.projects.project(member, this.projects.startFrom(member, id)); await note('Done.');
        await this.trySay(chat.id, `${p.name} is a project now, and you lead it. Everyone in the office is in it, and I told them. Your idea is its first card.\n\nTo see it, send /board.`);
        return keep(() => false);
      }
      if (what === 'rename') { const p = this.jobs.startNaming(member, id); await note(); return this.trySay(chat.id, `What should ${p.name} be called? Your next message here is the new name.`); }
      if (what === 'release') {
        const { releases } = this.jobs;
        if (kind === 'no') { releases.later(member, id); await note('OK. The button stays there for later.'); return keep((data) => data !== query.data); }
        if (!/^[a-f0-9]{40}$/.test(kind)) return note();
        await note('Releasing it...');
        const { over, text } = await releases.release(member, id, kind);
        await this.trySay(chat.id, text);
        return over ? keep(() => false) : undefined;
      }
      if (what === 'help') {
        const { help } = this.jobs;
        if (kind === 'offer') { const { owner } = help.ask(member, id); await note(`I asked ${owner}. I'll tell you what they say.`); return keep((data) => data !== query.data); }
        if (kind === 'no') { help.no(member, id); await note('OK, I told them.'); return keep(() => false); }
        const { going } = kind === 'yes' ? help.yes(member, id) : {};
        if (going) { await note(`Asking ${going}.`); return keep(() => false); }
        const { helper } = help.startWriting(member, id); await note();
        return this.trySay(chat.id, `${kind === 'yes' ? "I can't reach your agent now, so tell me yourself. " : ''}Which part should ${helper} do? Your next message here becomes a card for ${helper}. The first sentence is its title.`);
      }
      if (what === 'board') { const now = this.boardOf(member, kind === 'show' ? id : null); await note(); return settle(...now); }
      if (what === 'waiting') { await note(); await this.onWaiting(chat.id, member); return keep(() => false); }
      if (what === 'ask') {
        const { c } = this.projects.card(member, id);
        if (c.owner_id !== member.id) return note("That button isn't yours.");
        const asked = await this.jobs.askOthers(id, { again: true });
        await note(asked ? 'Done. I asked the others to check it.' : 'There is nobody to ask, or this card has moved.');
        return keep((data) => data !== query.data);
      }
      if (what === 'take') {
        const agent = this.jobs.bossOf(member);
        this.projects.changeCard(member, id, { action: 'take', agent });
        await note(agent ? `It's yours. ${agent} is getting it.` : "It's yours."); return keep((data) => data !== query.data);
      }
      if (what === 'finish') { await this.jobs.finish(member, id); await note('Done.'); return keep((data) => data !== query.data && data.startsWith('finish:')); } // other cards in the same message
      if (what === 'show' || what === 'keep') {
        const { failed } = what === 'show' ? await this.jobs.results.show(member, id, kind) : await this.jobs.results.hide(member, id, kind) ?? {};
        await note(failed ? undefined : what === 'show' ? 'Done. They can see it now.' : 'Done.');
        return failed ? this.trySay(chat.id, "The card is done, but I couldn't post in the group. Tap the button again in a minute.") : keep(() => false);
      }
      if (what === 'back') { // their own card, so the next thing is to tell their agent what is missing
        this.projects.changeCard(member, id, { action: 'not-yet' }); const x = this.jobs.startWriting(member, this.jobs.results.row(id)?.plan);
        await note('Back to Doing.'); await keep(() => false); return this.trySay(chat.id, askWhatText(x));
      }
      if (what === 'drop') { this.jobs.notNeeded(member, id); await note("It's off the Board."); return keep(() => false); }
      if (what === 'anyway') {
        if (this.projects.card(member, id).p.lead_id !== member.id) return note('Only the lead can do that.');
        this.projects.changeCard(member, id, { action: 'done' }); await note('Done.'); return keep(() => false);
      }
      if (what === 'done') {
        const wait = await this.jobs.looksGood(member, id, /^[a-f0-9]{40}$/.test(kind) ? kind : null), { c, p } = this.projects.card(member, id);
        await note(wait ? undefined : 'Done.');
        return wait ? this.trySay(chat.id, wait, p.lead_id === member.id && c.state === 'checking' && !/changed after/.test(wait) ? [['Done anyway', `anyway:card:${id}`], ['Not yet', `not-yet:card:${id}`]] : undefined, { stacked: true }) : keep(() => false);
      }
      if (what === 'look') { await this.jobs.check(member, id); await note(); return keep((data) => data !== query.data); }
      if (what === 'merge') {
        if (!/^[a-f0-9]{40}$/.test(kind)) return note();
        await note('Merging it...');
        const { text, over } = await this.jobs.merge(member, id, kind).catch((error) => { if (!(error instanceof OfficeError)) throw error; return { text: error.message }; });
        await this.trySay(chat.id, text);
        return over ? keep(() => false) : undefined;
      }
      if (what === 'send') {
        if (!['card', 'check', 'setup'].includes(kind)) return note();
        const { going, why } = await this.jobs[kind](member, id, { pressed: true }) ?? {};
        if (going) { await note(kind === 'check' ? "Claude is reading it. I'll send the answer here, usually within a minute." : `Sending it to ${going}.`); return keep((data) => data !== query.data); }
        await note();
        return why ? this.trySay(chat.id, whyText(why, this.publicUrl)) : undefined;
      }
      if (what !== 'not-yet') { // one tap here is easy to do by mistake, so the work has to be there
        const wait = await this.jobs.unfinished(member, id);
        if (wait) { await note(); return this.trySay(chat.id, wait); }
      }
      this.projects.changeCard(member, id, { action: what });
      await note({ ready: 'Done. I asked for a check.', 'not-yet': 'Back to Doing.' }[what]);
      return keep(() => false);
    } catch (error) {
      if (!(error instanceof OfficeError)) throw error;
      return note(error.message);
    }
  }

  async answerJoin(id, yes, note, settle) {
    const request = this.store.request(id);
    if (!request || request.state !== 'waiting') return note('That was already answered.');
    if (!yes) {
      if (!this.store.answerRequest(id, 'declined')) return note('That was already answered.');
      await note();
      await settle(`You said no to ${request.shown_name}. If you change your mind, send /invite and their name.`);
      return this.trySay(request.telegram_id, "Your place in the office wasn't approved.");
    }
    let member;
    try {
      member = this.store.together(() => {
        if (!this.store.answerRequest(id, 'approved')) return null;
        return this.store.addMember({ name: request.name, telegramId: request.telegram_id });
      });
    } catch (error) {
      if (!(error instanceof OfficeError)) throw error;
      return note(error.message); // full, or the name was taken meanwhile. The request stays open.
    }
    if (!member) return note('That was already answered.');
    const inAlso = this.projects.welcome(member);
    this.floor.check();
    await note('They are in');
    await settle(`${member.name} is in (Telegram name: ${request.shown_name}).${inAlso.length ? ` I also added them to ${listed(inAlso)}.` : ''}${this.missingTailscale() ? ` ${member.name} still needs a Tailscale invite from you. Send /tailscale to see how I can hand it out.` : ''}`);
    await this.setMenu(member);
    await this.askComputer(member.telegram_id, `You're in, ${member.name}. Welcome to ${this.floor.officeName}.${inAlso.length ? ` You can already see ${listed(inAlso)}: send /board.` : ''}\n\n`).catch((error) => this.log(error.message));
  }
}
