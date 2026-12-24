import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { TOKEN, tempFolder, testHub, until } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';
import { COMPUTERS, stepText, stepsFor, whichComputer } from '../hub/setup.js';

const commands = ({ text, entities }) => entities.map((e) => text.slice(e.offset, e.offset + e.length));
const all = (os, tailscale = true) => stepsFor(tailscale).map((_, at, steps) => stepText({ os, at, steps, url: 'https://office.tail1234.ts.net', host: 'Dylan', makeCode: () => 'AAAA-BBBB-CCCC' }));

test('every computer gets full steps that fit in a Telegram message', () => {
  for (const os of Object.keys(COMPUTERS)) for (const tailscale of [true, false]) {
    const steps = all(os, tailscale);
    assert.equal(steps.length, tailscale ? 4 : 3);
    steps.forEach((step, i) => {
      assert.ok(step.text.startsWith(`${COMPUTERS[os]}, step ${i + 1} of ${steps.length}: `));
      assert.ok(step.text.length < 4096, `${os} ${i + 1} is ${step.text.length}`);
      assert.doesNotMatch(step.text, /undefined|null|\[object/);
      for (const e of step.entities) { assert.equal(e.type, 'pre'); assert.ok(e.offset === 0 || step.text[e.offset - 1] === '\n', 'a command starts on its own line'); assert.match(step.text[e.offset + e.length] ?? '\n', /\n/); }
    });
    assert.match(steps.map((s) => s.text).join(), /ask-first/);
  }
  assert.ok(whichComputer('Hi. ').text.startsWith('Hi. Which computer'));
});

test('each computer gets its own commands', () => {
  const said = (os) => all(os).flatMap(commands).join('\n');
  assert.match(said('windows'), /^curl\.exe -O /m); assert.doesNotMatch(said('windows'), /sudo|bash|^curl /m);
  assert.match(said('mac'), /^curl -O /m); assert.doesNotMatch(said('mac'), /sudo|apt|curl\.exe/);
  assert.match(said('linux'), /AppImage --no-sandbox$/m); assert.match(said('linux'), /libfuse2t64/); // the app stops without these
});

test('Next and Back change one message, and only the last step makes a code', async (t) => {
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base });
  await until(() => hub.pulls.timer);
  hub.store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 }); hub.store.addMember({ name: 'Riley', telegramId: 20 });
  const riley = tg.person(20, 'Riley'), last = () => tg.calls.findLast((c) => c.method === 'editMessageText'), codes = () => hub.store.sql("SELECT count(*) AS n FROM code WHERE kind = 'computer' AND used IS NULL").get().n;
  tg.write(riley, '/setup'); await tg.settled();
  assert.match(tg.said(20).at(-1), /Which computer/);
  const press = async (label) => { const from = label in { Windows: 1, Mac: 1, Linux: 1 } && !last() ? tg.calls.findLast((c) => c.reply_markup) : last(); tg.press(riley, from.reply_markup.inline_keyboard[0].find((b) => b.text === label).callback_data); await tg.settled(); };
  await press('Linux'); assert.match(last().text, /^Linux, step 1 of 3: Get the app/);
  await press('Next'); assert.match(last().text, /step 2 of 3: Get Node/); assert.equal(codes(), 0);
  await press('Next'); assert.match(last().text, /step 3 of 3/); assert.equal(codes(), 1);
  assert.deepEqual(last().reply_markup.inline_keyboard[0].map((b) => b.text), ['Back']);
  const first = /join \S+ (\S+)/.exec(last().text)[1];
  await press('Back'); await press('Next'); assert.equal(codes(), 1, 'the older code stops working');
  assert.equal(hub.store.takeCode('computer', first), null);
  await press('Back'); await press('Back'); await press('Back'); assert.match(last().text, /^Which computer/);
  await press('Windows'); assert.match(last().text, /^Windows, step 1/);
  assert.equal(tg.said(20).length, 1, 'still one message in the chat');

  tg.calls.length = 0; const kept = () => JSON.stringify(hub.store.sql('SELECT * FROM code').all()), before = kept();
  for (const data of ['setup:linux:9', 'setup:linux:-1', 'setup:linux:x', 'setup:constructor:0', 'setup']) tg.press(riley, data);
  tg.press(riley, 'setup:linux:2', -500); await tg.settled(); // a button that ended up in a group
  assert.ok(tg.calls.every((c) => c.method === 'answerCallbackQuery'), 'nothing is shown'); assert.equal(kept(), before, 'and no code is made or replaced');
});

test("the commands from the bot really connect a computer", { skip: process.platform === 'win32' }, async (t) => {
  const { hub, url } = await testHub(t), home = tempFolder(t), m = hub.store.addMember({ name: 'Riley' }), appFolder = join(home, 'office'), steps = stepsFor(false);
  mkdirSync(join(appFolder, 'hive'), { recursive: true });
  const config = process.platform === 'darwin' ? join(home, 'Library', 'Application Support', 'munder-difflin') : join(home, '.config', 'munder-difflin');
  mkdirSync(config, { recursive: true }); writeFileSync(join(config, 'config.json'), JSON.stringify({ harnessHome: appFolder }));
  const [join1] = commands(stepText({ os: 'linux', at: 2, steps, url, host: 'Dylan', makeCode: () => hub.store.makeCode('computer', { memberId: m.id }) }));
  const env = { PATH: process.env.PATH, HOME: home };
  const { stdout } = await promisify(execFile)('bash', ['-c', join1], { env, cwd: '/' });
  assert.match(stdout, /You're in Test office as Riley/);
  assert.ok(hub.store.computerOf(m.id));
});

test('people get the exact message to hand to their agent', async (t) => {
  const tg = await fakeTelegram(t), { hub, logs } = await testHub(t, { token: TOKEN, telegramBase: tg.base });
  await until(() => hub.pulls.timer);
  const { store, projects } = hub, dylan = store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 }), rob = store.addMember({ name: 'Rob', telegramId: 20 }), repo = 'https://github.com/someone/bird-war';
  const last = (id) => tg.calls.findLast((c) => c.method === 'sendMessage' && c.chat_id === id);
  const id = projects.makeProject(dylan, { name: 'Bird War', kind: 'code', repo, people: ['Rob'] }); await tg.settled();
  assert.match(commands(last(20))[0], /^Set me up to work on Bird War: https:\/\/github\.com\/someone\/bird-war\nRead START\.md/); assert.equal(last(10), undefined);
  projects.makeCard(dylan, id, { title: 'The fight', note: 'x'.repeat(600) }); const card = projects.view(rob)[0].cards[0];
  projects.changeCard(rob, card.id, { action: 'take', agent: 'Michael' }); await tg.settled();
  assert.match(last(20).text, /You have a card in Bird War: The fight[\s\S]*send it to Michael:/); assert.ok(last(20).text.length < 4096);
  const [job] = commands(last(20)); assert.match(job, /^Do this job for Bird War, and nothing else: The fight\nx{600}\nWork in the project's folder/); assert.match(job, /Show me your plan before you change anything\.$/);
  assert.equal(last(10), undefined, 'only the person who took it is told');
  const n = tg.calls.length; assert.throws(() => projects.changeCard(dylan, card.id, { action: 'take' })); await tg.settled(); assert.equal(tg.calls.length, n);
  projects.makeProject(dylan, { name: 'Trip', kind: 'research', people: ['Rob'] }); await tg.settled(); assert.equal(last(20).text, 'Dylan added you to Trip. Send /board Trip to see it.');
});
