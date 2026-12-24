// Ideas from the group. Anyone there can reply to any message from the bot. Whoever leads a project can also ask the group what they'd like in it.
//   - Claude Code on the computer of whoever asked decides which project an idea belongs in, with no tools. It can also say it's something new.
//     If it can't, that person gets the choice as buttons.
//   - Most replies are just chat. Claude leaves those out, and nothing of them is kept.
//   - Then an idea from someone in that project goes on its Board at once. They could have put it there themselves.
//   - From anyone else, it goes to that project's lead first, with a button. A card's text can end up with someone's agent, so a person looks at it before.
//   - Something new goes on a board of its own, "New projects", until somebody makes it a project.
// The answer in the group is only a mark on the message, so the chat stays quiet.
import { OfficeError, cleanName, cleanText } from './store.js';
import { brief, ideaButtons, ideaText, onBoardText, whereText } from './setup.js';

const LONGEST = 500, WAITING_EACH = 5, WAITING_MEMBER = 20, WAITING_ALL = 50; // so one person can't bury the lead in them
const TRIES = 2, MOST = 12; // how often Claude is asked about one idea, and how many projects it picks from
const QUIET_FOR = 12 * 3600_000; // how long a reply waits for Claude before a person is asked. Most are just chat, so nobody should have to look at each one
/** One more choice for Claude, next to the projects. It looks like a project, so office programs from before this know what to do with it. */
const CHAT = { name: 'Just chat, not an idea', kind: 'research', cards: ['Pick this only if there is nothing in it to build, change or fix', 'thanks, cheers, laughing, swearing', 'questions about how something works', 'talk between friends', 'complaints that name no problem to fix'] };
export const ON_BOARD = '👍', LOOKING = '👀';

/** A card's title and details from what somebody wrote. Nothing they wrote is lost: a long idea is in the details in full. */
export function cardFrom(text, name, called = null) {
  const all = cleanText(text, LONGEST), from = `Idea from ${name}.`, whole = `${all} (${from})`;
  if (called) return { title: called, note: whole };
  if (all.length <= 80) return { title: all, note: from };
  const first = /^.{8,80}?[.!?](?=\s)/u.exec(all)?.[0], short = first ?? `${all.slice(0, 77).replace(/\s+\S*$/u, '')}...`;
  return { title: short.replace(/(?<!\.)\.$/, ''), note: whole };
}

/** Claude's answer: a project from the list, or something new. Null if it's neither. The idea was written by anyone, so only an answer in exactly this shape counts. */
export function placeFrom(text, projectIds) {
  const [first = '', ...rest] = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean), why = cleanText(rest.join(' ').replace(/^why:\s*/i, ''), 160) || null;
  const number = /^(\d{1,2})\b[.)]?/.exec(first)?.[1], fresh = /^NEW:\s*(.{2,80}?)\s*\((code|planning)\)\.?$/i.exec(first);
  if (number) return projectIds[number - 1] ? { projectId: projectIds[number - 1], why } : null;
  const name = fresh && cleanName(fresh[1], 80);
  return name ? { projectId: null, name, kind: fresh[2].toLowerCase() === 'code' ? 'code' : 'research', why } : null;
}

/** What Claude gets to read: the idea, and the start of the message it answers. Office programs pass on 500 characters in all, and the idea goes first. */
function wordsFor({ text, post }) {
  const room = Math.min(200, LONGEST - text.length - 80);
  return post && room >= 40 ? `${text} (They wrote this as a reply to the bot of their shared office, which said: "${cleanText(post, room)}")` : text;
}

export class Ideas {
  constructor({ store, projects, jobs = null, url = '', tell = () => {}, mark = async () => false }) { Object.assign(this, { store, projects, jobs, url, tell, mark }); this.tries = new Map(); }

  row(id) { return this.store.sql('SELECT * FROM project WHERE id = ? AND closed IS NULL').get(id) ?? null; }
  isShelf(id) { return id !== null && id === this.projects.shelfId(); }
  /** The projects this person can ask the group about. */
  led(me) { return this.projects.mine(me).filter((p) => p.lead_id === me.id); }
  askText(p) {
    return `${this.isShelf(p.id) ? 'What should we build next?' : `What would you like in ${p.name}?`} Reply to this message with your idea, one idea in each message. Everyone here can.\n\n${LOOKING} means I'm finding the right project for it. ${ON_BOARD} means it's on the Board.`;
  }
  /** Remembers which message in the group asked about which project. */
  asked(projectId, chatId, messageId) {
    this.store.setSetting(`ideas:${chatId}:${messageId}`, projectId); // message numbers start again when a group gets a new ID
    this.store.setSetting('ideas_newest', projectId);
  }
  /** The project that a message in the group asked about, if it's still open. */
  about(chatId, messageId) { const id = this.store.setting(`ideas:${chatId}:${messageId}`); return id === null ? null : this.row(Number(id)); }
  newest() { const id = this.store.setting('ideas_newest'); return id === null ? null : this.row(Number(id)); }

