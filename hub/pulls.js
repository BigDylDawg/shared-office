// Notices when someone's work is marked ready on GitHub, so they don't have to press Ready to check.
//
// It reads the public list of open pull requests, with no account, for projects where someone has a card.
// Anyone on the internet can open a pull request, so one only counts for the person who has the card:
// the first time, the bot asks them if it's theirs. After that it knows their GitHub name, and nobody else's work counts for their cards.
//
// With a key from whoever runs the office, it can also merge. The key is used for that and nothing else,
// only in projects its owner leads, and only when they tap the button for the exact version they were shown. Releasing one is a merge too (release.js).
import { cleanLines, cleanText } from './store.js';

const EVERY = 120_000; // GitHub allows 60 looks an hour without an account. This uses 30 however many projects there are, and leaves the rest for tests and checking.
const TESTS_WITHIN = 10 * 60_000; // after this, work is shown even if its tests never finished
const MOST = 120_000; // letters of changes handed to someone's Claude
const LOGIN = /^[a-z\d-]{1,39}(\[bot\])?$/;
export const REPO = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/;

/** Whether the office can see this project's work for itself. */
export const watched = (repo) => REPO.test(repo ?? '');

/** The card a pull request is for: from its branch, like card-3-fight, or its title, like "Card 3: The fight". */
export function cardNumber({ title, head }) {
  const found = /^card[-_](\d{1,4})(?!\d)/i.exec(head?.ref ?? '') ?? /^card\s+#?(\d{1,4})(?!\d)/i.exec(title ?? '');
  return found ? Number(found[1]) : null;
}

const headOf = (pull) => (/^[a-f0-9]{40}$/.test(pull.head?.sha) ? pull.head.sha : null);

/** The start of what someone wrote on their pull request, without its formatting. */
export function inTheirWords(body, max = 450) {
  const text = cleanLines(String(body ?? '').slice(0, 5000).replace(/<!--[\s\S]*?-->/g, '').replace(/```[\s\S]*?```/g, '').split('\n').filter((l) => !/^\s*(#|🤖|---)/u.test(l)).join('\n').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, ''), 5000);
  if (text.length <= max) return text;
  const cut = text.slice(0, max), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'), cut.lastIndexOf('\n'));
  return end > max / 3 ? cut.slice(0, end + 1).trim() : `${cut.trim()}...`;
}

/** The files a set of changes touches, as git lists them. Git puts quotes and codes around names with unusual letters. */
export function filesIn(diff) {
  const readable = (name) => Buffer.from(name.replace(/\\([0-7]{3}|.)/g, (_, c) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : { t: ' ', n: ' ' }[c] ?? c)), 'latin1').toString('utf8');
  return [...diff.matchAll(/^diff --git (.+)$/gm)].map(([, names]) => {
    const quoted = /"b\/((?:[^"\\]|\\.)*)"$/.exec(names)?.[1], simple = /^(?:a\/.+?|"a\/.*") b\/(.+)$/.exec(names)?.[1];
    return cleanText(quoted !== undefined ? readable(quoted) : simple ?? '', 80) || 'a file with an unusual name';
  });
}

export class Pulls {
  constructor({ store, projects, tell, log = () => {}, get = fetch, every = EVERY, key = null }) { Object.assign(this, { store, projects, tell, log, get, every, key, turn: 0, quietUntil: 0, rest: new Map(), since: new Map(), failed: new Set(), found: new Map(), onLook: () => {}, decides: () => false }); }
  start() {
    const look = () => this.look().catch((error) => this.log(`Looking at GitHub failed: ${error.message}`));
    this.timer = setInterval(look, this.every); this.timer.unref(); look();
    return this;
  }
  stop() { clearInterval(this.timer); }

