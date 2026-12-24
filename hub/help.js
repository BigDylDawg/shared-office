// Helping with a card somebody else has, for when every card is taken.
//
//   asked      someone offered. Whoever has the card says yes or no, and nothing happens before that
//   splitting  their agent is picking a part that can be done at the same time
//   part       the part is a card of its own, and the helper's agent has it like any other card, with a plan first
//   no, over   it's settled
//
// A no counts for everybody for as long as the same person has the card, so nobody is asked twice.
import { comesAfter, freedBy, inOrder } from './next.js';
import { OfficeError, cleanLines, cleanText } from './store.js';
import { brief, helpAskText, helpNoText, helpOfferText, helpPartText, helpSlowText, helpYoursText, partGivenHelp, partOverHelp, splitHelp } from './setup.js';

const HOUR = 3600_000, SPLIT_WITHIN = HOUR / 2, SETTLED_AFTER = HOUR / 6;
const SAID_DONE = /^(all )?(done|finished|complete)\b/i;
/** Agents are asked to leave private things out. This takes out what is left of folders, addresses and long codes, in case one forgets. */
export const tidy = (text) => text.replace(/\S*\\\S*/g, 'a folder').replace(/(^|[\s("'])~?\/[\w.-]+\/\S*/g, '$1a folder').replace(/\S+@\S+\.\w+/g, 'an address').replace(/[\w-]{25,}/g, 'a code');

const MOST = 460; // a card's details hold 600, and which card it belongs to has to fit too
const short = (text) => { const all = cleanText(text, 3000); return all.length <= MOST ? all : `${all.slice(0, MOST).replace(/\s+\S*$/, '')}…`; };
/** "Help: The sounds", and under it what has to be done. Returns { title, what }, { none: true }, or null when it's about something else. */
export function helpPart(text) {
  const [, first, rest] = /^help:[^\S\n]*([^\n]*)\n?([\s\S]*)$/i.exec(String(text).trim()) ?? [];
  if (first === undefined) return null;
  const title = cleanText(tidy(first), 120).replace(/\.$/, ''), what = short(tidy(rest.split(/^now:/im)[0]).replace(/\bafter:/gi, 'after'));
  return !title || /^(none|nothing|no)\b[^\w]*$/i.test(title) ? { none: true } : { title, what };
}

export class Help {
  constructor({ store, projects, jobs, tell, log = () => {} }) { Object.assign(this, { store, projects, jobs, tell, log }); }

  name(id) { return this.projects.nameOf(id) ?? 'someone'; }
  set(id, state, more = {}) { this.store.sql('UPDATE help SET state = ?, part_id = coalesce(?, part_id), part_made = coalesce(?, part_made), changed = ? WHERE id = ?').run(state, more.part ?? null, more.made ?? null, this.store.now(), id); }

  /** Cards this person could help with, what holds up the most first. Only in projects of theirs where nobody can take a card, so free ones always go first. */
  open(me) {
    const free = new Set(this.jobs.free().map((c) => c.project_id));
    return this.projects.mine(me).filter((p) => p.id !== this.projects.shelfId() && !free.has(p.id) && this.jobs.able(me, p)).flatMap((p) => {
      const cards = this.store.sql('SELECT * FROM card WHERE project_id = ? ORDER BY number').all(p.id), on = (c) => this.jobs.pulls?.on(p.id, c);
      const can = (c) => {
        if (c.state !== 'doing' || c.owner_id === me.id || !this.store.member(c.owner_id)?.telegram_id || on(c) === 'open') return false;
        if (comesAfter(c.note).length && !freedBy(c, cards, on)) return false; // it can't go on itself yet
        if (SAID_DONE.test(this.store.sql('SELECT text FROM progress WHERE card_id = ? ORDER BY id DESC LIMIT 1').get(c.id)?.text ?? '')) return false;
        return !this.store.sql("SELECT 1 FROM help WHERE card_id = ? AND owner_id = ? AND added >= ? AND state <> 'over'").get(c.id, c.owner_id, c.changed); // one helper at a time, and a no stays a no
      };
      const ok = new Set(cards.filter(can).map((c) => c.id));
      return inOrder(cards.filter((c) => c.state !== 'done').map((c) => ({ ...c, state: 'todo', was: c })), on).filter((c) => ok.has(c.id)).map((c) => ({ ...c.was, project: p.name, owner: this.name(c.owner_id) }));
    });
  }
  offerAsk(cards) { return [helpOfferText(cards), cards.slice(0, 5).map((c, i) => [brief(c.title, cards.length > 1 ? i + 1 : null), `help:offer:${c.id}`])]; }
  /** Tells people with nothing to do that they can help, at most once a day. */
  offer() {
    const now = this.store.now(), hour = new Date(now).getUTCHours(), free = this.jobs.free();
    for (const me of this.store.members()) {
      if (!me.telegram_id || this.store.sql("SELECT 1 FROM card WHERE owner_id = ? AND state = 'doing'").get(me.id) || this.store.sql("SELECT 1 FROM help WHERE helper_id = ? AND state IN ('asked', 'splitting')").get(me.id)) continue;
      if (free.some((c) => this.jobs.able(me, c) && this.projects.people(c.project_id).some((m) => m.id === me.id))) continue;
      const key = `help-offered:${me.id}`, last = JSON.parse(this.store.setting(key) ?? '{"at":0,"cards":[],"finished":0}'), cards = this.open(me).filter((c) => now - c.changed >= SETTLED_AFTER);
      const { finished } = this.store.sql("SELECT count(*) AS finished FROM card WHERE owner_id = ? AND state = 'done'").get(me.id);
      if (!cards.length || now - last.at < 24 * HOUR || (cards.every((c) => last.cards.includes(c.id)) && finished <= last.finished)) continue;
      this.store.setSetting(key, JSON.stringify({ at: now, cards: [...new Set([...last.cards, ...cards.map((c) => c.id)])].slice(-300), finished }));
      this.tell(me, ...this.offerAsk(cards), { quiet: hour >= 6 && hour < 14 });
    }
  }

  // ---- the offer, and the answer to it
  /** Someone offers. Only whoever has the card hears about it. */
  ask(me, cardId) {
    const c = this.open(me).find((x) => x.id === cardId);
    if (!c) throw new OfficeError("That one doesn't need help any more: it has moved on, somebody already offered, or there is a free card to take first. Send /waiting to see what you can do now.");
    const now = this.store.now(), { lastInsertRowid } = this.store.sql("INSERT INTO help (card_id, helper_id, owner_id, state, added, changed) VALUES (?, ?, ?, 'asked', ?, ?)").run(c.id, me.id, c.owner_id, now, now);
    this.tell(this.store.member(c.owner_id), ...this.askFor(this.row(Number(lastInsertRowid))));
    this.projects.tell(c.project_id);
    return { owner: c.owner };
  }
  /** One offer with what it is about, as long as the same person still has the card. */
  row(id) {
    const x = this.store.sql('SELECT * FROM help WHERE id = ?').get(id), c = x && this.store.sql("SELECT * FROM card WHERE id = ? AND owner_id = ? AND state = 'doing'").get(x.card_id, x.owner_id);
    return c ? { ...x, title: c.title, number: c.number, project_id: c.project_id, helper: this.name(x.helper_id), owner: this.name(x.owner_id) } : null;
  }
  /** An offer this person still has to answer. */
  mine(me, id) {
    const x = this.row(id);
    if (!x || x.owner_id !== me.id || !['asked', 'splitting'].includes(x.state)) throw new OfficeError('That offer is settled already.');
    return x;
  }
  /** The approved plan of the card, if the agent that works on it can be reached now. */
  worker(x) {
    const plan = this.store.sql('SELECT * FROM plan WHERE card_id = ? AND member_id = ? ORDER BY id DESC LIMIT 1').get(x.card_id, x.owner_id), me = this.store.member(x.owner_id);
    return plan?.ok && me && !this.jobs.blocked(me, plan.agent) ? plan : null;
  }
  askFor(x) {
    const agent = this.worker(x)?.agent ?? null;
    return [helpAskText({ ...x, agent }), [...(agent ? [[`Yes, ${agent} picks a part`, `help:yes:${x.id}`]] : []), ["Yes, I'll say what", `help:write:${x.id}`], ['No, thanks', `help:no:${x.id}`]]];
  }
  /** What still waits for this person's answer. */
  waitingFor(me) { return this.store.sql("SELECT id, added AS changed FROM help WHERE owner_id = ? AND state = 'asked' ORDER BY id").all(me.id).filter((x) => this.row(x.id)); }

  no(me, id) { const x = this.mine(me, id); this.settle(x, helpNoText({ ...x, asked: true })); }
  settle(x, text) { this.set(x.id, 'no'); this.tell(this.store.member(x.helper_id), text); this.projects.tell(x.project_id); }
  /** Their agent picks the part. Returns { going } or { why }, like other jobs. */
  yes(me, id) {
    const x = this.mine(me, id), plan = this.worker(x);
    if (x.state === 'splitting') return { going: plan?.agent ?? 'your agent' };
    if (!plan) return { why: 'away' };
    return this.jobs.send(me, {
      key: `help:${id}`, agent: plan.agent, pressed: true, job: { kind: 'answer', about: plan.job, title: x.title, ok: false, first: false, text: splitHelp(x.helper) },
      copy: () => [helpSlowText({ ...x, agent: plan.agent, lost: true }), this.askFor({ ...x }).at(-1).slice(-2)],
      given: () => { this.set(id, 'splitting'); this.tell(this.store.member(x.helper_id), helpYoursText({ ...x, agent: plan.agent })); return [`${plan.agent} is picking a part of "${x.title}" for ${x.helper}. I'll tell you which one.`]; },
    });
  }
  startWriting(me, id) { const x = this.mine(me, id); this.jobs.takeWriting(me); this.store.sql('UPDATE help SET writing = ? WHERE id = ?').run(this.store.now(), id); return x; }
  /** The owner says what the part is. The first line, or the first sentence, is its title. */
  write(me, id, text) {
    const x = this.mine(me, id), said = cleanLines(text, 600), [line] = said.split(/\n|(?<=[.!?])\s/), title = cleanText(line, 80).replace(/\.$/, '');
    if (!title) throw new OfficeError('Write what the part is, in a few words.');
    this.part(x, { title, what: said === line ? '' : short(said) });
    const plan = this.worker(x), card = plan && this.store.sql('SELECT number FROM card WHERE id = (SELECT part_id FROM help WHERE id = ?)').get(id);
    if (card) this.toAgent(plan, `help-part:${id}`, x, partGivenHelp({ ...x, part: title, number: card.number }));
  }
  toAgent(plan, key, x, text, given = () => {}) { this.jobs.send(this.store.member(x.owner_id), { key, agent: plan.agent, pressed: true, job: { kind: 'answer', about: plan.job, title: x.title, ok: false, first: false, text }, copy: () => [], given: () => { given(); return []; } }); }

  /** An agent wrote something about its card. True if it was the answer to this, so that it isn't sent on as a question. */
  heard(cardId, text) {
    const said = helpPart(text), last = said && this.store.sql("SELECT id, state FROM help WHERE card_id = ? ORDER BY (state = 'splitting') DESC, id DESC LIMIT 1").get(cardId), x = last && this.row(last.id);
    if (!x) return false;
    if (x.state !== 'splitting') return true; // said twice, or too late
    if (said.none) { this.settle(x, helpNoText({ ...x, asked: false })); this.tell(this.store.member(x.owner_id), `Nothing of "${x.title}" can be split off right now, so I told ${x.helper}.`, undefined, { quiet: true }); return true; }
    try { this.part(x, said); } catch (error) { if (!(error instanceof OfficeError)) throw error; this.settle(x, helpNoText({ ...x, asked: false })); this.tell(this.store.member(x.owner_id), error.message); }
    return true;
  }
  /** Makes the part a card, and gives it to the helper. If they left the project meanwhile, it's free for anyone. */
  part(x, { title, what }) {
    const owner = this.store.member(x.owner_id), helper = this.store.member(x.helper_id), p = this.projects.project(owner, x.project_id);
    const id = this.projects.makeCard(owner, p.id, { title, note: `${what}${what ? ' ' : ''}(A part of card ${x.number}, "${cleanText(x.title, 60)}".)` }), card = this.store.sql('SELECT * FROM card WHERE id = ?').get(id);
    this.set(x.id, 'part', { part: id, made: card.made });
    const theirs = helper && this.projects.people(p.id).some((m) => m.id === helper.id) && this.jobs.able(helper, p);
    if (theirs) { this.tell(helper, helpPartText({ ...x, part: title, card: card.number, yours: true })); this.projects.changeCard(helper, id, { action: 'take', agent: this.jobs.bossOf(helper) }); }
    this.tell(owner, helpPartText({ ...x, part: title, card: card.number, free: !theirs }));
    this.log(`${x.helper} helps with card ${x.number}, as card ${card.number}.`);
  }

  // ---- what happens by itself
  look() {
    const now = this.store.now();
    for (const { id } of this.store.sql("SELECT id FROM help WHERE state IN ('asked', 'splitting', 'part')").all()) {
      const x = this.row(id);
      if (!x) { this.set(id, 'over'); continue; } // the card is finished, or somebody else has it now
      if (x.state === 'asked' && now - x.added > 24 * HOUR) this.settle(x, helpNoText({ ...x, asked: false }));
      if (x.state === 'splitting' && now - x.changed > SPLIT_WITHIN) { this.set(id, 'asked'); this.tell(this.store.member(x.owner_id), helpSlowText({ ...x, agent: this.worker(x)?.agent ?? 'Your agent' }), this.askFor(x).at(-1).slice(-2)); }
      if (x.state !== 'part') continue;
      const c = this.store.sql('SELECT * FROM card WHERE id = ? AND made = ?').get(x.part_id, x.part_made), done = c?.state === 'done' && this.jobs.pulls?.on(x.project_id, c) !== 'open';
      if (c && !done) continue;
      const plan = this.worker(x), owner = this.store.member(x.owner_id), knows = this.store.sql('SELECT 1 FROM plan WHERE card_id = ? AND member_id = ? AND ok = 1').get(x.card_id, x.owner_id);
      if (plan) this.toAgent(plan, `help-over:${id}`, x, partOverHelp({ part: c, by: c && this.name(c.owner_id) }), () => this.set(id, 'over'));
      else if (!knows && owner) this.set(id, 'over'); // no agent to tell. The Board shows it
    }
  }
}
