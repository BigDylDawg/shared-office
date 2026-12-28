// What happens next with a card, and whose turn it is. One line, written for whoever is looking.
// It works for any project. What GitHub has is only known for public repos there, and only since the last look.
const join = (names, word) => (names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} ${word} ${names.at(-1)}`);

/** "Rob's Michael", but not "Rob's Rob's Michael" when the agent already has their name in it. */
export const whose = (owner, agent) => (agent.toLowerCase().startsWith(owner.toLowerCase()) ? agent : `${owner}'s ${agent}`);

/** The numbers of the cards this one says it comes after, like "After: 1 and 5." in its details. */
export const comesAfter = (note) => (/\bAfter:\s*([^.\n]*)/i.exec(note ?? '')?.[1].match(/\d+/g) ?? []).map(Number);

const before = (c, cards) => comesAfter(c.note).map((n) => cards.find((x) => x.number === n)).filter((x) => x && x.id !== c.id);
/** The cards this one had to wait for, once all of them are finished. Otherwise null. */
export function freedBy(c, cards, on) { const all = before(c, cards); return all.length && all.every((x) => x.state === 'done' && on(x) !== 'open') ? all : null; }
/**
 * A project's cards with the ones nobody has in the order to take them. The rest stay where they are.
 * Cards that can start now come first. Then what holds up the longest row of other cards, then what holds up the most of them, then the oldest.
 * Each of them gets `behind`: how many unfinished cards wait for it, also by way of others.
 */
export function inOrder(cards, on) {
  const needs = new Map(cards.map((c) => [c.id, before(c, cards)])), next = (c) => cards.filter((x) => x.state !== 'done' && needs.get(x.id).includes(c)), rows = new Map();
  const row = (c) => { if (!rows.has(c.id)) { rows.set(c.id, 0); rows.set(c.id, Math.max(0, ...next(c).map((x) => 1 + row(x)))); } return rows.get(c.id); }; // the 0 stops cards that wait for each other from going round forever
  const all = (c, seen = new Set()) => { for (const x of next(c)) if (x !== c && !seen.has(x)) { seen.add(x); all(x, seen); } return seen.size; };
  const todo = cards.filter((c) => c.state === 'todo').map((c) => ({ c: { ...c, behind: all(c) }, waits: waitsFor(c, cards, on) ? 1 : 0, row: row(c) }));
  todo.sort((a, b) => a.waits - b.waits || b.row - a.row || b.c.behind - a.c.behind || a.c.number - b.c.number);
  return cards.map((c) => (c.state === 'todo' ? todo.shift().c : c));
}
/** The cards that have to be done before this one, in words, or null. */
function waitsFor(c, cards, on) {
  const first = before(c, cards).filter((x) => x.state !== 'done' || on(x) === 'open').map((x) => x.number);
  return first.length ? `${first.length > 1 ? 'cards' : 'card'} ${join(first, 'and')}` : null;
}

/**
 * What is happening with a card at this moment, in a few words, for the Floor. The same for everyone in the project.
 * `note` is the last line its agent wrote about it. Returns { text, at, busy, quiet } or null: `at` is when the agent said it, `busy` means someone
 * should be at work on it, and `quiet` is what to say instead when nobody in that office is working.
 */
export function nowOn(c, { cards, owner, plan, on, read = null, note = null }) {
  if (read === 'clash' && c.state !== 'done') return { text: 'fixing a clash with newer work', busy: true };
  if (c.state !== 'doing') return null;
  if (!c.agent) return { text: `${owner} is doing this one` };
  const waits = /^waiting\b/i.test(note?.text ?? ''), over = waits && freedBy(c, cards, on)?.some((x) => x.changed > note.added); // it wrote that before the last of them was finished
  const said = note && !over ? { text: note.text, at: note.added, busy: !waits } : null;
  if (!plan) return c.given === null ? { text: `waiting for ${owner} to pass it on` } : { text: 'getting started', busy: true };
  if (!plan.text) return said ?? { text: 'writing a plan', busy: true };
  if (!plan.answered) return { text: plan.ok ? `waiting for an answer from ${owner}` : `waiting for ${owner} to OK the plan` };
  if (!plan.ok) return { text: 'changing the plan', busy: true };
  if (said) return said;
  const needs = waitsFor(c, cards, on);
  if (needs) return { text: `waiting for ${needs}` };
  return ['open', 'draft'].includes(on(c)) ? { text: 'finishing it', busy: true } : { text: 'building it', busy: true, quiet: 'approved, and next in line' };
}
/** How far a card is: 0 the plan, 1 its owner's OK, 2 building, 3 the check, 4 done. */
export const stepOf = (c, plan) => ({ todo: 0, checking: 3, done: 4 }[c.state] ?? (!c.agent || plan?.ok ? 2 : plan?.text && !plan.answered ? 1 : 0));