  /** Somebody's idea. Answers with its { id }, or { why } when it can't be taken. */
  take(p, { member, from, text, chatId = null, messageId = null, how = 'asked', post = null }) {
    const said = cleanText(text, LONGEST + 1);
    if (!/[\p{L}\p{N}]/u.test(said)) return { why: 'I need a few words. Try again?' };
    if (said.length > LONGEST) return { why: `That's a bit long for me. Can you say it in ${LONGEST} characters or fewer?` };
    const count = (where, ...values) => this.store.sql(`SELECT count(*) AS n FROM idea WHERE state = 'new' AND ${where}`).get(...values).n;
    if (count('telegram_id = ?', from.id) >= (member ? WAITING_MEMBER : WAITING_EACH) || count('1 = 1') >= WAITING_ALL) return { why: `${this.projects.nameOf(p.lead_id)} has plenty to look at already. Try again a bit later.` };
    const name = member?.name ?? (cleanName([from.first_name, from.last_name].filter(Boolean).join(' '), 60) || 'someone in the group');
    const { lastInsertRowid } = this.store.sql("INSERT INTO idea (project_id, telegram_id, name, text, chat_id, message_id, added, step, how, post) VALUES (?, ?, ?, ?, ?, ?, ?, 'sort', ?, ?)").run(p.id, from.id, name, said, chatId, messageId, this.store.now(), how, post && cleanText(post, 200));
    return { id: Number(lastInsertRowid) };
  }

  // ---- finding its place. `step` is 'sort' while Claude has it, 'where' when a person picks, and 'lead' when it waits for a lead's yes
  open(id) { return this.store.sql("SELECT i.*, i.added AS changed, p.name AS project, p.lead_id FROM idea i JOIN project p ON p.id = i.project_id WHERE i.id = ? AND i.state = 'new' AND p.closed IS NULL").get(id) ?? null; }
  /** Where this person could put an idea: the project it was meant for first, then the others they're in. */
  options(me, i) { return this.projects.mine(me).filter((p) => !this.isShelf(p.id) && p.lead_id !== null).sort((a, b) => (b.id === i.project_id) - (a.id === i.project_id)).slice(0, MOST); }
  /** Whose Claude sorts it: whoever asked for ideas, or whoever runs the office if they're in that project too. */
  sorter(i) {
    const people = new Set(this.projects.people(i.project_id).map((m) => m.id));
    return [this.store.member(i.lead_id), ...this.store.admins()].find((m) => m && people.has(m.id) && this.jobs?.cantSort(m) === null) ?? null;
  }
  sort(id) {
    const i = this.open(id);
    if (!i || i.step === 'lead') return;
    const by = this.sorter(i), tries = this.tries.get(id) ?? 0;
    if (by && tries < TRIES) {
      if (this.jobs.sorting(by)) return; // one at a time. The next look picks it up
      this.tries.set(id, tries + 1);
      const chat = i.how !== 'command', options = this.options(by, i).slice(0, chat ? MOST - 1 : MOST), cards = (p) => this.store.sql('SELECT title FROM card WHERE project_id = ? ORDER BY id DESC LIMIT 8').all(p.id).map((c) => c.title);
      return void this.jobs.sort(by, id, { idea: wordsFor(i), asked: this.isShelf(i.project_id) ? null : i.project, projects: [...options.map((p) => ({ name: p.name, kind: p.kind, cards: cards(p) })), ...(chat ? [CHAT] : [])] }, (answer) => {
        const place = answer && placeFrom(answer, [...options.map((p) => p.id), ...(chat ? ['chat'] : [])]);
        if (place?.projectId === 'chat') this.drop(id); else if (place) this.place(id, place); else if (tries + 1 >= TRIES) this.sort(id); // otherwise the next look tries again
      });
    }
    if (i.step !== 'sort' || (i.how === 'reply' && tries < TRIES && this.store.now() - i.added < QUIET_FOR)) return;
    this.store.sql("UPDATE idea SET step = 'where' WHERE id = ?").run(id);
    const lead = this.store.member(i.lead_id);
    if (lead) this.tell(lead, ...this.ask({ ...i, step: 'where' }, lead, true));
  }
  /** It was just chat. The mark goes away, and so does what they wrote. */
  drop(id) {
    const i = this.open(id);
    if (!i || i.step === 'lead') return;
    this.store.sql("UPDATE idea SET state = 'no', text = '', name = '', post = NULL, telegram_id = 0 WHERE id = ?").run(id);
    if (i.message_id) this.mark(i.chat_id, i.message_id, null);
  }
  /** Looks again at every idea that has no place yet, for when a computer comes back. */
  look() { for (const { id } of this.store.sql("SELECT id FROM idea WHERE state = 'new' AND step IN ('sort', 'where') ORDER BY id").all()) this.sort(id); }

