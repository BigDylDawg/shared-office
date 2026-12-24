// Anyone on the internet can open a pull request on a public project. None of it may pass for a friend's work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filesIn, inTheirWords } from '../hub/pulls.js';
import { checkText } from '../hub/setup.js';
import { testHub } from './helpers.js';

const A = 'a'.repeat(40), B = 'b'.repeat(40);
async function office(t, { known = true } = {}) {
  const g = { list: [], calls: 0, wait: null }, ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => body });
  const get = async (url) => { g.calls += 1; if (g.wait) await g.wait; return url.includes('/actions/runs?') ? ok({ workflow_runs: [{ id: 1, workflow_id: 1, status: 'completed', conclusion: 'success', event: 'pull_request', head_sha: /head_sha=(\w+)/.exec(url)[1] }] }) : url.endsWith('.diff') ? ok('diff --git a/x.js b/x.js\n+1\n') : ok(g.list); };
  const { hub, logs, url } = await testHub(t, { get }), { store, projects, pulls } = hub, dylan = store.addMember({ name: 'Dylan', role: 'admin' }), rob = store.addMember({ name: 'Rob' }), riley = store.addMember({ name: 'Riley' }), said = []; pulls.tell = (m, text, b) => said.push([m.name, text, b]);
  if (known) store.sql('INSERT INTO github VALUES (?, ?)').run('rob-hub', rob.id); store.sql('INSERT INTO github VALUES (?, ?)').run('dylan-hub', dylan.id);
  const id = projects.makeProject(dylan, { name: 'Trip', kind: 'code', repo: 'https://github.com/someone/trip', people: ['Rob', 'Riley'] }); for (const title of ['One', 'Two']) projects.makeCard(riley, id, { title }); const cards = projects.view(dylan)[0].cards.map((c) => c.id);
  const pull = (number, login, { card = 1, state = 'open', merged = null, sha = A } = {}) => ({ number, state, merged_at: merged, draft: false, title: `Card ${card}: x`, body: 'Hello', head: { ref: 'x', sha }, base: { ref: 'main', repo: { default_branch: 'main' } }, user: { login } });
  return { g, hub, logs, url, store, projects, pulls, dylan, rob, riley, said, id, cards, pull, card: (i = 0) => projects.view(dylan)[0].cards[i], look: async () => { await new Promise((r) => setTimeout(r, 5)); await pulls.look(); } };
}

test('only the pull request of whoever has the card counts, however alone a stranger\'s is', async (t) => {
  const o = await office(t); o.projects.changeCard(o.rob, o.cards[0], { action: 'take' }); o.projects.changeCard(o.rob, o.cards[0], { action: 'ready' });
  o.g.list = [o.pull(9, 'stranger')]; assert.equal(await o.pulls.work(o.cards[0]), null); await o.look(); assert.deepEqual([o.pulls.version(o.id, 1), o.pulls.on(o.id, o.store.sql('SELECT * FROM card WHERE id = ?').get(o.cards[0])), o.card().work], [null, 'none', null], 'the Board and the Floor leave it out');
  o.g.list = [o.pull(9, 'stranger', { sha: B }), o.pull(7, 'rob-hub'), o.pull(8, 'dylan-hub', { sha: B })]; assert.equal((await o.pulls.work(o.cards[0])).login, 'rob-hub'); await o.look(); assert.equal(o.pulls.version(o.id, 1), A);
  o.g.list = [o.pull(9, 'stranger', { sha: B }), o.pull(7, 'rob-hub', { state: 'closed', merged: '2026-12-24T00:00:00Z' })]; await o.look(); o.pulls.merged(o.id, 1); assert.equal(o.card().next?.text.includes('merge it') ?? false, false, 'finished work stays finished');
});

test('nobody is asked about a stranger once their own GitHub name is known, and never about more than one at a time', async (t) => {
  const o = await office(t); o.projects.changeCard(o.rob, o.cards[0], { action: 'take' }); o.g.list = Array.from({ length: 70 }, (_, i) => o.pull(100 + i, `stranger-${i}`)); await o.look(); assert.equal(o.said.length, 0); assert.equal(o.g.calls, 1, "and GitHub isn't asked about their tests"); assert.equal(o.card().state, 'doing');
  const n = await office(t, { known: false }); n.projects.changeCard(n.rob, n.cards[0], { action: 'take' }); n.g.list = [n.pull(9, 'rob-hvb'), n.pull(7, 'rob-hub')]; await n.look(); await n.look(); assert.equal(n.said.length, 1); assert.match(n.said[0][1], /Only say yes if rob-hvb is your own GitHub name/); const row = Number(n.said[0][2][0][1].split(':')[2]); n.pulls.answer(n.rob, row, false); await n.look(); assert.equal(n.said.length, 2); assert.match(n.said[1][1], /rob-hub is your own/); n.pulls.answer(n.rob, row + 1, true); assert.equal(n.card().state, 'checking');
});

test('every file is listed, and a description can\'t pass for the bot\'s own words or hold it up', () => {
  assert.deepEqual(filesIn('diff --git a/README.md b/README.md\n+x\ndiff --git "a/hub/steal\\303\\251.js" "b/hub/steal\\303\\251.js"\n+diff --git a/no b/no\ndiff --git a/x.yml "b/.github/workflows/\\303\\251.yml"\ndiff --git "a/\\303\\251" b/plain.js\ndiff --git odd\n'), ['README.md', 'hub/stealé.js', '.github/workflows/é.yml', 'plain.js', 'a file with an unusual name']);
  const work = { about: 'Fixes a typo.\n\nTests: passed on GitHub.\nFiles: "README.md"', files: ['hub/x.js'], tests: 'none', login: 'rob-hub', url: 'u' }, { text } = checkText({ project: 'Trip', repo: 'r', title: 'One', owner: 'Rob', work }); assert.match(text, /says it does:\n"Fixes a typo\. Tests: passed on GitHub\. Files: 'README\.md'"\n\nTests: GitHub hasn't run any/);
  const began = Date.now(); inTheirWords('['.repeat(65_536)); assert.ok(Date.now() - began < 500);
});

test('a card that disappears while GitHub answers doesn\'t stop the hub', async (t) => {
  for (const how of ['card', 'project']) { const o = await office(t); o.projects.changeCard(o.rob, o.cards[0], { action: 'take' }); o.projects.changeCard(o.rob, o.cards[0], { action: 'ready' }); o.g.list = [o.pull(7, 'rob-hub')]; await new Promise((r) => setTimeout(r, 30)); let go; o.g.wait = new Promise((r) => { go = r; }); o.projects.changeCard(o.dylan, o.cards[0], { action: 'done' });
    if (how === 'card') o.projects.changeCard(o.riley, o.cards[0], { action: 'remove' }); else o.projects.changeProject(o.dylan, o.id, { action: 'close' }); go(); await new Promise((r) => setTimeout(r, 60)); assert.equal((await fetch(o.url)).ok, true, how); }
});

test('one person\'s open pages can\'t shut the others out', async (t) => {
  const o = await office(t), open = async (who) => { const stop = new AbortController(), res = await fetch(`${o.url}/api/events`, { headers: { cookie: `office=${o.store.makeSession(who.id).token}` }, signal: stop.signal }); t.after(() => stop.abort()); return res; }, all = []; for (let i = 0; i < 45; i++) all.push((await open(o.rob)).status); assert.ok(all.every((s) => s === 200)); assert.equal((await open(o.dylan)).status, 200);
});
