// The whole office on this computer: a real hub and five real links, reading five pretend apps.
// Uses a temporary folder and its own port. Nothing here touches your real office, GitHub or Telegram, or uses any AI.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHub } from '../hub/main.js';
import { statusText } from '../hub/bot.js';
import { joinOffice, load, runLink } from '../link/office.mjs';
import { writeFileSync } from 'node:fs';
import { pretendOffice } from './pretend.js';

const PORT = Number(process.env.DEMO_PORT ?? 4171);
const boss = { id: 'god', name: 'Michael', role: 'orchestrator', boss: true, quiet: 5 };
const CAST = {
  Dylan: [boss, { id: 'a1', name: 'Editor', role: 'edits pages', quiet: 10 }, { id: 'a2', name: 'Tester', role: 'tests changes', quiet: 400 }],
  Riley: [boss, { id: 'a1', name: 'Researcher', role: 'finds facts', quiet: 8 }, { id: 'a2', name: 'Writer', role: 'writes drafts', quiet: 300 }],
  Brendan: [boss, { id: 'a1', name: 'Coder', role: 'builds features', quiet: 3 }],
  Peter: [boss, { id: 'a1', name: 'Planner', role: 'plans trips', quiet: 12 }, { id: 'a2', name: 'Checker', role: 'checks sources', quiet: 90, breaker: 'steering' }],
  Rob: [boss, { id: 'a1', name: 'Designer', role: 'draws screens', quiet: 20 }, { id: 'a2', name: 'Builder', role: 'fixes builds', sleeping: true }],
};

const temp = mkdtempSync(join(tmpdir(), 'office-demo-'));
const hub = await startHub({ officeName: 'The shared office', host: '127.0.0.1', port: PORT, publicUrl: `http://127.0.0.1:${PORT}`, dataFolder: join(temp, 'hub'), token: null, get: async () => ({ ok: false, status: 404 }) }, { log: () => {} })
  .catch((error) => { rmSync(temp, { recursive: true, force: true }); console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Is the demo already running?` : error.message); process.exit(1); });
const people = [];
for (const [name, agents] of Object.entries(CAST)) {
  const member = hub.store.addMember({ name, role: name === 'Dylan' ? 'admin' : 'member' });
  const office = pretendOffice(temp, structuredClone(agents)), dir = join(temp, `link-${name}`);
  await joinOffice({ hub: `http://127.0.0.1:${PORT}`, code: hub.store.makeCode('computer', { memberId: member.id }), appFolder: office.folder, dir });
  writeFileSync(join(dir, 'office.json'), JSON.stringify({ ...load(dir), shared: agents.map((a) => a.id) }));
  people.push({ name, member, office, dir, appOpen: true });
}
// Two sample projects. You sign in as Dylan, who isn't in the second one and so can't see it.
const [dylan, riley, brendan, peter] = people.map((p) => p.member), board = hub.projects;
const trip = board.makeProject(dylan, { name: 'Trip page', kind: 'code', repo: 'https://github.com/example/trip-page', people: ['Riley', 'Brendan'] });
for (const [title, note] of [['Check cabin prices', 'Three cabins, two nights'], ['Map with the three cabins marked', ''], ['Plan day two', 'Something indoors in case it rains'], ['Packing list', '']]) board.makeCard(dylan, trip, { title, note });
const cards = board.view(dylan)[0].cards.map((c) => c.id);
for (const [who, card, ...steps] of [[riley, 0, 'take', 'ready'], [brendan, 1, 'take', 'ready'], [riley, 2, 'take']]) for (const action of steps) board.changeCard(who, cards[card], { action, agent: { Riley: 'Researcher', Brendan: 'Coder' }[who.name] });
board.changeCard(dylan, cards[0], { action: 'done' });
board.makeCard(peter, board.makeProject(peter, { name: 'Movie night', kind: 'research', people: ['Rob'] }), { title: 'Shortlist five films' });

const switchOn = (p) => { p.stop = new AbortController(); p.running = runLink({ dir: p.dir, signal: p.stop.signal }); };
const switchOff = async (p) => { p.stop.abort(); p.stop = null; await p.running; };
people.forEach(switchOn);

// Agents start and stop on their own, so there is something to watch.
const life = setInterval(() => {
  for (const p of people) {
    if (!p.appOpen) continue;
    for (const a of p.office.agents) if (!a.sleeping && Math.random() < .12) a.quiet = a.quiet > 60 ? 2 : 300;
    p.office.write();
  }
}, 4000);

const link = (i = 0) => hub.floorLink(people[i].member.id);
console.log(`\nThe demo office is open. Open this link (it works once, for 10 minutes):\n\n  ${link()}\n`);
if (process.env.SSH_CONNECTION) console.log(`You are connected over SSH. To open it on your own computer, run this there first and leave it running:\n\n  ssh -N -L ${PORT}:127.0.0.1:${PORT} ${process.env.USER}@${process.env.SSH_CONNECTION.split(' ')[2]}\n`);

async function quit() {
  clearInterval(life);
  await Promise.all(people.filter((p) => p.stop).map(switchOff));
  await hub.stop();
  rmSync(temp, { recursive: true, force: true });
  process.exit(0);
}
process.once('SIGTERM', quit); process.once('SIGINT', quit);

if (process.stdin.isTTY) {
  console.log(`Press a key to change something:\n${people.map((p, i) => `  ${i + 1}  turn ${p.name}'s computer off or on`).join('\n')}\n  a  close or open Riley's app\n  s  show what /status would say in Telegram\n  f  get a new floor link\n  r  get a floor link as Rob, who sees a different project\n  q  quit and clean up\n`);
  process.stdin.setRawMode(true);
  process.stdin.on('data', async (key) => {
    const k = key.toString(), p = people[Number(k) - 1];
    if (k === 'q' || k === '\u0003') return quit();
    if (k === 'f') console.log(`\n  ${link()}\n`);
    if (k === 'r') console.log(`\n  ${link(4)}\n\n  Open it in a private window, so you stay signed in as Dylan in this one.\n`);
    if (k === 's') console.log(`\n${statusText(hub.floor.snapshot())}\n`);
    if (k === 'a') { const r = people[1]; r.appOpen = !r.appOpen; r.office.write({ age: r.appOpen ? 0 : 60 }); console.log(`Riley's app is ${r.appOpen ? 'open' : 'closed'}.`); }
    if (p?.stop) { await switchOff(p); console.log(`${p.name}'s computer is off.`); } else if (p) { switchOn(p); console.log(`${p.name}'s computer is on.`); }
  });
}
