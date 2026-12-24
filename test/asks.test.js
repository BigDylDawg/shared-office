// Everything that waits for one person comes to that person in the chat, with buttons. With stand-ins for GitHub and Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

const A = 'a'.repeat(40), REPO = 'https://github.com/someone/trip';
/** Dylan leads the project and runs the office. Rob has an own computer, and no special rights. */
async function office(t, { repo = REPO } = {}) {
  const g = { list: [], file: 'x.js', merges: [] }, ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => body });
  const get = async (url, o = {}) => {
    if (o.method === 'PUT') { const { sha } = JSON.parse(o.body); if (sha === '0'.repeat(40)) return { ok: false, status: 409, json: async () => ({}) }; g.merges.push(url); return ok({}); }
    if (url.includes('/actions/runs?')) return ok({ workflow_runs: [{ id: 1, workflow_id: 1, status: 'completed', conclusion: 'success', event: 'pull_request', head_sha: A }] });
    return url.endsWith('.diff') ? ok(`diff --git a/${g.file} b/${g.file}\n+1\n`) : ok(g.list);
  };
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base, mergeKey: `github_pat_${'k'.repeat(40)}`, get }); await until(() => logs.some((l) => l.includes('GitHub key:')));
  const { store, projects, jobs, floor, pulls } = hub, [dylan, rob, tess] = [['Dylan', 10, 'admin'], ['Rob', 20], ['Tess', 30]].map(([name, telegramId, role]) => store.addMember({ name, telegramId, ...(role ? { role } : {}) }));
  store.sql('INSERT INTO github VALUES (?, ?)').run('rob-hub', rob.id); store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(rob.id, 'k', 1); const pc = store.computerOf(rob.id);
  const beat = () => { jobs.heard(pc, 'yes', true, true); floor.report(pc.id, { app: 'open', agents: [{ name: 'Pam', boss: true, role: '', state: 'idle' }] }); }; beat();
  const id = projects.makeProject(dylan, { name: 'Trip', kind: 'code', repo, people: ['Rob', 'Tess'] }), add = (by, title, note = '') => { projects.makeCard(by, id, { title, note }); return projects.view(by)[0].cards.find((c) => c.title === title).id; };
  const texts = async (who) => { await tg.settled(); return tg.calls.filter((c) => c.method === 'sendMessage' && c.chat_id === who); }, last = async (who) => (await texts(who)).at(-1), buttons = (m) => (m?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data);
  const press = async (who, data) => { tg.press(tg.person(who, 'x'), data); await tg.settled(); await new Promise((r) => setTimeout(r, 80)); return last(who); }, pull = (n) => ({ number: 7, state: 'open', merged_at: null, draft: false, title: 'x', body: 'It works.', head: { ref: `card-${n}-x`, sha: A }, base: { ref: 'main', repo: { default_branch: 'main' } }, user: { login: 'rob-hub' } });
  const card = (title, who = dylan) => projects.view(who)[0].cards.find((c) => c.title === title), take = (cid) => { projects.changeCard(rob, cid, { action: 'take', agent: 'Pam' }); jobs.answer(pc.id, jobs.next(pc.id).id, 'given'); return store.sql('SELECT * FROM plan WHERE card_id = ?').get(cid); };
  const look = async () => { await new Promise((r) => setTimeout(r, 5)); await pulls.look(); await new Promise((r) => setTimeout(r, 60)); return jobs.next(pc.id); }, say = async (who, text) => { tg.write(tg.person(who, 'x'), text); await tg.settled(); await new Promise((r) => setTimeout(r, 80)); };
  return { g, tg, hub, store, projects, jobs, pulls, pc, dylan, rob, tess, id, add, texts, last, buttons, press, pull, card, take, look, say };
}

