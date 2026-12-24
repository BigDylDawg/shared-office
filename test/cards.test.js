// The shared board on the Floor: click it and the cards of your projects open right there, sorted by how far they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { testHub } from './helpers.js';

// Just enough of a page to build the panel in, and to read and press what is in it.
class Thing {
  constructor(tag) { Object.assign(this, { tag, kids: [], className: '', dataset: {}, marks: {}, on: {}, look: {} }); this.style = { setProperty: (k, v) => { this.look[k] = v; } }; }
  append(...kids) { this.kids.push(...kids); }
  get childNodes() { return this.kids; }
  setAttribute(k, v) { this.marks[k] = v; }
  addEventListener(k, act) { this.on[k] = act; }
  set textContent(text) { this.kids = [String(text)]; }
  get textContent() { return this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join(''); }
  all(tag) { return this.kids.flatMap((k) => (typeof k === 'string' ? [] : [...(k.tag === tag ? [k] : []), ...k.all(tag)])); }
}
globalThis.document = { createElement: (tag) => new Thing(tag) };
const { boardCard, boardList, bySteps, findCard } = await import('../hub/public/cards.js');
const page = (parts) => { const all = new Thing('div'); all.append(...parts); return all; };

/** Rob and Dylan share a project with a card at every step. Tess is only in her own. */
async function office(t) {
  const { hub } = await testHub(t), { store, projects, floor } = hub, [dylan, rob, tess] = ['Dylan', 'Rob', 'Tess'].map((name) => store.addMember({ name }));
  store.sql('INSERT INTO computer (member_id, public_key, added) VALUES (?, ?, ?)').run(rob.id, 'k', 1); const pc = store.computerOf(rob.id), work = (app = 'open') => floor.report(pc.id, { app, agents: app === 'open' ? [{ name: 'Pam', boss: false, role: '', state: 'working' }] : [] }); work();
  const trip = projects.makeProject(dylan, { name: 'Trip page', kind: 'research', people: ['Rob'] }), own = projects.makeProject(tess, { name: 'Surprise party', kind: 'research' }); projects.makeCard(tess, own, { title: 'Secret cake' });
  for (const title of ['Free one', 'Planned', 'Asked', 'Built', 'Checked', 'Finished']) projects.makeCard(dylan, trip, { title, note: `About ${title}.` });
  const id = Object.fromEntries(projects.view(dylan)[0].cards.map((c) => [c.title, c.id])), take = (title, plan) => { projects.changeCard(rob, id[title], { action: 'take', agent: 'Pam' }); store.sql('UPDATE card SET given = 1 WHERE id = ?').run(id[title]); if (plan) store.sql('INSERT INTO plan (job, card_id, member_id, agent, text, ok, answered, added) VALUES (?, ?, ?, ?, ?, ?, ?, 1)').run(title, id[title], rob.id, 'Pam', 'First this, then that.', plan.ok, plan.ok); };
  take('Planned'); take('Asked', { ok: 0 }); take('Built', { ok: 1 }); store.sql('INSERT INTO progress (card_id, member_id, text, added) VALUES (?, ?, ?, ?)').run(id.Built, rob.id, 'testing the map', store.now());
  for (const title of ['Checked', 'Finished']) { take(title); projects.changeCard(rob, id[title], { action: 'ready' }); } projects.changeCard(dylan, id.Finished, { action: 'done' });
  return { projects, floor, store, work, id, trip, dylan, rob, tess, wings: () => floor.snapshot().wings };
}

test('cards are sorted by how far they are, and only the newest finished ones are there', async (t) => {
  const o = await office(t), steps = () => bySteps(o.projects.view(o.dylan)[0]).map((s) => [s.name, s.cards.map((c) => c.title)]);
  assert.deepEqual(steps(), [['Plan', ['Planned', 'Free one']], ['OK', ['Asked']], ['Build', ['Built']], ['Check', ['Checked']], ['Done lately', ['Finished']]]);
  o.projects.changeCard(o.dylan, o.id.Checked, { action: 'done' }); assert.deepEqual(steps().map(([name]) => name), ['Plan', 'OK', 'Build', 'Done lately'], 'a step without cards is left out');
  const done = [1, 5, 3, 4, 2].map((changed) => ({ title: `${changed}`, state: 'done', step: 4, changed })); assert.deepEqual(bySteps({ name: 'x', id: 1, cards: done })[0].cards.map((c) => c.title), ['5', '4', '3']);
});

