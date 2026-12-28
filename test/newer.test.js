// Finished work on the office itself that isn't live yet. With stand-ins for GitHub and Telegram.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergedIn, newsIn } from '../hub/newer.js';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const LIVE = 'a'.repeat(40), NEW = 'b'.repeat(40), LATER = 'c'.repeat(40), MINUTE = 60_000, HOUR = 60 * MINUTE;
const pull = (n, title) => ({ commit: { message: `Merge pull request #${n} from someone/card-${n}\n\n${title}` } });
async function office(t, more = {}) {
  let now = Date.UTC(2027, 0, 5, 18);
  const g = { sha: NEW, at: now, tests: 'success', ahead: 4, files: ['hub/public/floor.js', 'README.md'], commits: [{ commit: { message: 'Start card 1: The board' } }, pull(16, 'Card 1: The board opens on the Floor'), pull(17, 'Fix the order of messages')], asked: [] };
  const ok = (body) => ({ ok: true, status: 200, json: async () => body });
  const get = async (url) => {
    if (!url.startsWith('https://api.github.com/repos/Someone/office/')) return { ok: false, status: 404 }; g.asked.push(url.slice(44)); if (g.down) return { ok: false, status: 500 };
    if (url.endsWith('/branches/main')) return ok({ commit: { sha: g.sha, commit: { committer: { date: new Date(g.at).toISOString() } } } });
    if (url.includes('/actions/runs?')) return ok({ workflow_runs: g.tests ? [{ id: 1, workflow_id: 1, status: g.tests === 'running' ? 'in_progress' : 'completed', conclusion: g.tests === 'running' ? null : g.tests, event: 'push', head_sha: g.sha }] : [] });
    return url.endsWith(`/compare/${LIVE}...${g.sha}`) ? ok({ ahead_by: g.ahead, commits: g.commits, files: g.files.map((f) => (typeof f === 'string' ? { filename: f } : f)) }) : { ok: false, status: 404 };
  };
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base, get, commit: LIVE, repo: 'https://github.com/Someone/office', folder: '~/code/office', ...more }); await until(() => logs.some((l) => /listening/.test(l)));
  const { store, newer, jobs } = hub; store.now = () => now; const dylan = store.addMember({ name: 'Dylan', telegramId: 10, role: 'admin' }), rob = store.addMember({ name: 'Rob', telegramId: 20 });
  const texts = async (who) => { await tg.settled(); return tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === who); }, about = async (who = 10) => (await texts(who)).filter((m) => /Finished work on the office|Newer work on the office/.test(m.text));
  return { g, hub, store, newer, jobs, dylan, rob, tg, texts, about, later: async (ms) => { now += ms; await newer.look(); }, time: () => now };
}

