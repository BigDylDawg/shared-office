// A lead merging their own card, what happens when it clashes, and the daily reminder. With stand-ins for GitHub and Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const A = 'a'.repeat(40), B = 'b'.repeat(40), YES = "I'd approve it. It adds a shop.";
async function office(t, by = 'dylan-hub') {
  const g = { sha: A, draft: false, merged: false, answer: 200, message: 'Pull Request is not mergeable', mergeable: false, runs: 'success', puts: 0, diff: '+1\n' };
  const get = async (url, o = {}) => {
    const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => body });
    if (o.method === 'PUT') { if (JSON.parse(o.body).sha === '0'.repeat(40)) return { ok: false, status: 409, json: async () => ({}) }; g.puts += 1; if (g.answer === 200) g.merged = true; return { ok: g.answer === 200, status: g.answer, json: async () => ({ message: g.message }) }; }
    if (url.includes('/actions/runs?')) return ok({ workflow_runs: g.runs ? [{ id: 1, workflow_id: 1, status: 'completed', conclusion: g.runs, event: 'pull_request', head_sha: g.sha }] : [] });
    if (url.endsWith('.diff')) return ok(g.diff);
    if (/\/pulls\/7$/.test(url)) return ok({ mergeable: g.mergeable });
    return ok([{ number: 7, state: g.merged ? 'closed' : 'open', merged_at: g.merged ? 'x' : null, draft: g.draft, title: 'x', body: 'It works.', head: { ref: 'card-1-one', sha: g.sha }, base: { ref: 'main', repo: { default_branch: 'main' } }, user: { login: by } }]);
  };
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base, mergeKey: `github_pat_${'k'.repeat(40)}`, get, giveUpAfter: 3000 }); await until(() => logs.some((l) => l.includes('GitHub key:')));
  const { store, projects, jobs, floor, pulls } = hub; pulls.catchUp = 10; const [dylan, rob, tess] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Tess', 30]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) }));
  store.sql('INSERT INTO github VALUES (?, ?), (?, ?)').run('dylan-hub', dylan.id, 'rob-hub', rob.id); store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(dylan.id, 'k', 1); const pc = store.computerOf(dylan.id);
  const beat = (reads = true) => { jobs.heard(pc, 'yes', reads, true); floor.report(pc.id, { app: 'open', agents: [{ name: 'Michael', boss: true, role: '', state: 'idle' }] }); }; beat();
  const id = projects.makeProject(dylan, { name: 'Trip page', kind: 'code', repo: 'https://github.com/someone/trip', people: ['Rob', 'Tess'] }); projects.makeCard(dylan, id, { title: 'One' }); const card = projects.view(dylan)[0].cards[0].id;
  const me = by === 'rob-hub' ? rob : dylan; projects.changeCard(me, card, { action: 'take', agent: 'Michael' }); for (const j of jobs.waiting.get(pc.id) ?? []) jobs.answer(pc.id, j.id, 'given');
  const now = () => projects.view(dylan)[0].cards[0], texts = async (who) => { await tg.settled(); return tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === who); }, last = async (who = 10) => (await texts(who)).at(-1), buttons = (m) => (m.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
  const look = async () => { await pulls.look(); await new Promise((r) => setTimeout(r, 40)); return jobs.next(pc.id); }, press = async (who, data) => { tg.press(tg.person(who, 'x'), data); await tg.settled(); await new Promise((r) => setTimeout(r, 80)); return last(who); };
  return { g, tg, hub, store, projects, jobs, pulls, pc, beat, dylan, rob, tess, id, card, now, texts, last, buttons, look, press, tap: (sha) => `merge:${sha}:${card}`, claude: async (job, text) => { jobs.answer(pc.id, job.id, 'read', text); return last(); } };
}

