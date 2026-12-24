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
  return { beat, g, tg, hub, store, projects, jobs, pulls, pc, dylan, rob, tess, id, add, texts, last, buttons, press, pull, card, take, look, say };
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

test('free cards are offered to people with room, in one message, and whoever did the most comes last', async (t) => {
  const o = await office(t, { repo: null }), real = o.store.now; let ahead = 0; o.store.now = () => real() + ahead; const later = (minutes) => { ahead += minutes * 60_000; o.beat(); o.jobs.offerCards(); o.jobs.offerCards(); }, had = {}, fresh = async (who) => { const all = (await o.texts(who)).filter((m) => /you can take/.test(m.text)), out = all.slice(had[who] ?? 0); had[who] = all.length; return out; };
  const one = o.add(o.dylan, 'One'), two = o.add(o.dylan, 'Two'), three = o.add(o.dylan, 'Three', 'After: 1.'); later(0); assert.deepEqual([(await fresh(20)).length, (await fresh(30)).length], [0, 0], 'more may be on their way');
  later(3); const [m, ...more] = await fresh(20); assert.equal(more.length, 0); assert.equal(m.text, 'There are 2 cards you can take in Trip:\n\n1. One\n2. Two\n\nStart at the top if you can. Other cards wait for that one.\n\nTap one and Pam gets it. You see a plan here first, and nothing is built before your OK.'); assert.deepEqual(o.buttons(m), [`take:card:${one}`, `take:card:${two}`]);
  assert.match((await fresh(30))[0].text, /Tap one to take it\.$/); assert.equal((await fresh(10)).length, 0, 'Dylan just wrote them');
  await o.press(20, `take:card:${one}`); assert.deepEqual([o.card('One').owner, o.jobs.next(o.pc.id).title], ['Rob', 'One']); await o.press(30, `take:card:${one}`); assert.equal(o.card('One').owner, 'Rob'); later(3); assert.equal((await fresh(20)).length, 0, 'Rob knows about the other one');
  await o.jobs.finish(o.rob, one); later(3); assert.deepEqual((await fresh(30)).map(o.buttons), [[`take:card:${two}`, `take:card:${three}`]], 'Three waited for One'); assert.deepEqual((await fresh(10)).map(o.buttons), [[`take:card:${three}`]].map(() => [`take:card:${two}`, `take:card:${three}`]));
  assert.equal((await fresh(20)).length, 0, 'Rob did the most'); later(24 * 60); assert.deepEqual((await fresh(20)).map(o.buttons), [[`take:card:${two}`, `take:card:${three}`]], 'a day later it is still free'); assert.equal((await fresh(30)).length, 0, 'and nobody hears the same twice');
});

test('someone with a card in Doing is offered more, and can take as many as they like', async (t) => {
  const o = await office(t), real = o.store.now; let ahead = 0; o.store.now = () => real() + ahead; const later = (minutes) => { ahead += minutes * 60_000; o.beat(); o.jobs.offerCards(); }, offers = async (who) => (await o.texts(who)).filter((m) => /you can take/.test(m.text));
  const one = o.add(o.dylan, 'One'), plan = o.take(one); o.jobs.word(o.pc, plan.job, 'My plan.'); assert.equal((await offers(20)).length, 0); const two = o.add(o.dylan, 'Two'), three = o.add(o.dylan, 'Three'); later(3); const [m, ...more] = await offers(20); assert.equal(more.length, 0); assert.deepEqual(o.buttons(m), [`take:card:${two}`, `take:card:${three}`]);
  for (const id of [two, three]) { await o.press(20, `take:card:${id}`); o.jobs.answer(o.pc.id, o.jobs.next(o.pc.id).id, 'given'); } assert.deepEqual(['One', 'Two', 'Three'].map((x) => [o.card(x).owner, o.card(x).state]), Array(3).fill(['Rob', 'doing']));
});

test('offers leave out who cannot do them, say how to turn jobs on, and make no sound at night', async (t) => {
  const o = await office(t), one = o.add(o.dylan, 'One'), offers = async (who) => (await o.texts(who)).filter((m) => /you can take/.test(m.text)); o.jobs.wants.set(o.pc.id, 'off');
  o.store.now = () => Date.UTC(2027, 0, 5, 8); o.store.sql('UPDATE card SET changed = ?').run(Date.UTC(2027, 0, 5, 7)); o.jobs.offerCards(); const [m] = await offers(20);
  assert.match(m.text, /^There is a card you can take in Trip:\n\n- One\n\nTap it to take it\. Your office program is set not to take jobs[\s\S]+cd ~\nnode office\.mjs jobs on$/); assert.equal(m.disable_notification, true); assert.equal((await offers(30)).length, 0, 'Tess has no computer, and this is work on GitHub');
  o.store.now = () => Date.UTC(2027, 0, 5, 18); o.add(o.dylan, 'Two'); o.store.sql('UPDATE card SET changed = ? WHERE id <> ?').run(Date.UTC(2027, 0, 5, 17), one); o.jobs.offerCards(); assert.equal((await offers(20)).at(-1).disable_notification, undefined);
  const secret = o.projects.makeProject(o.dylan, { name: 'Gift', kind: 'research', people: [] }); o.projects.makeCard(o.dylan, secret, { title: 'Hat for Rob' }); o.store.now = () => Date.UTC(2027, 0, 9, 18); o.jobs.offerCards(); for (const who of [20, 30]) assert.ok(!(await offers(who)).some((x) => /Hat/.test(x.text)));
});

