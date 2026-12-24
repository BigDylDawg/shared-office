// Merging from Telegram, with a stand-in for GitHub. Nothing here reaches the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startHub } from '../hub/main.js';
import { TOKEN, tempFolder, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const REPO = 'https://github.com/someone/bird-war', KEY = `github_pat_${'k'.repeat(40)}`, A = 'a'.repeat(40), B = 'b'.repeat(40);
/** One pull request, for card 1, by Rob. `answer` is what GitHub says to a merge. */
function github() {
  const g = { sha: A, draft: false, merged: false, base: 'test', answer: 200, puts: [], reads: [], runs: [['completed', 'success']], file: 'x.js' };
  g.get = async (url, o = {}) => {
    if (o.method === 'PUT') {
      g.puts.push({ url, sha: JSON.parse(o.body).sha, key: o.headers.Authorization });
      if (g.answer === 'silent') throw new Error('timeout');
      const status = g.answer !== 200 ? g.answer : g.merged ? 405 : JSON.parse(o.body).sha !== g.sha ? 409 : 200;
      if (status === 200) g.merged = true;
      return { ok: status === 200, status };
    }
    g.reads.push(o.headers?.Authorization);
    if (url.includes('/actions/runs?')) { if (!g.runs) return { ok: false, status: 500 }; return { ok: true, status: 200, json: async () => ({ workflow_runs: g.runs.map(([status, conclusion, workflow_id = 1, more = {}], i) => ({ id: 100 - i, workflow_id, status, conclusion, event: 'pull_request', head_sha: g.sha, ...more })) }) }; }
    if (url.endsWith('.diff')) return { ok: true, status: 200, text: async () => `diff --git a/${g.file} b/${g.file}\n+1\n` };
    return { ok: true, status: 200, json: async () => [{ number: 7, state: g.merged ? 'closed' : 'open', merged_at: g.merged ? '2026-12-24T00:00:00Z' : null, draft: g.draft, title: 'x', body: 'It works.', head: { ref: 'card-1-one', sha: g.sha }, base: { ref: g.base, repo: { default_branch: 'test' } }, user: { login: 'rob-hub' } }] };
  };
  return g;
}
async function office(t, { key = KEY } = {}) {
  const g = github(), tg = await fakeTelegram(t), { hub, logs, folder } = await testHub(t, { token: TOKEN, telegramBase: tg.base, mergeKey: key, get: (...a) => g.get(...a) }); await until(() => logs.some((l) => l.includes(key ? 'GitHub key:' : 'listening')));
  const { store, projects } = hub, [dylan, rob, riley] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Riley', 30]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) })); store.sql('INSERT INTO github VALUES (?, ?)').run('rob-hub', rob.id);
  const id = projects.makeProject(dylan, { name: 'Bird War', kind: 'code', repo: REPO, people: ['Rob', 'Riley'] }); projects.makeCard(dylan, id, { title: 'One' });
  const card = projects.view(dylan)[0].cards[0].id, state = () => projects.view(dylan)[0].cards[0].state;
  const buttons = (m) => (m.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data), sent = async (who) => { await tg.settled(); return tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === who); }, last = async (who) => (await sent(who)).at(-1);
  const press = async (who, data) => { tg.press(tg.person(who, 'x'), data); await tg.settled(); await new Promise((r) => setTimeout(r, 60)); return last(who); };
  const ready = async () => { projects.changeCard(rob, card, { action: 'take' }); projects.changeCard(rob, card, { action: 'ready' }); for (const who of [10, 30]) await until(async () => (await sent(who)).some((m) => m.text.includes('ready to check in'))); };
  return { g, tg, hub, logs, folder, store, projects, dylan, rob, riley, id, card, state, buttons, last, sent, press, ready };
}