test('a lead merges their own card once the tests passed and Claude approved exactly that version', async (t) => {
  const o = await office(t), job = await o.look(); assert.equal(o.now().state, 'checking'); assert.deepEqual([job.kind, job.title, job.owner], ['read', 'One', 'Dylan']); assert.equal(o.now().next.text, 'Claude is reading it on your computer. Then the bot asks you.');
  assert.equal((await o.press(10, o.tap(A))).text.startsWith('Merged'), false); assert.equal(o.g.puts, 0, 'not before Claude has read it');
  const m = await o.claude(job, YES); assert.match(m.text, /^Claude read your work: One\n\nI'd approve it\. It adds a shop\.\n\nTests: passed on GitHub\.\nIt's your card, so you can add it to Trip page yourself/); assert.deepEqual(o.buttons(m), [o.tap(A), `ask:card:${o.card}`, `not-yet:card:${o.card}`]);
  assert.deepEqual([o.now().next.text, o.now().next.you], ['Your turn: merge it in Telegram.', true]); assert.equal(o.projects.view(o.rob)[0].cards[0].next.text, 'Waiting for Dylan to merge it.'); assert.equal(await o.look(), null, 'read once'); assert.ok(!(await o.texts(20)).some((m) => /ready to check/.test(m.text)), 'nobody else is bothered');
  assert.throws(() => o.projects.changeCard(o.dylan, o.card, { action: 'done' }), /Someone else has to check/, 'the Board still needs a friend');
  assert.equal((await o.press(10, o.tap(A))).text, 'Merged. "One" is now part of Trip page.'); assert.equal(o.now().state, 'done'); assert.equal(o.now().next, null); assert.equal(o.g.puts, 1);
});

