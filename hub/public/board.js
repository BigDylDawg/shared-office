import { WINGS } from '/scene/wings.js';
import { $, ask, connect, el } from '/live.js';

// What's being worked on comes first. A group with no cards isn't drawn.
const GROUPS = [['doing', 'Doing'], ['checking', 'Waiting for a check'], ['todo', 'To do'], ['done', 'Done']];
const LONG = 140; // details longer than this are folded to three lines
const BLOCKED = { // why a job can't go straight to your agent
  old: 'The office program on your computer needs an update first. The bot has sent you how.',
  off: 'Your computer isn’t set to take jobs yet. The bot has sent you how.',
  auto: 'Your app is set to act without asking you, so jobs aren’t passed on. The bot has sent you how to change that.',
  offline: 'Your computer isn’t connected right now. Open the app and the office program, then try again.',
  closed: 'Munder Difflin is closed on your computer. Open it, wait a minute, then try again.',
  agent: 'None of the agents you share is awake. Wake one up, then try again.',
  noclaude: 'I can’t find Claude Code on your computer. The bot has sent you what to check.',
  none: 'You haven’t connected a computer yet. Send /setup to the office bot in Telegram.',
};
/** "Rob's Michael", but not "Rob's Rob's Michael" when the agent already has their name in it. */
const whose = (owner, agent) => (agent.toLowerCase().startsWith(owner.toLowerCase()) ? agent : `${owner}'s ${agent}`);
const unfolded = new Set(); // ids of cards whose details are showing in full
let you = null, wings = [], projects = null, chosen = Number(location.hash.slice(1)) || null, moving = null; // `moving` is the card whose list of projects is open

const lines = new Map(); // card id -> its line about what happens next, for cards an agent should be building
/** What happens next. For work an agent should be doing now, it also says if anyone in that office is. */
function nextText({ next }) {
  const w = next.builder && wings.find((x) => x.name === next.builder);
  if (!w) return next.text;
  const now = w.computer !== 'online' ? `${w.name}’s computer isn’t connected right now.` : w.app !== 'open' ? `Munder Difflin is closed on ${w.name}’s computer.` : w.agents?.some((a) => a.state === 'working') ? `${w.name}’s office is working now.` : `Nobody in ${w.name}’s office is working right now.`;
  return `${next.text} ${now}`;
}

/** The project you picked. Otherwise the one with the newest card, so a new idea is the first thing you see. */
const newest = (p) => Math.max(0, ...p.cards.map((c) => c.made));
const current = () => projects?.find((p) => p.id === chosen) ?? projects?.toSorted((a, b) => newest(b) - newest(a))[0] ?? null;
const say = (text, bad = false) => { $('said').textContent = text; $('said').className = bad ? 'bad' : ''; };

function details(c) {
  const text = el('p', c.note);
  if (c.note.length <= LONG) return [text];
  const more = button('', () => { if (!unfolded.delete(c.id)) unfolded.add(c.id); show(); });
  const show = () => {
    const all = unfolded.has(c.id), words = all ? 'Show less' : 'Read all';
    text.className = all ? '' : 'folded'; more.textContent = words;
    more.setAttribute('aria-expanded', all); more.setAttribute('aria-label', `${words}: ${c.title}`);
  };
  more.className = 'more'; show();
  return [text, more];
}

