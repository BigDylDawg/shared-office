import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, cleanText } from '../hub/store.js';
import { Projects, boardText } from '../hub/projects.js';
import { TOKEN, testHub, until, wait } from './helpers.js';
import { fakeTelegram } from './fake-telegram.js';

function office(t) {
  const store = new Store(null); t.after(() => store.close());
  const projects = new Projects(store), who = {};
  for (const [i, name] of ['Dylan', 'Riley', 'Brendan', 'Peter', 'Rob'].entries()) who[name] = store.addMember({ name, role: i ? 'member' : 'admin' });
  const id = projects.makeProject(who.Riley, { name: 'Trip page', kind: 'code', repo: 'https://github.com/x/trip', people: ['Brendan', 'Peter'] });
  const add = (title = 'A map', by = who.Riley) => { projects.makeCard(by, id, { title }); return projects.view(who.Riley)[0].cards.at(-1).id; };
  const card = (n) => projects.view(who.Riley)[0].cards.find((c) => c.id === n);
  return { store, projects, ...who, id, add, card };
}

test('a card made by one friend shows up for the project\'s members and nobody else, not even Dylan', (t) => {
  const { projects, Dylan, Riley, Brendan, Peter, Rob, add } = office(t);
  add();
  for (const m of [Riley, Brendan, Peter]) assert.deepEqual(projects.view(m)[0].cards.map((c) => c.title), ['A map']);
  for (const m of [Dylan, Rob]) assert.deepEqual(projects.view(m), []);
});

test('an outsider can\'t change anything, and can\'t tell a hidden project from one that isn\'t there', (t) => {
  const { projects, Dylan, Rob, id, add, card } = office(t), c = add(), reason = (work) => { try { work(); } catch (error) { return error.message; } return 'allowed'; };
  for (const m of [Dylan, Rob]) {
    for (const action of ['add', 'drop', 'close', 'lead', 'repo', 'x']) assert.equal(reason(() => projects.changeProject(m, id, { action, person: 'Rob' })), reason(() => projects.changeProject(m, 999, { action, person: 'Rob' })));
    for (const action of ['take', 'ready', 'done', 'remove', 'x']) assert.equal(reason(() => projects.changeCard(m, c, { action })), reason(() => projects.changeCard(m, 999, { action })));
    assert.equal(reason(() => projects.makeCard(m, id, { title: 'x' })), 'There is no project like that on your board.');
    assert.equal(projects.byName(m, 'Trip page'), null);
  }
  for (const junk of [null, undefined, '1', {}, 1.5, NaN]) assert.notEqual(reason(() => projects.changeCard(Rob, junk, { action: 'take' })), 'allowed');
  assert.equal(card(c).state, 'todo');
});

test('one person has a card at a time, and stale moves are refused', (t) => {
  const { projects, Riley, Brendan, Peter, add, card } = office(t), c = add();
  projects.changeCard(Brendan, c, { action: 'take', agent: 'Coder' });
  assert.throws(() => projects.changeCard(Peter, c, { action: 'take' }), /took this card first/);
  assert.deepEqual([card(c).owner, card(c).agent, card(c).state], ['Brendan', 'Coder', 'doing']);
  assert.throws(() => projects.changeCard(Peter, c, { action: 'ready' }), /Only the person who has this card/);
  assert.throws(() => projects.changeCard(Peter, c, { action: 'done' }), /moved since/, 'nothing skips the check');
  projects.changeCard(Riley, c, { action: 'put-back' });
  assert.equal(card(c).owner, null, 'the lead can free a card');
});

test('someone else has to check the work, unless you are on your own', (t) => {
  const { projects, Riley, Brendan, Peter, Rob, add, card } = office(t), c = add();
  projects.changeCard(Brendan, c, { action: 'take' }); projects.changeCard(Brendan, c, { action: 'ready' });
  assert.throws(() => projects.changeCard(Brendan, c, { action: 'done' }), /Someone else has to check/);
  projects.changeCard(Peter, c, { action: 'not-yet' }); assert.equal(card(c).state, 'doing');
  projects.changeCard(Brendan, c, { action: 'ready' }); projects.changeCard(Peter, c, { action: 'done' });
  assert.deepEqual([card(c).state, card(c).owner, card(c).checkedBy], ['done', 'Brendan', 'Peter']);
  projects.changeCard(Riley, c, { action: 'reopen' }); assert.deepEqual([card(c).state, card(c).owner, card(c).checkedBy], ['todo', null, null]);
  const solo = projects.makeProject(Rob, { name: 'Solo', kind: 'research' }); projects.makeCard(Rob, solo, { title: 'x' });
  const s = projects.view(Rob)[0].cards[0].id; for (const action of ['take', 'ready', 'done']) projects.changeCard(Rob, s, { action });
  assert.equal(projects.view(Rob)[0].cards[0].state, 'done');
});

