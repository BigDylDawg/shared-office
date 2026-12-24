import { $, connect, el } from '/live.js';
import { borrow, guestSign } from '/scene/layout.js';
import { fit } from '/scene/names.js';
import { openScene } from '/scene/scene.js';
import { WINGS } from '/scene/wings.js';

const STATE = { working: 'Working', idle: 'Idle', stuck: 'Stuck', asleep: 'Asleep', unknown: 'Here' };
const still = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)');
let floor = null, ahead = 0, board = null, projects = null, open = null; // `projects` stays null until they have arrived

function ago(time) {
  const minutes = Math.max(0, Math.round((Date.now() + ahead - time) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}
/** Who borrows this wing, because their own is full. */
const guestIn = (w) => borrow(floor.wings)[w.wing];
function lineFor(w) {
  const guest = ['none', undefined].includes(w.computer) ? guestIn(w) : null, desks = guest ? ` ${guestSign(guest)} use the desks` : '';
  if (!w.name) return guest ? `Nobody has this wing yet.${desks}` : 'Nobody has this wing yet';
  if (w.computer === 'none') return `No computer connected yet${guest ? `.${desks}` : ''}`;
  if (w.computer === 'offline') return `Offline, last seen ${ago(w.lastSeen)}`;
  if (w.app === 'closed') return 'Online, app closed';
  if (w.app === 'unreadable') return 'Online, but the link needs an update';
  return w.agents.length ? 'Online' : 'Online, no agents shared';
}

// ---- what they are working on. Only cards from projects you're in ever reach this page
const big = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const cardsOf = (w) => (projects ?? []).flatMap((p) => p.cards.filter((c) => c.owner === w.name).map((c) => ({ ...c, project: p.name, projectId: p.id })));
const away = (w) => (w.computer !== 'online' ? 'on hold until the computer is back' : w.app !== 'open' ? 'on hold until the app is open' : null);
/** A few words, and when the agent said them. An office that is away, or has nobody working, isn't said to be busy. */
function nowOf(c, w) {
  const { text, at, busy, quiet } = c.now;
  if (busy && c.agent && away(w)) return { text: away(w) };
  return quiet && !w.agents.some((a) => a.state === 'working') ? { text: quiet } : { text, at };
}
const current = (w) => cardsOf(w).filter((c) => c.now).sort((a, b) => !!b.now.busy - !!a.now.busy || (b.now.at ?? b.changed) - (a.now.at ?? a.changed));
/** One line about these cards: the liveliest one, and how many more there are. */
function glance(cards, w) {
  const [c] = cards, now = nowOf(c, w), line = el('p', `${c.title}: ${now.text}`, 'now');
  if (now.at) line.append(el('small', `, ${ago(now.at)}`));
  if (cards.length > 1) line.append(el('small', `. ${cards.length - 1} more ${cards.length > 2 ? 'cards' : 'card'}`));
  return line;
}

// ---- the picture, with a button over each wing and a link over the board
const doors = WINGS.map((look, i) => { const door = el('button'); Object.assign(door, { type: 'button', hidden: true, onclick: () => show(floor.wings[i].name ? i : guestIn(floor.wings[i]).wing) }); $('stage').append(door); return door; });
const toBoard = Object.assign(el('a'), { href: '/board', title: 'Open the Board' }); toBoard.setAttribute('aria-label', 'The shared board. Open the Board'); $('stage').append(toBoard);
const spare = () => { const { paddingLeft, paddingRight } = getComputedStyle($('live')); return Math.max(0, $('live').clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)); };
const scene = openScene($('building'), { space: spare, onPlan(room) {
  const put = (thing, { x, y, w, h }, within = { x: 0, y: 0, w: room.w, h: room.h }) => { for (const [side, n] of [['left', (x - within.x) / within.w], ['top', (y - within.y) / within.h], ['width', w / within.w], ['height', h / within.h]]) thing.style[side] = `${n * 100}%`; };
  $('stage').className = room.kind; $('stage').style.setProperty('--ratio', room.w / room.h); $('stage').style.setProperty('--unit', `${100 / room.w}cqw`);
  for (const isle of room.islands) { put(doors[isle.wing], isle); if (doors[isle.wing].firstChild) put(doors[isle.wing].firstChild, isle.note, isle); doors[isle.wing].place = (note) => put(note, isle.note, isle); }
  put(toBoard, room.link);
} });
const under = (e) => scene.at(e.offsetX / $('building').clientWidth, e.offsetY / $('building').clientHeight); // somebody by the coffee, or in the line
$('building').onclick = (e) => { const wing = under(e); if (wing !== null) show(wing); };
$('building').onmousemove = (e) => { $('building').style.cursor = under(e) === null ? '' : 'pointer'; };
// A note on a wing is never cut off. The letters get smaller first, and when that would be too small to read, only the title stays. The details have the rest.
const ruler = document.createElement('canvas').getContext('2d'), NOTE = { width: 180, height: 32 / 1.24, size: 12.6 };
const wide = (text) => { ruler.font = '700 100px "Atkinson Hyperlegible",Verdana,sans-serif'; return ruler.measureText(text).width / 100; };
function noteOf(said, short, kind) {
  const all = fit(said, NOTE, wide), { size, lines } = all.size >= 10 ? all : fit(short, NOTE, wide), note = el('span', lines.join('\n'), kind);
  note.style.fontSize = `calc(var(--unit)*${size})`; note.style.lineHeight = 1.24;
  return note;
}
function writeDoors() {
  floor.wings.forEach((w, i) => {
    const cards = w.name && !away(w) ? current(w) : [], stuck = away(w) ? [] : (w.agents ?? []).filter((a) => a.state === 'stuck');
    const said = stuck.length ? `${stuck[0].name} ${stuck.length > 1 ? `and ${stuck.length - 1} more are` : 'is'} stuck` : cards.length ? `${cards[0].title}: ${nowOf(cards[0], w).text}` : w.name && (away(w) || !w.agents.length) ? lineFor(w) : '';
    const guest = guestIn(w), whose = w.name ?? guest?.name;
    doors[i].hidden = !whose; doors[i].title = whose ? `See what ${whose}'s office is doing` : '';
    if (doors[i].dataset.said !== said) { doors[i].dataset.said = said; doors[i].replaceChildren(...(said ? [noteOf(said, stuck.length || !cards.length ? said : cards[0].title, stuck.length ? 'stuck' : '')] : [])); if (said) doors[i].place?.(doors[i].firstChild); }
    doors[i].setAttribute('aria-label', `${w.name ? `${w.name}'s wing` : guest ? guestSign(guest) : 'Free wing'}. ${said ? `${said}. ` : ''}See details`);
  });
}

const STEPS = ['Plan', 'OK', 'Build', 'Check'];
const unfolded = new Set(); // cards whose plan is showing
function about(c, w) {
  const item = el('article'), now = nowOf(c, w), line = el('p', big(now.text), 'now'), links = el('p'), steps = el('ol', null, 'steps');
  if (now.at) line.append(el('small', `, ${ago(now.at)}`));
  steps.setAttribute('aria-label', 'How far it is');
  (c.agent ? STEPS : STEPS.slice(2)).forEach((word, i, all) => { const n = i + STEPS.length - all.length, step = el('li', word, n < c.step ? 'past' : ''); if (n === c.step) step.setAttribute('aria-current', 'step'); steps.append(step); });
  item.append(el('h4', c.title), el('small', `Card ${c.number} in ${c.project}${c.agent ? `, with ${c.agent}` : ''}`), line, steps);
  if (c.next?.you) item.append(el('p', c.next.text, 'you'));
  const older = c.notes.filter((n) => n.at !== now.at);
  if (older.length) { const log = el('ul', null, 'log'); log.append(...older.map((n) => { const row = el('li', big(n.text)); row.append(el('small', `, ${ago(n.at)}`)); return row; })); item.append(el('small', 'Before that'), log); }
  if (c.note) item.append(el('p', `The card asks for: ${c.note}`));
  if (c.plan) {
    const fold = el('details'); fold.open = unfolded.has(c.id); fold.append(el('summary', 'The plan you approved'), el('p', c.plan, 'plan'));
    fold.addEventListener('toggle', () => (fold.open ? unfolded.add(c.id) : unfolded.delete(c.id))); item.append(fold);
  }
  const link = (text, href) => Object.assign(el('a', text), { href });
  if (c.work?.url.startsWith('https://github.com/')) links.append(link('See the work on GitHub', c.work.url), ...(c.work.at ? [el('small', `, changed ${ago(c.work.at)}`)] : []), ' ');
  links.append(link('Open the Board', `/board#${c.projectId}`)); item.append(links);
  return item;
}
function writeDetail() {
  const w = floor?.wings[open];
  if (!w?.name) { if ($('detail').open) $('detail').close(); return; }
  const body = $('detail-body'), all = cardsOf(w), now = current(w), waiting = all.filter((c) => c.state === 'checking' && !c.now), done = all.filter((c) => c.state === 'done').sort((a, b) => b.changed - a.changed).slice(0, 3), parts = [], held = document.activeElement?.closest?.('#detail-body') ? [...body.querySelectorAll('a,summary')].indexOf(document.activeElement) : -1, top = $('detail').scrollTop;
  const list = (cards, text) => { const x = el('ul', null, 'short'); x.append(...cards.map((c) => { const row = el('li'); row.append(el('b', c.title), el('small', ` ${text(c)}`)); return row; })); return x; };
  $('detail').style.setProperty('--wing', WINGS[open].a); $('detail-name').textContent = `${w.name}'s wing`;
  if (w.agents?.length) { const who = el('ul', null, 'agents'); who.append(...w.agents.map((a) => { const row = el('li'); row.append(`${a.name}: `, el('em', STATE[a.state] ?? '', a.state)); return row; })); parts.push(who); } else parts.push(el('p', lineFor(w)));
  if (w.agents?.some((a) => a.state === 'stuck')) parts.push(el('p', `Stuck means the app saw an agent going round in circles and stepped in. ${w.name} can open the app and have a look.`));
  parts.push(el('h3', 'Right now'));
  if (!projects) parts.push(el('p', 'Getting the cards...'));
  else if (now.length) parts.push(...now.map((c) => about(c, w)));
  else parts.push(el('p', w.agents?.some((a) => a.state === 'working') ? "Someone here is working, but not on a card you can see. The office only knows about cards on the Board." : `No card in progress${projects.length ? '' : '. You see cards here once you join a project'}.`));
  if (waiting.length) parts.push(el('h3', 'Waiting for a check'), list(waiting, (c) => c.next?.text ?? ''));
  if (done.length) parts.push(el('h3', 'Finished lately'), list(done, (c) => `${c.project}, ${ago(c.changed)}`));
  body.replaceChildren(...parts); $('detail').scrollTop = top;
  if (held >= 0) body.querySelectorAll('a,summary')[held]?.focus();
}
function show(i) {
  open = i; writeDetail();
  if (!$('detail').open) $('detail').showModal();
  $('detail').scrollTop = 0; history.replaceState(null, '', `#${encodeURIComponent(floor.wings[i].name.toLowerCase())}`);
}
$('close-detail').onclick = () => $('detail').close();
$('detail').addEventListener('click', (e) => { if (e.target === $('detail')) $('detail').close(); }); // the dark part around it
$('detail').addEventListener('close', () => { open = null; history.replaceState(null, '', location.pathname); });
/** A link like /#rob opens that wing. */
function follow() { const name = decodeURIComponent(location.hash.slice(1)), i = name ? floor.wings.findIndex((w) => w.name?.toLowerCase() === name) : -1; if (i >= 0 && open !== i) show(i); }

function write() { writeList(); writeDoors(); if (open !== null) writeDetail(); }
function writeList() {
  const held = document.activeElement?.closest?.('#wings') ? document.activeElement.dataset.wing : null;
  $('wings').replaceChildren(...floor.wings.map((w) => {
    const item = el('li');
    item.style.setProperty('--wing', WINGS[w.wing].a);
    item.append(el('h2', w.name ? `${w.name}'s wing` : 'Free wing'), el('p', lineFor(w)));
    const cards = w.name ? current(w) : [], rest = cards.filter((c) => !w.agents?.some((a) => a.name === c.agent));
    if (w.agents?.length) {
      const list = el('ul');
      for (const a of w.agents) {
        const row = el('li'), who = el('span');
        who.append(el('b', a.name));
        if (a.role && a.role.toLowerCase() !== a.name.toLowerCase()) who.append(el('small', a.boss ? 'runs this office' : a.role));
        row.append(who, el('em', STATE[a.state] ?? '', a.state));
        const theirs = cards.filter((c) => c.agent === a.name); if (theirs.length) row.append(glance(theirs, w));
        list.append(row);
      }
      item.append(list);
    }
    if (rest.length) item.append(glance(rest, w));
    if (w.name) { const more = el('button', 'Details'); Object.assign(more, { type: 'button', onclick: () => show(w.wing) }); more.dataset.wing = w.wing; more.setAttribute('aria-label', `Details: ${w.name}'s wing`); item.append(more); }
    return item;
  }));
  if (held !== null) document.querySelector(`#wings [data-wing="${held}"]`)?.focus();
}

const draw = () => scene.show({ wings: floor.wings, board });
connect({
  show(now) { ({ floor, ahead } = now); document.title = `${now.line} · ${floor.office}`; write(); follow(); draw(); },
  projects(list) {
    projects = list; if (floor) write();
    list = list.filter((p) => !p.shelf); // ideas aren't work yet
    const cards = list.flatMap((p) => p.cards.filter((c) => c.state !== 'done')
      .map((c) => ({ number: c.number, wing: p.people.find((m) => m.name === c.owner)?.wing ?? null, state: c.state })));
    board = { projects: list.length, open: cards };
    if (floor) draw();
  },
});
setInterval(() => { if (floor && !document.hidden) write(); }, 30_000); // keeps the times current
addEventListener('hashchange', () => floor && follow());

// ---- the picture only moves while somebody can see it, and never for people who asked for less motion
const calm = () => scene.still(still.matches), lamps = () => scene.evening(dark.matches);
calm(); lamps(); still.addEventListener('change', calm); dark.addEventListener('change', lamps);
let seen = true; const wake = () => scene.awake(seen && !document.hidden && $('notice').hidden);
new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe($('stage'));
new MutationObserver(wake).observe($('notice'), { attributeFilter: ['hidden'] });
document.addEventListener('visibilitychange', () => { if (!document.hidden && floor) write(); wake(); });
addEventListener('resize', () => scene.again());
document.fonts.load('700 20px "Atkinson Hyperlegible"').then(() => { scene.again(true); for (const door of doors) delete door.dataset.said; if (floor) writeDoors(); }); // the notes are measured with the same letters