/** Sends a change, then shows what the hub says is true now, whether or not it agreed. */
async function change(path, body, done) {
  try { const got = await ask(path, body); projects = got.projects; say((typeof done === 'function' ? done(got) : done) ?? ''); draw(); return true; } catch (error) {
    say(error.message, true);
    try { ({ projects } = await ask('/api/projects')); draw(); } catch { /* the connection notice covers this */ }
    return false;
  }
}
function button(text, act, label) { const b = el('button', text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.addEventListener('click', act); return b; }

function cardFor(c, p) {
  const item = el('li'), wing = p.people.find((m) => m.name === c.owner)?.wing;
  item.id = `card-${c.id}`; item.tabIndex = -1;
  item.style.setProperty('--wing', wing === undefined ? 'var(--line)' : WINGS[wing].a);
  item.append(el('h3', c.title));
  if (c.next) { const line = el('p', nextText(c)); line.className = c.next.you ? 'next you' : 'next'; item.append(line); if (c.next.builder) lines.set(c.id, () => { const text = nextText(c); if (line.textContent !== text) line.textContent = text; }); }
  if (c.note) item.append(...details(c));
  const agents = (wings.find((w) => w.name === you)?.agents ?? []).filter((a) => !a.temp), boss = (agents.find((a) => a.boss) ?? agents[0])?.name;
  const who = c.owner ? (c.agent ? whose(c.owner, c.agent) : c.owner) : `Added by ${c.madeBy ?? 'someone who left'}`;
  item.append(el('small', `${c.number}. ${who}${c.checkedBy ? `, checked by ${c.checkedBy}` : ''}`));
  const row = el('div', null, 'row'), may = c.yours || p.youLead, alone = p.people.length === 1;
  const act = (text, action, done, extra) => row.append(button(text, async () => { await change('/api/card', { id: c.id, action, ...extra?.() }, done); $(`card-${c.id}`)?.focus(); }, `${text}: ${c.title}`));
  if (c.state === 'todo' && p.shelf) row.append(button('Make it a project', () => start(c), `Make it a project: ${c.title}`));
  else if (c.state === 'todo') {
    let pick = null;
    if (agents.length) { pick = el('select'); pick.setAttribute('aria-label', `Who will do it: ${c.title}`); pick.append(new Option('Me', ''), ...agents.map((a) => new Option(a.name.toLowerCase().startsWith(String(you).toLowerCase()) ? a.name : `My ${a.name}`, a.name))); pick.value = boss; row.append(pick); }
    act('Take it', 'take', ({ going }) => (going ? `It’s yours. ${going} is getting it now, and will show you a plan before anything changes. Watch Telegram.` : 'It’s yours. The office bot sent you the job in Telegram, with what to do next.'), () => ({ agent: pick?.value ?? '' }));
  }
  const sent = ({ going, why }) => (going ? `${going} is getting it now. Open Munder Difflin to see it.` : BLOCKED[why]);
  if (c.state === 'doing' && c.yours && !c.given && boss) act(`Send to ${agents.some((a) => a.name === c.agent) ? c.agent : boss}`, 'send', sent);
  if (c.state === 'checking' && !c.yours && !c.next?.empty && p.repo?.startsWith('https://github.com/')) act('Have Claude read it', 'send', ({ going, why }) => (going ? 'Claude is reading it on your computer. The answer comes to you in Telegram.' : BLOCKED[why]));
  if (c.canHelp) act('Offer help', 'help', ({ owner }) => `I asked ${owner}. If they say yes, a part of it becomes a card for you.`);
  if (c.state === 'doing' && may) { if (!p.watched) act('Ready to check', 'ready', 'Someone else can check it now.'); act('Put back', 'put-back', c.agent && c.yours ? `Back on the board. If ${c.agent} already has it, tell them to stop.` : 'Back on the board.'); }
  if (c.state === 'checking') { if ((!c.yours || alone) && !c.next?.empty) act('Looks good', 'done', 'Done.', () => ({ version: c.work?.version ?? null })); act('Not yet', 'not-yet', 'Back to Doing.'); }
  if (c.state === 'checking' && c.next?.empty && p.youLead && (!c.yours || alone)) { const b = button('Done anyway', () => { if (confirm(`I can't see any finished work for "${c.title}" on GitHub. Cards that wait for it will go ahead. Call it done anyway?`)) change('/api/card', { id: c.id, action: 'done', anyway: true }, 'Done.'); }, `Done anyway: ${c.title}`); b.className = 'quiet'; row.append(b); }
  if (c.state === 'done') act('Reopen', 'reopen', 'Back on the board.');
  if (c.canRemove && c.state === 'todo') { const b = button('Move', () => { moving = moving === c.id ? null : c.id; draw(); $(`card-${c.id}`)?.querySelector('.places button')?.focus(); }, `Move to another project: ${c.title}`); b.className = 'quiet'; b.setAttribute('aria-expanded', moving === c.id); row.append(b); }
  if (c.canRemove && ['todo', 'done'].includes(c.state)) { const b = button('Remove', () => { if (confirm(`Remove "${c.title}"? This can't be undone.`)) change('/api/card', { id: c.id, action: 'remove' }, 'Removed.'); }, `Remove: ${c.title}`); b.className = 'quiet'; row.append(b); }
  item.append(row);
  if (moving === c.id && c.state === 'todo') item.append(places(c, p));
  return item;
}
/** Where a card can go: the other projects you're in, and the board for new ones. */
function places(c, p) {
  const row = el('div', null, 'row places'), go = (name, to, more = '') => row.append(button(name + more, async () => { moving = null; await change('/api/card', { id: c.id, action: 'move', to }, `Moved to ${name}.`); }, `Move to ${name}: ${c.title}`));
  row.append(el('span', 'Move to:'));
  for (const x of projects) if (x.id !== p.id && !x.shelf) go(x.name, x.id);
  if (!p.shelf) go('New projects', null, ' (everyone sees it)');
  row.append(button('Cancel', () => { moving = null; draw(); $(`card-${c.id}`)?.focus(); }));
  return row;
}
/** Makes an idea its own project. The name can be changed first. */
async function start(c) {
  const short = c.title.length <= 80 ? c.title : c.title.slice(0, 81).replace(/\s+\S*$/, ''), name = prompt('What should the project be called? You lead it, and everyone in the office is in it.', short);
  if (name?.trim()) await change('/api/card', { id: c.id, action: 'start', name }, ({ started }) => { chosen = started; return `${name.trim()} is a project now, and you lead it.`; });
}

function draw() {
  if (!projects) return;
  const p = current(), focused = document.activeElement?.id;
  lines.clear();
  chosen = p?.id ?? null;
  history.replaceState(null, '', p ? `#${p.id}` : location.pathname);
  $('tabs').replaceChildren(...projects.map((x) => { const open = x.cards.filter((c) => c.state !== 'done').length, b = button(x.name, () => { chosen = x.id; moving = null; say(''); draw(); }, `${x.name}, ${open} open ${open === 1 ? 'card' : 'cards'}`); if (open) b.append(' ', el('span', open)); if (x === p) b.setAttribute('aria-current', 'true'); return b; }));
  $('none').hidden = !!p; $('project').hidden = !p;
  if (p) {
    $('name').textContent = p.name;
    $('about').textContent = p.shelf ? 'Ideas that aren’t a project yet. Everyone in the office sees this board.' : `${p.kind === 'code' ? 'App or code' : 'Research or planning'}. ${p.lead ? `${p.youLead ? 'You lead' : `${p.lead} leads`} it.` : 'Nobody leads it right now.'} In it: ${p.people.map((m) => m.name).join(', ')}.`;
    $('repo').hidden = !p.repo; if (p.repo) { $('repo').firstElementChild.href = p.repo; $('repo').firstElementChild.textContent = p.repo.replace('https://', ''); }
    $('take-lead').hidden = !!p.lead;
    $('manage').hidden = !p.youLead || p.shelf;
    $('everybody').checked = p.everybody; $('lead-only').checked = p.leadOnly; $('lead-only-row').hidden = !p.watched; // only work on GitHub can be merged from here
    const groups = GROUPS.map(([state, title]) => {
      const cards = p.cards.filter((c) => c.state === state), part = el('section'), list = el('ul');
      if (!cards.length) return null;
      if (state === 'done') cards.reverse();
      list.append(...cards.map((c) => cardFor(c, p)));
      const heading = el('h2', `${state === 'checking' && p.people.length === 1 ? 'Waiting for your check' : title} `); heading.append(el('span', cards.length));
      part.append(heading, list);
      return part;
    }).filter(Boolean);
    $('groups').replaceChildren(...(groups.length ? groups : [el('p', p.shelf ? 'No ideas waiting. Add one above.' : 'No cards yet. Add the first one above.', 'empty')]));
    if (p.youLead) {
      const inIt = new Set(p.people.map((m) => m.name));
      $('people').replaceChildren(...wings.filter((w) => w.name && w.name !== you).map((w) => {
        const row = el('li', w.name);
        row.append(inIt.has(w.name) ? button('Take out', () => change('/api/project', { id: p.id, action: 'drop', person: w.name }, `${w.name} can't see this project any more.`), `Take ${w.name} out`) : button('Add', () => change('/api/project', { id: p.id, action: 'add', person: w.name }, `${w.name} can see this project now.`), `Add ${w.name}`));
        return row;
      }));
    }
  }
  if (focused?.startsWith('card-')) $(focused)?.focus();
}

/** The people boxes in the new project form. Rebuilt only when the office changes, so ticks aren't lost. */
function drawPeople() {
  const names = wings.filter((w) => w.name && w.name !== you).map((w) => w.name), box = $('new-people');
  if (box.dataset.names === names.join('\n')) return;
  box.dataset.names = names.join('\n');
  const tick = (name, value, text) => { const l = el('label'), i = el('input'); i.type = 'checkbox'; i.name = name; i.value = value; l.append(i, ` ${text}`); return l; };
  box.replaceChildren(el('legend', 'Who is in it with you?'), tick('everybody', 'yes', 'Everybody, also people who join later'), ...names.map((n) => tick('people', n, n)));
  allOrSome();
  box.hidden = !names.length;
}

/** With Everybody ticked, there is nobody left to pick. */
function allOrSome() { const { everybody, people } = $('new-project').elements; for (const i of people ? people.length === undefined ? [people] : people : []) i.disabled = everybody.checked; }
$('new-people').addEventListener('change', allOrSome);
$('new-project').addEventListener('reset', () => setTimeout(allOrSome));
$('new-project').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target, data = new FormData(form), had = new Set(projects?.map((p) => p.id));
  if (await change('/api/project/new', { name: data.get('name'), kind: data.get('kind'), repo: data.get('repo'), people: data.getAll('people'), everybody: data.has('everybody') }, data.has('everybody') ? 'Project made. Everybody in the office can see it.' : 'Project made. Only the people in it can see it.')) {
    chosen = projects.find((p) => !had.has(p.id))?.id ?? chosen;
    form.reset(); form.closest('details').open = false; draw();
  }
});
$('new-card').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target, data = new FormData(form);
  if (await change('/api/card/new', { project: chosen, title: data.get('title'), note: data.get('note') }, 'Card added.')) { form.reset(); form.elements.title.focus(); }
});
$('take-lead').addEventListener('click', () => change('/api/project', { id: chosen, action: 'lead' }, 'You lead this project now.'));
$('lead-only').addEventListener('change', ({ target }) => change('/api/project', { id: current().id, action: 'lead-only', on: target.checked }, target.checked ? 'Only you add work to this project now.' : 'People can add their own approved cards now.'));
$('everybody').addEventListener('change', ({ target }) => change('/api/project', { id: current().id, action: 'everybody', on: target.checked }, target.checked ? 'Everybody is in it now, and people who join later will be too.' : 'People who join the office stay out of it until you add them.'));
$('rename').addEventListener('click', () => { const p = current(), name = prompt('What should the project be called?', p.name); if (name?.trim() && name.trim() !== p.name) change('/api/project', { id: p.id, action: 'rename', name }, 'Renamed.'); });
$('close').addEventListener('click', () => { const p = current(); if (confirm(`Close ${p.name}? It leaves everyone's board, and there is no button yet to bring it back.`)) change('/api/project', { id: p.id, action: 'close' }, `${p.name} is closed.`); });

connect({
  show(now) {
    if (now.you) you = now.you;
    const before = JSON.stringify([wings.map((w) => [w.name, w.agents?.map((a) => a.name)]), you]);
    wings = now.floor.wings;
    document.title = `Board · ${now.floor.office}`;
    if (JSON.stringify([wings.map((w) => [w.name, w.agents?.map((a) => a.name)]), you]) !== before) { drawPeople(); draw(); }
    for (const line of lines.values()) line();
  },
  projects(list) { projects = list; draw(); },
});