test('whoever runs the office hears once what is finished but not live, with the whole command', async (t) => {
  const o = await office(t); await o.later(MINUTE); assert.equal((await o.about()).length, 0, 'it was merged a minute ago, so it may be going live right now'); assert.deepEqual(o.g.asked, ['branches/main']);
  o.g.tests = 'running'; await o.later(16 * MINUTE); assert.equal((await o.about()).length, 0); o.g.tests = 'success'; await o.later(16 * MINUTE); const [m, ...more] = await o.about(); assert.equal(more.length, 0);
  assert.equal(m.text, "Finished work on the office isn't live yet:\n\n- The board opens on the Floor\n- Fix the order of messages\n\nIts tests passed. To put it live, paste this in a terminal on the computer you look after the office from:\ncd ~/code/office && ./manage deploy\nIt may ask for your key's passphrase. Until then, everybody has the version from before.");
  assert.deepEqual(m.entities.map((e) => m.text.slice(e.offset, e.offset + e.length)), ['cd ~/code/office && ./manage deploy']); const asked = o.g.asked.length; await o.later(MINUTE); assert.equal(o.g.asked.length, asked, 'GitHub is left alone in between'); await o.later(5 * HOUR); assert.equal((await o.about()).length, 1, 'once'); assert.equal((await o.about(20)).length, 0, 'nobody else');
  o.tg.write(o.tg.person(10, 'x'), '/waiting'); await until(async () => (await o.about()).length === 2); assert.ok(!(await o.texts(10)).some((x) => /Nothing is waiting/.test(x.text))); assert.deepEqual(o.jobs.mine(o.rob).live, []);
  o.jobs.remind(); await new Promise((r) => setTimeout(r, 80)); assert.match((await o.texts(10)).at(-1).text, /^Finished work on the office isn't live yet:/, 'and it is in the daily reminder');
});

test('newer work soon after waits a few hours, and nothing is said about words, tests, or a version that was taken back', async (t) => {
  const o = await office(t); await o.later(20 * MINUTE); assert.equal((await o.about()).length, 1);
  Object.assign(o.g, { sha: LATER, at: o.time(), commits: [...o.g.commits, pull(18, 'Card 3: More plants')] }); await o.later(20 * MINUTE); assert.equal((await o.about()).length, 1, 'not two in an hour'); assert.match(o.newer.text().text, /More plants/, 'but /waiting has it'); await o.later(3 * HOUR); assert.equal((await o.about()).length, 2); assert.match((await o.about()).at(-1).text, /- More plants/);
  // Taken back with ./manage deploy back: the newest version was live before.
  o.store.setSetting('been_live', JSON.stringify([LIVE, LATER])); o.g.sha = LATER; o.store.setSetting('not_live', '{}'); await o.later(5 * HOUR); assert.equal((await o.about()).length, 2); assert.deepEqual(o.newer.waitingFor(o.dylan), []);
  const p = await office(t); p.g.files = ['docs/HOW_IT_WORKS.md', 'test/newer.test.js', '.github/workflows/test.yml']; await p.later(20 * MINUTE); const asked = p.g.asked.length; await p.later(20 * MINUTE); assert.equal(p.g.asked.length, asked + 1, 'and it is only compared once'); assert.equal((await p.about()).length, 0);
});

test('failing tests are said too, until they pass, and an unknown version asks GitHub nothing', async (t) => {
  const o = await office(t); o.g.tests = 'failure'; await o.later(20 * MINUTE); await o.later(20 * MINUTE); assert.deepEqual((await o.about()).map((m) => m.text), ["Newer work on the office can't go live yet, because its tests fail on GitHub:\nhttps://github.com/Someone/office/actions"]);
  o.g.tests = 'success'; await o.later(4 * HOUR); assert.match((await o.about()).at(-1).text, /^Finished work/); o.g.down = true; await o.later(HOUR); assert.equal((await o.about()).length, 2);
  const p = await office(t, { commit: '$Format:%H$' }); await p.later(20 * MINUTE); assert.deepEqual(p.g.asked, []);
  const q = await office(t, { folder: null }); await q.later(20 * MINUTE); assert.match((await q.about())[0].text, /\ncd shared-office && \.\/manage deploy\n/);
});

test('whoever puts it live sees the news that everybody will get', async (t) => {
  const file = (filename, patch, status = 'added') => ({ filename, patch, status }), files = [file('hub/news/card-3.txt', '@@ -0,0 +1,2 @@\n+Plants grow on the Floor.\n+Click one to water it.'), file('hub/news/card-1.txt', '@@ -1 +1 @@\n-Old\n+Corrected', 'modified'), file('hub/news/notes.md', '+No'), file('hub/bot.js', '+const x = 1;'), {}, null];
  assert.deepEqual(newsIn(files), ['Plants grow on the Floor.', 'Click one to water it.']);
  const o = await office(t); o.g.files = files.slice(0, 1); await o.later(20 * MINUTE); assert.match((await o.about())[0].text, /\n\nIts tests passed\. When it's live, I send everybody this news:\n\n- Plants grow on the Floor\.\n- Click one to water it\.\n\nTo put it live, paste this in a terminal/);
});

test('a version that goes live is finished with, and titles come from the pull requests', async (t) => {
  const o = await office(t); await o.later(20 * MINUTE); assert.equal(o.newer.waitingFor(o.dylan).length, 1);
  const { Newer } = await import('../hub/newer.js'), after = new Newer({ store: o.store, pulls: o.hub.pulls, tell() {}, commit: NEW }); assert.deepEqual(after.waitingFor(o.dylan), []); assert.deepEqual(after.been(), [LIVE, NEW]);
  assert.match(after.repo, /^https:\/\/github\.com\/[\w-]+\/[\w-]+$/, "the office's own address is in package.json");
  assert.deepEqual(mergedIn([pull(1, 'Card 12 - Plants'), { commit: { message: 'Fix the clock (#5)\n\nMore words' } }, { commit: { message: 'Halfway' } }, {}, null]), ['Plants', 'Fix the clock']);
});
