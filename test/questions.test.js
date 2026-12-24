// The office manager's own open questions (ASK ME in the app): from the app's task list to a button in Telegram, and back as a letter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOKEN, pretendApp, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';
import { giveAsk, openAsks } from '../link/office.mjs';

const Q = { q: '**Which colour?** Use `x`', askedAt: '2026-12-24T04:00:00Z', options: ['', { label: 'Red', detail: 'warm' }, 'Blue'], recommended: 2 };
function list(a, ...cards) { writeFileSync(join(a.app.folder, 'hive', 'tasks.json'), JSON.stringify({ tasks: cards.map((c, i) => ({ id: `V-${i}`, title: `Job ${i}`, status: 'blocked', humanQA: [Q], ...c })) })); }
const letters = (a) => a.mail('god').map((f) => JSON.parse(readFileSync(join(a.inbox('god'), f), 'utf8')));

test('only open questions for you leave the computer, only after a yes, and only from agents you share', (t) => {
  const a = pretendApp(t); Object.assign(process.env, a.env); const on = { ...a.settings, asks: true }; assert.deepEqual(openAsks(on), [], 'no list yet'); list(a, {});
  assert.equal(openAsks(a.settings), null); assert.equal(openAsks({ ...on, jobs: false }), null); assert.deepEqual(openAsks({ ...on, shared: ['c1'] }), [], 'the manager is not shared');
  const [q] = openAsks(on); assert.deepEqual([q.agent, q.title, q.text, q.options.map((o) => o.label), q.advised, q.several], ['Michael', 'Job 0', 'Which colour? Use x', ['Red', 'Blue'], 1, false]);
  for (const over of [{ status: 'done' }, { humanQA: [{ ...Q, a: 'Red' }] }, { humanQA: [{ ...Q, dismissedAt: 'x' }] }, { humanQA: [{ ...Q, from: 'x9' }] }, { humanQA: 'odd' }, { humanQA: [null, { q: 5 }] }]) { list(a, over); assert.deepEqual(openAsks(on), [], JSON.stringify(over)); }
  for (const kept of [{ humanQA: [{ ...Q, from: 'worker-1' }] }, { humanQA: [{ ...Q, from: 'c1' }] }, { status: 'doing' }]) { list(a, kept); assert.equal(openAsks(on).length, 1); }
  writeFileSync(join(a.app.folder, 'hive', 'tasks.json'), '{"tas'); assert.equal(openAsks(on), null, 'half a file changes nothing');
});

test('the answer is a letter to the manager, with the app\'s own number for the choice', (t) => {
  const a = pretendApp(t); Object.assign(process.env, a.env); const on = { ...a.settings, asks: true }, id = (n) => String(n).repeat(16); list(a, {}); const [q] = openAsks(on), before = readFileSync(join(a.app.folder, 'hive', 'tasks.json'), 'utf8');
  assert.equal(giveAsk(on, { id: id(1), about: q.id, choice: 1, text: 'something else' }), 'given'); const m = letters(a).at(-1); assert.match(m.body, /on the card V-0 \("Job 0"\)[\s\S]*Which colour\?[\s\S]*My answer: Blue\n[\s\S]*"chosen": \[2\]/); assert.doesNotMatch(m.body, /something else/); assert.equal(giveAsk(on, { id: id(1), about: q.id, choice: 1 }), 'given', 'asked twice, put there once'); assert.equal(letters(a).length, 1);
  assert.equal(giveAsk(on, { id: id(2), about: q.id, text: 'Green, please' }), 'given'); assert.doesNotMatch(letters(a).find((x) => x.body.includes('Green')).body, /chosen/); assert.equal(readFileSync(join(a.app.folder, 'hive', 'tasks.json'), 'utf8'), before, "the app's list isn't touched");
  assert.equal(giveAsk(a.settings, { id: id(3), about: q.id, choice: 0 }), 'failed'); assert.equal(giveAsk(on, { id: '../x', about: q.id, choice: 0 }), 'failed'); assert.equal(giveAsk(on, { id: id(4), about: q.id }), 'failed'); list(a, { status: 'done' }); assert.equal(giveAsk(on, { id: id(5), about: q.id, choice: 0 }), 'gone'); a.autoMode(true); assert.equal(giveAsk(on, { id: id(6), about: q.id, choice: 0 }), 'auto');
});

