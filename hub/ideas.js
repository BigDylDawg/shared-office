// Ideas from the group. Whoever leads a project can ask the group what they'd like in it, and anyone there can answer by replying.
//   - From someone in the project, an idea goes on the Board at once. They could have put it there themselves.
//   - From anyone else, it goes to the lead first, with a button. A card's text can end up with someone's agent, so a person looks at it before.
// The answer in the group is only a mark on the message, so the chat stays quiet.
import { OfficeError, cleanName, cleanText } from './store.js';

const LONGEST = 500, WAITING_EACH = 5, WAITING_ALL = 50; // so one person can't bury the lead in them
export const ON_BOARD = '👍', WITH_LEAD = '👀';

/** A card's title and details from what somebody wrote. Nothing they wrote is lost: a long idea is in the details in full. */
export function cardFrom(text, name) {
  const all = cleanText(text, LONGEST), from = `Idea from ${name}.`;
  if (all.length <= 80) return { title: all, note: from };
  const first = /^.{8,80}?[.!?](?=\s)/u.exec(all)?.[0], short = first ?? `${all.slice(0, 77).replace(/\s+\S*$/u, '')}...`;
  return { title: short.replace(/(?<!\.)\.$/, ''), note: `${all} (${from})` };
}

export class Ideas {
  constructor({ store, projects }) { Object.assign(this, { store, projects }); }

  row(id) { return this.store.sql('SELECT * FROM project WHERE id = ? AND closed IS NULL').get(id) ?? null; }
  /** The projects this person can ask the group about. */
  led(me) { return this.projects.mine(me).filter((p) => p.lead_id === me.id); }
  askText(p) {
    return `What would you like in ${p.name}? Reply to this message with your idea, one idea in each message. Everyone here can.\n\n${ON_BOARD} means it's on the Board. ${WITH_LEAD} means ${this.projects.nameOf(p.lead_id)} looks at it first.`;
  }
  /** Remembers which message in the group asked about which project. */
  asked(projectId, chatId, messageId) {
    this.store.setSetting(`ideas:${chatId}:${messageId}`, projectId); // message numbers start again when a group gets a new ID
    this.store.setSetting('ideas_newest', projectId);
  }
  /** The project that a message in the group asked about, if it's still open. */
  about(chatId, messageId) { const id = this.store.setting(`ideas:${chatId}:${messageId}`); return id === null ? null : this.row(Number(id)); }
  newest() { const id = this.store.setting('ideas_newest'); return id === null ? null : this.row(Number(id)); }

  /** Somebody's idea. Answers with { mark } for their message, { why } when it can't be taken, and `idea` when the lead has to look at it. */
  take(p, { member, from, text, chatId = null, messageId = null }) {
    const said = cleanText(text, LONGEST + 1);
    if (!/[\p{L}\p{N}]/u.test(said)) return { why: 'I need a few words. Try again?' };
    if (said.length > LONGEST) return { why: `That's a bit long for me. Can you say it in ${LONGEST} characters or fewer?` };
    if (member && this.projects.people(p.id).some((m) => m.id === member.id)) {
      try { this.projects.makeCard(member, p.id, cardFrom(said, member.name)); } catch (error) { if (!(error instanceof OfficeError)) throw error; return { why: error.message }; }
      return { mark: ON_BOARD };
    }
    const count = (where, ...values) => this.store.sql(`SELECT count(*) AS n FROM idea WHERE state = 'new' AND ${where}`).get(...values).n, lead = this.projects.nameOf(p.lead_id);
    if (count('telegram_id = ? AND project_id = ?', from.id, p.id) >= WAITING_EACH || count('project_id = ?', p.id) >= WAITING_ALL) return { why: `${lead} has plenty to look at already. Try again a bit later.` };
    const name = member?.name ?? (cleanName([from.first_name, from.last_name].filter(Boolean).join(' '), 60) || 'someone in the group');
    const { lastInsertRowid } = this.store.sql('INSERT INTO idea (project_id, telegram_id, name, text, chat_id, message_id, added) VALUES (?, ?, ?, ?, ?, ?, ?)').run(p.id, from.id, name, said, chatId, messageId, this.store.now());
    return { mark: WITH_LEAD, idea: this.waitingFor(this.store.member(p.lead_id)).find((i) => i.id === Number(lastInsertRowid)) };
  }

  /** The ideas that wait for this person's yes or no. */
  waitingFor(me) {
    return me ? this.store.sql("SELECT i.*, i.added AS changed, p.name AS project FROM idea i JOIN project p ON p.id = i.project_id WHERE i.state = 'new' AND p.closed IS NULL AND p.lead_id = ? ORDER BY i.id").all(me.id) : [];
  }
  /** The lead's answer. Gives back the idea, and the title of its card if it got one. Null if that was already answered. */
  answer(me, id, yes) {
    const idea = this.waitingFor(me).find((i) => i.id === id);
    if (!idea) return null;
    const card = yes ? cardFrom(idea.text, idea.name) : null;
    if (card) this.projects.makeCard(me, idea.project_id, card);
    this.store.sql('UPDATE idea SET state = ? WHERE id = ?').run(yes ? 'added' : 'no', id);
    return { ...idea, title: card?.title ?? null };
  }
}
