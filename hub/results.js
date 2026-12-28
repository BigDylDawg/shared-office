// Finished work that isn't on GitHub, such as a write-up. It's a file on one computer, so nobody else could see it.
//
// When a card is finished in such a project, the office asks its agent for the text. The agent writes "Result:" and the text
// in the file it already has for its card. That works with every office program that brings plans to the chat.
//
//   - Whoever has the card reads it first, in their own chat. Nothing is shown to anyone before they say so.
//   - One tap says it's done and shows it. The group sees it if everybody in the office is in the project. Otherwise the people in the project get it.
//   - A friend who is asked to check the card can read it too, once its owner has seen it.
//   - If the work is sent back, the office asks for the new text when the agent is done again.
import { createHash } from 'node:crypto';
import { tidy } from './help.js';
import { whose } from './next.js';
import { watched } from './pulls.js';
import { askResultHelp, resultText, shownText } from './setup.js';
import { OfficeError } from './store.js';

const MINUTE = 60_000, ANSWER_WITHIN = 15 * MINUTE, STILL = 3 * 24 * 60 * MINUTE, TRIES = 3;
const LONGEST = 2990; // the office program sends no more than 3000 letters at once
const LINE = /^[\s>#*•-]*(?:the\s+)?result\s*\**\s*:\s*\**\s*(.*)$/i, NOW = /^\s*now:/i, SAID_DONE = /^(all )?(done|finished|complete)\b/i;
const isNow = (line) => NOW.test(line), markOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 8);
/** Leaves web addresses whole, takes private bits out of the rest, and drops signs that only mean something in Markdown. */
const clean = (text) => text.replace(/^[\s=_*|:-]{3,}$/gm, '').split(/(https?:\/\/[^\s<>"')\]]+)/).map((x, i) => (i % 2 ? x : tidy(x))).join('').replace(/^#{1,6}\s+/gm, '').replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/\n{3,}/g, '\n\n').trim();

/** What an agent wrote, taken apart: { text, rest }. `text` is null when there is no result in it. */
export function resultIn(said) {
  const lines = String(said).split('\n'), at = lines.findIndex((l) => LINE.test(l));
  if (at < 0) return { text: null, rest: said };
  const after = lines.slice(at + 1), last = after.findLastIndex((l) => l.trim()), tail = last >= 0 && isNow(after[last]) ? after.splice(last) : [];
  let text = clean([LINE.exec(lines[at])[1], ...after].join('\n'));
  if (text && String(said).length >= LONGEST) text = `${text.replace(/\s+\S*$/, '')}…\n\n(The rest was too long for one message.)`;
  return { text: /^(none|nothing)\b[^\w]*$/i.test(text) ? '' : text, rest: [...lines.slice(0, at), ...tail].join('\n').trim() };
}

export class Results {
  /** `group` posts in the office's group and says if that worked. `inGroup` says if there is a group, and `everyone` if the whole office is in a project. */
  constructor({ store, projects, jobs, tell, log = () => {}, group = async () => false, inGroup = () => false, everyone = () => false }) { Object.assign(this, { store, projects, jobs, tell, log, group, inGroup, everyone, tries: new Map() }); }

  /** What is known about the result of one plan. `after` is when the work was last sent back, `seen` is the text its owner was sent, and `shown` is 1 for shown and -1 for no. */
  from(plan) { return { asked: 0, text: '', at: 0, after: 0, seen: null, offered: null, shown: 0, ...JSON.parse(this.store.setting(`result:${plan}`) ?? '{}') }; }
  keep(plan, more) { this.store.setSetting(`result:${plan}`, JSON.stringify({ ...this.from(plan), ...more })); }

  rows(where, ...values) {
    return this.store.sql(`SELECT p.id AS plan, p.job, p.agent, p.member_id, r.name AS project, r.repo, c.*, n.id AS note_id, n.text AS said, n.added AS said_at FROM plan p JOIN card c ON c.id = p.card_id AND c.owner_id = p.member_id JOIN project r ON r.id = c.project_id
      LEFT JOIN progress n ON n.id = (SELECT max(id) FROM progress WHERE card_id = c.id) WHERE r.closed IS NULL AND p.ok = 1 AND p.id = (SELECT max(id) FROM plan WHERE card_id = c.id) AND ${where}`).all(...values).filter((x) => !watched(x.repo));
  }
  row(cardId) { return this.rows('c.id = ?', cardId)[0] ?? null; }
  /** Finished cards that somebody could still want to see, or has to decide about. */
  finished() { const now = this.store.now(); return this.rows("c.state IN ('doing', 'checking', 'done')").filter((x) => SAID_DONE.test(x.said ?? '') && x.said_at > this.from(x.plan).after && (x.state !== 'done' || now - x.changed < STILL)); }
  /** Who would see it: 'group', 'people' or null. */
  where(x) { return this.inGroup() && this.everyone({ id: x.project_id }) ? 'group' : this.others(x).length ? 'people' : null; }
  others(x) { return this.projects.people(x.project_id).filter((m) => m.id !== x.member_id).map((m) => this.store.member(m.id)).filter((m) => m.telegram_id); }

  /** An agent wrote something about its card. Keeps the result in it, and returns what is left to deal with. */
  heard(computer, job, said) {
    const { text, rest } = resultIn(said), x = text !== null && this.rows('p.job = ? AND p.member_id = ?', String(job), computer.member_id)[0];
    if (!x) return [said];
    const r = this.from(x.plan);
    if (text && text !== r.text) { this.keep(x.plan, { text, at: this.store.now() }); this.log(`${x.agent} sent the result of card ${x.number}.`); }
    if (!text) this.keep(x.plan, { asked: 1 }); // nothing to read, so nobody waits for it
    const now = rest.split('\n').filter(isNow).at(-1), other = rest.split('\n').filter((l) => !isNow(l)).join('\n').trim();
    return [...(/\?|^help:|new card/im.test(other) ? [other] : []), ...(now ? [now.trim()] : [])]; // "Here it is" isn't a question
  }
  /** Is the agent still writing it? Then it's too early to ask the owner about the card. */
  pending(plan) {
    const x = this.finished().find((f) => f.plan === plan), r = this.from(plan), me = x && this.store.member(x.member_id);
    if (!me || r.text) return false;
    return r.asked ? this.store.now() - r.asked < ANSWER_WITHIN : (this.tries.get(plan) ?? 0) < TRIES && !this.jobs.blocked(me, x.agent);
  }
  /** The work goes back to the agent, so what it wrote about it before doesn't count any more. */
  again(plan) { this.tries.delete(plan); if (this.rows('p.id = ?', plan).length) this.keep(plan, { asked: 0, text: '', at: 0, seen: null, offered: null, shown: 0, after: this.store.now() }); }
  /** The text a friend may read who is asked to check this card. */
  readable(cardId) { const x = this.row(cardId), r = x && this.from(x.plan); return r?.text && r.seen === markOf(r.text) ? r.text : null; }

  // ---- what its owner sees
  /** The result with its buttons, or null when there is none to decide about. Sending it counts as having seen it. */
  ask(x, { brief = false } = {}) {
    const r = this.from(x.plan), where = this.where(x), mark = markOf(r.text), done = x.state === 'done';
    if (!r.text || r.shown || (done && !where)) return null;
    this.keep(x.plan, { seen: mark, offered: `${x.state}:${mark}` });
    this.store.setSetting(`said-done:${x.plan}`, this.saidKey(x)); // so it isn't asked once more when the card goes back to Doing
    const others = this.projects.people(x.project_id).length > 1, who = where === 'group' ? 'the group' : 'the others';
    const show = where ? [[done ? `Show ${who}` : `Done, show ${who}`, `show:${mark}:${x.id}`], [done ? 'No thanks' : "Done, don't show it", `keep:${mark}:${x.id}`]] : [["It's done", `finish:card:${x.id}`]];
    return [resultText({ ...x, text: brief ? null : r.text, who: where && who, state: x.state }), [...show, ...(x.state === 'doing' && others ? [['Ask a friend to check', `ready:card:${x.id}`]] : []), ...(done ? [] : [['Not yet', x.state === 'doing' ? `plan:change:${x.plan}` : `back:card:${x.id}`]])]];
  }
  /** What the owner was last told about, so that a new line or a new text is told once. */
  saidKey(x) { const { text, after } = this.from(x.plan); return text ? `${after}:${markOf(text)}` : String(x.note_id); }
  /** Finished cards whose text could still be shown. */
  waitingFor(me) { return this.finished().filter((x) => { const r = this.from(x.plan); return x.member_id === me.id && x.state === 'done' && r.text && !r.shown && this.where(x); }); }

  /** The card of someone who pressed a button, if the text they saw is still the newest one. */
  own(me, id, mark) {
    const x = this.row(id), r = x && this.from(x.plan);
    if (!x || x.member_id !== me.id || !['doing', 'checking', 'done'].includes(x.state) || !r.text) throw new OfficeError('This card has moved on, so I left it as it is.');
    if (r.shown === 1) throw new OfficeError('They have seen it already.');
    if (markOf(r.text) !== mark) { this.tell(me, ...this.ask(x)); throw new OfficeError("There's a newer version. I've sent it to you."); }
    return { x, r };
  }
  /** Says it's done, and shows it. Returns what to say to its owner. */
  async show(me, id, mark) {
    const { x, r } = this.own(me, id, mark), where = this.where(x), text = shownText({ project: x.project, title: x.title, by: whose(me.name, x.agent), text: r.text, group: where === 'group' });
    this.keep(x.plan, { shown: 1 }); // before anything else, so a second tap can't show it twice
    try { if (x.state !== 'done') await this.jobs.finish(me, id); } catch (error) { this.keep(x.plan, { shown: 0 }); throw error; }
    if (where === 'group' && !await this.group(text)) { this.keep(x.plan, { shown: 0 }); return { failed: true }; }
    if (where === 'people') for (const m of this.others(x)) this.tell(m, text);
    if (where) this.log(`${me.name} showed the result of card ${x.number}.`);
    return { failed: false };
  }
  async hide(me, id, mark) { const { x } = this.own(me, id, mark); if (x.state !== 'done') await this.jobs.finish(me, id); this.keep(x.plan, { shown: -1 }); }

  // ---- what happens by itself
  look() {
    const night = new Date(this.store.now()).getUTCHours(), quiet = night >= 6 && night < 14; // in the US
    for (const x of this.finished()) {
      const r = this.from(x.plan), me = this.jobs.ownerOf(x), key = `ask-result:${x.plan}`;
      if (!me) continue;
      if (r.text) { // for a card in Doing, the question whether it's done brings it
        const mark = markOf(r.text), seen = r.seen === mark, due = x.state === 'checking' ? !seen : x.state === 'done' && r.offered !== `done:${mark}`, ask = due && this.ask(x, { brief: seen });
        if (ask) this.tell(me, ...ask, { quiet });
        continue;
      }
      if (r.asked || (x.state === 'done' && !this.where(x)) || this.jobs.found?.pending(x.plan) || this.jobs.blocked(me, x.agent)) continue;
      const { computer } = this.jobs.live(me), tries = this.tries.get(x.plan) ?? 0;
      if (tries >= TRIES || (this.jobs.waiting.get(computer.id) ?? []).some((j) => j.key === key)) continue;
      this.tries.set(x.plan, tries + 1);
      this.jobs.send(me, {
        key, agent: x.agent, pressed: true, job: { kind: 'answer', about: x.job, title: x.title, ok: false, first: false, text: askResultHelp({ number: x.number }) }, copy: () => [],
        given: () => { this.keep(x.plan, { asked: this.store.now() }); this.log(`Asked ${x.agent} for the result of card ${x.number}.`); return []; },
      });
    }
  }
}