  /**
   * Puts an idea where it belongs: a project, or with no `projectId`, the board for new ones. `by` is the person who picked, or null for Claude.
   * It becomes a card if its author is in that project, or if that project's lead picked it. Otherwise that lead is asked. Gives back { title, project } or { lead }, and null if it's too late.
   */
  place(id, { projectId = null, name = null, kind = null, why = null }, by = null) {
    const i = this.open(id);
    if (!i || (!by && i.step === 'lead')) return null;
    const p = projectId === null ? this.projects.shelf() : this.row(projectId);
    if (!p) return null;
    const author = this.store.memberByTelegram(i.telegram_id), inIt = author && this.projects.people(p.id).some((m) => m.id === author.id), maker = inIt ? author : by && p.lead_id === by.id ? by : null;
    this.store.sql("UPDATE idea SET project_id = ?, step = 'lead', title = ?, kind = ?, why = ? WHERE id = ?").run(p.id, name, kind, why, id);
    if (maker) return this.add(this.open(id), maker, by);
    const lead = this.store.member(p.lead_id);
    this.tell(lead, ...this.ask(this.open(id), lead));
    return { lead: lead.name };
  }
  /** The idea becomes a card. */
  add(i, maker, by = null) {
    let card;
    const { title, note } = cardFrom(i.text, i.name, i.title);
    try { card = this.projects.makeCard(maker, i.project_id, { title, note }); } catch (error) {
      if (by || !(error instanceof OfficeError)) throw error; // whoever pressed the button hears what is wrong
      return void this.store.sql("UPDATE idea SET step = 'where' WHERE id = ?").run(i.id); // that project is full, so its lead has to look
    }
    this.store.sql("UPDATE idea SET state = 'added', card_id = ? WHERE id = ?").run(card, i.id);
    if (i.message_id) this.mark(i.chat_id, i.message_id, ON_BOARD);
    const author = this.store.memberByTelegram(i.telegram_id), fresh = this.isShelf(i.project_id);
    if (author && author.id !== by?.id && this.projects.people(i.project_id).some((m) => m.id === author.id)) this.tell(author, onBoardText({ title, project: i.project, fresh }), fresh ? [['Make it a project', `start:card:${card}`]] : undefined);
    return { title, project: i.project };
  }

  // ---- what a person has to answer
  /** The ideas that wait for this person. */
  waitingFor(me) {
    return me ? this.store.sql("SELECT i.*, i.added AS changed, p.name AS project, p.lead_id FROM idea i JOIN project p ON p.id = i.project_id WHERE i.state = 'new' AND i.step <> 'sort' AND p.closed IS NULL AND p.lead_id = ? ORDER BY i.id").all(me.id) : [];
  }
  /** The message about one of them, with its buttons. The first time Claude can't sort because the office program there is too old, it says how to update that. */
  ask(i, me, first = false) {
    if (i.step === 'lead') return [ideaText({ ...i, fresh: this.isShelf(i.project_id) }), ideaButtons(i)];
    const key = `sort-update:${me.id}`, old = first && this.jobs?.cantSort(me) === 'old' && !this.store.setting(key);
    if (old) this.store.setSetting(key, 1);
    return [whereText({ ...i, url: old ? this.url : null }), [...this.options(me, i).slice(0, 8).map((p) => [brief(p.name), `idea:to-${p.id}:${i.id}`]), ['A new project', `idea:new:${i.id}`], ['No', `idea:no:${i.id}`]]];
  }
  /**
   * A button on such a message: 'yes', 'no', 'where' (somewhere else), 'new' or 'to-7'. Gives back { title, project }, { lead }, { ask } with the next message, or { no }.
   * Null if it was already answered.
   */
  answer(me, id, said) {
    const i = this.waitingFor(me).find((x) => x.id === id), to = Number(/^to-(\d+)$/.exec(said)?.[1] ?? 0);
    if (!i) return null;
    if (said === 'no') { this.store.sql("UPDATE idea SET state = 'no' WHERE id = ?").run(id); return { no: true }; }
    if (said === 'yes' && i.step === 'lead') return this.add(i, me, me);
    if (said === 'where') return { ask: this.ask({ ...i, step: 'where' }, me) };
    if (said === 'new') return this.place(id, { name: this.isShelf(i.project_id) ? i.title : null, kind: i.kind }, me);
    return to && this.options(me, i).some((p) => p.id === to) ? this.place(id, { projectId: to }, me) : null;
  }
}
