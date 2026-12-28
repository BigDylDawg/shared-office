// Tells whoever runs the office when finished work on the office itself isn't live yet, so nobody has to think of it.
//
// Merging something on GitHub doesn't change the server. Only ./manage deploy does, on the computer of whoever looks after it.
// That leaves its mark in the code it sends (version.js), so the hub knows which version it is and can compare it with `main`.
//
//   - It speaks up when the newest version has been there for a while, its tests passed, and it changes something that runs here.
//   - Once for each version, and not again within a few hours. After that it's in /waiting and the daily reminder until it's live.
//   - A version that was live before and was taken back on purpose isn't brought up again.
//   - It only reads what is public. Nothing here can put anything live.
import { readFileSync } from 'node:fs';
import { isCardNews, newsLines } from './news.js';
import { REPO } from './pulls.js';
import { newerBrokenText, notLiveText } from './setup.js';
import { cleanText } from './store.js';
import { COMMIT } from './version.js';

const MINUTE = 60_000, EVERY = 15 * MINUTE, SETTLE = 15 * MINUTE, APART = 3 * 60 * MINUTE;
const SHA = /^[a-f0-9]{40}$/, RUNS = /^(?:(?:hub|link)\/.+|manage|compose\.yaml|Dockerfile|\.dockerignore|package\.json)$/;

const read = (path) => { try { return readFileSync(new URL(path, import.meta.url), 'utf8'); } catch { return ''; } };
/** Where the office's own code is. A copy of the office that goes its own way changes this line in package.json. */
const ownRepo = () => { try { return JSON.parse(read('../package.json')).repository ?? null; } catch { return null; } };
/** The folder the last deploy came from, so the command can be copied whole. ./manage deploy leaves it here. */
const lastFolder = () => /^[~\w./-]{1,200}$/.exec(read('./from.txt').trim())?.[0] ?? null;

/** What was merged, in the words of its pull requests. */
export function mergedIn(commits) {
  return commits.map((c) => String(c?.commit?.message ?? '')).map((m) => /^Merge pull request #\d+ from [^\n]*\n+([^\n]+)/.exec(m)?.[1] ?? /^([^\n]+?) \(#\d+\)(?:\n|$)/.exec(m)?.[1] ?? '')
    .map((title) => cleanText(title.replace(/^card\s+#?\d{1,4}\s*[:.-]?\s*/i, ''), 100)).filter(Boolean);
}

/** The news it brings, so whoever puts it live sees what everybody will be told. GitHub shows a new file as lines that start with a plus. */
export function newsIn(files) {
  return files.filter((f) => /^hub\/news\//.test(f?.filename) && isCardNews(f.filename.slice(9)) && f.status === 'added')
    .flatMap((f) => newsLines(String(f.patch ?? '').split('\n').filter((l) => l.startsWith('+')).map((l) => l.slice(1)).join('\n')));
}

export class Newer {
  constructor({ store, pulls, tell, commit = COMMIT, repo = ownRepo(), folder = lastFolder(), log = () => {} }) {
    Object.assign(this, { store, pulls, tell, repo, folder, log, commit: SHA.test(commit) ? commit : null, looked: -Infinity, looking: false, nothing: null });
    if (this.commit && !this.been().includes(this.commit)) store.setSetting('been_live', JSON.stringify([...this.been(), this.commit].slice(-50)));
    if (this.been().includes(this.state().sha)) this.keep({});
  }
  been() { return JSON.parse(this.store.setting('been_live') ?? '[]'); }
  /** The newest version that isn't live: { sha, at, items, count, news, broken, told }. `told` is when somebody last heard, about any version. */
  state() { return JSON.parse(this.store.setting('not_live') ?? '{}'); }
  keep(state) { this.store.setSetting('not_live', JSON.stringify(state)); }

  async look() {
    const now = this.store.now(), [, owner, name] = REPO.exec(this.repo ?? '') ?? [];
    if (!this.commit || !name || this.looking || now < this.pulls.quietUntil || now - this.looked < EVERY) return;
    this.looking = true; this.looked = now;
    try { await this.check(`${owner}/${name}`, now); } finally { this.looking = false; }
    this.say(now);
  }
  async check(repo, now) {
    const top = (await this.pulls.read(`${repo}/branches/main`))?.commit, sha = top?.sha, s = this.state();
    if (!SHA.test(sha ?? '') || sha === s.sha && !s.broken || sha === this.nothing) return; // tests that failed can be run again
    if (this.been().includes(sha)) return this.keep({ told: s.told });
    if (now - (Date.parse(top.commit?.committer?.date) || 0) < SETTLE) return; // whoever merged it may be putting it live right now
    const tests = await this.pulls.testsOf(repo, sha, 'push');
    if (!['passed', 'failed'].includes(tests) || sha === s.sha && tests === 'failed') return;
    const more = await this.pulls.read(`${repo}/compare/${this.commit}...${sha}`);
    if (!more) return;
    if (!(more.ahead_by > 0) || !(more.files ?? []).some((f) => RUNS.test(f?.filename))) { this.nothing = sha; return; } // only words or tests changed
    this.keep({ sha, at: now, items: mergedIn(more.commits ?? []).slice(-30), count: more.ahead_by, news: newsIn(more.files ?? []).slice(0, 10), broken: tests === 'failed', told: s.told, said: false });
    this.log('Finished work on the office is not live yet.');
  }
  say(now) {
    const s = this.state(), hour = new Date(now).getUTCHours();
    if (!s.sha || s.said || now - (s.told ?? 0) < APART) return;
    this.keep({ ...s, said: true, told: now });
    for (const me of this.store.admins()) this.tell(me, this.text(), undefined, { quiet: hour >= 6 && hour < 14 }); // no sound at night in the US
  }
  text() { const s = this.state(); return s.broken ? newerBrokenText({ url: `${this.repo}/actions` }) : notLiveText({ ...s, folder: this.folder }); }
  /** For /waiting and the reminders. */
  waitingFor(me) { const s = this.state(); return s.sha && me.role === 'admin' ? [{ ...s, changed: s.at }] : []; }
}
