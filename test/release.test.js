// The bot asks whoever leads a project when a new version can go out. With stand-ins for GitHub and Telegram.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const A = 'a'.repeat(40), B = 'b'.repeat(40), MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
async function office(t, { key = `github_pat_${'k'.repeat(40)}`, branch = 'test', base = 'main', people = ['Rob'] } = {}) {
  const g = { sha: A, ahead: 3, tests: 'success', status: 'completed', merges: [], answer: 201, asked: 0, down: false, titles: ['Card 1: The menu', 'Card 2 - The sounds', 'Tidy up'], pages: true };
  const ok = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => '' }), at = (i) => String(i + 1).repeat(40);
  const get = async (url, o = {}) => {
    if (o.method === 'POST') { g.merges.push([url, JSON.parse(o.body), o.headers.Authorization]); return ok({}, g.answer); } if (o.method === 'PUT') return ok({}, 409);
    if (g.down) return ok({}, 500); g.asked++;
    if (url.includes('/branches/')) return url.endsWith(`/branches/${branch}`) ? ok({ commit: { sha: g.sha } }) : ok({}, 404);
    if (url.includes('/compare/')) return url.includes(`/compare/${base}...${g.sha}`) ? ok({ ahead_by: g.ahead, commits: g.titles.map((_, i) => ({ sha: at(i) })) }) : ok({}, 404);
    if (url.includes('/actions/runs?')) return ok({ workflow_runs: g.tests ? [{ id: 1, workflow_id: 1, status: g.status, conclusion: g.tests, event: /event=(\w+)/.exec(url)[1], head_sha: g.sha }] : [] });
    return ok([...g.titles.map((title, i) => ({ number: i + 50, state: 'closed', title, merged_at: new Date(Date.UTC(2026, 0, i + 1)).toISOString(), merge_commit_sha: at(i), user: { login: 'someone' }, head: { ref: 'x', sha: A }, base: { ref: branch, repo: { default_branch: branch, has_pages: g.pages } } })), { number: 99, state: 'closed', title: 'Old news', merged_at: '2025-01-01T00:00:00Z', merge_commit_sha: 'f'.repeat(40), user: { login: 'someone' }, head: {}, base: { ref: branch, repo: { default_branch: branch, has_pages: g.pages } } }].reverse());
  };
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base, get, ...(key ? { mergeKey: key } : {}) }); await until(() => logs.some((l) => /listening/.test(l)));
  const { store, projects, releases, jobs } = hub, [dylan, rob] = [['Dylan', 10, 'admin'], ['Rob', 20]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) })); store.setSetting('telegram_group', '-5');
  let now = Date.UTC(2027, 0, 5, 18); store.now = () => now; const id = projects.makeProject(dylan, { name: 'Trip', kind: 'code', repo: 'https://github.com/Someone/trip', people });
  const texts = async (who) => { await tg.settled(); return tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === who); }, last = async (who) => (await texts(who)).at(-1), buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
  const card = (title, state, note = '') => { const c = projects.makeCard(dylan, id, { title, note }); store.sql('UPDATE card SET state = ?, owner_id = ?, changed = ? WHERE id = ?').run(state, state === 'todo' ? null : rob.id, now, c); return c; }, move = (c, state) => store.sql('UPDATE card SET state = ?, changed = ? WHERE id = ?').run(state, now, c);
  const later = async (ms) => { now += ms; await releases.look(); }, asks = async () => (await texts(10)).filter((m) => /is ready to release/.test(m.text)), press = async (who, data) => { tg.press(tg.person(who, 'x'), data); await tg.settled(); await new Promise((r) => setTimeout(r, 80)); await tg.settled(); return last(who); };
  return { g, hub, store, projects, jobs, releases, dylan, rob, id, texts, last, buttons, card, move, later, asks, press, tg };
}

