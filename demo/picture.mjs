// Takes pictures of a pretend office, so you and your agent can see what a change looks like. Needs Chrome, Chromium or Edge.
//   npm run picture                  every view, into pictures/
//   npm run picture floor            only that view: floor, floor-later, floor-dark, details, shared-board, shared-board-dark, shared-board-phone, shared-card, shared-card-phone, phone, board, board-phone, board-new, floor-laptop
//                                    floor-full (everybody is in, with long names) or floor-temps, phone-temps (more temps than desks)
//   SCALE=2 npm run picture floor    twice as sharp, to look at small things
// Nothing here touches a real office. It uses a temporary folder, a temporary browser profile and no AI.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startHub } from '../hub/main.js';

const browsers = [process.env.CHROME, '/opt/google/chrome/chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ...['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].flatMap((k) => (process.env[k] ? [join(process.env[k], 'Google/Chrome/Application/chrome.exe'), join(process.env[k], 'Microsoft/Edge/Application/msedge.exe')] : []))];
const browser = browsers.find((b) => b && existsSync(b));
if (!browser) { console.error('I need Chrome, Chromium or Edge for this. If you have one, put its full path in CHROME.'); process.exit(1); }
const VIEWS = { floor: ['/', 1240, 900], 'floor-later': ['/', 1240, 900, { wait: 8500 }], 'floor-dark': ['/', 1240, 900, { dark: true }], details: ['/#dylan', 1240, 900], 'shared-board': ['/', 1240, 1100, { press: ['#to-board'] }], 'shared-board-dark': ['/', 1240, 1100, { dark: true, press: ['#to-board'] }], 'shared-board-phone': ['/', 412, 915, { press: ['#to-board'] }], 'shared-card': ['/', 1240, 900, { press: ['#to-board', '#detail [data-card="1"]'] }], 'shared-card-phone': ['/', 412, 915, { dark: true, press: ['#to-board', '#detail [data-card="1"]'] }], phone: ['/', 412, 2600], board: ['/board#1', 1240, 1300], 'board-phone': ['/board#1', 412, 2600], 'board-new': ['/board#2', 1240, 760], 'floor-laptop': ['/', 1366, 650], 'floor-full': ['/', 1240, 900, { full: true }], 'floor-temps': ['/', 1240, 900, { temps: true, wait: 9000 }], 'phone-temps': ['/', 412, 2700, { temps: true }] };
const asked = process.argv.slice(2).filter((a) => VIEWS[a]), out = resolve(process.env.PICTURES ?? 'pictures'), temp = mkdtempSync(join(tmpdir(), 'office-picture-'));
mkdirSync(out, { recursive: true });