  /** One project each time, in turn. */
  async look() {
    const now = this.store.now();
    if (now < this.quietUntil) return;
    const all = this.store.sql("SELECT p.id, p.name, p.repo, max(c.state IN ('doing', 'checking')) AS busy FROM project p JOIN card c ON c.project_id = p.id WHERE p.closed IS NULL AND c.owner_id IS NOT NULL GROUP BY p.id ORDER BY p.id").all()
      .filter((p) => (p.busy || !this.found.has(p.id) || [...this.found.get(p.id).cards.values()].some((x) => x.is === 'open')) && REPO.test(p.repo ?? '') && !((this.rest.get(p.id) ?? 0) > now));
    if (!all.length) return;
    const p = all[this.turn++ % all.length], [, owner, name] = REPO.exec(p.repo);
    const pulls = await this.list(p, owner, name);
    if (!pulls) return;
    this.note(p, pulls, now);
    for (const pull of pulls) if (pull.state !== 'closed') await this.seen(p, `https://github.com/${owner}/${name}`, pull);
    this.onLook();
  }
  /** Keeps what GitHub has for each card until the next look, so the Board can say what is missing. */
  note(p, pulls, at) {
    const cards = new Map(), rank = ['merged', 'draft', 'open'];
    for (const x of pulls) {
      const number = cardNumber(x), is = x.merged_at ? 'merged' : x.state === 'closed' ? null : x.draft === false ? 'open' : 'draft';
      if (number === null || !is || rank.indexOf(is) <= rank.indexOf(cards.get(number)?.is)) continue;
      const by = this.store.sql('SELECT member_id FROM github WHERE login = ?').get(x.user.login.toLowerCase())?.member_id, owner = this.store.sql('SELECT owner_id FROM card WHERE project_id = ? AND number = ?').get(p.id, number)?.owner_id;
      if (owner && by !== owner || this.store.sql('SELECT state FROM pull WHERE project_id = ? AND number = ?').get(p.id, x.number)?.state === 'refused') continue; // someone else's
      cards.set(number, { is, sha: is === 'open' ? headOf(x) : null, pull: x.number, saved: Date.parse(x.updated_at) || null });
    }
    const before = this.found.get(p.id), same = before && JSON.stringify([...before.cards].sort()) === JSON.stringify([...cards].sort());
    this.found.set(p.id, { at, cards });
    if (!same) this.projects.tell(p.id);
  }
  /** What GitHub had for a card at the last look: 'open', 'draft', 'merged' or 'none'. Undefined if there was no look since the card last moved. */
  on(projectId, c) {
    const last = this.found.get(projectId), is = last?.cards.get(c.number)?.is;
    return is === 'merged' || is === 'open' ? is : last && last.at >= c.changed ? is ?? 'none' : undefined;
  }
  /** The version of a card's work that is waiting to be merged, or null. */
  version(projectId, number) { return this.found.get(projectId)?.cards.get(number)?.sha ?? null; }
  /** The number of the pull request that was counted for a card at the last look, or null. */
  numberOf(projectId, number) { return this.found.get(projectId)?.cards.get(number)?.pull ?? null; }
  merged(projectId, number) { this.found.get(projectId)?.cards.set(number, { ...this.found.get(projectId).cards.get(number), is: 'merged', sha: null }); }
  /** Where a card's work is on GitHub, and when it last changed there. */
  pageOf(projectId, c) {
    const x = this.on(projectId, c) && this.found.get(projectId)?.cards.get(c.number), at = x && Number.isSafeInteger(x.pull) && REPO.exec(this.store.sql('SELECT repo FROM project WHERE id = ?').get(projectId)?.repo ?? '');
    return at ? { url: `https://github.com/${at[1]}/${at[2]}/pull/${x.pull}`, at: x.saved, version: x.sha ?? null } : null;
  }
  async list(p, owner, name, which = 'state=all&sort=updated&direction=desc') {
    const now = this.store.now(), res = await this.get(`https://api.github.com/repos/${owner}/${name}/pulls?${which}&per_page=100`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'shared-office' }, signal: AbortSignal.timeout(10_000), redirect: 'error' });
    if (res.status === 404) this.rest.set(p.id, now + 60 * 60_000); // private, or not there
    if (res.status === 403 || res.status === 429) this.quietUntil = now + 20 * 60_000;
    const pulls = res.ok ? await res.json() : null;
    return Array.isArray(pulls) ? pulls.filter((x) => Number.isSafeInteger(x?.number) && LOGIN.test(String(x.user?.login ?? '').toLowerCase())) : null;
  }

  /** The pull request for a card: what its author says, and the changes themselves. Null if it isn't clear which one it is. */
  async work(cardId) {
    const card = this.store.sql('SELECT * FROM card WHERE id = ?').get(cardId), p = card && this.store.sql('SELECT id, name, repo FROM project WHERE id = ?').get(card.project_id), [, owner, name] = REPO.exec(p?.repo ?? '') ?? [];
    if (!name) return null;
    const by = (x) => this.store.sql('SELECT member_id FROM github WHERE login = ?').get(x.user.login.toLowerCase())?.member_id ?? null;
    const all = (await this.list(p, owner, name) ?? []).filter((x) => cardNumber(x) === card.number && (x.state !== 'closed' || x.merged_at) && this.store.sql('SELECT state FROM pull WHERE project_id = ? AND number = ?').get(p.id, x.number)?.state !== 'refused');
    const pull = all.find((x) => by(x) === card.owner_id); // anyone can open one with the card's number in it, so only its owner's counts
    if (!pull) return null;
    const url = `https://github.com/${owner}/${name}/pull/${pull.number}`, res = await this.get(`${url}.diff`, { headers: { 'User-Agent': 'shared-office' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const diff = await res.text();
    // Merging is only for work that goes where the project keeps its newest version.
    const base = pull.base ?? {}, head = headOf(pull), fits = head !== null && Boolean(base.ref) && base.ref === base.repo?.default_branch;
    return { url, base: String(base.ref ?? 'version').replace(/[^\w./-]/g, '').slice(0, 60), tests: pull.merged_at || pull.draft === true ? null : await this.tests(url, head), sha: fits ? head : null, draft: pull.draft === true, merged: Boolean(pull.merged_at), login: pull.user.login, about: inTheirWords(pull.body), cut: diff.length > MOST, files: filesIn(diff), diff: diff.length > MOST ? `${diff.slice(0, MOST)}\n(The rest was cut off here. Say that you haven't seen all of it.)` : diff };
  }

  async seen(p, address, pull) {
    const number = cardNumber(pull), login = String(pull.user?.login ?? '').toLowerCase();
    if (number === null) return;
    const before = this.store.sql('SELECT * FROM pull WHERE project_id = ? AND number = ?').get(p.id, pull.number);
    // Work that goes back to a draft, to fix something, can become ready again.
    if (pull.draft !== false) { if (before?.state === 'done') this.store.sql('DELETE FROM pull WHERE id = ?').run(before.id); return; }
    if (before) return;
    const find = () => this.store.sql("SELECT * FROM card WHERE project_id = ? AND number = ? AND state = 'doing' AND owner_id IS NOT NULL").get(p.id, number);
    const mine = find(), known = this.store.sql('SELECT member_id FROM github WHERE login = ?').get(login)?.member_id ?? null;
    if (!mine) return;
    // A stranger's. Nobody is asked about it once the card's owner has a GitHub name here, and only about one at a time before that.
    if (known === null && (this.store.sql('SELECT 1 FROM github WHERE member_id = ?').get(mine.owner_id) || this.store.sql("SELECT 1 FROM pull WHERE card_id = ? AND state = 'asked'").get(mine.id))) return;
    const url = `${address}/pull/${pull.number}`, sha = headOf(pull), key = `${url}@${sha}`, how = await this.tests(url, sha);
    const card = find(), me = card && this.store.member(card.owner_id); // it may have moved while GitHub answered
    if (!me) return;
    if (!this.since.has(key)) this.since.set(key, this.store.now());
    if (how === 'running' && this.store.now() - this.since.get(key) < TESTS_WITHIN) return; // it looks again soon
    if (how === 'failed' && known === me.id) { // for its owner to fix, before anyone else spends time on it
      if (!this.failed.has(key)) { this.failed.add(key); this.tell(me, `Your work for "${card.title}" is marked ready, but its tests failed on GitHub. Tell your agent to fix it. When they pass, I move the card by myself.\n${url}/checks`); }
      return;
    }
    const state = known === null ? 'asked' : known === me.id ? 'done' : 'refused';
    const { lastInsertRowid: id } = this.store.sql('INSERT INTO pull (project_id, number, card_id, member_id, login, url, state) VALUES (?, ?, ?, ?, ?, ?, ?)').run(p.id, pull.number, card.id, me.id, login, url, state);
    if (state === 'done') return void this.ready(me, card, url);
    if (state === 'asked') this.tell(me, `Is this your work for "${card.title}" in ${p.name}?\n\n${cleanText(pull.title, 120)}\nby ${login} on GitHub\n${url}\n\nOnly say yes if ${login} is your own GitHub name. Then I'll know your work by myself from now on.`, [["Yes, it's mine", `pull:yes:${id}`], ["No, it isn't", `pull:no:${id}`]]);
  }
  /** To whoever made the work. `decides` says whether it's up to them, or the others were asked. */
  readyText(card, url) { return this.decides(card.id) ? `"${card.title}" is finished. Claude reads it on your computer first. Then I ask you if it can be added.\n${url}` : `"${card.title}" is finished, so I asked the others to check it.\n${url}`; }
  ready(me, card, url) {
    this.projects.changeCard(me, card.id, { action: 'ready' });
    this.tell(me, this.readyText(card, url));
  }

  /** How the project's own tests went for exactly this version: passed, failed, running, waiting (someone has to allow them), none, or unknown. */
  async tests(url, sha) {
    const [, repo] = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/\d+$/.exec(url) ?? [];
    return this.testsOf(repo, sha);
  }
  /** `event` is what started them: 'pull_request' for work that isn't in yet, 'push' for what is. */
  async testsOf(repo, sha, event = 'pull_request') {
    if (!repo || !sha || this.store.now() < this.quietUntil) return 'unknown';
    try {
      const res = await this.get(`https://api.github.com/repos/${repo}/actions/runs?head_sha=${sha}&event=${event}&per_page=50`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'shared-office' }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return 'unknown';
      const newest = new Map(); // one for each set of tests, because a set can run more than once
      for (const r of (await res.json()).workflow_runs ?? []) if (r.head_sha === sha && r.event === event && !(newest.get(r.workflow_id)?.id > r.id)) newest.set(r.workflow_id, r);
      const all = [...newest.values()], has = (...ends) => all.some((r) => ends.includes(r.conclusion));
      if (!all.length) return 'none';
      if (has('failure', 'timed_out', 'startup_failure', 'cancelled', 'stale')) return 'failed';
      if (has('action_required')) return 'waiting';
      if (all.some((r) => r.status !== 'completed')) return 'running';
      return has('success') ? 'passed' : 'none';
    } catch { return 'unknown'; }
  }

  /** Whoever runs the office, in projects they lead (it's their key), and there also whoever has the card, unless the lead turned that off. What they may merge is decided in jobs.js. */
  canMerge(me, project, card = null) {
    const lead = this.key && watched(project.repo) && project.lead_id !== null ? this.store.member(project.lead_id) : null;
    return lead?.role === 'admin' && lead.removed === null && (lead.id === me.id || project.lead_only !== 1 && card !== null && card.owner_id === me.id);
  }
  /** Merges exactly this version, or nothing. Says how it went in one word. */
  async merge({ url, sha }, tries = 3) {
    const [, owner, name, number] = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)$/.exec(url);
    let res;
    try {
      res = await this.get(`https://api.github.com/repos/${owner}/${name}/pulls/${number}/merge`, {
        method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(20_000), body: JSON.stringify({ sha, merge_method: 'merge' }),
        headers: { Authorization: `Bearer ${this.key}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'shared-office' },
      });
    } catch { return 'silent'; }
    if (res.status === 405) { // it clashes, or GitHub hasn't caught up with the last merge yet
      const why = String((await res.json?.().catch(() => null))?.message ?? '');
      if (/base branch was modified/i.test(why)) { if (tries < 2) return 'again'; await new Promise((done) => setTimeout(done, this.catchUp ?? 2500)); return this.merge({ url, sha }, tries - 1); }
      const now = await this.get(`https://api.github.com/repos/${owner}/${name}/pulls/${number}`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'shared-office' }, signal: AbortSignal.timeout(10_000), redirect: 'error' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (now?.mergeable === true || now?.mergeable === null) return 'again';
    }
    return res.ok ? 'merged' : { 401: 'expired', 403: 'refused', 404: 'refused', 405: 'clash', 409: 'changed' }[res.status] ?? 'silent';
  }
  /** Something public about a repo, without the key. Null if it isn't there. */
  async read(path) {
    const res = await this.get(`https://api.github.com/repos/${path}`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'shared-office' }, signal: AbortSignal.timeout(15_000), redirect: 'error' });
    if (res.status === 403 || res.status === 429) this.quietUntil = this.store.now() + 20 * 60_000;
    return res.ok ? res.json() : null;
  }
  /** Merges exactly this version into another branch. Says how it went in one word, like `merge`. */
  async mergeInto(repo, { base, head, message }) {
    try {
      const res = await this.get(`https://api.github.com/repos/${repo}/merges`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000), body: JSON.stringify({ base, head, commit_message: message }),
        headers: { Authorization: `Bearer ${this.key}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'shared-office' },
      });
      return res.ok ? 'merged' : { 401: 'expired', 403: 'refused', 404: 'refused', 409: 'clash', 422: 'refused' }[res.status] ?? 'silent';
    } catch { return 'silent'; }
  }
  /** Whether the key works for the projects its owner leads. It asks to merge a version that can't exist, so nothing is ever merged. */
  async tryKey() {
    const mine = this.store.admins().flatMap((me) => this.store.sql('SELECT id, name, repo, lead_id FROM project WHERE closed IS NULL AND lead_id = ?').all(me.id)).filter((p) => watched(p.repo)), bad = [];
    for (const p of mine) {
      const [, owner, name] = REPO.exec(p.repo), [newest] = await this.list(p, owner, name, 'state=all') ?? [];
      if (!newest) continue;
      const said = await this.merge({ url: `https://github.com/${owner}/${name}/pull/${newest.number}`, sha: '0'.repeat(40) });
      if (said === 'expired') return "GitHub doesn't accept the key.";
      if (said === 'refused') bad.push(p.name);
    }
    return bad.length ? `The key can't merge into ${bad.join(' or ')}.` : null;
  }
  /** Work that was checked but never merged. */
  async unmerged(me) {
    const found = [];
    for (const c of this.store.sql("SELECT c.id, c.title, p.name AS project FROM card c JOIN project p ON p.id = c.project_id WHERE c.state = 'done' AND c.owner_id IS NOT NULL AND p.closed IS NULL AND p.lead_id = ? ORDER BY c.changed DESC LIMIT 5").all(me.id)) {
      const work = await this.work(c.id);
      if (work?.sha && !work.merged && !work.draft) found.push({ ...c, work });
    }
    return found.reverse();
  }

  /** Their answer. Returns what to show, or null if it was already answered. */
  answer(me, id, yes) {
    const row = this.store.sql("SELECT * FROM pull WHERE id = ? AND member_id = ? AND state = 'asked'").get(id, me.id);
    if (!row) return null;
    this.store.sql('UPDATE pull SET state = ? WHERE id = ?').run(yes ? 'done' : 'refused', id);
    if (!yes) return "OK, I'll ignore that one. If you don't know who made it, don't open or run it.";
    this.store.sql('INSERT INTO github (login, member_id) VALUES (?, ?) ON CONFLICT (login) DO NOTHING').run(row.login, me.id);
    const card = this.store.sql("SELECT * FROM card WHERE id = ? AND owner_id = ? AND state = 'doing'").get(row.card_id, me.id);
    if (!card) return "Thanks. That card has already moved, so I left it where it is. I'll know your work next time.";
    this.projects.changeCard(me, card.id, { action: 'ready' });
    return `Thanks. ${this.readyText(card, row.url)}`;
  }
}