test('when the last card is in and the tests passed, the lead is asked once, and one tap releases that version', async (t) => {
  const o = await office(t), one = o.card('The menu', 'done'), two = o.card('The sounds', 'doing'); await o.later(6 * MINUTE); assert.equal(o.g.asked, 0, 'somebody is still at work, so GitHub is left alone');
  o.move(two, 'done'); await o.later(MINUTE); assert.equal((await o.asks()).length, 0, 'the tests may not have started'); o.g.status = 'in_progress'; await o.later(5 * MINUTE); assert.equal((await o.asks()).length, 0); o.g.status = 'completed'; await o.later(3 * MINUTE); await o.later(3 * MINUTE); await o.later(DAY + MINUTE);
  const [m, ...more] = await o.asks(); assert.equal(more.length, 0, 'once'); assert.deepEqual(o.buttons(m), [`release:${A}:${o.id}`, `release:no:${o.id}`]);
  assert.equal(m.text, 'A new version of Trip is ready to release.\n\nNew in it:\n- The menu\n- The sounds\n- Tidy up\n\nIts tests passed. Nobody is working on anything else for it.\n\nTap Release it and it goes to https://someone.github.io/trip/, and I tell the group.\n\nEverything that changed: https://github.com/Someone/trip/compare/main...test');
  assert.ok(!(await o.texts(20)).some((x) => /release/.test(x.text))); await o.press(10, 'waiting:all:0'); assert.equal((await o.asks()).length, 2, '/waiting shows it too'); await o.press(20, `release:${A}:${o.id}`); assert.equal(o.g.merges.length, 0, 'only the lead');
  const said = await o.press(10, `release:${A}:${o.id}`); assert.deepEqual(o.g.merges.map(([url, body]) => [url, body]), [['https://api.github.com/repos/Someone/trip/merges', { base: 'main', head: A, commit_message: 'Release Trip' }]]); assert.match(o.g.merges[0][2], /^Bearer github_pat_/);
  assert.equal(said.text, 'The new version of Trip is out. It can take a few minutes to show up at https://someone.github.io/trip/\n\nI told the group.'); assert.match((await o.last(-5)).text, /^Trip has a new version:\n\n- The menu\n- The sounds\n- Tidy up\n\nIt's here, or will be in a few minutes: https:\/\/someone\.github\.io\/trip\/\n\nWant something changed\? Reply to this message\.$/);
  assert.match((await o.press(10, `release:${A}:${o.id}`)).text, /out already/); assert.equal(o.g.merges.length, 1); o.g.ahead = 0; await o.later(DAY + MINUTE); assert.equal((await o.asks()).length, 2, 'nothing new'); assert.deepEqual(o.releases.waitingFor(o.dylan), []);
});

test('not yet, a newer version, cards that build on the new work, and a day without news', async (t) => {
  const o = await office(t); o.card('The menu', 'done'); const next = o.card('Put it together', 'todo', 'After: 1.'); o.card('Something else', 'todo'); await o.later(10 * MINUTE); assert.equal((await o.asks()).length, 0, 'a card that builds on it is left');
  await o.later(DAY); const [m] = await o.asks(); assert.match(m.text, /Its tests passed\. Not in it yet: Put it together\./, 'but it has been still for a day'); assert.equal(o.releases.waitingFor(o.dylan).length, 1); await o.press(10, `release:no:${o.id}`); assert.deepEqual(o.releases.waitingFor(o.dylan), []);
  await o.later(DAY + MINUTE); assert.equal((await o.asks()).length, 1, 'not again tomorrow'); o.move(next, 'done'); o.g.sha = B; await o.later(6 * MINUTE); assert.deepEqual((await o.asks()).map((x) => o.buttons(x)[0]), [`release:${A}:${o.id}`, `release:${B}:${o.id}`]);
  assert.match((await o.press(10, `release:${A}:${o.id}`)).text, /something newer in Trip/); assert.equal(o.g.merges.length, 0); await o.press(10, `release:no:${o.id}`); await o.later(3 * DAY + MINUTE); assert.equal((await o.asks()).length, 3, 'three days later it asks once more');
  o.g.answer = 409; assert.match((await o.press(10, `release:${B}:${o.id}`)).text, /^I couldn't release Trip, and nothing has changed\. The version people use now has changes that clash/); o.g.answer = 201; assert.match((await o.press(10, `release:${B}:${o.id}`)).text, /is out/, 'the button still works after that');
});

test('broken tests are said once, a silent GitHub is asked again, and secrets stay out of the group', async (t) => {
  const o = await office(t, { people: [] }); o.g.tests = 'failure'; o.card('The menu', 'done'); await o.later(6 * MINUTE); await o.later(DAY + MINUTE); assert.equal((await o.texts(10)).filter((m) => /isn't ready to release, because its tests fail/.test(m.text)).length, 1); assert.equal((await o.asks()).length, 0);
  o.g.tests = 'success'; o.g.sha = B; o.card('The fix', 'done'); o.g.down = true; await o.later(6 * MINUTE); o.g.down = false; assert.equal((await o.asks()).length, 0); await o.later(31 * MINUTE); const m = await o.last(10); assert.match(m.text, /Tap Release it and it goes to https:\/\/someone\.github\.io\/trip\/\.\n/); const n = (await o.texts(-5)).length;
  assert.doesNotMatch((await o.press(10, `release:${B}:${o.id}`)).text, /told the group/); assert.equal((await o.texts(-5)).length, n, 'Rob is not in this project');
});

test('without a key there is a link, and a project that works in main has nothing to release', async (t) => {
  const o = await office(t, { key: null, base: 'master' }); o.card('The menu', 'done'); await o.later(6 * MINUTE); const m = await o.last(10); assert.match(m.text, /To release it, open this and press Create pull request, then Merge pull request:\nhttps:\/\/github\.com\/Someone\/trip\/compare\/master\.\.\.test$/); assert.deepEqual(o.buttons(m), []);
  const p = await office(t, { branch: 'main' }); p.card('The menu', 'done'); await p.later(6 * MINUTE); await p.later(DAY + MINUTE); assert.equal((await p.asks()).length, 0); assert.ok(p.g.asked <= 4);
});
