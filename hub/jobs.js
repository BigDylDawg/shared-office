// Passing work straight to someone's own agent, so there is nothing to copy.
//
//   - A card goes when you take it. Anything else goes only when you press a button yourself.
//   - It only ever goes to your own agent, on your own computer.
//   - Your computer has to say it wants jobs. That is switched on there, not here.
//   - If it doesn't arrive within seconds, the bot sends it to you to copy, and says what is in the way.
//
// Kept in memory only. Your computer asks every few seconds, and gets the job in the answer.
import { createHash, randomBytes } from 'node:crypto';
import { OFFLINE_AFTER } from './floor.js';
import { watched } from './pulls.js';
import { OfficeError, cleanLines } from './store.js';
import { tidy } from './help.js';
import { withHow } from './found.js';
import { comesAfter, freedBy, inOrder } from './next.js';
import { addedText, brief, cardButtons, catchUpText, checkText, clashHelp, folderHelp, folderHelpText, freedHelp, givenText, setUpText, notPassedText, ownReadText, passedText, planText, progressHelp, remindText, saidDoneText, twoProgramsText, unseenText, offerText, questionText, notAskedText, waitingText, takenText, testsWait } from './setup.js';

export const GIVE_UP_AFTER = 20_000;
const SLOW = new Set(['read', 'sort']); // jobs that Claude answers with text
const OFFER_AFTER = 2 * 60_000, OFFER_LATER = 24 * 3600_000; // so ten new cards make one message, and whoever did the most gets a day off
const READ_WITHIN = 200_000; // longer than the office program lets Claude take
const ANSWERS = new Set(['yes', 'off', 'auto']);
const WENT_WRONG = { off: 'off', auto: 'auto', closed: 'closed', 'no-agent': 'agent', gone: 'gone' };

/**
 * "Now: testing the login button" is how a card is going. Anything longer, or with a question in it, is for the owner, so this returns null.
 * Agents are asked to leave private things out. Folders, addresses and long codes are taken out here as well, in case one forgets.
 */
export function nowLine(text) {
  const said = /^now:\s*([^\n?]{1,300})$/i.exec(String(text).trim())?.[1];
  if (said === undefined) return null;
  const clean = tidy(said).replace(/\s+/g, ' ').replace(/[\s.]+$/, '');
  return clean.length <= 120 ? clean : `${clean.slice(0, 120).replace(/\s+\S*$/, '')}…`;
}
export const olderThan = (a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)), at = x.findIndex((n, i) => n !== y[i]); return at >= 0 && x[at] < y[at]; };
const markOf = (text) => `ok-${createHash('sha256').update(text).digest('hex').slice(0, 8)}`;

export class Jobs {
  constructor({ store, floor, projects, tell, url, workFor = async () => null, pulls = null, log = () => {}, giveUpAfter = GIVE_UP_AFTER }) {
    Object.assign(this, { store, floor, projects, tell: (member, ...what) => { if (what.length) tell(member, ...what); }, url, workFor, pulls, log, giveUpAfter });
    this.plans = new Map();
    this.tried = new Map(); // card id and version -> how often its lead's Claude was asked to read it
    this.helped = new Map(); // what an agent is told once -> how often that was tried
    this.merging = new Set(); // cards being merged right now
    this.reads = new Map(); // computer id -> whether Claude Code is there to read a friend's changes. Programs from before 0.4.0 don't say.
    this.sorts = new Map(); // computer id -> whether Claude Code there can say which project an idea belongs in. Programs from before 0.8.0 don't say.
    this.wants = new Map(); // computer id -> 'yes', 'off', 'auto' (its app acts without asking), or 'old' (its program can't take jobs)
    this.versions = new Map(); // computer id -> the newest program heard there, and when
    this.newer = new Map(); // computer id -> when a program that knows about jobs last spoke
    this.doubled = new Set(); // computers already noted as running two
    this.waiting = new Map(); // computer id -> jobs, oldest first
  }

  /**
   * What a computer said about jobs in its latest report. Programs from before 0.2.0 say nothing.
   * Someone can start a new one and leave an old one running. Then the new one counts, and this returns false for the old one's reports.
   */
  heard(computer, answer, reads, plans, version = null, sorts = undefined) {
    const now = ANSWERS.has(answer) ? answer : 'old', at = this.store.now();
    if (now !== 'old' && version) { // two that both take jobs: only the newest counts, or an answer could go to one that doesn't know what to do with it
      const newest = this.versions.get(computer.id);
      if (newest && at - newest.at < OFFLINE_AFTER && olderThan(version, newest.version)) {
        const key = `two-programs:${computer.id}`;
        if (this.store.setting(key) !== newest.version) { // said once, however many old ones there are
          this.store.setSetting(key, newest.version); this.log(`${this.projects.nameOf(computer.member_id)}'s computer is running ${version} beside ${newest.version}. The old one is ignored.`);
          this.tell(this.store.member(computer.member_id), twoProgramsText({ old: version, newest: newest.version }));
        }
        return false;
      }
      this.versions.set(computer.id, { version, at });
    }
    if (now !== 'old') this.newer.set(computer.id, at);
    else if (at - (this.newer.get(computer.id) ?? -Infinity) < OFFLINE_AFTER) {
      if (!this.doubled.has(computer.id)) { this.doubled.add(computer.id); this.log(`${this.projects.nameOf(computer.member_id)}'s computer is running two office programs. The old one is ignored.`); }
      return false;
    }
    if (this.wants.get(computer.id) !== now) this.log(`${this.projects.nameOf(computer.member_id)}'s computer takes jobs: ${now}`);
    this.wants.set(computer.id, now);
    this.reads.set(computer.id, typeof reads === 'boolean' ? reads : undefined);
    this.sorts.set(computer.id, typeof sorts === 'boolean' ? sorts : undefined);
    this.plans.set(computer.id, plans === true); // programs from 0.5.0 bring the agent's plan to the chat
    return true;
  }

  // ---- who it can go to
  live(me) { const computer = this.store.computerOf(me.id); return { computer, now: computer && this.floor.live.get(computer.id) }; }
  /** Temps come and go with one job, so nothing is sent to them. */
  agents(me) { return (this.live(me).now?.agents ?? []).filter((a) => !a.temp); }
  /** The one to use when nobody was picked: the boss of this person's office, if they share it. */
  bossOf(me) { const all = this.agents(me); return (all.find((a) => a.boss) ?? all[0])?.name ?? null; }
  /** What stops a job going to this agent, or null. */
  blocked(me, agent) {
    const { computer, now } = this.live(me);
    if (!computer) return 'none';
    if (!now) return 'offline';
    const wants = this.wants.get(computer.id) ?? 'old';
    if (wants !== 'yes') return wants;
    if (now.app !== 'open') return 'closed';
    return this.agents(me).some((a) => a.name === agent) ? null : 'agent';
  }