test('one tap calls the card good and merges exactly what was shown', async (t) => {
  const o = await office(t), tap = `merge:${A}:${o.card}`; await o.ready();
  assert.deepEqual(o.buttons(await o.last(10)), [`send:check:${o.card}`, tap, `not-yet:card:${o.card}`]); assert.deepEqual(o.buttons(await o.last(30)), [`send:check:${o.card}`, `done:${A}:${o.card}`, `not-yet:card:${o.card}`], 'Riley can only say it looks good');
  const before = (await o.sent(10)).length; assert.equal((await o.press(10, tap)).text, 'Merged. "One" is now part of Bird War.');
  assert.deepEqual(o.g.puts, [{ url: 'https://api.github.com/repos/someone/bird-war/pulls/7/merge', sha: A, key: `Bearer ${KEY}` }]); assert.ok(o.g.reads.every((x) => x === undefined), 'the key is for merging only');
  assert.equal(o.state(), 'done'); assert.match((await o.last(20)).text, /^Dylan checked "One" in Bird War, and it looks good\. It's done and merged\.$/); assert.equal((await o.sent(10)).length, before + 1, 'and nothing asks Dylan to merge it again');
  assert.match((await o.press(10, tap)).text, /already merged/); assert.equal(o.g.puts.length, 1); assert.ok(!o.logs.join('\n').includes(KEY));
});

test('work that changed after it was shown is not merged, and is shown again', async (t) => {
  const o = await office(t); await o.ready(); o.g.sha = B; await o.press(10, `merge:${A}:${o.card}`);
  assert.equal(o.g.puts.length, 0); assert.equal(o.state(), 'checking'); const two = (await o.sent(10)).slice(-2); assert.match(two.map((m) => m.text).join('\n'), /changed after I showed it to you/); assert.ok(two.some((m) => o.buttons(m).includes(`merge:${B}:${o.card}`)));
  o.g.answer = 409; await o.press(10, `merge:${B}:${o.card}`); assert.equal(o.state(), 'checking', 'GitHub has the last word'); o.g.answer = 200; o.g.draft = true; await o.press(10, `merge:${B}:${o.card}`); assert.equal(o.g.merged, false); assert.equal(o.state(), 'checking');
});

test('the project\'s own tests decide if there is anything to merge', async (t) => {
  const o = await office(t), tap = `merge:${A}:${o.card}`, url = 'https://github.com/someone/bird-war/pull/7', how = async (...runs) => { o.g.runs = runs; return o.hub.pulls.tests(url, A); };
  assert.equal(await how(), 'none'); assert.equal(await how(['completed', 'success']), 'passed'); assert.equal(await how(['in_progress', null]), 'running'); assert.equal(await how(['completed', 'action_required']), 'waiting'); assert.equal(await how(['completed', 'skipped']), 'none');
  assert.equal(await how(['completed', 'success'], ['completed', 'failure', 2]), 'failed', 'one bad set is enough'); assert.equal(await how(['completed', 'success'], ['completed', 'failure']), 'passed', 'the newest run of a set counts'); assert.equal(await how(['completed', 'success', 1, { head_sha: B }]), 'none', 'another version'); assert.equal(await how(['completed', 'success', 1, { event: 'push' }]), 'none');
  o.g.runs = null; assert.equal(await o.hub.pulls.tests(url, A), 'unknown');
  o.g.runs = [['completed', 'success']]; await o.ready(); assert.match((await o.last(10)).text, /Tests: passed on GitHub\.\nFiles: x\.js/);
  for (const [runs, words] of [[[['completed', 'failure']], /tests failed on GitHub\. So I didn't merge/], [[['queued', null]], /still running/], [[['completed', 'action_required']], /press Approve and run/], [null, /can't see how the tests went/]]) { o.g.runs = runs; assert.match((await o.press(10, tap)).text, words); assert.equal(o.state(), 'checking'); } assert.equal(o.g.puts.length, 0);
  o.g.runs = [['completed', 'failure']]; assert.match((await o.press(30, `done:card:${o.card}`)).text, /tests for "One" failed/); assert.equal(o.state(), 'checking'); await o.press(10, `not-yet:card:${o.card}`); o.projects.changeCard(o.rob, o.card, { action: 'ready' }); await until(async () => (await o.last(10)).text.includes('Tests: failed')); assert.deepEqual(o.buttons(await o.last(10)), [`send:check:${o.card}`, `not-yet:card:${o.card}`]);
  o.g.runs = [['completed', 'success']]; o.g.file = '.github/workflows/test.yml'; await o.press(10, `not-yet:card:${o.card}`); o.projects.changeCard(o.rob, o.card, { action: 'ready' }); await until(async () => (await o.last(10)).text.includes('Careful: this work changes how the project runs its tests')); assert.match((await o.press(10, tap)).text, /^Merged/);
});

test('a card moves by itself only when its tests are finished, and its owner hears first if they failed', async (t) => {
  const o = await office(t, { key: null }), { pulls } = o.hub, look = () => pulls.look(); o.projects.changeCard(o.rob, o.card, { action: 'take' });
  const count = async (who) => (await o.sent(who)).length, now = o.store.now; o.g.runs = [['in_progress', null]]; let had = [await count(10), await count(20)]; await look(); assert.equal(o.state(), 'doing'); assert.deepEqual([await count(10), await count(20)], had, 'nobody is bothered yet');
  o.g.runs = [['completed', 'failure']]; await look(); await look(); assert.equal(o.state(), 'doing'); assert.equal(await count(20), had[1] + 1, 'once'); assert.match((await o.last(20)).text, /its tests failed on GitHub/); assert.equal(await count(10), had[0]);
  o.g.sha = B; o.g.runs = [['completed', 'success']]; await look(); assert.equal(o.state(), 'checking'); await until(async () => (await o.last(10)).text.includes('Tests: passed'));
  await o.press(10, `not-yet:card:${o.card}`); o.g.draft = true; await look(); o.g.draft = false; o.g.sha = 'c'.repeat(40); o.g.runs = [['queued', null]]; await look(); assert.equal(o.state(), 'doing'); o.store.now = () => now() + 11 * 60_000; await look(); assert.equal(o.state(), 'checking', 'it does not wait for ever'); o.store.now = now;
});

test('someone else checks it, and Dylan gets one button to merge. Nobody else can use it', async (t) => {
  const o = await office(t), tap = `merge:${A}:${o.card}`; await o.ready();
  assert.match((await o.press(20, tap)).text, /Nobody has approved this version yet/); assert.match((await o.press(30, tap)).text, /can't merge that one for you/); assert.equal(o.g.puts.length, 0);
  const theirs = o.projects.makeProject(o.rob, { name: 'Copy', kind: 'code', repo: REPO, people: ['Riley'] }); o.projects.makeCard(o.rob, theirs, { title: 'Sneaky' }); const mine = o.projects.view(o.rob).find((p) => p.name === 'Copy').cards[0].id; o.projects.changeCard(o.riley, mine, { action: 'take' }); o.projects.changeCard(o.riley, mine, { action: 'ready' }); await o.press(20, `merge:${A}:${mine}`); assert.equal(o.g.puts.length, 0, "leading another project with the same address doesn't lend Rob the key");
  await o.press(30, `done:card:${o.card}`); await until(async () => (await o.last(10)).text.includes('is checked')); const m = await o.last(10); assert.match(m.text, /Tap Merge it/); assert.deepEqual(o.buttons(m), [tap]); assert.match((await o.press(10, tap)).text, /^Merged\./); assert.equal(o.g.merged, true);
  await o.press(10, 'merge:nonsense:1'); await o.press(10, `merge:${A}:999`); assert.equal(o.g.puts.length, 1);
});

test('when a friend says it looks good, whoever made it merges exactly that version', async (t) => {
  const o = await office(t), tap = (sha) => `merge:${sha}:${o.card}`, good = (sha) => `done:${sha}:${o.card}`; await o.ready(); const dylan = (await o.sent(10)).length;
  o.g.sha = B; assert.match((await o.press(30, good(A))).text + (await o.sent(30)).at(-2).text, /changed after I showed it to you/); assert.equal(o.state(), 'checking', 'Riley saw another version'); await o.press(30, good(B)); await until(async () => /is checked/.test((await o.last(20)).text));
  assert.deepEqual(o.buttons(await o.last(20)), [tap(B)]); assert.equal((await o.sent(10)).length, dylan, 'Dylan is left alone'); assert.equal(o.projects.view(o.dylan)[0].cards[0].next?.text ?? 'Waiting for Rob to merge it.', 'Waiting for Rob to merge it.');
  o.g.answer = 401; assert.match((await o.press(20, tap(B))).text, /I've told Dylan/); assert.match((await o.last(10)).text, /^Rob wanted to add "One" to Bird War\. GitHub doesn't accept my key/); o.g.answer = 200;
  o.g.sha = A; assert.match((await o.press(20, tap(B))).text, /changed after it was checked, so I didn't merge it/); assert.equal(o.state(), 'checking'); o.g.sha = B; await o.press(30, good(B)); assert.equal((await o.press(20, tap(B))).text, 'Merged. "One" is now part of Bird War.'); assert.equal(o.g.merged, true);
});

test('when GitHub says no, the card stays and Dylan hears why', async (t) => {
  const o = await office(t), tap = `merge:${A}:${o.card}`; await o.ready();
  for (const [answer, words] of [[401, /doesn't accept my key/], [403, /isn't allowed to merge/], [404, /isn't allowed to merge/], [405, /clashes with something/], [500, /didn't give me a clear answer/], ['silent', /didn't give me a clear answer/]]) { o.g.answer = answer; assert.match((await o.press(10, tap)).text, words); assert.equal(o.state(), 'checking'); }
  o.g.answer = 200; assert.match((await o.press(10, tap)).text, /^Merged\./);
});

test('no merge button without a key, or for work that goes somewhere else', async (t) => {
  const plain = await office(t, { key: null }); await plain.ready(); assert.ok(plain.buttons(await plain.last(10)).includes(`done:${A}:${plain.card}`)); await plain.press(10, `merge:${A}:${plain.card}`); assert.equal(plain.g.puts.length, 0);
  await plain.press(10, `done:card:${plain.card}`); await until(async () => (await plain.last(10)).text.includes('press Merge pull request'));
  const other = await office(t); other.g.base = 'main'; await other.ready(); assert.ok(other.buttons(await other.last(10)).includes(`done:card:${other.card}`)); await other.press(10, `merge:${A}:${other.card}`); assert.equal(other.g.puts.length, 0);
});

test('a new key is tried without merging anything, and brings up what was waiting, once', async (t) => {
  const o = await office(t, { key: null }); await o.ready(); await o.press(10, `done:card:${o.card}`); await o.hub.stop(); o.hub.stop = async () => {}; // the helper would close it a second time
  const start = async (answer) => { o.g.answer = answer; const logs = [], hub = await startHub({ officeName: 'x', host: '127.0.0.1', port: 0, publicUrl: 'http://127.0.0.1', dataFolder: o.folder, token: TOKEN, telegramBase: o.tg.base, mergeKey: KEY, get: (...a) => o.g.get(...a) }, { log: (l) => logs.push(l) }); await until(() => logs.some((l) => l.startsWith('GitHub key:'))); await new Promise((r) => setTimeout(r, 150)); await o.tg.settled(); await hub.stop(); return logs.find((l) => l.startsWith('GitHub key:')); };
  const before = (await o.sent(10)).length; assert.match(await start(401), /doesn't accept the key/); assert.match(await start(403), /can't merge into Bird War/); assert.equal((await o.sent(10)).length, before);
  assert.match(await start(200), /the bot can merge/); assert.ok(o.g.puts.every((p) => p.sha === '0'.repeat(40))); assert.equal(o.g.merged, false);
  const news = (await o.sent(10)).slice(before); assert.match(news[0].text, /^I can merge for you now/); assert.deepEqual(o.buttons(news[1]), [`merge:${A}:${o.card}`]); await start(200); assert.equal((await o.sent(10)).length, before + 2);
});

test('the key goes into .env without showing up anywhere, and only the small kind is taken', { skip: process.platform === 'win32' }, (t) => {
  const top = tempFolder(t), bin = join(top, 'bin'), env = join(top, '.env'), log = join(top, 'log'), root = fileURLToPath(new URL('..', import.meta.url)); mkdirSync(bin); cpSync(join(root, 'manage'), join(top, 'manage')); writeFileSync(log, ''); writeFileSync(join(top, 'says'), 'GitHub key: the bot can merge.\n');
  const first = 'PUBLIC_URL=https://office.tail1234.ts.net\nGITHUB_MERGE_KEY=\nTELEGRAM_BOT_TOKEN=servers-own'; writeFileSync(env, first, { mode: 0o600 });
  for (const [name, text] of [['docker', `echo "$*" >> ${log}; case "$*" in *logs*) cat ${join(top, 'says')} ;; esac`], ['curl', 'exit 0'], ['sleep', 'exit 0']]) { writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${text}\n`); chmodSync(join(bin, name), 0o755); }
  const run = (input, ...args) => { const r = spawnSync('bash', [join(top, 'manage'), 'github', ...args], { input, encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, HOME: top }, timeout: 20_000 }); assert.ok(!(r.stdout + r.stderr).includes('kkkk')); return { code: r.status, out: r.stdout + r.stderr }; };
  assert.match(run(`ghp_${'k'.repeat(36)}\n`).out, /reach everything/); assert.match(run('github_pat_short\n').out, /isn't a whole/); assert.match(run('').out, /isn't a whole/); assert.equal(readFileSync(env, 'utf8'), first); assert.equal(readFileSync(log, 'utf8'), '');
  const good = run(` ${KEY}\r\n`); assert.equal(good.code, 0, good.out); assert.match(good.out, /It works/); assert.equal(readFileSync(env, 'utf8'), `PUBLIC_URL=https://office.tail1234.ts.net\nTELEGRAM_BOT_TOKEN=servers-own\nGITHUB_MERGE_KEY=${KEY}\n`); assert.equal(statSync(env).mode & 0o777, 0o600); assert.ok(!readFileSync(log, 'utf8').includes('kkkk'));
  writeFileSync(join(top, 'says'), "GitHub key: The key can't merge into Bird War.\n"); const no = run(`${KEY}\n`); assert.equal(no.code, 1); assert.match(no.out, /Contents set to Read and write/);
  assert.equal(run('', 'off').code, 0); assert.match(readFileSync(env, 'utf8'), /servers-own\nGITHUB_MERGE_KEY=\n$/);
});