// ---- a pretend office with a bit of everything: busy, idle, stuck, asleep, long names, an office that is away and a free wing
const hub = await startHub({ officeName: 'Pretend office', host: '127.0.0.1', port: 0, publicUrl: 'http://127.0.0.1', dataFolder: join(temp, 'hub'), token: null, get: async () => ({ ok: false, status: 404 }) }, { log: () => {} });
const { store, projects, floor, jobs } = hub, real = store.now, people = ['Dylan', 'Riley', 'Brendan', 'Peter'].map((name, i) => store.addMember({ name, role: i ? 'member' : 'admin' })), [dylan, riley, brendan] = people;
const STAFF = [
  [["Dylan's Office Manager", 1, 'idle'], ['Temp', 0, 'working', 1], ['Temp 2', 0, 'working', 1]],
  [['Marlow', 1, 'working'], ['Researcher', 0, 'working'], ['Documentation Writer', 0, 'idle'], ['Fact Checker', 0, 'stuck'], ['Illustrator', 0, 'asleep']],
  [['Front Desk', 1, 'stuck'], ['Coder', 0, 'working']],
];
const computers = people.map((m) => { store.sql('INSERT INTO computer (member_id, public_key, added, last_seen) VALUES (?, ?, ?, ?)').run(m.id, `k${m.id}`, 1, Date.now() - 3 * 3600_000); return store.computerOf(m.id); });
const FULL = [[1, 24, 'Documentation Writer'], [2, 7, 'Bartholomew the'], [3, 6, 'ABCDEFGHIJKLMNOPQRSTU'], [4, 4, 'Reviewer of long docs']].map(([k, n, name]) => Array.from({ length: n }, (_, i) => [`${name} ${i + 1}`, i ? 0 : 1, ['working', 'idle', 'stuck', 'asleep', 'unknown'][i * k % 5]]));
const TEMPS = [[["Dylan's Office Manager", 1, 'working'], ...Array.from({ length: 13 }, (_, i) => [i ? `Temp ${i + 1}` : 'Temp', 0, i % 6 === 5 ? 'idle' : 'working', 1])], STAFF[1], STAFF[2]];
let staff = STAFF;
const beat = () => staff.forEach((team, i) => { jobs.heard(computers[i], 'yes', true, true); floor.report(computers[i].id, { app: 'open', agents: team.map(([name, boss, state, temp]) => ({ name, boss: !!boss, role: temp ? `helps ${team[0][0]}` : '', ...(temp ? { temp: true } : {}), state })) }); });
beat(); const beating = setInterval(beat, 3000);
const trip = projects.makeProject(dylan, { name: 'Trip page', kind: 'code', repo: 'https://github.com/example/trip-page', people: ['Riley', 'Brendan', 'Peter'] });
for (const [title, note] of [['The map', 'A map with a pin for each stop.'], ['Photos', 'Show the photos of each stop when you press its pin.'], ['Who owes what', 'Add up what everyone paid.'], ['A packing list', 'One list everyone can tick off.'], ['Share a link', 'After: 2. A link that opens the trip on a phone.'], ['The weather', 'The forecast for each stop.'], ['Try it all', 'After: 1, 2 and 5.']]) projects.makeCard(dylan, trip, { title, note });
for (const [who, title, note] of [[brendan, 'Kite club', 'We should fly kites on Sundays (Idea from Brendan.)'], [riley, 'Bar tab splitter', 'An app that splits the bar tab (Idea from Riley.)']]) projects.makeCard(who, projects.shelf().id, { title, note });
const cards = projects.view(dylan)[0].cards.map((c) => c.id), go = (who, i, action, agent) => projects.changeCard(who, cards[i], { action, ...(agent ? { agent } : {}) }), onGitHub = new Map([[1, 'merged'], [4, 'open']]);
projects.onGitHub = (p, c) => onGitHub.get(c.number) ?? 'none';
go(riley, 0, 'take', 'Researcher'); go(riley, 0, 'ready'); go(dylan, 0, 'done'); go(brendan, 3, 'take', 'Coder'); go(brendan, 3, 'ready');
for (const [who, i, agent, ok, text] of [[dylan, 1, STAFF[0][0][0], 1, 'A temp builds it. First a strip of photos, then the big view, then the swipe.'], [dylan, 2, STAFF[0][0][0], 0, 'One table, one total for each person.'], [riley, 5, 'Researcher', 1, 'Three days ahead, from a free source.'], [brendan, 4, 'Coder', 1, 'One short link.']]) {
  go(who, i, 'take', agent); store.sql('UPDATE card SET given = 1 WHERE id = ?').run(cards[i]);
  store.sql('INSERT INTO plan (job, card_id, member_id, agent, text, ok, answered, added) VALUES (?, ?, ?, ?, ?, ?, ?, 1)').run(String(i).repeat(16), cards[i], who.id, agent, text, ok, ok);
}
for (const [who, i, minutes, text] of [[0, 1, 41, 'gave it to a temp, who is adding the photo strip'], [0, 1, 4, 'testing the swipe on a small screen'], [1, 5, 9, 'comparing two forecast sources']]) { store.now = () => real() - minutes * 60_000; jobs.word(computers[who], String(i).repeat(16), `Now: ${text}`); store.now = real; }

