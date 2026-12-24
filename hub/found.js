// New cards from agents. Trying something out finds problems, and building something shows what else has to be done.
//
// An agent can't reach the Board itself. It writes "New card: The button stays grey" in the file it already has for its own card,
// with the details under it, and the office makes the card. That works with every office program that brings plans to the chat.
//
//   - Only after its owner's OK to the plan, and only in the project of the card it works on.
//   - The owner hears which cards came, and can remove them. The agent hears their numbers, so it doesn't have to guess.
//   - Each one is made once, also when the file is sent again, and when somebody took it off the Board.
//   - If an agent says that cards are on the Board and none came, the office asks it for them.
import { tidy } from './help.js';
import { OfficeError, cleanText } from './store.js';
import { askCardsHelp, cardsAddedHelp, foundText, newCardsHelp } from './setup.js';

export const MOST = 20; // from one card, so an agent that gets carried away can't fill the Board
const LONGEST = 2990, STILL = 8 * 3600_000, ANSWER_WITHIN = 15 * 60_000; // the office program sends no more than 3000 letters at once
const LINE = /^[\s>#*•-]*(?:\d+[.)]\s*)?\**\s*new card(?:\s+\d+)?\s*\**\s*:\s*\**\s*(.*)$/i, OTHER = /^\s*(?:now|help):/i;
const SAID_DONE = /^(all )?(done|finished|complete)\b/i;
/** Cards that ask for other cards, like "Make a card for each problem you find" or "every problem is its own new card". */
const ASKS = /\b(?:make|add|write|create|open)\s+(?:(?:a|one|new|more|separate)\s+)*cards?\b|\b(?:its|their)\s+own\s+(?:new\s+)?cards?\b|\bcards?\s+for\s+(?:each|every)\b/i;
const SAYS = /\bon (?:the|our) board\b|\b(?:its|their)\s+own\s+(?:new\s+)?cards?\b|\bnew cards?\b/i;
export const wantsCards = (note, said = '') => ASKS.test(note ?? '') || SAYS.test(said ?? '');
/** For an agent that gets such a card. Left out if the card's details are so long that the office program would cut it off. */
export function withHow(note) {
  const all = `${note} (To make a card: after my OK, write "New card:" and its title in your plan's file, with the details under it.)`;
  return ASKS.test(note ?? '') && all.length <= 600 ? all : note;
}

const cut = (text, most) => (text.length <= most ? text : `${text.slice(0, most).replace(/\s+\S*$/, '')}…`), key = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clean = (text) => cleanText(tidy(text).replace(/\bafter:/gi, 'after'), 3000); // "After: 3" would make a card wait, and agents don't know the numbers
/** What an agent wrote, taken apart: the new cards, what is left of it, and the title of a last one that was cut off on the way. */
export function newCards(text) {
  const cards = [], rest = []; let on = null;
  for (const line of String(text).split('\n')) {
    const title = LINE.exec(line)?.[1];
    if (title !== undefined) cards.push(on = { title, lines: [] });
    else if (OTHER.test(line)) { on = null; rest.push(line); } else (on?.lines ?? rest).push(line);
  }
  const all = cards.map(({ title, lines }) => {
    const [name, ...more] = title.trim() ? [title, ...lines] : lines.filter((l) => l.trim()), full = clean((name ?? '').replace(/\*+\s*$/, '')).replace(/\.$/, ''), short = cut(full, 110);
    return { title: short, what: cut(clean(`${short === full ? '' : `${full}. `}${more.join('\n')}`), 440) };
  });
  const lost = all.length > 1 && String(text).length >= LONGEST ? all.pop().title : null;
  return { cards: all.filter((c) => c.title && !/^(none|nothing)\b[^\w]*$/i.test(c.title)), rest: rest.join('\n').trim(), lost };
}

export class Found {
  constructor({ store, projects, jobs, tell, log = () => {} }) { Object.assign(this, { store, projects, jobs, tell, log }); }

  /** What came from the card of one plan: { asked, made }. `made` holds the titles, also of cards that are gone again. */
  from(plan) { return { asked: 0, made: [], ...JSON.parse(this.store.setting(`new-cards:${plan}`) ?? '{}') }; }
  keep(plan, more) { this.store.setSetting(`new-cards:${plan}`, JSON.stringify({ ...this.from(plan), ...more })); }

  /** An agent wrote something about its card. Makes the new cards in it, and returns what is left to deal with. */
  heard(computer, job, said) {
    const x = this.store.sql('SELECT p.id AS plan, p.job, p.agent, p.ok, c.* FROM plan p JOIN card c ON c.id = p.card_id AND c.owner_id = p.member_id WHERE p.job = ? AND p.member_id = ?').get(String(job), computer.member_id);
    const me = x && this.store.member(computer.member_id), p = me && this.projects.mine(me).find((r) => r.id === x.project_id), { cards, rest, lost } = newCards(said);
    if (!p || !x.ok || !(cards.length || lost)) return [said]; // before the OK it's part of the plan
    this.add(me, x, p, cards, lost);
    const now = rest.split('\n').filter((l) => /^\s*now:/i.test(l)).at(-1), other = rest.split('\n').filter((l) => !/^\s*now:/i.test(l)).join('\n').trim();
    return [...(/\?|^help:/i.test(other) ? [other] : []), ...(now ? [now] : [])]; // "These are the problems I found" isn't a question
  }
  add(me, x, p, cards, lost) {
    const { made } = this.from(x.plan), known = new Set(made), fresh = [], there = []; let full = null;
    const open = new Map(this.store.sql("SELECT number, title FROM card WHERE project_id = ? AND state <> 'done'").all(p.id).map((c) => [key(c.title), c.number]));
    for (const c of cards) {
      const k = key(c.title) || c.title;
      if (known.has(k)) continue;
      if (open.has(k)) { known.add(k); there.push(open.get(k)); continue; }
      if (made.length + fresh.length >= MOST) { full = `That's the most new cards one card can bring: ${MOST}.`; break; }
      try {
        const id = this.projects.makeCard(me, p.id, { title: c.title, note: `${c.what}${c.what ? ' ' : ''}(Found while doing card ${x.number}, "${cut(x.title, 60)}".)` });
        fresh.push(this.store.sql('SELECT number, title FROM card WHERE id = ?').get(id)); known.add(k);
      } catch (error) { if (!(error instanceof OfficeError)) throw error; full = error.message; break; }
    }
    this.keep(x.plan, { made: [...known] });
    if (!fresh.length && !there.length && !full && !lost) return; // the same file once more
    const hour = new Date(this.store.now()).getUTCHours(), left = full ? cards.length - fresh.length - there.length : 0;
    this.toAgent(me, x, `new-cards:${x.plan}`, cardsAddedHelp({ fresh, there, lost: full ? null : lost, full }));
    if (!fresh.length) return;
    this.log(`${x.agent} put ${fresh.length} new ${fresh.length === 1 ? 'card' : 'cards'} on the Board while doing card ${x.number}.`);
    this.tell(me, foundText({ agent: x.agent, title: x.title, project: p.name, cards: fresh, full, left }), undefined, { quiet: hour >= 6 && hour < 14 });
  }
  toAgent(me, x, name, text, given = () => {}) {
    return this.jobs.send(me, { key: name, agent: x.agent, pressed: true, job: { kind: 'answer', about: x.job, title: x.title, ok: false, first: false, text }, copy: () => [], given: () => { given(); return []; } });
  }

  // ---- what happens by itself
  /** Cards whose agent calls them done, or that were closed a moment ago, and that should have brought new cards but didn't. */
  owed() {
    return this.store.sql("SELECT p.id AS plan, p.job, p.agent, p.member_id, c.*, (SELECT text FROM progress WHERE card_id = c.id ORDER BY id DESC LIMIT 1) AS said, (SELECT added FROM progress WHERE card_id = c.id ORDER BY id DESC LIMIT 1) AS at FROM plan p JOIN card c ON c.id = p.card_id AND c.owner_id = p.member_id JOIN project r ON r.id = c.project_id WHERE r.closed IS NULL AND p.ok = 1 AND p.answered = 1 AND c.state IN ('doing', 'done') AND p.id = (SELECT max(id) FROM plan WHERE card_id = c.id)").all()
      .filter((x) => SAID_DONE.test(x.said ?? '') && wantsCards(x.note, x.said) && (x.state === 'doing' || this.store.now() - x.changed < STILL) && !this.from(x.plan).made.length);
  }
  /** Is this one still being sorted out with its agent? Then it's too early to ask the owner if it's done. */
  pending(plan) {
    const x = this.owed().find((o) => o.plan === plan), me = x && this.store.member(x.member_id), { asked } = this.from(plan);
    if (!me) return false;
    return asked ? x.at <= asked && this.store.now() - asked < ANSWER_WITHIN : !this.jobs.blocked(me, x.agent);
  }
  look() {
    const busy = new Set();
    for (const x of this.owed()) {
      const me = this.store.member(x.member_id);
      if (this.pending(x.plan)) busy.add(x.member_id); // one thing at a time
      if (!me || this.from(x.plan).asked || this.jobs.blocked(me, x.agent)) continue;
      this.toAgent(me, x, `ask-cards:${x.plan}`, askCardsHelp({ number: x.number, done: x.state === 'done' }), () => { this.keep(x.plan, { asked: this.store.now() }); this.log(`Asked ${x.agent} for the new cards from card ${x.number}.`); });
    }
    for (const me of this.store.members()) { // every agent hears once that it can do this
      const { computer, now } = this.jobs.live(me);
      if (now && !busy.has(me.id) && this.jobs.plans.get(computer.id)) this.jobs.once(me, `cards-help:${computer.id}`, { text: newCardsHelp, given: (agent) => { this.log(`Told ${agent} how to put new cards on the Board.`); return []; } });
    }
  }
}