test('only the lead runs the project, and only the lead or its maker removes a card', (t) => {
  const { projects, Riley, Brendan, Peter, Rob, id, add } = office(t), c = add('By Brendan', Brendan);
  for (const action of ['add', 'drop', 'close', 'repo']) assert.throws(() => projects.changeProject(Brendan, id, { action, person: 'Rob' }), /Only the person leading/);
  assert.throws(() => projects.changeProject(Brendan, id, { action: 'lead' }), /already leads/);
  assert.throws(() => projects.changeCard(Peter, c, { action: 'remove' }), /Only the lead/);
  projects.changeCard(Brendan, c, { action: 'remove' });
  projects.changeProject(Riley, id, { action: 'add', person: 'Rob' }); assert.equal(projects.view(Rob).length, 1);
  projects.changeProject(Riley, id, { action: 'drop', person: 'Rob' }); assert.equal(projects.view(Rob).length, 0);
  assert.throws(() => projects.changeProject(Riley, id, { action: 'drop', person: 'Riley' }), /not leave/);
  projects.changeProject(Riley, id, { action: 'close' }); assert.equal(projects.view(Brendan).length, 0);
});

test('when someone leaves, their open cards go back and a project without a lead can be picked up', (t) => {
  const { store, projects, Riley, Brendan, Peter, id, add } = office(t), open = add('Open'), done = add('Finished');
  for (const c of [open, done]) projects.changeCard(Riley, c, { action: 'take' });
  projects.changeCard(Riley, done, { action: 'ready' }); projects.changeCard(Peter, done, { action: 'done' });
  store.removeMember(Riley.id);
  const p = projects.view(Brendan)[0];
  assert.equal(p.lead, null); assert.deepEqual(p.people.map((m) => m.name), ['Brendan', 'Peter']);
  assert.deepEqual(p.cards.map((c) => [c.title, c.state, c.owner]), [['Open', 'todo', null], ['Finished', 'done', 'Riley']]);
  projects.changeProject(Peter, id, { action: 'lead' });
  assert.throws(() => projects.changeProject(Brendan, id, { action: 'lead' }), /already leads/);
  assert.equal(projects.view(Brendan)[0].lead, 'Peter');
});

test('odd names, addresses and text are refused or cleaned', (t) => {
  const { projects, Rob, add, card } = office(t), make = (more) => () => projects.makeProject(Rob, { name: 'P', kind: 'code', ...more });
  for (const more of [{ name: '<>' }, { kind: 'other' }, { repo: 'javascript:alert(1)' }, { repo: 'http://x.y' }, { repo: 'https://me:pass@x.y' }, { repo: 'nope' }, { people: ['Nobody'] }, { people: 'Riley' }]) assert.throws(make(more), Error, JSON.stringify(more));
  assert.equal(projects.view(Rob).length, 0, 'a refused project leaves nothing behind');
  make({})(); assert.throws(make({ name: 'p' }), /already have/);
  assert.equal(card(add('  a\n\u202Eb\u0000 <b>c</b> ')).title, 'a b <b>c</b>');
  assert.throws(() => add(' \n '), /title/);
  assert.equal(cleanText('x'.repeat(500), 120).length, 120);
});

test('Telegram text for a board stays short', (t) => {
  const { projects, Riley, add } = office(t);
  assert.equal(boardText(projects.view(Riley)[0]), 'Trip page\n\nNo cards yet.');
  for (let i = 0; i < 40; i++) add(`Card ${'long '.repeat(20)}${i}`);
  const text = boardText(projects.view(Riley)[0]);
  assert.ok(text.length <= 4000); assert.match(text, /To do \(40\)/); assert.match(text, /and 25 more/);
});