  // ---- the three kinds of job. `pressed` means they used a button, so they hear at once what is in the way.
  card(me, id, { pressed = false } = {}) {
    const { c, p } = this.projects.card(me, id);
    if (c.state !== 'doing' || c.owner_id !== me.id) throw new OfficeError("You don't have this card at the moment.");
    const agent = pressed && !this.agents(me).some((a) => a.name === c.agent) ? this.bossOf(me) : c.agent;
    const about = { project: p.name, repo: p.repo, title: c.title, note: c.note }, ready = watched(p.repo) ? [] : [["It's done", `finish:card:${id}`], ['Ask a friend to check', `ready:card:${id}`]]; // on GitHub, the office sees for itself when it's finished
    const plans = this.plans.get(this.live(me).computer?.id) === true; // their program can bring the plan here
    return this.send(me, {
      key: `card:${id}`, agent, pressed, job: { ...about, note: plans ? withHow(c.note) : c.note, reply: plans, writtenBy: this.projects.nameOf(c.made_by) },
      copy: (why) => [takenText({ ...about, agent, why, url: this.url, watched: watched(p.repo) }), [this.button(me, 'card', id, agent), ...ready]],
      given: (_, j) => {
        this.projects.given(id);
        if (plans) this.store.sql('INSERT INTO plan (job, card_id, member_id, agent, added) VALUES (?, ?, ?, ?, ?)').run(j.id, id, me.id, agent, this.store.now());
        return [givenText({ ...about, agent, plans, watched: watched(p.repo) }), ready.length ? ready : undefined];
      },
    });
  }
  /**
   * Someone else's card. They hear what it is at once, from its pull request. Nobody's AI reads it until they press the button.
   * Then Claude Code on their own computer reads the changes with no tools, and the answer comes back to the chat.
   */
  async check(me, id, { pressed = false, work } = {}) {
    const now = () => {
      const { c, p } = this.projects.card(me, id);
      if (c.state !== 'checking' || c.owner_id === me.id) throw new OfficeError("This card isn't waiting for you to check it.");
      return { c, p };
    };
    now();
    if (work === undefined) work = await this.workFor(id).catch(() => null);
    const { c, p } = now(), owner = this.projects.nameOf(c.owner_id) ?? 'someone', about = { project: p.name, repo: p.repo, title: c.title, owner, work, made: this.results?.readable(id) ?? null };
    const read = ['Have Claude read it', `send:check:${id}`], finished = work && !work.draft, merge = this.mergeButton(me, p, c, work, 'Looks good, merge it'), answers = [...(work?.tests === 'failed' ? [] : [merge ?? ['Looks good', `done:${work?.sha ?? 'card'}:${id}`]]), ['Not yet', `not-yet:card:${id}`]];
    if (!pressed) return void this.tell(me, checkText(about), finished ? [read, ...answers] : watched(p.repo) ? answers.slice(-1) : answers);
    if (!work) throw new OfficeError("I can't find the pull request for this card on GitHub.");
    return this.send(me, {
      key: `check:${id}`, agent: 'Claude', pressed, why: this.cantRead(me), job: { kind: 'read', project: p.name, title: c.title, note: c.note, owner, diff: work.diff },
      copy: (why) => [checkText.unread({ ...about, why }), [read, ...answers]], given: (text) => [checkText.read({ ...about, text }), answers],
    });
  }
  /** The button names the version it was made for, so a later one can't slip in under it. */
  mergeButton(me, p, c, work, label = 'Merge it') { return work?.sha && !work.draft && !work.merged && work.tests !== 'failed' && this.pulls?.canMerge(me, p, c) ? [label, `merge:${work.sha}:${c.id}`] : null; }
  /** Someone says a friend's card looks good. `shown` is the version they were shown, so nobody approves work that changed in between. Returns what is in the way, or null. */
  async looksGood(me, id, shown = null) {
    const { p } = this.projects.card(me, id), work = watched(p.repo) ? await this.workFor(id).catch(() => null) : null, wait = await this.unfinished(me, id, work);
    if (wait) return wait;
    if (shown && work?.sha && work.sha !== shown) { await this.check(me, id, { work }); return "That work changed after I showed it to you, so I didn't mark it good. I've sent you how it is now."; }
    this.projects.changeCard(me, id, { action: 'done' }); // says no if it's their own card, or if it moved
    if (shown && work?.sha) this.approve(id, work.sha);
    return null;
  }
  approve(id, sha) { this.store.sql("INSERT INTO reading (card_id, sha, verdict, added) VALUES (?, ?, 'good', ?) ON CONFLICT (card_id, sha) DO UPDATE SET verdict = 'good'").run(id, sha, this.store.now()); }
  /** One tap: the card is good, and its work goes into the project. Returns what to say, and whether that button is finished with. */
  async merge(me, id, shown) {
    const look = () => {
      const { c, p } = this.projects.card(me, id);
      if (!this.pulls?.canMerge(me, p, c)) throw new OfficeError("I can't merge that one for you. Open it on GitHub instead.");
      if (!['checking', 'done'].includes(c.state)) throw new OfficeError('This card has moved since you looked. Have a look at the Board.');
      // Their own work needs an OK for exactly this version, from Claude or a friend. The lead can overrule Claude's doubts, but not skip it.
      const mine = c.owner_id === me.id, own = c.state === 'checking' && mine, verdict = mine ? this.store.sql('SELECT verdict FROM reading WHERE card_id = ? AND sha = ?').get(id, shown)?.verdict : null;
      if (mine && verdict !== 'good' && !(p.lead_id === me.id && (verdict === 'unsure' || !own))) throw new OfficeError("Nobody has approved this version yet, so I can't merge it.");
      return { c, p, own };
    };
    look();
    if (this.merging.has(id)) throw new OfficeError("I'm already merging that one.");
    this.merging.add(id);
    try {
      const work = await this.workFor(id).catch(() => null), { c, p, own } = look(), owner = this.projects.nameOf(c.owner_id) ?? 'Someone';
      const good = () => { try { if (c.state === 'checking') this.projects.changeCard(me, id, { action: 'done' }, { merged: true, own }); } catch (error) { if (!(error instanceof OfficeError)) throw error; } }; // it moved while GitHub answered
      if (!work) return { text: "I can't find that work on GitHub right now, so I didn't merge anything. Try again in a minute." };
      if (work.merged) { this.pulls.merged(p.id, c.number); good(); return { over: true, text: `"${c.title}" was already merged.` }; }
      const same = !work.draft && work.sha === shown, wait = same ? testsWait(work) : null;
      if (wait) return { text: `${wait} So I didn't merge "${c.title}".\n${work.url}/checks` };
      if (same && own && work.tests !== 'passed') return { text: `This project's tests didn't run on "${c.title}", so a friend has to check it.\n${work.url}` };
      const said = same ? await this.pulls.merge(work) : 'changed';
      if (said === 'merged') {
        this.log(`${me.name} merged ${work.url}`);
        this.pulls.merged(p.id, c.number); this.projects.tell(p.id);
        good();
        return { over: true, text: `Merged. "${c.title}" is now part of ${p.name}.` };
      }
      if (said === 'changed' && own) return { over: true, text: `Your work changed after Claude read it, so I didn't merge it. Claude reads the new version first. Then you get a new button.` };
      if (said === 'changed' && c.owner_id === me.id) {
        this.store.sql("UPDATE card SET state = 'checking', checked_by = NULL WHERE id = ? AND state = 'done'").run(id); this.projects.tell(p.id); // what is there now is new work
        return { over: true, text: `"${c.title}" changed after it was checked, so I didn't merge it. The new version gets checked first. Then you get a new button.` };
      }
      if (said === 'clash' && c.owner_id === me.id) return { over: true, text: this.clashed(me, c, p, work) };
      if (said === 'changed') {
        if (c.state === 'checking') await this.check(me, id, { work: work.sha === shown && !work.draft ? undefined : work });
        return { over: true, text: `${owner}'s work changed after I showed it to you, so I didn't merge it. ${c.state === 'checking' ? "I've sent you how it is now." : `Have a look first:\n${work.url}`}` };
      }
      const lead = this.store.member(p.lead_id), trouble = { expired: "GitHub doesn't accept my key any more, so nothing was merged. It has probably run out. Make a new one and run ./manage github on the server.", refused: `My key isn't allowed to merge into ${p.name}, so nothing was merged. On GitHub it needs that project, with Contents set to Read and write.` }[said];
      if (trouble && lead.id !== me.id) { this.tell(lead, `${me.name} wanted to add "${c.title}" to ${p.name}. ${trouble}`); return { text: `I couldn't merge "${c.title}", because something is wrong with the office's access to GitHub. I've told ${lead.name}. Your button keeps working, so try again later.` }; }
      if (trouble) return { text: trouble };
      return { text: { clash: `GitHub can't merge "${c.title}" as it is. Most likely it clashes with something that was added since. ${c.state === 'checking' ? `Tap Not yet, and tell ${owner} to update it to the latest version.` : `Tell ${owner} to update it to the latest version.`}\n${work.url}`,
        again: `GitHub is still catching up with the last thing that was merged. Tap the button again in a minute.`,
        silent: `GitHub didn't give me a clear answer. See if it was merged before you try again:\n${work.url}` }[said] };
    } finally { this.merging.delete(id); }
  }
  /** Their own work doesn't fit any more. Their agent updates it, and the new version is read and offered again. */
  clashed(me, c, p, work) {
    this.store.sql("INSERT INTO reading (card_id, sha, verdict, added) VALUES (?, ?, 'clash', ?) ON CONFLICT (card_id, sha) DO UPDATE SET verdict = 'clash'").run(c.id, work.sha, this.store.now());
    this.store.sql("UPDATE card SET state = 'checking', checked_by = NULL WHERE id = ? AND state = 'done'").run(c.id); this.projects.tell(p.id); // the updated version is new work, so it gets checked too
   
    const start = `"${c.title}" clashes with something that was added since, so GitHub can't merge it yet.`, x = this.store.sql('SELECT job, agent FROM plan WHERE card_id = ? AND member_id = ? ORDER BY id DESC LIMIT 1').get(c.id, me.id), mine = `Tell your agent to bring it up to date with the newest version.\n${work.url}`;
    if (!x || this.blocked(me, x.agent)) return `${start} ${mine}`;
    this.send(me, { key: `clash:${c.id}`, agent: x.agent, pressed: true, job: { kind: 'answer', about: x.job, title: c.title, ok: false, first: false, text: clashHelp(work.base) }, copy: () => [`I couldn't reach ${x.agent} about "${c.title}". ${mine}`], given: () => [] });
    return `${start} I'm asking ${x.agent} to update it. You get a new button when that's done.`;
  }

