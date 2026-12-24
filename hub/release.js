// Asks whoever leads a project to release a new version when it's ready, so nobody has to think of it.
//
// This is for projects that keep finished work apart from what people use: GitHub shows a branch such as `test` first, and there is also a `main` or `master`.
// Where everything goes straight into `main`, there is nothing to release.
//
//   - It's ready when nobody has a card in progress, no card that builds on the new work is left, and the project's own tests passed.
//     When things have been still for a day, it asks anyway, and says what is left for the next one.
//   - One tap releases exactly the version they were shown. Nothing is ever released without that tap.
//   - Then the group hears about it, if everybody there is in the project.
import { comesAfter } from './next.js';
import { REPO } from './pulls.js';
import { releaseFailedText, releaseOutText, releaseText, releasedText, testsBrokenText } from './setup.js';
import { OfficeError, cleanText } from './store.js';

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, SETTLE = 5 * MINUTE, AGAIN = 3 * DAY, OUT = ['main', 'master'];

export class Releases {
  constructor({ store, projects, pulls, tell, post = async () => {}, log = () => {} }) { Object.assign(this, { store, projects, pulls, tell, post, log, going: new Set(), looking: false }); }

  /** What is known about a project's next version: { is: 'asked' | 'no' | 'released' | 'none' | 'broken', sha, at, ... } */
  state(id) { return JSON.parse(this.store.setting(`release:${id}`) ?? '{}'); }
  keep(id, state) { this.store.setSetting(`release:${id}`, JSON.stringify(state)); }

  cards(p) { return this.store.sql('SELECT * FROM card WHERE project_id = ? ORDER BY number').all(p.id); }
  busy(p, c) { return ['doing', 'checking'].includes(c.state) || c.state === 'done' && this.pulls.on(p.id, c) === 'open'; }
  /** Cards that belong with what is new: somebody has them, or they build on it. */
  left(p, cards, out = 0) {
    const fresh = new Set(cards.filter((c) => c.state === 'done' && c.changed > out).map((c) => c.number));
    return cards.filter((c) => this.busy(p, c) || c.state === 'todo' && comesAfter(c.note).some((n) => fresh.has(n)));
  }