test('over the web: hidden projects stay hidden, open pages update, and other sites can\'t act for you', async (t) => {
  const { hub, url } = await testHub(t), cookies = {};
  for (const name of ['Dylan', 'Riley', 'Rob']) cookies[name] = `office=${hub.store.makeSession(hub.store.addMember({ name }).id).token}`;
  const post = async (name, path, body, headers = { 'content-type': 'application/json' }) => { const res = await fetch(url + path, { method: 'POST', body: JSON.stringify(body), headers: { cookie: cookies[name], ...headers } }); return { status: res.status, body: await res.json() }; };
  const heard = {};
  for (const name of ['Riley', 'Dylan']) { heard[name] = ''; const res = await fetch(`${url}/api/events`, { headers: { cookie: cookies[name] } }); (async () => { for await (const part of res.body) heard[name] += Buffer.from(part); })().catch(() => {}); }
  await until(() => heard.Riley && heard.Dylan);
  const made = await post('Rob', '/api/project/new', { name: 'Secret gift', kind: 'research', people: ['Riley'] });
  assert.equal(made.status, 200);
  const id = made.body.projects[0].id;
  assert.equal((await post('Riley', '/api/card/new', { project: id, title: 'Buy a hat' })).status, 200);
  await until(() => heard.Riley.split('event: projects').length === 3);
  await wait(150);
  assert.ok(!heard.Dylan.includes('projects') && !heard.Dylan.includes('Secret'), "Dylan's page hears nothing");
  assert.ok(!heard.Riley.includes('Secret'), 'the event itself carries no details');
  assert.deepEqual((await (await fetch(`${url}/api/projects`, { headers: { cookie: cookies.Dylan } })).json()).projects, []);
  const peek = await post('Dylan', '/api/card/new', { project: id, title: 'x' });
  assert.equal(peek.status, 400); assert.equal(peek.body.message, 'There is no project like that on your board.'); assert.equal(peek.body.projects, undefined);
  for (const headers of [{ 'content-type': 'text/plain' }, { 'content-type': 'application/x-www-form-urlencoded' }]) assert.equal((await post('Rob', '/api/project', { id, action: 'close' }, headers)).status, 415);
  assert.equal((await fetch(`${url}/api/projects`)).status, 401);
  assert.equal((await fetch(`${url}/api/card`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status, 401);
  assert.equal((await fetch(`${url}/board`)).status, 200);
});

test('over the web: a card moves to the board for new projects, which everyone sees, and becomes a project there', async (t) => {
  const { hub, url } = await testHub(t), cookies = {}; for (const name of ['Dylan', 'Riley', 'Rob']) cookies[name] = `office=${hub.store.makeSession(hub.store.addMember({ name, role: name === 'Dylan' ? 'admin' : 'member' }).id).token}`;
  const post = async (name, path, body) => { const res = await fetch(url + path, { method: 'POST', body: JSON.stringify(body), headers: { cookie: cookies[name], 'content-type': 'application/json' } }); return { status: res.status, ...(await res.json()) }; }, see = async (name) => (await (await fetch(`${url}/api/projects`, { headers: { cookie: cookies[name] } })).json()).projects;
  const project = (await post('Rob', '/api/project/new', { name: 'Trip', kind: 'research', people: [] })).projects[0].id, card = (await post('Rob', '/api/card/new', { project, title: 'Kites' })).projects[0].cards[0].id;
  assert.equal((await post('Riley', '/api/card', { id: card, action: 'move' })).status, 400); assert.equal((await post('Rob', '/api/card', { id: card, action: 'move', to: 'x' })).status, 400);
  assert.equal((await post('Rob', '/api/card', { id: card, action: 'move', to: null })).status, 200); const [shelf] = await see('Riley'); assert.deepEqual([shelf.name, shelf.shelf, shelf.cards[0].title, shelf.cards[0].canRemove], ['New projects', true, 'Kites', false]);
  const { started, projects } = await post('Riley', '/api/card', { id: card, action: 'start', name: 'Kite club' }), club = projects.find((p) => p.id === started); assert.deepEqual([club.name, club.lead, club.cards[0].title, club.people.length], ['Kite club', 'Riley', 'Kites', 3]);
  assert.equal((await post('Rob', '/api/card', { id: card, action: 'start', name: 'Mine now' })).status, 400); assert.equal((await see('Rob')).at(-1).cards.length, 0);
});

test('over Telegram: /board shows your own projects, only in private', async (t) => {
  const tg = await fakeTelegram(t), env = await testHub(t, { token: TOKEN, telegramBase: tg.base }), { hub } = env, group = { id: -500, type: 'group' };
  await until(() => env.logs.some((l) => l.includes('listening')));
  const dylan = hub.store.addMember({ name: 'Dylan', role: 'admin', telegramId: 10 }), riley = hub.store.addMember({ name: 'Riley', telegramId: 20 });
  const [d, r] = [tg.person(10, 'D'), tg.person(20, 'R')];
  tg.move(d, group, 'member'); await tg.settled();
  const id = hub.projects.makeProject(riley, { name: 'Gift', kind: 'research' }); hub.projects.makeCard(riley, id, { title: 'Buy a hat' });
  tg.write(d, '/board Gift'); tg.write(r, '/board'); tg.write(r, '/board', group); tg.write(tg.person(66, 'M'), '/board Gift'); await tg.settled();
  assert.match(tg.said(10).at(-1), /not in any projects/);
  assert.equal(tg.said(20).at(-1), 'Gift\n\nTo do (1)\n1. Buy a hat\n   Free to take.');
  assert.ok(!tg.said(-500).join().includes('Buy a hat')); assert.equal(tg.said(66).length, 0);
  hub.projects.changeProject(riley, id, { action: 'add', person: 'Dylan' }); await tg.settled();
  assert.equal(tg.said(10).at(-1), 'Riley added you to Gift. Send /board to see it.');
  const buttons = (m) => (m.reply_markup?.inline_keyboard ?? []).map((row) => row.map((b) => [b.text, b.callback_data])), last = (method) => tg.calls.findLast((c) => c.method === method && c.chat_id === 10), press = async (who, data) => { tg.press(who, data); await tg.settled(); };
  tg.write(d, '/board'); await tg.settled(); assert.match(tg.said(10).at(-1), /^Gift/, 'with one project there is nothing to pick'); assert.deepEqual(buttons(last('sendMessage')), []);
  const trip = hub.projects.makeProject(dylan, { name: 'Trip', kind: 'code' }), both = [[['Gift', `board:show:${id}`]], [['Trip', `board:show:${trip}`]]]; tg.write(d, '/board'); await tg.settled(); assert.equal(tg.said(10).at(-1), 'Which project?'); assert.deepEqual(buttons(last('sendMessage')), both);
  // A tap shows the cards in the same message, and another one goes back.
  const sent = tg.said(10).length; await press(d, `board:show:${id}`); let now = last('editMessageText'); assert.equal(now.text, 'Gift\n\nTo do (1)\n1. Buy a hat\n   Free to take.'); assert.deepEqual(buttons(now), [[['Other projects', 'board:all:0']]]);
  await press(d, 'board:all:0'); now = last('editMessageText'); assert.equal(now.text, 'Which project?'); assert.deepEqual(buttons(now), both); assert.equal(tg.said(10).length, sent);
  tg.write(d, '/board gif'); await tg.settled(); assert.match(tg.said(10).at(-1), /^Gift/); tg.write(d, '/board Nope'); await tg.settled(); assert.equal(tg.said(10).at(-1), "I can't find that one. Which project?"); assert.deepEqual(buttons(last('sendMessage')), both);
  // An old button shows nothing to someone who isn't in the project, or isn't in the office.
  hub.projects.changeProject(riley, id, { action: 'drop', person: 'Dylan' }); const edits = () => tg.calls.filter((c) => c.method === 'editMessageText').length, before = edits(); await press(d, `board:show:${id}`); await press(tg.person(66, 'M'), `board:show:${id}`); assert.equal(edits(), before); assert.ok(!tg.said(66).length);
});

test('a project keeps the whole name somebody gave it, and its lead can change it', async (t) => {
  const { hub } = await testHub(t), { store, projects } = hub, [dylan, rob] = ['Dylan', 'Rob'].map((name) => store.addMember({ name, ...(name === 'Dylan' ? { role: 'admin' } : {}) })), name = "A great steering wheel that doesn't fly out of my hands while I'm driving";
  const idea = (title) => { projects.makeCard(rob, projects.shelf().id, { title }); return store.sql('SELECT id FROM card WHERE title = ?').get(title).id; }, called = (id) => projects.view(rob).find((p) => p.id === id).name;
  const one = projects.startFrom(rob, idea(name)); assert.equal(called(one), name); const two = projects.startFrom(rob, idea('Second'), { name: `${name} home` }); assert.equal(called(two), `${name} home`);
  assert.throws(() => projects.startFrom(rob, idea('Third'), { name: `${name} home again` }), /That name is too long\. It has 84 letters, and 80 is the most\./); assert.throws(() => projects.changeProject(rob, one, { action: 'rename', name: 'x'.repeat(81) }), /too long/); assert.throws(() => projects.changeProject(rob, one, { action: 'rename', name: ' ' }), /Give the project a name/);
  projects.changeProject(rob, one, { action: 'rename', name: 'Wheels' }); assert.equal(called(one), 'Wheels'); assert.throws(() => projects.changeProject(rob, two, { action: 'rename', name: 'wheels' }), /already have a project called wheels/); assert.throws(() => projects.changeProject(dylan, one, { action: 'rename', name: 'Mine' }), /Only the person leading/);
});