  // ---- your own cards
  /** Who adds a finished card's work to the project: whoever has the card, if its version was approved and the office can do it for them. Otherwise the lead. */
  mergerOf(p, c, sha) { const o = this.ownerOf(c); return o && this.verdict(c, sha) === 'good' && this.pulls?.canMerge(o, p, c) ? o.id : p.lead_id; }
  /** The person who has a card, if the bot can ask them something. */
  ownerOf(c) { const o = c.owner_id === null ? null : this.store.member(c.owner_id); return o?.telegram_id && o.removed === null ? o : null; }
  askedKey(c) { return `asked:${c.id}:${this.pulls?.version(c.project_id, c.number) ?? ''}`; }
  /** While someone decides about their own finished work: 'reading' until Claude has read it, then 'theirs'. Null when the others were asked, or have to be. */
  selfOf(p, c) {
    const o = c.state === 'checking' ? this.ownerOf(c) : null;
    if (!o || !this.pulls?.version(c.project_id, c.number) || !this.pulls.canMerge(o, p, c) || this.store.setting(this.askedKey(c))) return null;
    const verdict = this.verdict(c);
    if (verdict === 'good' || verdict === 'unsure' && p.lead_id === o.id) return 'theirs';
    return verdict === null && !this.cantRead(o) && (this.tried.get(`${c.id}:${this.pulls.version(c.project_id, c.number)}`) ?? 0) < 3 ? 'reading' : null;
  }
  /** Asks everyone else in the project to check a card, once for each version of the work. */
  async askOthers(id, { again = false } = {}) {
    const row = () => this.store.sql("SELECT c.*, p.lead_id, p.repo FROM card c JOIN project p ON p.id = c.project_id WHERE c.id = ? AND c.state = 'checking'").get(id);
    const c = row(), key = c && this.askedKey(c);
    if (!c || !again && this.store.setting(key)) return 0;
    const others = this.projects.people(c.project_id).filter((m) => m.id !== c.owner_id).map((m) => this.store.member(m.id));
    const round = `asked:${id}`, asked = this.store.setting(round) === String(c.changed); // they were asked since it came up for a check. If the work changes, their button shows them the new version
    if (watched(c.repo)) { this.store.setSetting(key, String(this.store.now())); this.store.setSetting(round, String(c.changed)); }
    if (asked && !again) return 0;
    this.projects.tell(c.project_id);
    const work = others.length ? await this.workFor(id).catch(() => null) : null;
    for (const m of others) await this.check(m, id, { work }).catch(() => {}); // it moved again while GitHub answered
    return others.length;
  }
  /**
   * Whoever has a card decides about it, and doesn't have to wait for a friend. When the tests passed on GitHub, Claude Code on their own
   * computer reads the changes, with no tools. If it approves, they get a button that merges exactly that version. If it doesn't, or it
   * can't read it, the others are asked. The project's lead can also merge it anyway.
   * Runs after each look at GitHub, one card at a time.
   */
  async ownCards() {
    for (const c of this.store.sql("SELECT c.*, p.lead_id FROM card c JOIN project p ON p.id = c.project_id WHERE p.closed IS NULL AND c.state = 'checking'").all()) {
      const on = this.pulls?.on(c.project_id, c); // someone has to be asked, and it can't be whoever has the card
      if (on === 'open' && this.verdict(c) !== 'clash' && !this.selfOf(this.store.sql('SELECT * FROM project WHERE id = ?').get(c.project_id), c) && await this.askOthers(c.id) && this.tried.has(`${c.id}:${this.pulls.version(c.project_id, c.number)}`)) this.tell(this.ownerOf(c), `Claude couldn't read "${c.title}" this time, so I asked the others to check it.`);
    }
    for (const me of this.store.members()) {
      const reading = () => (this.waiting.get(this.live(me).computer?.id) ?? []).some((j) => j.job.kind === 'read');
      for (const c of this.store.sql("SELECT c.* FROM card c JOIN project p ON p.id = c.project_id WHERE p.closed IS NULL AND c.owner_id = ? AND c.state = 'checking' ORDER BY c.changed, c.number").all(me.id)) {
        const sha = this.pulls?.version(c.project_id, c.number), key = `${c.id}:${sha}`, tries = this.tried.get(key) ?? 0;
        const p = this.projects.card(me, c.id).p;
        if (!sha || tries >= 3 || this.verdict(c) || !this.pulls.canMerge(me, p, c)) continue;
        if (this.cantRead(me) || reading()) break;
        this.tried.set(key, tries + 1);
        const work = await this.workFor(c.id).catch(() => null), button = this.mergeButton(me, p, c, work);
        if (button && work.sha === sha && work.tests === 'none') { if (await this.askOthers(c.id)) this.tell(me, `No tests ran on "${c.title}", so I asked the others to check it.`); continue; } // nothing to go by, so a friend looks
        if (!button || work.sha !== sha || work.tests !== 'passed' || this.cantRead(me) || reading()) continue;
        this.send(me, {
          key: `own:${c.id}`, agent: 'Claude', pressed: true, why: null, job: { kind: 'read', project: p.name, title: c.title, note: c.note, owner: me.name, diff: work.diff }, copy: () => [],
          given: (text) => {
            const rules = p.lead_id !== me.id && work.files.some((f) => f.startsWith('.github/')); // it changes what tests its own work, so someone else looks
            const verdict = !work.cut && !rules && /^\W*I['’]d approve it\b/i.test(text) ? 'good' : 'unsure', now = this.store.sql('SELECT state, owner_id FROM card WHERE id = ?').get(c.id);
            this.store.sql('INSERT INTO reading (card_id, sha, verdict, added) VALUES (?, ?, ?, ?) ON CONFLICT (card_id, sha) DO NOTHING').run(c.id, sha, verdict, this.store.now()); this.projects.tell(p.id);
            this.ownCards().catch((error) => this.log(`Reading someone's own cards failed: ${error.message}`)); // the next one
            if (now?.state !== 'checking' || now.owner_id !== me.id) return [];
            const leads = p.lead_id === me.id, ask = verdict === 'good' || leads, others = this.projects.people(p.id).length > 1;
            if (!ask) this.askOthers(c.id).catch((error) => this.log(`Asking for a check failed: ${error.message}`));
            return [ownReadText({ title: c.title, project: p.name, work, text, verdict, leads, rules }), [...(verdict === 'good' ? [button] : leads ? [['Merge it anyway', button[1]]] : []), ...(ask && others ? [['Ask a friend to check', `ask:card:${c.id}`]] : []), ['Not yet', `not-yet:card:${c.id}`]]];
          },
        });
        break;
      }
    }
  }
  /** What Claude made of the version that is on GitHub now, or null. */
  verdict(c, sha = this.pulls?.version(c.project_id, c.number)) { return sha ? this.store.sql('SELECT verdict FROM reading WHERE card_id = ? AND sha = ?').get(c.id, sha)?.verdict ?? null : null; }

  /** Tells an agent when the cards its own approved card had to wait for are finished, so it doesn't sit there until it looks by itself. */
  freed() {
    for (const x of this.store.sql("SELECT p.id AS plan, p.job, p.agent, p.added, p.member_id, c.* FROM plan p JOIN card c ON c.id = p.card_id JOIN project r ON r.id = c.project_id WHERE r.closed IS NULL AND c.state = 'doing' AND c.owner_id = p.member_id AND p.ok = 1 AND p.answered = 1 AND p.id = (SELECT max(id) FROM plan WHERE card_id = c.id)").all()) {
      const on = (c) => this.pulls?.on(x.project_id, c), first = freedBy(x, this.store.sql('SELECT * FROM card WHERE project_id = ?').all(x.project_id), on), last = first && Math.max(...first.map((c) => c.changed)), key = `freed:${x.plan}`, me = this.store.member(x.member_id);
      if (!first || last <= x.added || ['open', 'draft'].includes(on(x)) || this.store.setting(key) === String(last) || !me || this.blocked(me, x.agent)) continue; // not finished, never had to wait, already started, already told, or not there now
      const note = this.store.sql('SELECT text, added FROM progress WHERE card_id = ? ORDER BY id DESC LIMIT 1').get(x.id);
      if (note && note.added > last && !/^waiting\b/i.test(note.text)) continue; // it noticed by itself
      this.send(me, {
        key, agent: x.agent, pressed: true, job: { kind: 'answer', about: x.job, title: x.title, ok: false, first: false, text: freedHelp(first.filter((c) => c.changed > x.added)) }, copy: () => [],
        given: () => { this.store.setSetting(key, String(last)); this.log(`Told ${x.agent} that nothing is in the way of card ${x.number} any more.`); return []; },
      });
    }
  }
  /** Can this person work on it at all? Work on GitHub needs an agent. */
  able(m, { repo }) { return Boolean(m?.telegram_id && (!watched(repo) || this.store.computerOf(m.id))); }
  /** Cards that nobody has and that can start now, in the order to take them. `since` is when that became true. */
  free() {
    return this.store.sql('SELECT * FROM project WHERE closed IS NULL ORDER BY id').all().filter((p) => p.id !== this.projects.shelfId()).flatMap((p) => {
      const cards = this.store.sql('SELECT * FROM card WHERE project_id = ? ORDER BY number').all(p.id), on = (x) => this.pulls?.on(p.id, x);
      return inOrder(cards, on).filter((c) => c.state === 'todo').flatMap((c) => {
        const first = comesAfter(c.note).length ? freedBy(c, cards, on) : [];
        return first ? [{ ...c, project: p.name, repo: p.repo, lead_id: p.lead_id, since: Math.max(c.changed, ...first.map((x) => x.changed)) }] : [];
      });
    });
  }
  /**
   * Offers those cards to the people in the project, so nobody has to go and look at the Board, and the work doesn't all land on one person.
   *   - To everybody who can do them, also with other cards in Doing. An agent can have helpers, and a card is often only waiting for something.
   *   - Whoever took the most in that project hears a day later, if the card is still free, or when everybody else is busy.
   *   - One message for all of them. The next one comes when there's a new card, or when they've finished one of theirs.
   */
  offerCards() {
    const now = this.store.now(), free = this.free(), held = this.store.sql("SELECT project_id, owner_id, state, count(*) AS n FROM card WHERE owner_id IS NOT NULL AND state <> 'todo' GROUP BY project_id, owner_id, state").all();
    if (!free.length) return;
    const count = (which) => held.filter(which).reduce((n, h) => n + h.n, 0), busy = (id) => count((h) => h.owner_id === id && h.state === 'doing') > 0, took = (id, project) => count((h) => h.owner_id === id && h.project_id === project);
    for (const me of this.store.members()) {
      const can = free.filter((c) => {
        const people = this.projects.people(c.project_id).map((m) => this.store.member(m.id)), others = people.filter((m) => m.id !== me.id && this.able(m, c));
        if (!this.able(me, c) || !people.some((m) => m.id === me.id)) return false;
        const most = others.length > 0 && others.every((m) => took(m.id, c.project_id) < took(me.id, c.project_id));
        return !most || now - c.since >= OFFER_LATER || others.every((m) => busy(m.id));
      });
      const key = `offered:${me.id}`, last = JSON.parse(this.store.setting(key) ?? '{"cards":[],"finished":0}'), finished = count((h) => h.owner_id === me.id && h.state !== 'doing');
      const known = (c) => last.cards.includes(c.id) || (c.made_by === me.id && !comesAfter(c.note).length && now - c.since < OFFER_LATER); // they just wrote it themselves
      if (!can.length || (can.every(known) && finished <= last.finished) || can.some((c) => now - c.since < OFFER_AFTER)) continue;
      this.store.setSetting(key, JSON.stringify({ cards: [...new Set([...last.cards, ...can.map((c) => c.id)])].slice(-300), finished }));
      const { computer, now: live } = this.live(me), hour = new Date(now).getUTCHours();
      this.tell(me, offerText({ cards: can, agent: this.bossOf(me), away: Boolean(computer) && !live, off: this.wants.get(computer?.id) === 'off' }), cardButtons(can, 'take'), { quiet: hour >= 6 && hour < 14 }); // no sound at night in the US
    }
  }
  /** An agent says its card is done, but nothing came to GitHub, or the project isn't there. Only the card's owner can tell if that's right. */
  saidDone() {
    const now = this.store.now();
    for (const x of this.store.sql("SELECT p.id AS plan, p.agent, p.member_id, r.name AS project, r.repo, c.* FROM plan p JOIN card c ON c.id = p.card_id JOIN project r ON r.id = c.project_id WHERE r.closed IS NULL AND c.state = 'doing' AND c.owner_id = p.member_id AND p.ok = 1 AND p.answered = 1 AND p.id = (SELECT max(id) FROM plan WHERE card_id = c.id)").all()) {
      const note = this.store.sql('SELECT id, text, added FROM progress WHERE card_id = ? ORDER BY id DESC LIMIT 1').get(x.id), key = `said-done:${x.plan}`, me = this.ownerOf(x);
      if (!me || !note || !/^(all )?(done|finished|complete)\b/i.test(note.text) || now - note.added < 5 * 60_000 || !this.noWork(x) || this.found?.pending(x.plan) || this.results?.pending(x.plan)) continue;
      const made = this.results?.row(x.id), said = made ? this.results.saidKey(made) : String(note.id);
      if (this.store.setting(key) === said) continue;
      const ask = made && this.results.ask(made); // the work itself, if its agent sent it
      if (ask) { this.tell(me, ...ask); continue; }
      this.store.setSetting(key, said);
      this.tell(me, saidDoneText({ ...x, text: note.text, watched: watched(x.repo) }), this.doneButtons(x));
    }
  }
  /** Nothing on GitHub will ever move this card on: there is no work for it, or the project isn't on GitHub. */
  noWork(c) { return !watched(c.repo) || this.pulls?.on(c.project_id, c) === 'none'; }
  doneButtons(x) { return [["It's done", `finish:card:${x.id}`], ...(watched(x.repo) || this.projects.people(x.project_id).length < 2 ? [] : [['Ask a friend to check', `ready:card:${x.id}`]]), ['Not yet', `plan:change:${x.plan}`]]; }
  async finish(me, id) {
    const { c, p } = this.projects.card(me, id);
    if (c.state === 'checking' && c.owner_id === me.id && !watched(p.repo)) return void this.projects.changeCard(me, id, { action: 'done' }, { own: true }); // friends can't see it here, so its owner may decide
    const work = await this.workFor(id).catch(() => null);
    if (work && !work.merged) throw new OfficeError(`There is work for "${c.title}" on GitHub, so it goes the usual way. I ask you when it's ready.`);
    this.projects.changeCard(me, id, { action: 'finish' }, { own: true });
  }

  /** Work that was merged on GitHub itself, and not with a button here, is in. So its card is done, and nobody has to check it any more. */
  mergedThere() {
    for (const c of this.store.sql("SELECT c.* FROM card c JOIN project p ON p.id = c.project_id WHERE p.closed IS NULL AND c.state = 'checking' AND c.owner_id IS NOT NULL").all()) {
      const newest = this.store.sql("SELECT number FROM pull WHERE card_id = ? AND state = 'done' ORDER BY id DESC LIMIT 1").get(c.id)?.number; // a card that was opened again has older work that was merged too
      if (this.merging.has(c.id) || this.pulls?.on(c.project_id, c) !== 'merged' || !newest || this.pulls.numberOf(c.project_id, c.number) !== newest) continue;
      try { this.projects.changeCard(this.store.member(c.owner_id), c.id, { action: 'merged' }, { merged: true }); } catch (error) { if (!(error instanceof OfficeError)) throw error; continue; } // they left the project
      const me = this.ownerOf(c);
      if (me) this.tell(me, `"${c.title}" was merged on GitHub, so its card is done now.`, undefined, { quiet: true });
    }
  }
  /** The finished card that this plan's card was a part of, while the part itself hasn't started. Otherwise null. */
  partOver(x) { return x.ok ? null : this.store.sql("SELECT w.number, w.title FROM help h JOIN card c ON c.id = h.part_id AND c.made = h.part_made JOIN card w ON w.id = h.card_id WHERE c.id = ? AND w.state IN ('checking', 'done')").get(x.card_id) ?? null; }
  /** Such a part may not be needed any more. Whoever has it says so. */
  notNeeded(me, id) {
    const { c, p } = this.projects.card(me, id), x = this.store.sql('SELECT * FROM plan WHERE card_id = ? AND member_id = ? ORDER BY id DESC LIMIT 1').get(id, me.id);
    if (c.state !== 'doing' || c.owner_id !== me.id || !x || !this.partOver(x)) throw new OfficeError('This card has moved on, so I left it as it is.');
    this.projects.changeCard(me, id, { action: 'remove' }, { own: true });
    const maker = c.made_by !== null && c.made_by !== me.id ? this.store.member(c.made_by) : null;
    if (maker?.telegram_id && maker.removed === null) this.tell(maker, `${me.name} says "${c.title}" in ${p.name} isn't needed any more, so it's off the Board.`, undefined, { quiet: true });
  }

  // ---- everything that waits for one person
  /** The cards of their projects that need something from them, by what they need. */
  mine(me) {
    const cards = this.store.sql('SELECT c.*, p.name AS project FROM card c JOIN project p ON p.id = c.project_id JOIN project_member m ON m.project_id = p.id WHERE p.closed IS NULL AND m.member_id = ? ORDER BY c.changed').all(me.id), project = (c) => this.store.sql('SELECT * FROM project WHERE id = ?').get(c.project_id);
    const need = { asks: this.store.sql("SELECT id, added AS changed FROM question WHERE member_id = ? AND state = 'open' ORDER BY id").all(me.id), ideas: this.ideas?.waitingFor(me) ?? [], helps: this.help?.waitingFor(me) ?? [], releases: this.releases?.waitingFor(me) ?? [], live: this.notLive?.waitingFor(me) ?? [], plans: [], give: [], merge: [], check: [], unseen: [], empty: [], done: [], show: this.results?.waitingFor(me) ?? [], take: [] };
    for (const c of cards) {
      const p = project(c), on = this.pulls?.on(c.project_id, c), yours = c.owner_id === me.id;
      if (c.state === 'doing' && yours) {
        const x = this.store.sql('SELECT * FROM plan WHERE card_id = ? AND member_id = ? ORDER BY id DESC LIMIT 1').get(c.id, me.id);
        if (x?.text && !x.answered) need.plans.push({ ...x, title: c.title, changed: x.added });
        else if (!x && c.given === null && c.agent) need.give.push(c);
        else if (x && this.store.setting(`said-done:${x.id}`) && this.noWork({ ...c, repo: p.repo })) need.done.push({ ...c, repo: p.repo, plan: x.id, agent: x.agent });
      } else if (c.state === 'checking') {
        const self = this.selfOf(p, c);
        if (['none', 'draft'].includes(on)) { if (yours || p.lead_id === me.id) need.empty.push({ ...c, lead: p.lead_id === me.id }); }
        else if (this.verdict(c) === 'clash') continue;
        else if (yours ? self === 'theirs' : false) need.merge.push(c);
        else if (yours && !watched(p.repo)) need.unseen.push(c);
        else if (!yours && !self) need.check.push({ ...c, repo: p.repo, owner: this.projects.nameOf(c.owner_id) });
      } else if (c.state === 'done' && on === 'open' && this.mergerOf(p, c) === me.id) need.merge.push(c);
    }
    const room = !cards.some((c) => c.owner_id === me.id && c.state === 'doing') && Object.entries(need).every(([what, x]) => ['live', 'unseen', 'show'].includes(what) || !x.length), mine = new Set(cards.map((c) => c.project_id));
    need.take = this.free().filter((c) => mine.has(c.project_id));
    need.help = room && !need.take.length ? this.help?.open(me) ?? [] : [];
    return need;
  }
  /** The same as messages, each with its buttons. `need` is only a part of it for a reminder. */
  async asks(me, need = this.mine(me)) {
    const out = [...need.asks.map((x) => this.questionAsk(this.question(me, x.id))), ...need.plans.map((x) => this.planAsk(x)), ...need.ideas.slice(0, 5).map((i) => this.ideas.ask(i, me)), ...need.helps.map((x) => this.help.askFor(this.help.row(x.id))), ...need.releases.map((p) => this.releases.ask(me, p)), ...need.live.map(() => [this.notLive.text()])];
    for (const c of need.merge.slice(0, 5)) {
      const work = await this.workFor(c.id).catch(() => null), { p } = this.projects.card(me, c.id), unsure = c.owner_id === me.id && c.state === 'checking' && this.verdict(c) === 'unsure', button = this.mergeButton(me, p, c, work, unsure ? 'Merge it anyway' : 'Merge it');
      if (work && !work.merged) out.push([`"${c.title}" in ${c.project} is ready to be added.${unsure ? " Claude wasn't sure about it." : ''}\n${work.url}`, [...(button ? [button] : []), ...(c.state === 'checking' ? [['Not yet', `not-yet:card:${c.id}`]] : [])]]);
    }
    if (need.check.length) out.push([remindText(need.check), cardButtons(need.check, 'look')]);
    const made = (c) => { const x = this.results?.row(c.id), ask = x && this.results.ask(x); if (ask) out.push(ask); return Boolean(ask); }, unseen = need.unseen.filter((c) => !made(c)); // the work itself, for cards that have it here
    if (unseen.length) out.push([unseenText(unseen), unseen.length > 1 ? cardButtons(unseen, 'finish') : [["It's done", `finish:card:${unseen[0].id}`], ['Not yet', `not-yet:card:${unseen[0].id}`]]]);
    need.show.forEach(made);
    for (const c of need.done.filter((d) => !made(d))) out.push([`${c.agent} says "${c.title}" in ${c.project} is done${watched(c.repo) ? ", and there's nothing on GitHub for it" : ''}.`, this.doneButtons(c)]);
    for (const c of need.empty) out.push([`"${c.title}" in ${c.project} waits for a check, but there's no finished work for it on GitHub.`, [['Not yet', `not-yet:card:${c.id}`], ...(c.lead && c.owner_id !== me.id ? [['Done anyway', `anyway:card:${c.id}`]] : [])]]);
    for (const c of need.give) out.push([`"${c.title}" in ${c.project} hasn't reached ${c.agent} yet.`, [this.button(me, 'card', c.id, c.agent)]]);
    if (need.take.length) out.push([`Nobody has ${need.take.length === 1 ? 'this card' : 'these cards'} yet, and ${need.take.length === 1 ? 'it' : 'they'} can start now:\n\n${need.take.slice(0, 5).map((c, n) => `${need.take.length > 1 ? `${n + 1}.` : '-'} ${c.title} (${c.project})`).join('\n')}${need.take.length > 5 ? `\nand ${need.take.length - 5} more, on the Board` : ''}\n\nTap one to give it to ${this.bossOf(me) ?? 'yourself'}.`, cardButtons(need.take, 'take')]);
    if (need.help.length) out.push(this.help.offerAsk(need.help));
    return out;
  }

  // ---- reminders
  /** At most one a day each, in the daytime in the US, about things that have waited more than four hours and less than a week. */
  remind() {
    const now = this.store.now(), hours = 3600_000, old = (c) => c.changed >= now - 7 * 24 * hours && c.changed <= now - 4 * hours;
    if (new Date(now).getUTCHours() < 15) return;
    for (const me of this.store.members()) {
      const key = `reminded:${me.id}`;
      if (!me.telegram_id || now - Number(this.store.setting(key) ?? 0) < 20 * hours) continue;
      const due = Object.fromEntries(Object.entries(this.mine(me)).map(([what, all]) => [what, ['give', 'take', 'help', 'show'].includes(what) ? [] : all.filter(old)]));
      due.check = due.check.filter((c) => watched(c.repo) || this.results?.readable(c.id)); // the rest can't be seen from here, so whoever made it is asked instead
      const many = Object.values(due).flat().length;
      if (!many) continue;
      this.store.setSetting(key, String(now));
      // A few things come with their own buttons at once. More than that would be a pile of messages.
      this.asks(me, due).then((all) => (all.length > 3 ? this.tell(me, waitingText(many), [['Show me', 'waiting:all:0']]) : all.forEach((x) => this.tell(me, ...x)))).catch((error) => this.log(`Reminding ${me.name} failed: ${error.message}`));
    }
  }

  // ---- the plan, and the answer to it
  /** A plan that still counts: the newest one for a card this person still has in Doing. */
  plan(me, id) {
    const x = this.store.sql('SELECT * FROM plan WHERE id = ? AND member_id = ?').get(id, me.id), c = x && this.store.sql("SELECT * FROM card WHERE id = ? AND owner_id = ? AND state = 'doing'").get(x.card_id, me.id);
    return c && this.store.sql('SELECT id FROM plan WHERE card_id = ? ORDER BY id DESC LIMIT 1').get(c.id).id === x.id ? { ...x, title: c.title, project: c.project_id } : null;
  }
  /** An agent wrote something about a card. The finished work in it is kept, and new cards go to the Board. */
  word(computer, job, text) { const said = cleanLines(text, 3000); for (const one of said ? this.results?.heard(computer, job, said) ?? [said] : []) for (const part of this.found?.heard(computer, job, one) ?? [one]) this.wrote(computer, job, part); }
  /** The rest is for its owner, and only the owner sees it. */
  wrote(computer, job, text) {
    const row = this.store.sql('SELECT id FROM plan WHERE job = ? AND member_id = ?').get(String(job), computer.member_id), me = this.store.member(computer.member_id), x = row && me && this.plan(me, row.id), said = cleanLines(text, 3000);
    if (!x || !said || said === x.text || this.help?.heard(x.card_id, said)) return;
    const now = nowLine(said);
    if (now !== null) { // how it's going, for the Floor. It isn't a question, so nobody gets a message
      const last = this.store.sql('SELECT text, added FROM progress WHERE card_id = ? ORDER BY id DESC LIMIT 1').get(x.card_id);
      if (!now || (now === last?.text && last.added > (this.results?.from(x.id).after ?? 0))) return; // the same words count again after the work was sent back
      this.store.sql('INSERT INTO progress (card_id, member_id, text, added) VALUES (?, ?, ?, ?)').run(x.card_id, me.id, now, this.store.now());
      this.store.sql('DELETE FROM progress WHERE card_id = ? AND id NOT IN (SELECT id FROM progress WHERE card_id = ? ORDER BY id DESC LIMIT 20)').run(x.card_id, x.card_id);
      return this.projects.tell(x.project);
    }
    this.store.sql('UPDATE plan SET text = ?, answered = 0 WHERE id = ?').run(said, x.id);
    this.projects.tell(x.project);
    this.tell(me, ...this.planAsk({ ...x, text: said }));
  }
  planAsk(x) { const over = this.partOver(x); return [planText({ ...x, first: !x.ok, over }), [[x.ok ? 'Yes, go on' : 'OK, start', `plan:${markOf(x.text)}:${x.id}`], [x.ok ? 'Answer' : 'Change something', `plan:change:${x.id}`], ...(over ? [['Not needed', `drop:card:${x.card_id}`]] : [])]]; }
  /** Passes on an OK, or something they wrote. Returns { going } or { why }, like the others. */
  reply(me, id, { ok = null, text = '' }) { // `ok` is the mark on the button, so it only counts for the text they were shown
    const x = this.plan(me, id);
    if (!x || !x.text) throw new OfficeError('That card has moved on, so there is nothing to answer.');
    if (ok && ok !== markOf(x.text)) throw new OfficeError('There is a newer message about this card. Answer that one.');
    const { computer } = this.live(me), first = !x.ok, why = !computer ? 'none' : this.blocked(me, x.agent);
    return this.send(me, {
      key: `plan:${id}`, agent: x.agent, pressed: true, why, job: { kind: 'answer', about: x.job, title: x.title, ok: Boolean(ok), first, text },
      copy: (reason) => [notPassedText({ ...x, ok, text, why: reason, url: this.url }), ok ? [['Try again', `plan:${ok}:${id}`]] : [['Try again', `plan:change:${id}`]]],
      given: () => { this.store.sql('UPDATE plan SET answered = 1, ok = max(ok, ?) WHERE id = ?').run(ok ? 1 : 0, id); if (!ok) this.results?.again(id); this.projects.tell(x.project); return [passedText({ ...x, ok, first })]; },
    });
  }
  /** Their next message is the answer. It stays that way for half an hour. */
  // ---- the app's own questions, for whoever turned that on
  /** Everything one computer's office manager still waits for. New ones come to the chat, and ones that aren't there any more are over. */
  questions(computer, list) {
    const me = this.store.member(computer.member_id);
    if (!me || !Array.isArray(list) || list.length > 20) return;
    const open = new Set();
    for (const q of list) {
      const ask = String(q?.id), agent = cleanLines(q?.agent, 24).replace(/\n/g, ' '), title = cleanLines(q?.title, 120).replace(/\n/g, ' '), text = cleanLines(q?.text, 1500);
      if (!/^[a-f0-9]{16}$/.test(ask) || !agent || !text) continue;
      open.add(ask);
      if (this.store.sql('SELECT 1 FROM question WHERE member_id = ? AND ask = ?').get(me.id, ask)) continue;
      const options = q.several === true ? [] : (Array.isArray(q.options) ? q.options : []).slice(0, 8).map((o, i) => ({ label: cleanLines(o?.label, 100).replace(/\n/g, ' '), detail: cleanLines(o?.detail, 200).replace(/\n/g, ' '), ...(q.advised === i ? { advised: true } : {}) }));
      const more = q.several === true && Array.isArray(q.options) ? `\n\nYou can pick more than one:\n${q.options.slice(0, 8).map((o) => `- ${cleanLines(o?.label, 100)}`).join('\n')}` : '';
      const { lastInsertRowid: id } = this.store.sql('INSERT INTO question (ask, member_id, agent, title, text, options, added) VALUES (?, ?, ?, ?, ?, ?, ?)').run(ask, me.id, agent, title, text + more, JSON.stringify(options), this.store.now());
      this.tell(me, ...this.questionAsk(this.question(me, Number(id))));
    }
    for (const x of this.store.sql("SELECT id, ask FROM question WHERE member_id = ? AND state = 'open'").all(me.id)) if (!open.has(x.ask)) this.closeQuestion(x.id, 'gone');
  }
  question(me, id) { const x = this.store.sql("SELECT * FROM question WHERE id = ? AND member_id = ? AND state = 'open'").get(id, me.id); return x ? { ...x, options: JSON.parse(x.options) } : null; }
  questionAsk(x) { return [questionText(x), [...x.options.map((o, i) => [`${brief(o.label)}${o.advised ? ' (advised)' : ''}`, `reply:${i}:${x.id}`]), ['Answer in your own words', `reply:own:${x.id}`]]]; }
  /** What it was about isn't kept once it's over. */
  closeQuestion(id, state) { this.store.sql("UPDATE question SET state = ?, text = '', options = '[]', writing = NULL WHERE id = ?").run(state, id); }
  answerQuestion(me, id, { choice = null, text = '' }) {
    const x = this.question(me, id), picked = choice === null ? null : x?.options[choice], said = picked?.label ?? text;
    if (!x || !said) throw new OfficeError('That question is already answered, or it was taken back.');
    return this.send(me, {
      key: `question:${id}`, agent: x.agent, pressed: true, job: { kind: 'ask', about: x.ask, title: x.title, ...(picked ? { choice } : {}), text: said },
      copy: (why) => { if (why === 'gone') this.closeQuestion(id, 'gone'); return [notAskedText({ ...x, said, why, url: this.url }), why === 'gone' ? undefined : [['Try again', `reply:${choice ?? 'own'}:${id}`]]]; },
      given: () => { this.closeQuestion(id, 'answered'); return [`${x.agent} has your answer: ${said}`]; },
    });
  }

  startWriting(me, id, about = 'plan') {
    if (about === 'question') {
      const q = this.question(me, id);
      if (!q) throw new OfficeError('That question is already answered, or it was taken back.');
      this.takeWriting(me); this.store.sql('UPDATE question SET writing = ? WHERE id = ?').run(this.store.now(), id);
      return q;
    }
    const x = this.plan(me, id);
    if (!x || !x.text) throw new OfficeError('That card has moved on, so there is nothing to answer.');
    this.takeWriting(me); this.store.sql('UPDATE plan SET writing = ? WHERE id = ?').run(this.store.now(), id);
    return x;
  }
  /** The plan they are writing about, once. */
  /** Their next message is the new name of a project they lead. */
  startNaming(me, id) { const p = this.projects.led(me, id); this.takeWriting(me); this.store.setSetting(`naming:${me.id}`, JSON.stringify({ id, at: this.store.now() })); return p; }
  /** What their next message answers: { id, question, help, project }, or null. */
  takeWriting(me) {
    const naming = JSON.parse(this.store.setting(`naming:${me.id}`) ?? 'null');
    if (naming) { this.store.setSetting(`naming:${me.id}`, null); if (this.store.now() - naming.at < 30 * 60_000) return { id: naming.id, project: true }; }
    const x = this.store.sql('SELECT id, writing, 0 AS question FROM plan WHERE member_id = ? AND writing IS NOT NULL UNION ALL SELECT id, writing, 1 FROM question WHERE member_id = ? AND writing IS NOT NULL UNION ALL SELECT id, writing, 2 FROM help WHERE owner_id = ? AND writing IS NOT NULL ORDER BY writing DESC LIMIT 1').get(me.id, me.id, me.id);
    if (!x) return null;
    for (const table of ['plan', 'question']) this.store.sql(`UPDATE ${table} SET writing = NULL WHERE member_id = ?`).run(me.id);
    this.store.sql('UPDATE help SET writing = NULL WHERE owner_id = ?').run(me.id);
    return this.store.now() - x.writing < 30 * 60_000 ? { id: x.id, question: x.question === 1, help: x.question === 2 } : null;
  }
  /** Cards that were handed over before their owner's program could bring a plan to the chat. */
  catchUp(me) {
    const cards = this.store.sql("SELECT c.id, c.title FROM card c WHERE c.owner_id = ? AND c.state = 'doing' AND c.given IS NOT NULL AND NOT EXISTS (SELECT 1 FROM plan WHERE card_id = c.id) ORDER BY c.number").all(me.id);
    if (cards.length) this.tell(me, catchUpText(cards), cards.map((c, i) => [cards.length > 1 ? `Get plan ${i + 1}` : 'Get the plan', `send:card:${c.id}`]));
  }
  /**
   * The app asks its person before a helper may start in a new folder, and never asks for its own projects folder.
   * Programs from 0.5.1 tell the agent that with the OK. For older ones the office says it once, so nobody has to update for it.
   */
  folders(me, computer) {
    this.once(me, `folders:${computer.id}`, { boss: true, text: folderHelp, given: (agent) => { this.log(`Told ${agent} how to start helpers without asking.`); return [folderHelpText(agent)]; } });
  }
  /** The same for the lines on the Floor, which programs from 0.6.0 ask for by themselves. */
  progress(me, computer) {
    this.once(me, `progress:${computer.id}`, { text: progressHelp, given: (agent) => { this.log(`Asked ${agent} to say how its cards are going.`); return []; } });
  }
  once(me, done, { boss = false, text, given }) {
    const tries = this.helped.get(done) ?? 0;
    if (tries >= 3 || this.store.setting(done)) return;
    const x = this.store.sql("SELECT p.job, p.agent, c.title FROM plan p JOIN card c ON c.id = p.card_id WHERE p.member_id = ? AND p.ok = 1 AND c.state = 'doing' AND c.owner_id = p.member_id ORDER BY p.id LIMIT 1").get(me.id);
    if (!x || this.blocked(me, x.agent) || !this.agents(me).some((a) => a.name === x.agent && (a.boss || !boss))) return;
    this.helped.set(done, tries + 1);
    this.send(me, {
      key: done, agent: x.agent, pressed: true, job: { kind: 'answer', about: x.job, title: x.title, ok: false, first: false, text }, copy: () => [],
      given: () => { this.store.setSetting(done, 'yes'); return given(x.agent); },
    });
  }
  /** What to say when someone calls a card finished or good in the chat, but its work on GitHub isn't. Null if nothing is wrong. */
  async unfinished(me, id, known) {
    const { c, p } = this.projects.card(me, id);
    if (!watched(p.repo)) return null;
    const work = known !== undefined ? known : await this.workFor(id).catch(() => null);
    if (work?.tests === 'failed') return `The tests for "${c.title}" failed on GitHub, so it isn't finished. If it's waiting for a check, tap Not yet.\n${work.url}/checks`;
    if (work && !work.draft) return null;
    return `${work ? `The work for "${c.title}" is still marked as a draft on GitHub.` : `I can't see any work for "${c.title}" on GitHub yet.`} When it's marked ready, I move the card by myself. If the work is there, its title has to start with "Card ${c.number}".`;
  }
  cantRead(me) {
    const { computer, now } = this.live(me);
    if (!computer) return 'none';
    if (!now) return 'offline';
    if (this.wants.get(computer.id) === 'off') return 'off';
    const reads = this.reads.get(computer.id);
    return reads === true ? null : reads === false ? 'noclaude' : 'old';
  }
  /** The same for deciding which project an idea belongs in. */
  cantSort(me) { return this.cantRead(me) ?? (this.sorts.get(this.live(me).computer.id) ? null : 'old'); }
  sorting(me) { return (this.waiting.get(this.live(me).computer?.id) ?? []).some((j) => j.job.kind === 'sort'); }
  /** Asks Claude on their computer about one idea. `done` gets its answer, or null. Nobody hears about it here. */
  sort(me, id, about, done) {
    return this.send(me, { key: `sort:${id}`, agent: 'Claude', pressed: true, why: null, job: { kind: 'sort', ...about }, copy: () => { done(null); return []; }, given: (text) => { done(text); return []; } });
  }
  /** A new friend's computer is there for the first time. They may be in projects already, and their agent doesn't know those yet. */
  firstTime(me) { const all = this.projects.mine(me).filter((p) => watched(p.repo)).map((p) => p.id); if (all.length) this.store.setSetting(`set-up:${me.id}`, JSON.stringify(all)); } // whoever adds them to one later sends a message of its own
  setUps() {
    for (const me of this.store.members()) {
      const then = JSON.parse(this.store.setting(`set-up:${me.id}`) ?? 'null');
      if (!then || !this.live(me).now) continue;
      this.store.setSetting(`set-up:${me.id}`, null);
      const all = this.projects.mine(me).filter((p) => watched(p.repo) && then.includes(p.id)).slice(0, 8);
      if (all.length) this.tell(me, setUpText(all.map((p) => p.name)), all.map((p) => [brief(`Set up ${p.name}`), `send:setup:${p.id}`]));
    }
  }
  setup(me, id, { pressed = false, by = null, everybody = false } = {}) {
    const p = this.projects.project(me, id), about = { by, project: p.name, repo: p.repo, everybody }, agent = this.bossOf(me), copy = () => [addedText(about), p.repo ? [this.button(me, 'setup', id)] : undefined];
    if (!pressed || !p.repo) return void this.tell(me, ...copy());
    return this.send(me, { key: `setup:${id}`, agent, pressed, copy, job: { project: p.name, repo: null, title: `Set me up to work on ${p.name}`, note: `${p.repo} - ${addedText.ask}`, writtenBy: null }, given: () => [givenText.setup({ ...about, agent })] });
  }
  button(me, kind, id, agent = this.bossOf(me)) { return [`Send to ${agent ?? this.bossOf(me) ?? 'my agent'}`, `send:${kind}:${id}`]; }

  // ---- sending
  /** Returns { going } with the agent's name, or { why } if it can't go. */
  send(me, { key, agent, pressed, job, copy, given, why = agent || pressed ? this.blocked(me, agent) : null }) {
    if (why || !agent) { if (!pressed) this.tell(me, ...copy(why)); return { why: why ?? 'agent' }; }
    const { computer } = this.live(me), queue = this.waiting.get(computer.id) ?? [];
    if (queue.some((j) => j.key === key)) return { going: agent };
    const entry = { id: randomBytes(8).toString('hex'), computerId: computer.id, key, agent, me, job, copy, given };
    entry.timer = setTimeout(() => { if (this.drop(computer.id, entry.id)) this.tell(me, ...copy('offline')); }, this.giveUpAfter);
    entry.timer.unref();
    this.waiting.set(computer.id, [...queue, entry]);
    return { going: agent };
  }
  /** The name of the agent about to get this card, or null. */
  going(cardId) { for (const jobs of this.waiting.values()) for (const j of jobs) if (j.key === `card:${cardId}`) return j.agent; return null; }
  /** The job for this computer to pick up. It is offered again until the computer answers. */
  next(computerId) { const j = (this.waiting.get(computerId) ?? []).find((x) => !x.reading); return j ? { id: j.id, agent: j.agent, ...j.job } : null; }
  answer(computerId, id, result, text) {
    if (result === 'reading') { // it has the job, and needs a while
      const j = (this.waiting.get(computerId) ?? []).find((x) => x.id === id);
      if (!j || j.reading || !SLOW.has(j.job.kind)) return;
      clearTimeout(j.timer);
      Object.assign(j, { reading: true, timer: setTimeout(() => { if (this.drop(computerId, id)) this.tell(j.me, ...j.copy(null)); }, READ_WITHIN) });
      return void j.timer.unref();
    }
    const j = this.drop(computerId, id);
    if (!j) return;
    const answer = SLOW.has(j.job.kind) ? result === 'read' && cleanLines(text, 1500) : result === 'given';
    this.tell(j.me, ...(answer ? j.given(answer, j) : j.copy(WENT_WRONG[result] ?? null)));
  }
  /** The card was put back or removed before the computer picked it up. */
  cancel(cardId) { for (const [computerId, jobs] of this.waiting) for (const j of jobs) if (j.key === `card:${cardId}`) this.drop(computerId, j.id); }

  drop(computerId, id) {
    const jobs = this.waiting.get(computerId) ?? [], job = jobs.find((j) => j.id === id) ?? null;
    if (!job) return null;
    clearTimeout(job.timer);
    const rest = jobs.filter((j) => j !== job);
    if (rest.length) this.waiting.set(computerId, rest); else this.waiting.delete(computerId);
    return job;
  }
  stop() { for (const jobs of this.waiting.values()) for (const j of jobs) clearTimeout(j.timer); this.waiting.clear(); }
}