test('each card says who has it and its latest line, and pressing one opens it', async (t) => {
  const o = await office(t), pressed = [], see = (who) => page(boardList(o.projects.view(who), o.wings(), (id) => pressed.push(id))), row = (who, title) => see(who).all('button').find((b) => b.textContent.includes(title));
  assert.match(row(o.dylan, 'Built').textContent, /^4\. Built Rob's Pam Testing the map, just now$/); assert.match(row(o.dylan, 'Free one').textContent, /Nobody has it yet Free to take\./); assert.match(row(o.dylan, 'Finished').textContent, /Rob's Pam Done, checked by Dylan, just now/);
  assert.match(row(o.dylan, 'Asked').textContent, /Waiting for Rob to OK the plan/); assert.match(row(o.rob, 'Asked').textContent, /Your turn: OK the plan in Telegram\./); assert.equal(row(o.rob, 'Asked').all('span')[0].className, 'you');
  row(o.dylan, 'Built').on.click(); assert.deepEqual(pressed, [o.id.Built]); o.work('closed'); assert.match(row(o.dylan, 'Built').textContent, /On hold until the app is open/);
  assert.deepEqual(see(o.dylan).all('a').map((a) => [a.textContent, a.href]), [['Open the full Board', '/board']]);
});

test('an open card has what it asks for, how far it is and its notes, and the plan only for its owner', async (t) => {
  const o = await office(t); let back = 0; const open = (who, title) => page(boardCard(findCard(o.projects.view(who), o.id[title]), o.wings(), () => { back += 1; }));
  const card = open(o.dylan, 'Built'); assert.match(card.textContent, /Trip page.*Built.*Card 4\. Rob's Pam.*Testing the map.*The card asks for: About Built\./s); assert.deepEqual(card.all('li').filter((x) => x.marks['aria-current']).map((x) => x.textContent), ['Build']);
  assert.ok(!card.textContent.includes('First this')); assert.match(open(o.rob, 'Built').textContent, /The plan you approvedFirst this, then that\./); assert.deepEqual(card.all('a').map((a) => a.href), [`/board#${o.trip}`]);
  card.all('button')[0].on.click(); assert.equal(back, 1);
  for (const title of Object.keys(o.id)) for (const who of [o.dylan, o.rob]) assert.ok(open(who, title).textContent.includes(title), `${title} opens at every step`);
});

test('nobody sees a card from a project they are not in', async (t) => {
  const o = await office(t), text = (who) => page(boardList(o.projects.view(who), o.wings(), () => {})).textContent;
  assert.ok(!text(o.dylan).includes('Secret cake') && !text(o.dylan).includes('Surprise party')); assert.ok(text(o.tess).includes('Secret cake') && !text(o.tess).includes('Trip page')); assert.equal(findCard(o.projects.view(o.tess), o.id.Built), null);
  o.projects.changeProject(o.dylan, o.trip, { action: 'drop', person: 'Rob' }); assert.equal(findCard(o.projects.view(o.rob), o.id.Built), null, 'and not after they are taken out'); assert.match(text(o.rob), /You aren't in a project yet/);
  assert.match(page(boardList(null, o.wings(), () => {})).textContent, /Getting the cards/);
});

test('the board in the picture is a button that opens the panel, and no longer leaves the Floor', () => {
  const floor = readFileSync(new URL('../hub/public/floor.js', import.meta.url), 'utf8'); assert.match(floor, /toBoard = Object\.assign\(el\('button'\), \{[^}]*onclick: \(\) => showBoard\(\)/); assert.ok(!floor.includes("href: '/board'"));
});
