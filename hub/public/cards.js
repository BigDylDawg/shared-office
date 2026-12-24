// Cards as the Floor shows them: on a wing, and on the shared board when you click it. Everything here comes from the
// list the Board gets too, so it only ever holds projects you're in.
import { el } from './live.js';
import { WINGS } from './scene/wings.js';

export const clock = { ahead: 0 }; // how much later it is on the hub than here
export function ago(time) {
  const minutes = Math.max(0, Math.round((Date.now() + clock.ahead - time) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}
export const big = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** "Rob's Michael", but not "Rob's Rob's Michael" when the agent already has their name in it. */
export const whose = (owner, agent) => (agent.toLowerCase().startsWith(owner.toLowerCase()) ? agent : `${owner}'s ${agent}`);
/** A project's cards, each with the project it's in. */
export const cardsIn = (p) => p.cards.map((c) => ({ ...c, project: p.name, projectId: p.id }));

export const away = (w) => (w.computer !== 'online' ? 'on hold until the computer is back' : w.app !== 'open' ? 'on hold until the app is open' : null);
/** A few words, and when the agent said them. An office that is away, or has nobody working, isn't said to be busy. */
export function nowOf(c, w) {
  const { text, at, busy, quiet } = c.now;
  if (busy && c.agent && away(w)) return { text: away(w) };
  return quiet && !w.agents.some((a) => a.state === 'working') ? { text: quiet } : { text, at };
}
const wingOf = (c, wings) => (c.owner ? wings.find((w) => w.name === c.owner) : undefined);
/** The latest about any card, also one nobody has or that is done. `you` means it's your turn. */
export function latest(c, w) {
  if (c.next?.you) return { text: c.next.text, you: true };
  if (c.now) return w ? nowOf(c, w) : { text: c.now.text, at: c.now.at };
  if (c.next) return { text: c.next.text };
  return { text: c.state === 'done' ? `done${c.checkedBy ? `, checked by ${c.checkedBy}` : ''}` : 'nothing new', at: c.changed };
}
const holder = (c) => (c.owner ? (c.agent ? whose(c.owner, c.agent) : c.owner) : c.state === 'done' ? 'Someone who left' : 'Nobody has it yet');

const STEPS = ['Plan', 'OK', 'Build', 'Check'], LATELY = 3;
export const doneLately = (cards) => cards.filter((c) => c.state === 'done').sort((a, b) => b.changed - a.changed).slice(0, LATELY);
/** A project's cards by how far they are. A card nobody has comes after the ones being planned. A step without cards is left out. */
export function bySteps(p) {
  const cards = cardsIn(p), open = cards.filter((c) => c.state !== 'done');
  return [...STEPS.map((name, i) => ({ name, cards: open.filter((c) => c.step === i).sort((a, b) => (a.state === 'todo') - (b.state === 'todo')) })), { name: 'Done lately', cards: doneLately(cards) }].filter((s) => s.cards.length);
}

const link = (text, href) => Object.assign(el('a', text), { href });
const unfolded = new Set(); // cards whose plan is showing
/** One card in full. `w` is the wing of whoever has it. On the shared board it also says who that is. */
export function about(c, w, { board = false } = {}) {
  const item = el('article'), now = c.now && w ? nowOf(c, w) : latest(c, w), line = el('p', big(now.text), now.you ? 'you' : 'now'), links = el('p'), steps = el('ol', null, 'steps'), free = c.state === 'todo';
  if (now.at) line.append(el('small', `, ${ago(now.at)}`));
  steps.setAttribute('aria-label', 'How far it is');
  (c.agent || free ? STEPS : STEPS.slice(2)).forEach((word, i, all) => { const n = i + STEPS.length - all.length, step = el('li', word, n < c.step ? 'past' : ''); if (n === c.step && !free) step.setAttribute('aria-current', 'step'); steps.append(step); });
  item.append(el('h4', c.title), el('small', board ? `Card ${c.number}. ${holder(c)}` : `Card ${c.number} in ${c.project}${c.agent ? `, with ${c.agent}` : ''}`), line, steps);
  if (c.next?.you && !now.you) item.append(el('p', c.next.text, 'you'));
  const older = c.notes.filter((n) => n.at !== now.at);
  if (older.length) { const log = el('ul', null, 'log'); log.append(...older.map((n) => { const row = el('li', big(n.text)); row.append(el('small', `, ${ago(n.at)}`)); return row; })); item.append(el('small', 'Before that'), log); }
  if (c.note) item.append(el('p', `The card asks for: ${c.note}`));
  if (c.plan) {
    const fold = el('details'); fold.open = unfolded.has(c.id); fold.append(el('summary', 'The plan you approved'), el('p', c.plan, 'plan'));
    fold.addEventListener('toggle', () => (fold.open ? unfolded.add(c.id) : unfolded.delete(c.id))); item.append(fold);
  }
  if (c.work?.url.startsWith('https://github.com/')) links.append(link('See the work on GitHub', c.work.url), ...(c.work.at ? [el('small', `, changed ${ago(c.work.at)}`)] : []), ' ');
  if (!board) links.append(link('Open the Board', `/board#${c.projectId}`));
  if (links.childNodes.length) item.append(links);
  return item;
}

// ---- the shared board. Adding and moving cards is for the Board page, so this only shows them
const toPage = (id) => { const last = el('p', null, 'last'); last.append(link('Open the full Board', id ? `/board#${id}` : '/board')); return last; };
/** The card with this number inside the hub, if you can still see it. */
export const findCard = (projects, id) => work(projects).flatMap(cardsIn).find((c) => c.id === id) ?? null;
const work = (projects) => (projects ?? []).filter((p) => !p.shelf); // ideas aren't work yet
/** Every project you're in, with its cards. `projects` is null until they have arrived. `pick` gets the id of the card you press. */
export function boardList(projects, wings, pick) {
  if (!projects) return [el('p', 'Getting the cards...'), toPage()];
  const parts = work(projects).map((p) => {
    const part = el('section', null, 'project'), steps = bySteps(p); part.append(el('h3', p.name));
    for (const { name, cards } of steps) {
      const list = el('ul', null, 'cards');
      list.append(...cards.map((c) => {
        const row = el('li'), press = el('button'), w = wingOf(c, wings), now = latest(c, w), line = el('span', big(now.text), now.you ? 'you' : 'line');
        if (now.at) line.append(el('small', `, ${ago(now.at)}`));
        press.type = 'button'; press.dataset.card = c.id; press.addEventListener('click', () => pick(c.id));
        row.style.setProperty('--wing', w ? WINGS[w.wing].a : 'var(--line)');
        press.append(el('b', `${c.number}. ${c.title}`), ' ', el('small', holder(c)), ' ', line); row.append(press); return row;
      }));
      part.append(el('h4', name), list);
    }
    if (!steps.length) part.append(el('p', 'No cards yet.'));
    return part;
  });
  return [...(parts.length ? parts : [el('p', "You aren't in a project yet. You see cards here once you are.")]), toPage()];
}
/** One card from the shared board, with a way back to the rest. */
export function boardCard(c, wings, back) {
  const button = el('button', 'Back to all cards', 'back'); button.type = 'button'; button.addEventListener('click', back);
  return [button, el('h3', c.project), about(c, wingOf(c, wings), { board: true }), toPage(c.projectId)];
}