/**
 * `on(card)` says what GitHub has for a card: 'open', 'draft', 'merged', 'none', or undefined when that isn't known.
 * `read` is what Claude made of the version on GitHub: 'good', 'unsure', 'clash' (it couldn't be merged), or null.
 * `self` is set while the card's owner decides about their own finished work: 'reading' (Claude reads it first) or 'theirs'. `merger` is who adds it to the project.
 * `loose` means nothing on GitHub will move this card on, so only its owner can say that it's done.
 * Returns { text, you } or null. `you` means it's this person's turn. `builder` means their agent should be at work, so the Board can add if it is. `empty` means there is nothing finished to
 * approve, so the Board doesn't offer to.
 */
export function nextStep(c, { me, people, lead, cards, owner, plan, on, read = null, canMerge = false, note = null, self = null, merger = lead, loose = false }) {
  const yours = c.owner_id === me.id, github = on(c), say = (text, you = false, more) => ({ text, you, ...more });
  const waiting = waitsFor(c, cards, on), needs = waiting && `${waiting} first`;
  if (c.state === 'todo') return say(needs ? `Needs ${needs}.` : 'Free to take.');
  if (c.state === 'doing') {
    if (!c.agent) return say(yours ? "You're doing this one yourself." : `${owner} is doing it.`);
    const who = whose(owner, c.agent);
    if (github === 'open' || github === 'draft') return say(`${who} is still finishing it. Some of the work is on GitHub.`);
    if (!plan) return c.given === null ? (yours ? say(`Your turn: pass it on to ${c.agent}. The bot sent you how.`, true) : say(`Waiting for ${owner} to pass it on to ${who}.`)) : say(`${who} has it. A plan comes first.`);
    if (!plan.text) return say(`${who} is writing a plan.`);
    if (!plan.answered && plan.ok) return yours ? say(`Your turn: answer ${c.agent} in Telegram.`, true) : say(`Waiting for ${owner} to answer ${who}.`);
    if (!plan.answered) return yours ? say('Your turn: OK the plan in Telegram.', true) : say(`Waiting for ${owner} to OK the plan.`);
    if (!plan.ok) return say(`${who} is changing the plan.`);
    if (loose && /^(all )?(done|finished|complete)\b/i.test(note?.text ?? '')) return yours ? say(`Your turn: ${c.agent} says it's done. Tell the bot in Telegram if it is.`, true) : say(`${who} says it's done. Waiting for ${owner} to agree.`);
    if (note && !(/^waiting\b/i.test(note.text) && !waiting)) return say(`The plan is approved. Latest from ${who}: ${note.text}.`, false, { builder: owner });
    return say(`The plan is approved. ${who} builds it next.${needs ? ` It needs ${needs}.` : ''}`, false, { builder: owner });
  }
  if (read === 'clash' && owner) return say(`${c.agent ? whose(owner, c.agent) : owner} is updating it, because it clashes with something newer.`);
  if (c.state === 'checking') {
    if (github === 'none' || github === 'draft') return say(`There's no finished work on GitHub yet. Tap Not yet to ${yours || !owner ? 'go on with it' : `send it back to ${owner}`}.`, yours, { empty: true });
    if (self === 'reading') return say(yours ? 'Claude is reading it on your computer. Then the bot asks you.' : `Claude is reading it on ${owner}'s computer. Then ${owner} decides.`);
    if (self === 'theirs') return say(!yours ? `Waiting for ${owner} to merge it.` : read === 'good' ? 'Your turn: merge it in Telegram.' : "Your turn: Claude wasn't sure about it, so decide in Telegram.", yours);
    const checkers = people.filter((m) => m.id !== c.owner_id);
    if (yours && loose && checkers.length) return say(`Your turn: say it's done if you're happy with it. Or wait for ${join(checkers.map((m) => m.name), 'or')} to check it.`, true);
    if (yours && canMerge && read === 'good') return say(`Your turn: merge it in Telegram.${checkers.length ? ` Or wait for ${join(checkers.map((m) => m.name), 'or')} to check it.` : ''}`, true);
    if (!checkers.length) return say('Your turn: check it.', true);
    if (!checkers.some((m) => m.id === me.id)) return say(`Waiting for ${join(checkers.map((m) => m.name), 'or')} to check it.`);
    const others = checkers.filter((m) => m.id !== me.id).map((m) => m.name);
    return say(`Your turn: check it.${others.length ? ` ${join(others, 'or')} can do it too.` : ''}`, true);
  }
  if (github !== 'open') return null;
  return merger?.id === me.id ? say('Your turn: merge it. The bot sent you a message about it.', true) : say(`Waiting for ${merger?.name ?? 'someone'} to merge it.`);
}