  /** Looks at GitHub for at most one project, and only when something about it is new or a day has gone by. */
  async look() {
    const now = this.store.now();
    if (this.looking || now < this.pulls.quietUntil) return;
    for (const p of this.store.sql('SELECT * FROM project WHERE closed IS NULL AND lead_id IS NOT NULL ORDER BY id').all()) {
      if (!REPO.test(p.repo ?? '')) continue;
      const s = this.state(p.id), cards = this.cards(p), newest = Math.max(0, ...cards.filter((c) => c.state === 'done').map((c) => c.changed)), left = this.left(p, cards, s.out);
      const quiet = now - (s.checked ?? 0) >= DAY, due = newest > 0 && now - newest >= SETTLE && (left.length ? quiet && now - newest >= DAY : quiet || newest > (s.seen ?? 0));
      if (!(due || s.again && now >= s.again && !left.length)) continue;
      this.looking = true;
      const next = { ...s, seen: newest, checked: now, again: null }, later = () => this.keep(p.id, { ...next, again: now + 30 * MINUTE }); // GitHub didn't answer
      try { if (await this.check(p, next, left) === null) later(); } catch (error) { later(); throw error; } finally { this.looking = false; }
      return;
    }
  }
  async check(p, s, left) {
    const [, owner, name] = REPO.exec(p.repo), now = this.store.now(), nothing = () => this.keep(p.id, { ...s, is: 'none', sha: null, out: now, items: [], left: [] });
    this.keep(p.id, s);
    const list = await this.pulls.list(p, owner, name, 'state=closed&sort=updated&direction=desc'), merged = (list ?? []).filter((x) => x.merged_at), repo = merged[0]?.base?.repo, branch = String(repo?.default_branch ?? '');
    if (!list) return null;
    if (!/^[\w./-]{1,100}$/.test(branch) || OUT.includes(branch)) return;
    const sha = (await this.pulls.read(`${owner}/${name}/branches/${branch}`))?.commit?.sha;
    if (!/^[a-f0-9]{40}$/.test(sha ?? '')) return null;
    if (s.sha === sha && (['asked', 'broken'].includes(s.is) || s.is === 'no' && now - s.at < AGAIN)) return;
    let base = null, more = null;
    for (const b of OUT) if (!more) { base = b; more = await this.pulls.read(`${owner}/${name}/compare/${b}...${sha}`); }
    if (!more) return;
    if (!(more.ahead_by > 0)) return nothing();
    const tests = await this.pulls.testsOf(`${owner}/${name}`, sha, 'push'), tries = s.trying === sha ? (s.tries ?? 0) + 1 : 1;
    if (!['passed', 'none', 'failed'].includes(tests)) return this.keep(p.id, { ...s, trying: sha, tries, again: now + (tries < 10 ? 2 : 60) * MINUTE });
    const inIt = new Set((more.commits ?? []).map((c) => c.sha)), home = /^https:\/\/[^\s"<>]{4,200}$/.test(repo.homepage ?? '') ? repo.homepage : repo.has_pages === true ? `https://${owner.toLowerCase()}.github.io/${name.toLowerCase() === `${owner.toLowerCase()}.github.io` ? '' : `${name}/`}` : null;
    const items = merged.filter((x) => x.base?.ref === branch && inIt.has(x.merge_commit_sha)).sort((a, b) => Date.parse(a.merged_at) - Date.parse(b.merged_at)).map((x) => cleanText(String(x.title ?? '').replace(/^card\s+#?\d{1,4}\s*[:.-]?\s*/i, ''), 100)).filter(Boolean);
    const next = { seen: s.seen, checked: s.checked, out: s.out, is: tests === 'failed' ? 'broken' : 'asked', at: now, sha, base, branch, page: home, tests, count: more.ahead_by, items: items.slice(-30), left: left.map((c) => c.title).slice(0, 5) }, me = this.store.member(p.lead_id);
    this.keep(p.id, next);
    if (!me) return;
    const hour = new Date(now).getUTCHours(), quiet = hour >= 6 && hour < 14;
    if (tests === 'failed') return void this.tell(me, testsBrokenText({ project: p.name, url: `https://github.com/${owner}/${name}/actions` }), undefined, { quiet });
    this.log(`A new version of ${p.name} is ready to release.`);
    this.tell(me, ...this.ask(me, p), { quiet });
  }

  everyone(p) { const inIt = new Set(this.projects.people(p.id).map((m) => m.id)); return this.store.members().every((m) => inIt.has(m.id)); }
  ask(me, p) {
    const s = this.state(p.id), can = this.pulls.canMerge(me, p), url = `${p.repo.replace(/(\.git)?\/?$/, '')}/compare/${s.base}...${s.branch}`;
    return [releaseText({ ...s, project: p.name, url, can, group: this.everyone(p) }), can ? [['Release it', `release:${s.sha}:${p.id}`], ['Not yet', `release:no:${p.id}`]] : undefined];
  }
  /** Versions this person hasn't answered about yet. */
  waitingFor(me) { return this.store.sql('SELECT * FROM project WHERE closed IS NULL AND lead_id = ? ORDER BY id').all(me.id).filter((p) => this.state(p.id).is === 'asked').map((p) => ({ ...p, changed: this.state(p.id).at })); }

  led(me, id) { const p = this.projects.project(me, id); if (p.lead_id !== me.id) throw new OfficeError('Only whoever leads the project can release it.'); return p; }
  later(me, id) { const p = this.led(me, id), s = this.state(id); if (s.is === 'asked') this.keep(p.id, { ...s, is: 'no', at: this.store.now() }); }
  /** Puts exactly the version they were shown where everybody uses it. Returns { over, text }. `over` means the button is finished with. */
  async release(me, id, shown) {
    const p = this.led(me, id), s = this.state(id), [, owner, name] = REPO.exec(p.repo ?? '') ?? [];
    if (!name || !this.pulls.canMerge(me, p)) throw new OfficeError("I can't release that one for you. Do it on GitHub instead.");
    if (s.is === 'released' || s.is === 'none') return { over: true, text: `That version of ${p.name} is out already.` };
    if (s.sha !== shown || !['asked', 'no'].includes(s.is)) return { over: true, text: `There's something newer in ${p.name} since then. I ask you again when it's ready.` };
    if (this.going.has(id)) throw new OfficeError("I'm already releasing it.");
    this.going.add(id);
    try {
      const how = await this.pulls.mergeInto(`${owner}/${name}`, { base: s.base, head: s.sha, message: `Release ${p.name}` });
      if (how !== 'merged') return { text: releaseFailedText({ project: p.name, how, url: `https://github.com/${owner}/${name}/compare/${s.base}...${s.branch}` }) };
      this.keep(id, { ...this.state(id), is: 'released', at: this.store.now(), out: this.store.now(), items: [], left: [] });
      this.log(`${me.name} released a new version of ${p.name}.`);
      const group = this.everyone(p) && await this.post(releaseOutText({ ...s, project: p.name, repo: p.repo })).then((sent) => sent === true, () => false);
      return { over: true, text: releasedText({ project: p.name, page: s.page, group }) };
    } finally { this.going.delete(id); }
  }
}