test('a friend decides about their own card. Nobody else hears about it', async (t) => {
  const o = await office(t), one = o.add(o.dylan, 'One'); o.take(one); const before = [(await o.texts(10)).length, (await o.texts(30)).length]; o.g.list = [o.pull(1)];
  const job = await o.look(); assert.deepEqual([job.kind, job.owner], ['read', 'Rob']); assert.match((await o.last(20)).text, /^"One" is finished\. Claude reads it on your computer first\. Then I ask you/); assert.equal(o.card('One').next.text, "Claude is reading it on Rob's computer. Then Rob decides."); o.jobs.answer(o.pc.id, job.id, 'read', "I'd approve it. Fine.");
  const m = await o.last(20); assert.match(m.text, /It's your card, so you can add it to Trip yourself/); assert.equal(o.card('One').next.text, 'Waiting for Rob to merge it.'); assert.deepEqual([(await o.texts(10)).length, (await o.texts(30)).length], before);
  assert.match((await o.press(20, o.buttons(m)[0])).text, /^Merged/); assert.equal(o.g.merges.length, 1); assert.equal(o.card('One').state, 'done');
});

test('a friend can\'t wave through what Claude doubts, or work that changes how it is tested', async (t) => {
  for (const [file, says, words] of [['x.js', "I'd say not yet. It deletes files.", /Claude didn't clearly approve it\. So I've asked the others/], ['.github/workflows/test.yml', "I'd approve it. Fine.", /It changes how the project runs its tests\. So I've asked the others/]]) {
    const o = await office(t), one = o.add(o.dylan, 'One'); o.take(one); o.g.file = file; o.g.list = [o.pull(1)]; o.jobs.answer(o.pc.id, (await o.look()).id, 'read', says); await o.tg.settled();
    const m = (await o.texts(20)).findLast((x) => /^Claude read your work/.test(x.text)); assert.match(m.text, words); assert.deepEqual(o.buttons(m), [`not-yet:card:${one}`]); await until(async () => /ready to check/.test((await o.last(30))?.text)); assert.match((await o.press(20, `merge:${A}:${one}`)).text, /Nobody has approved this version/); assert.equal(o.g.merges.length, 0);
  }
});

test('an agent that says it is done with nothing on GitHub: its owner says if that is right', async (t) => {
  const o = await office(t), one = o.add(o.dylan, 'Try it out'), plan = o.take(one); o.store.sql('UPDATE plan SET text = ?, ok = 1, answered = 1').run('P'); o.jobs.word(o.pc, plan.job, 'Now: done. Nothing broke'); await o.look(); o.jobs.saidDone(); const n = (await o.texts(20)).length;
  const now = o.store.now; o.store.now = () => now() + 6 * 60_000; o.jobs.saidDone(); o.jobs.saidDone(); assert.equal((await o.texts(20)).length, n + 1, 'after a moment, and once'); const m = await o.last(20); assert.match(m.text, /^Pam says "Try it out" in Trip is done:\n\ndone\. Nothing broke\n\nThere's nothing on GitHub/); assert.deepEqual(o.buttons(m), [`finish:card:${one}`, `plan:change:${plan.id}`]);
  await o.press(30, `finish:card:${one}`); assert.equal(o.card('Try it out').state, 'doing', 'only for whoever has it'); o.g.list = [o.pull(1)]; await o.press(20, `finish:card:${one}`); assert.equal(o.card('Try it out').state, 'doing', 'there is work after all'); o.g.list = []; await o.press(20, `finish:card:${one}`); assert.equal(o.card('Try it out').state, 'done');
});

test('a card that can start now goes to whoever wrote it, with one button', async (t) => {
  const o = await office(t, { repo: null }), one = o.add(o.dylan, 'One'), two = o.add(o.rob, 'Two', 'After: 1.'); o.jobs.freeCards(); const had = (await o.texts(20)).length; const now = o.store.now; o.store.now = () => now() + 60_000;
  o.projects.changeCard(o.dylan, one, { action: 'take' }); await o.jobs.finish(o.dylan, one); o.jobs.freeCards(); o.jobs.freeCards(); const all = (await o.texts(20)).slice(had); assert.equal(all.length, 1); assert.match(all[0].text, /^"Two" in Trip can start now, because "One" is finished\. Nobody has it yet\.$/); assert.equal(all[0].reply_markup.inline_keyboard[0][0].text, 'Give it to Pam');
  await o.press(20, `take:card:${two}`); assert.deepEqual([o.card('Two').state, o.card('Two').owner], ['doing', 'Rob']); assert.equal(o.jobs.next(o.pc.id).title, 'Two'); await o.press(30, `take:card:${two}`); assert.equal(o.card('Two').owner, 'Rob');
});

test('/waiting shows what needs you, and only that', async (t) => {
  const o = await office(t), one = o.add(o.dylan, 'One'), two = o.add(o.dylan, 'Two'); await o.say(30, '/waiting'); assert.match((await o.last(30)).text, /^Nothing is waiting for you\./);
  const plan = o.take(one); o.jobs.word(o.pc, plan.job, 'My plan.'); await o.say(20, '/waiting'); const m = await o.last(20); assert.match(m.text, /^Pam's plan for "One"/); assert.match(o.buttons(m)[0], /^plan:ok-/); await o.say(10, '/waiting'); assert.deepEqual(o.buttons(await o.last(10)), [`take:card:${two}`], 'the lead sees what nobody has');
  await o.press(20, o.buttons(m)[0]); o.jobs.answer(o.pc.id, o.jobs.next(o.pc.id).id, 'given'); await o.say(20, '/waiting'); assert.match((await o.last(20)).text, /^Nothing is waiting for you\.\n\nYour cards:\n- One: /);
  o.g.list = [o.pull(1)]; const job = await o.look(); o.jobs.answer(o.pc.id, job.id, 'read', "I'd approve it."); await o.say(20, '/waiting'); assert.deepEqual(o.buttons(await o.last(20)), [`merge:${A}:${one}`, `not-yet:card:${one}`]);
  o.store.now = () => Date.UTC(2027, 0, 5, 18); o.store.sql('UPDATE card SET changed = ? WHERE id = ?').run(Date.UTC(2027, 0, 5, 12), one); o.jobs.remind(); const r = await o.last(20); assert.match(r.text, /^Something has been waiting for you/); assert.deepEqual(o.buttons(r), ['waiting:all:0']); assert.deepEqual(o.buttons(await o.press(20, 'waiting:all:0')), [`merge:${A}:${one}`, `not-yet:card:${one}`]);
});

test('when only the lead adds work, a friend\'s card is checked by the others and then goes to the lead', async (t) => {
  const o = await office(t), one = o.add(o.dylan, 'One'); assert.throws(() => o.projects.changeProject(o.rob, o.id, { action: 'lead-only', on: false }), /Only the person leading/); assert.throws(() => o.projects.changeProject(o.dylan, o.id, { action: 'lead-only' }), /Say if/); assert.equal(o.projects.view(o.rob)[0].leadOnly, false);
  o.projects.changeProject(o.dylan, o.id, { action: 'lead-only', on: true }); assert.equal(o.projects.view(o.rob)[0].leadOnly, true); o.take(one); o.g.list = [o.pull(1)]; assert.equal(await o.look(), null, "Rob's own Claude isn't asked"); await until(async () => /ready to check/.test((await o.last(30))?.text)); assert.equal(o.card('One').next.text.includes('Rob decides'), false);
  await o.press(30, `done:${A}:${one}`); await until(async () => /is checked/.test((await o.last(10)).text)); assert.deepEqual(o.buttons(await o.last(10)), [`merge:${A}:${one}`]); assert.match((await o.press(20, `merge:${A}:${one}`)).text, /can't merge that one for you/); assert.equal(o.g.merges.length, 0); assert.match((await o.press(10, `merge:${A}:${one}`)).text, /^Merged/);
});