// ---- one browser, one tab for each view, signed in as Dylan
const cookie = `office=${store.makeSession(dylan.id).token}`;
const front = http.createServer((q, a) => { const up = http.request({ host: '127.0.0.1', port: hub.port, path: q.url, method: q.method, headers: { ...q.headers, host: '127.0.0.1', cookie } }, (r) => { a.writeHead(r.statusCode, r.headers); r.pipe(a); }); q.pipe(up); up.on('error', () => a.end()); });
await new Promise((ok) => front.listen(0, '127.0.0.1', ok));
const chrome = spawn(browser, ['--headless=new', '--remote-debugging-port=0', '--hide-scrollbars', '--no-first-run', '--disable-component-update', '--disable-background-networking', `--user-data-dir=${join(temp, 'browser')}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const address = await new Promise((ok, no) => { let said = ''; chrome.stderr.on('data', (d) => { said += d; const m = /ws:\/\/\S+/.exec(said); if (m) ok(m[0]); }); chrome.on('exit', () => no(new Error(`The browser closed by itself. It said:\n${said.trim().slice(-600) || 'nothing'}`))); });
const ws = new WebSocket(address), waiting = new Map(), problems = []; let n = 0; await new Promise((ok) => { ws.onopen = ok; });
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const { ok, no } = waiting.get(m.id) ?? {}; waiting.delete(m.id); m.error ? no?.(new Error(m.error.message)) : ok?.(m.result); } else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) problems.push(`${new URL(m.params.response.url).pathname} didn't load (${m.params.response.status}).`); else if (m.method === 'Network.loadingFailed' && !m.params.canceled && !/ERR_ABORTED/.test(m.params.errorText)) problems.push(`A file didn't load: ${m.params.errorText}`); else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(m.params.args.map((x) => x.description ?? x.value).join(' ')); };
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
for (const name of asked.length ? asked : Object.keys(VIEWS)) { // one after another, because only the tab in front draws at full speed
  const [path, width, height, { wait = 700, dark = false, full = false, temps = false, press = [] } = {}] = VIEWS[name], { targetId } = await send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), tab = (method, params) => send(method, params, sessionId);
  staff = full ? FULL : temps ? TEMPS : STAFF; beat();
  await tab('Runtime.enable'); await tab('Page.enable'); await tab('Network.enable'); await tab('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: Number(process.env.SCALE) || 1, mobile: width < 600 });
  await tab('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] }); await tab('Page.navigate', { url: `http://127.0.0.1:${front.address().port}${path}` });
  const { result } = await tab('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => { const end = Date.now() + 8000; while (Date.now() < end && !document.querySelector('#wings .now, #groups li')) await new Promise((r) => setTimeout(r, 50)); await document.fonts.ready; for (const x of ${JSON.stringify(press)}) { const b = document.querySelector(x); if (!b) return false; b.click(); } await new Promise((r) => setTimeout(r, ${wait})); return !!document.querySelector('#wings .now, #groups li'); })()` });
  if (result.value !== true) problems.push(`${name}: the page stayed empty.`);
  const { data } = await tab('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64')); console.log(join(out, `${name}.png`)); await send('Target.closeTarget', { targetId });
}
console.log(problems.length ? `Errors on the page:\n${[...new Set(problems)].join('\n')}` : 'No errors on the page.');
clearInterval(beating); chrome.removeAllListeners('exit'); const gone = new Promise((ok) => chrome.once('exit', ok)), late = setTimeout(() => chrome.kill(), 5000); send('Browser.close').catch(() => {}); await gone; clearTimeout(late); ws.close(); front.closeAllConnections(); front.close(); await hub.stop();
rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); process.exit(problems.length ? 1 : 0);