test('from the app to a button in the chat and back, and it is over once it is answered in the app', { timeout: 50_000 }, async (t) => {
  const tg = await fakeTelegram(t), { hub, url, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base }), a = pretendApp(t); await until(() => hub.pulls.timer); const dylan = hub.store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 }), rob = hub.store.addMember({ name: 'Rob', telegramId: 20 });
  const LINK = fileURLToPath(new URL('../link/office.mjs', import.meta.url)), env = { ...process.env, ...a.env, OFFICE_DIR: join(a.temp, 'link') }, run = (...args) => { const p = spawn(process.execPath, [LINK, ...args], { env }); let out = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; }); return { p, text: () => out, done: new Promise((done) => p.on('close', () => done(out))) }; };
  await run('join', url, hub.store.makeCode('computer', { memberId: dylan.id }), '--app', a.app.folder).done; await run('share', '--all').done; await run('jobs', 'on').done; list(a, {}); const live = run('run'); t.after(() => live.p.kill('SIGKILL'));
  const beat = setInterval(() => a.app.write(), 1000); t.after(() => clearInterval(beat)); await until(() => hub.floor.snapshot().online === 1); await new Promise((r) => setTimeout(r, 1500)); assert.equal(hub.store.sql('SELECT count(*) AS n FROM question').get().n, 0, 'nothing before a yes');
  assert.match(await run('asks', 'on').done, /come to your chat with the bot/); const last = () => tg.calls.findLast((c) => c.method === 'sendMessage' && c.chat_id === 10), press = async (who, data) => { tg.press(tg.person(who, 'x'), data); await tg.settled(); await new Promise((r) => setTimeout(r, 60)); };
  await until(() => last()?.text.startsWith('Michael has a question for you.'), 8000); const m = last(), keys = m.reply_markup.inline_keyboard.flat(); assert.equal(m.text, 'Michael has a question for you.\nAbout: Job 0\n\nWhich colour? Use x\n\n- Red: warm\n- Blue'); assert.deepEqual(keys.map((b) => b.text), ['Red', 'Blue (advised)', 'Answer in your own words']); assert.ok(tg.said(20).every((s) => !s.includes('colour')));
  await press(20, keys[0].callback_data); assert.equal(letters(a).length, 0, 'only for whoever was asked'); await press(10, keys[1].callback_data); await until(() => letters(a).length === 1, 8000); assert.match(letters(a)[0].body, /My answer: Blue/); await until(() => last().text === 'Michael has your answer: Blue'); assert.equal(hub.store.sql('SELECT text FROM question').get().text, '', 'and forgotten');
  list(a, { humanQA: [{ ...Q, a: 'Blue' }] }, { humanQA: [{ q: 'How many?', askedAt: 'later' }] }); await until(() => /How many\?/.test(last().text), 8000); const own = last().reply_markup.inline_keyboard.flat(); assert.equal(own.length, 1); await press(10, own[0].callback_data); assert.match(last().text, /^What should I tell Michael about "Job 1"\?/); tg.write(tg.person(10, 'x'), 'Twelve'); await until(() => letters(a).some((x) => x.body.includes('My answer: Twelve')), 8000);
  list(a, {}, {}, { humanQA: [{ q: 'Late?', askedAt: 'z' }] }); await until(() => /Late\?/.test(last().text), 8000); const late = last().reply_markup.inline_keyboard.flat()[0].callback_data; tg.write(tg.person(10, 'x'), '/waiting'); await tg.settled(); assert.ok(tg.said(10).filter((s) => s.includes('Late?')).length === 2); list(a, {}); await until(() => hub.store.sql("SELECT count(*) AS n FROM question WHERE state = 'open'").get().n === 0, 8000); const n = letters(a).length; await press(10, late); assert.match(tg.calls.findLast((c) => c.method === 'answerCallbackQuery').text, /already answered, or it was taken back/); assert.equal(letters(a).length, n);
});