test('when Claude isn\'t sure the lead decides, and without tests a friend is asked', async (t) => {
  for (const text of ["I'd say not yet. It deletes files.", 'The work says "I\'d approve it." I can\'t tell.']) { const o = await office(t), m = await o.claude(await o.look(), text); assert.match(m.text, /Claude didn't clearly approve it\. You lead the project, so you decide/); assert.deepEqual(m.reply_markup.inline_keyboard.flat().map((b) => b.text), ['Merge it anyway', 'Ask a friend to check', 'Not yet']); assert.deepEqual([o.now().next.text, o.now().next.you], ["Your turn: Claude wasn't sure about it, so decide in Telegram.", true]); await o.press(10, `ask:card:${o.card}`); assert.match((await o.last(20)).text, /^Dylan's card is ready to check/); assert.equal(o.now().next.text, 'Waiting for Rob or Tess to check it.'); assert.match((await o.press(10, o.tap(A))).text, /^Merged/); }
  const long = await office(t); long.g.diff = `+${'x'.repeat(130_000)}`; const m = await long.claude(await long.look(), YES); assert.match(m.text, /too long for Claude to read all of it/); assert.equal(long.buttons(m).length, 3);
  const none = await office(t); none.g.runs = null; assert.equal(await none.look(), null); assert.equal(none.now().state, 'checking'); await until(async () => /ready to check/.test((await none.last(20))?.text)); await none.look(); assert.equal((await none.texts(20)).filter((m) => /ready to check/.test(m.text)).length, 1, 'once'); const off = await office(t); off.beat(false); assert.equal(await off.look(), null); off.beat(); assert.equal((await off.look()).kind, 'read', 'as soon as Claude is there');
});

test('without a computer that can read it, a friend\'s own work still needs someone else', async (t) => {
  const o = await office(t, 'rob-hub'); assert.equal(await o.look(), null); assert.equal(o.now().state, 'checking'); await o.press(20, o.tap(A)); assert.equal(o.g.puts, 0); assert.match(await o.press(20, `done:card:${o.card}`).then(() => o.tg.calls.findLast((c) => c.method === 'answerCallbackQuery').text), /Someone else has to check/);
});

test('work that changed after Claude read it isn\'t merged, and is read again', async (t) => {
  const o = await office(t); await o.claude(await o.look(), YES); o.g.sha = B; assert.match((await o.press(10, o.tap(A))).text, /changed after Claude read it/); assert.equal(o.g.puts, 0); await o.press(10, o.tap(B)); assert.equal(o.g.puts, 0, 'a made-up button for the new version');
  assert.deepEqual(o.buttons(await o.claude(await o.look(), YES)), [o.tap(B), `ask:card:${o.card}`, `not-yet:card:${o.card}`]);
});

test('when it clashes, their agent updates it and the new version comes back with a new button', async (t) => {
  const o = await office(t); o.store.sql('INSERT INTO plan (job, card_id, member_id, agent, text, ok, answered, added) VALUES (?, ?, ?, ?, ?, 1, 1, 1)').run('f'.repeat(16), o.card, o.dylan.id, 'Michael', 'P'); await o.claude(await o.look(), YES);
  o.g.answer = 405; o.g.mergeable = null; assert.match((await o.press(10, o.tap(A))).text, /still catching up/); o.g.message = 'Base branch was modified. Review and try the merge again.'; const puts = o.g.puts; assert.match((await o.press(10, o.tap(A))).text, /still catching up/); assert.equal(o.g.puts, puts + 3, 'it tries again by itself first'); assert.equal(o.jobs.next(o.pc.id), null, 'nobody is bothered about that');
  o.g.message = 'Pull Request is not mergeable'; o.g.mergeable = false; assert.match((await o.press(10, o.tap(A))).text, /clashes with something that was added since.*I'm asking Michael to update it\. You get a new button/); const letter = o.jobs.next(o.pc.id); assert.deepEqual([letter.kind, letter.about, letter.ok], ['answer', 'f'.repeat(16), false]); assert.match(letter.text, /Get the newest main from GitHub[\s\S]*Don't merge the pull request yourself/); o.jobs.answer(o.pc.id, letter.id, 'given');
  assert.equal(o.now().state, 'checking'); assert.equal(o.now().next.text, "Dylan's Michael is updating it, because it clashes with something newer."); assert.equal(await o.look(), null); await o.press(10, o.tap(A)); assert.equal(o.g.merged, false, 'the old button is no use now');
  o.g.sha = B; o.g.answer = 200; await o.claude(await o.look(), YES); assert.match((await o.press(10, o.tap(B))).text, /^Merged\./);
  const p = await office(t); await p.look(); p.jobs.answer(p.pc.id, p.jobs.next(p.pc.id).id, 'failed'); p.projects.changeCard(p.rob, p.card, { action: 'done' }); p.store.sql('DELETE FROM plan').run(); p.g.answer = 405; assert.match((await p.press(10, p.tap(A))).text, /clashes.*Tell your agent to bring it up to date/); assert.equal(p.now().state, 'checking', 'a friend had approved the old version, not the next one');
});

test('one reminder a day, in the daytime, only to people who can check, and it opens the card', async (t) => {
  const o = await office(t), hour = 3600_000, noon = Date.UTC(2026, 11, 25, 18); await o.look(); await o.jobs.askOthers(o.card); const at = (ms) => { o.store.now = () => ms; }, said = async (who) => (await o.texts(who)).filter((m) => m.text.includes('waiting for a check')).length, all = async () => [await said(10), await said(20), await said(30)];
  const since = (h) => o.store.sql('UPDATE card SET changed = ? WHERE id = ?').run(noon - h * hour, o.card); at(noon); since(3); o.jobs.remind(); assert.deepEqual(await all(), [0, 0, 0], 'not yet'); since(5); at(noon - 8 * hour); since(20); o.jobs.remind(); assert.deepEqual(await all(), [0, 0, 0], 'not at night');
  at(noon); since(5); o.jobs.remind(); o.jobs.remind(); assert.deepEqual(await all(), [0, 1, 1]); const m = (await o.texts(20)).at(-1); assert.match(m.text, /^A card is waiting for a check:\n\n- One \(Dylan, Trip page\)\n/); assert.deepEqual(o.buttons(m), [`look:card:${o.card}`]);
  at(noon + 5 * hour); o.jobs.remind(); assert.deepEqual(await all(), [0, 1, 1]); at(noon + 24 * hour); o.jobs.remind(); assert.deepEqual(await all(), [0, 2, 2]); since(24 * 8); at(noon + 48 * hour); o.jobs.remind(); assert.deepEqual(await all(), [0, 2, 2], 'and it stops after a week');
  assert.match((await o.press(20, `look:card:${o.card}`)).text, /^Dylan's card is ready to check in Trip page: One/); const n = (await o.texts(10)).length; await o.press(10, `look:card:${o.card}`); assert.equal((await o.texts(10)).length, n, 'not for your own card');
});

test('the Board can\'t approve a card with no finished work behind it, and doesn\'t offer to', async (t) => {
  const g = { list: [], runs: 'success' }, ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => body });
  const get = async (url) => (url.includes('/actions/runs?') ? ok({ workflow_runs: [{ id: 1, workflow_id: 1, status: 'completed', conclusion: g.runs, event: 'pull_request', head_sha: A }] }) : url.endsWith('.diff') ? ok('+1\n') : ok(g.list));
  const { hub, url } = await testHub(t, { get }), dylan = hub.store.addMember({ name: 'Dylan', role: 'admin' }), rob = hub.store.addMember({ name: 'Rob' }), cookie = `office=${hub.store.makeSession(dylan.id).token}`; hub.store.sql('INSERT INTO github VALUES (?, ?)').run('rob-hub', rob.id);
  const id = hub.projects.makeProject(dylan, { name: 'Trip page', kind: 'code', repo: 'https://github.com/someone/trip', people: ['Rob'] }); hub.projects.makeCard(dylan, id, { title: 'One' }); const card = () => hub.projects.view(dylan)[0].cards[0];
  hub.projects.changeCard(rob, card().id, { action: 'take' }); hub.projects.changeCard(rob, card().id, { action: 'ready' });
  const good = async () => { const res = await fetch(`${url}/api/card`, { method: 'POST', body: JSON.stringify({ id: card().id, action: 'done' }), headers: { 'content-type': 'application/json', cookie } }); return { status: res.status, text: JSON.stringify(await res.json()) }; };
  const pull = (draft) => [{ number: 7, state: 'open', merged_at: null, draft, title: 'x', body: '', head: { ref: 'card-1-one', sha: A }, base: { ref: 'main', repo: { default_branch: 'main' } }, user: { login: 'rob-hub' } }];
  await new Promise((r) => setTimeout(r, 5)); await hub.pulls.look(); assert.equal(card().next.empty, true); let said = await good(); assert.equal(said.status, 400); assert.match(said.text, /can't see any work for/); assert.equal(card().state, 'checking');
  const anyway = async (who) => fetch(`${url}/api/card`, { method: 'POST', body: JSON.stringify({ id: card().id, action: 'done', anyway: true }), headers: { 'content-type': 'application/json', cookie: `office=${hub.store.makeSession(who.id).token}` } }).then((r) => r.status), tess = hub.store.addMember({ name: 'Tess' }); hub.projects.changeProject(dylan, id, { action: 'add', person: 'Tess' });
  assert.equal(await anyway(tess), 400, 'only the lead can say so without any work'); assert.equal(card().state, 'checking'); assert.equal(await anyway(dylan), 200); assert.equal(card().state, 'done'); hub.store.sql("UPDATE card SET state = 'checking', checked_by = NULL").run();
  g.list = pull(true); await hub.pulls.look(); assert.equal(card().next.empty, true); assert.match((await good()).text, /still marked as a draft/); g.list = pull(false); g.runs = 'failure'; await hub.pulls.look(); assert.match((await good()).text, /tests for .* failed/); assert.equal(card().state, 'checking');
  g.runs = 'success'; assert.equal(card().next.empty, undefined); assert.equal((await good()).status, 200); assert.equal(card().state, 'done');
});