test('/waiting shows what needs you, and only that', async (t) => {
  const o = await office(t), one = o.add(o.dylan, 'One'), two = o.add(o.dylan, 'Two'); await o.say(30, '/waiting'); assert.match((await o.last(30)).text, /^Nobody has these cards yet, and they can start now:/); assert.deepEqual(o.buttons(await o.last(30)), [`take:card:${one}`, `take:card:${two}`], 'someone with nothing to do sees what is free');
  const plan = o.take(one); o.jobs.word(o.pc, plan.job, 'My plan.'); const own = async (who) => (await o.texts(who)).findLast((x) => !/^Nobody has this card yet/.test(x.text)); await o.say(20, '/waiting'); const m = await own(20); assert.match(m.text, /^Pam's plan for "One"/); assert.deepEqual(o.buttons(await o.last(20)), [`take:card:${two}`], 'what is free comes last, also for someone with a card in Doing'); assert.match(o.buttons(m)[0], /^plan:ok-/); await o.say(10, '/waiting'); assert.deepEqual(o.buttons(await o.last(10)), [`take:card:${two}`], 'the lead sees what nobody has');
  await o.press(20, o.buttons(m)[0]); o.jobs.answer(o.pc.id, o.jobs.next(o.pc.id).id, 'given'); await o.say(20, '/waiting'); assert.match((await own(20)).text, /^Nothing is waiting for you\.\n\nYour cards:\n- One: /); assert.deepEqual(o.buttons(await o.last(20)), [`take:card:${two}`]);
  o.g.list = [o.pull(1)]; const job = await o.look(); o.jobs.answer(o.pc.id, job.id, 'read', "I'd approve it."); await o.say(20, '/waiting'); assert.deepEqual(o.buttons(await own(20)), [`merge:${A}:${one}`, `not-yet:card:${one}`]);
  o.store.now = () => Date.UTC(2027, 0, 5, 18); o.store.sql('UPDATE card SET changed = ? WHERE id = ?').run(Date.UTC(2027, 0, 5, 12), one); o.jobs.remind(); const r = await o.last(20); assert.match(r.text, /^Something has been waiting for you/); assert.deepEqual(o.buttons(r), ['waiting:all:0']); await o.press(20, 'waiting:all:0'); assert.deepEqual(o.buttons(await own(20)), [`merge:${A}:${one}`, `not-yet:card:${one}`]);
});

test('when only the lead adds work, a friend\'s card is checked by the others and then goes to the lead', async (t) => {
  const o = await office(t), one = o.add(o.dylan, 'One'); assert.throws(() => o.projects.changeProject(o.rob, o.id, { action: 'lead-only', on: false }), /Only the person leading/); assert.throws(() => o.projects.changeProject(o.dylan, o.id, { action: 'lead-only' }), /Say if/); assert.equal(o.projects.view(o.rob)[0].leadOnly, false);
  o.projects.changeProject(o.dylan, o.id, { action: 'lead-only', on: true }); assert.equal(o.projects.view(o.rob)[0].leadOnly, true); o.take(one); o.g.list = [o.pull(1)]; assert.equal(await o.look(), null, "Rob's own Claude isn't asked"); await until(async () => /ready to check/.test((await o.last(30))?.text)); assert.equal(o.card('One').next.text.includes('Rob decides'), false);
  await o.press(30, `done:${A}:${one}`); await until(async () => /is checked/.test((await o.last(10)).text)); assert.deepEqual(o.buttons(await o.last(10)), [`merge:${A}:${one}`]); assert.match((await o.press(20, `merge:${A}:${one}`)).text, /can't merge that one for you/); assert.equal(o.g.merges.length, 0); assert.match((await o.press(10, `merge:${A}:${one}`)).text, /^Merged/);
});

test('whole titles are in the message, buttons end at a word, and a name that was cut can be written again in the chat', async (t) => {
  const o = await office(t, { repo: null }), long = "A great steering wheel that doesn't fly out of my hands while I'm driving", one = o.add(o.dylan, long), two = o.add(o.dylan, 'Short'); await o.say(20, '/waiting'); const m = await o.last(20), labels = m.reply_markup.inline_keyboard.flat().map((b) => b.text);
  assert.ok(m.text.includes(`1. ${long} (Trip)\n2. Short (Trip)`)); assert.deepEqual(labels, ['1. A great steering wheel that…', '2. Short']); assert.deepEqual(o.buttons(m), [`take:card:${one}`, `take:card:${two}`]);
  const bot = o.hub.releases && o.tg, cut = "A great steering wheel that doesn't whif"; assert.equal(cut.length, 40); assert.ok(bot); o.store.sql('UPDATE project SET name = ? WHERE id = ?').run(cut, o.id); o.projects.shelf();
  await o.hub.tellCutNames(); await o.hub.tellCutNames(); const all = (await o.texts(10)).filter((x) => /was cut off/.test(x.text)); assert.equal(all.length, 1, 'once'); assert.deepEqual(o.buttons(all[0]), [`rename:ask:${o.id}`]); assert.ok(!(await o.texts(20)).some((x) => /was cut off/.test(x.text)), 'only the lead');
  await o.press(20, `rename:ask:${o.id}`); await o.say(20, 'Mine now'); assert.equal(o.projects.view(o.dylan)[0].name, cut); assert.match((await o.press(10, `rename:ask:${o.id}`)).text, /Your next message here is the new name/); await o.say(10, "A great steering wheel that doesn't whiffle");
  assert.equal((await o.last(10)).text, "Done. It's called A great steering wheel that doesn't whiffle now."); await o.say(10, 'hello'); assert.equal(o.projects.view(o.dylan)[0].name, "A great steering wheel that doesn't whiffle", 'only the next message counts');
});
