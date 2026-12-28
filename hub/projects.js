// Projects and their cards. The hub's list is the one true list.
//
// The rules:
//   - Only a project's members can see it. To everyone else, Dylan included, it doesn't exist.
//   - Whoever makes a project leads it. The lead adds and removes people, and can close it.
//   - A project that has everybody in it takes in new people by itself. The lead can switch that on or off.
//   - One person has a card at a time. If two take it at once, one of them is told no.
//   - Someone other than the person who did the work has to mark it done. The exceptions are merging your own card
//     after its tests passed and Claude approved exactly that version, and a card that has nothing to put on GitHub. See jobs.js.
import { inOrder, nextStep, nowOn, stepOf, whose } from './next.js';
import { watched } from './pulls.js';
import { EventEmitter } from 'node:events';
import { OfficeError, cleanName, cleanText } from './store.js';

export const STATES = ['todo', 'doing', 'checking', 'done'];
const MAX_PROJECTS = 30, MAX_CARDS = 300;
const NOT_YOURS = 'There is no project like that on your board.'; // the same words whether it is hidden or missing
const NO_CARD = 'There is no card like that on your board.';

function cleanRepo(text) {
  if (!text) return null;
  let url;
  try { url = new URL(String(text).trim()); } catch { throw new OfficeError('The repo has to be a web address, like https://github.com/you/project.'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new OfficeError('The repo address has to start with https:// and have no password in it.');
  return url.href.slice(0, 300);
}

const LONGEST = 80; // letters in a project's name
/** A project's name from a card's title. It's only cut if it has to be, and then at a word. */
export function nameFrom(title) {
  const all = cleanName(title, 120);
  return all.length <= LONGEST ? all : all.slice(0, LONGEST + 1).replace(/\s+\S*$/u, '').slice(0, LONGEST).replace(/[\s,;:.!?-]+$/u, '');
}
/** What someone typed. A name that is too long is said to be, and never cut without a word. */
function typedName(name) {
  const title = cleanName(name, 500);
  if (!title) throw new OfficeError('Give the project a name.');
  if (title.length > LONGEST) throw new OfficeError(`That name is too long. It has ${title.length} letters, and ${LONGEST} is the most.`);
  return title;
}

/** Emits 'change' with the ids of the members allowed to know about it. */
export class Projects extends EventEmitter {
  constructor(store) { super(); this.setMaxListeners(100); this.store = store; this.onGitHub = () => undefined; this.readingOf = () => null; this.canMerge = () => false; this.workOf = () => null; this.selfOf = () => null; this.mergerOf = (p) => p.lead_id; this.helpable = () => []; }

  // ---- looking
  people(projectId) {
    if (projectId === this.shelfId()) return this.store.members().map(({ id, name, wing }) => ({ id, name, wing }));
    return this.store.sql('SELECT m.id, m.name, m.wing FROM project_member p JOIN member m ON m.id = p.member_id WHERE p.project_id = ? AND m.removed IS NULL ORDER BY m.wing').all(projectId);
  }
  mine(me) {
    const all = this.store.sql('SELECT p.* FROM project p JOIN project_member m ON m.project_id = p.id WHERE m.member_id = ? AND p.closed IS NULL ORDER BY p.made, p.id').all(me.id), id = this.shelfId();
    return id ? [...all, this.store.sql('SELECT * FROM project WHERE id = ?').get(id)] : all;
  }
  /** The board for ideas that aren't a project yet. Everyone in the office is on it, so nobody is listed in it. Null until there is one. */
  shelfId() { return Number(this.store.setting('new_projects')) || null; }
  shelf() {
    if (!this.shelfId()) {
      const { lastInsertRowid } = this.store.sql("INSERT INTO project (name, kind, repo, lead_id, made) VALUES ('New projects', 'research', NULL, ?, ?)").run(this.store.admins()[0].id, this.store.now());
      this.store.setSetting('new_projects', Number(lastInsertRowid));
    }
    return this.store.sql('SELECT * FROM project WHERE id = ?').get(this.shelfId());
  }
  /** Everything one member may see, and nothing else. */
  view(me) {
    const helpable = new Set(this.helpable(me).map((c) => c.id));
    return this.mine(me).map((p) => {
      const shelf = p.id === this.shelfId(), people = this.people(p.id), named = (id) => this.nameOf(id), cards = this.store.sql('SELECT * FROM card WHERE project_id = ? ORDER BY number').all(p.id);
      const lead = people.find((m) => m.id === p.lead_id) ?? null, on = (c) => this.onGitHub(p.id, c);
      const plan = (c) => (c.state === 'doing' ? this.store.sql('SELECT * FROM plan WHERE card_id = ? AND member_id = ? ORDER BY id DESC LIMIT 1').get(c.id, c.owner_id) : null);
      return {
        id: p.id, name: p.name, kind: p.kind, repo: p.repo, watched: watched(p.repo), lead: named(p.lead_id), youLead: p.lead_id === me.id, leadOnly: p.lead_only === 1, everybody: this.takesAll(p), shelf,
        people: people.map(({ name, wing }) => ({ name, wing })),
        cards: (shelf ? cards : inOrder(cards, on)).map((c) => {
          const x = plan(c), notes = ['doing', 'checking'].includes(c.state) ? this.store.sql('SELECT text, added FROM progress WHERE card_id = ? AND member_id = ? ORDER BY id DESC LIMIT 8').all(c.id, c.owner_id) : [];
          const about = { cards, owner: named(c.owner_id), plan: x, on, read: this.readingOf(c), note: notes[0] ?? null, loose: !watched(p.repo) || on(c) === 'none' };
          return {
          id: c.id, number: c.number, title: c.title, note: c.note, state: c.state, owner: named(c.owner_id), agent: c.agent,
          madeBy: named(c.made_by), checkedBy: named(c.checked_by), yours: c.owner_id === me.id, given: c.given !== null, canHelp: helpable.has(c.id), canRemove: p.lead_id === me.id || c.made_by === me.id,
          made: c.made, next: shelf ? { text: 'Not started. Whoever makes it a project leads it.', you: false } : nextStep(c, { me, people, lead, ...about, canMerge: this.canMerge(me, p, c), self: this.selfOf(p, c), merger: people.find((m) => m.id === this.mergerOf(p, c)) ?? lead }),
          // For the Floor. The plan was written for its owner's own chat, so only they see it here too.
          now: nowOn(c, about), step: stepOf(c, x), changed: c.changed, notes: notes.map((n) => ({ text: n.text, at: n.added })), work: this.workOf(p.id, c),
          ...(c.owner_id === me.id && x?.ok && x.text ? { plan: x.text } : {}),
          };
        }),
      };
    });
  }
  byName(me, name) {
    const wanted = cleanName(name, LONGEST).toLowerCase(), all = this.mine(me);
    return all.find((p) => p.name.toLowerCase() === wanted) ?? (wanted ? all.find((p) => p.name.toLowerCase().startsWith(wanted)) : null) ?? null;
  }

  project(me, id) {
    const p = Number.isSafeInteger(id) ? this.mine(me).find((x) => x.id === id) : null;
    if (!p) throw new OfficeError(NOT_YOURS);
    return p;
  }
  led(me, id) {
    const p = this.project(me, id);
    if (p.lead_id !== me.id) throw new OfficeError('Only the person leading this project can do that.');
    return p;
  }
  card(me, id) {
    const c = Number.isSafeInteger(id) ? this.store.sql('SELECT * FROM card WHERE id = ?').get(id) : null;
    const p = c && this.mine(me).find((x) => x.id === c.project_id);
    if (!p) throw new OfficeError(NO_CARD);
    return { c, p };
  }
  nameOf(memberId) { return memberId === null ? null : this.store.sql('SELECT name FROM member WHERE id = ?').get(memberId)?.name ?? null; }
  tell(projectId, also = []) { this.emit('change', new Set([...this.people(projectId).map((m) => m.id), ...also])); }

  // ---- who is in which project
  /** Does this project take in people who join the office? If its lead never said so, it does when everybody is in it. `but` is someone who only just came. */
  takesAll(p, but = null) {
    if (p.id === this.shelfId()) return false; // everyone sees that one anyway
    if (p.everyone !== null) return p.everyone === 1;
    const inIt = new Set(this.people(p.id).map((m) => m.id)), all = this.store.members().filter((m) => m.id !== but);
    return all.length > 1 && all.every((m) => inIt.has(m.id));
  }
  putIn(p, members) { for (const m of members) this.store.sql('INSERT OR IGNORE INTO project_member VALUES (?, ?)').run(p.id, m.id); this.tell(p.id); }
  open() { return this.store.sql('SELECT * FROM project WHERE closed IS NULL ORDER BY made, id').all().filter((p) => p.id !== this.shelfId()); }
  /** Someone new is in the office. Puts them in the projects that take everybody, and returns their names. */
  welcome(m) { const all = this.open().filter((p) => this.takesAll(p, m.id)); for (const p of all) this.putIn(p, [m]); return all.map((p) => p.name); }
  /** Once, for offices from before that: a project that was made with everybody in it gets the people who came later. Not if its lead has picked among those. */
  catchUp() {
    if (this.store.setting('everybody_in')) return [];
    this.store.setSetting('everybody_in', 'yes');
    const all = this.store.members();
    return this.open().filter((p) => p.everyone === null).flatMap((p) => {
      const inIt = new Set(this.people(p.id).map((m) => m.id)), members = all.filter((m) => !inIt.has(m.id)), before = all.filter((m) => inIt.has(m.id)), first = Math.min(...members.map((m) => m.added));
      if (!members.length || before.length < 2 || first <= p.made || before.some((m) => m.added >= first)) return [];
      this.putIn(p, members);
      this.emit('added', { projectId: p.id, by: null, members, everybody: true });
      return [{ project: p.name, lead: this.store.member(p.lead_id ?? 0), members }];
    });
  }

  // ---- projects
  makeProject(me, { name, kind, repo, people = [], everybody = false }) {
    const title = typedName(name);
    if (!['code', 'research'].includes(kind)) throw new OfficeError('Pick what kind of project it is.');
    if (this.byName(me, title)?.name.toLowerCase() === title.toLowerCase()) throw new OfficeError(`You already have a project called ${title}.`);
    if (this.mine(me).length >= MAX_PROJECTS) throw new OfficeError('You have too many open projects. Close one first.');
    const address = cleanRepo(repo), team = everybody === true ? this.store.members() : this.named(people);
    const id = this.store.together(() => {
      const { lastInsertRowid } = this.store.sql('INSERT INTO project (name, kind, repo, lead_id, made, everyone) VALUES (?, ?, ?, ?, ?, ?)').run(title, kind, address, me.id, this.store.now(), everybody === true ? 1 : null);
      for (const memberId of new Set([me.id, ...team.map((m) => m.id)])) this.store.sql('INSERT INTO project_member VALUES (?, ?)').run(lastInsertRowid, memberId);
      return Number(lastInsertRowid);
    });
    this.tell(id);
    this.emit('added', { projectId: id, by: me.name, members: team.filter((m) => m.id !== me.id) });
    return id;
  }
  named(names) {
    if (!Array.isArray(names) || names.length > 20) throw new OfficeError('Pick people from the list.');
    return names.map((n) => { const m = this.store.memberByName(n); if (!m) throw new OfficeError('Pick people from the list.'); return m; });
  }

  changeProject(me, id, { action, person, repo, on, name }) {
    if (id === this.shelfId()) throw new OfficeError('This board is for everyone in the office, so it stays as it is.');
    if (action === 'lead') return this.takeLead(me, id);
    const p = this.led(me, id);
    if (action === 'close') {
      this.store.sql('UPDATE project SET closed = ? WHERE id = ?').run(this.store.now(), id);
      return this.tell(id);
    }
    if (action === 'rename') {
      const title = typedName(name);
      if (this.mine(me).some((x) => x.id !== id && x.name.toLowerCase() === title.toLowerCase())) throw new OfficeError(`You already have a project called ${title}.`);
      this.store.sql('UPDATE project SET name = ? WHERE id = ?').run(title, id);
      return this.tell(id);
    }
    if (action === 'repo') { this.store.sql('UPDATE project SET repo = ? WHERE id = ?').run(cleanRepo(repo), id); return this.tell(id); }
    if (action === 'lead-only') { // for projects like the office itself, whose code runs somewhere that matters
      if (typeof on !== 'boolean') throw new OfficeError('Say if only the lead adds work, or not.');
      this.store.sql('UPDATE project SET lead_only = ? WHERE id = ?').run(on ? 1 : 0, id);
      return this.tell(id);
    }
    if (action === 'everybody') {
      if (typeof on !== 'boolean') throw new OfficeError('Say if everybody is in it, or not.');
      const inIt = new Set(this.people(id).map((x) => x.id)), members = on ? this.store.members().filter((x) => !inIt.has(x.id)) : [];
      this.store.sql('UPDATE project SET everyone = ? WHERE id = ?').run(on ? 1 : 0, id);
      this.putIn(p, members);
      return members.length ? void this.emit('added', { projectId: id, by: me.name, members }) : undefined;
    }
    const [m] = this.named([person]);
    const isIn = this.people(id).some((x) => x.id === m.id);
    if (action === 'add') {
      if (isIn) return undefined;
      this.store.sql('INSERT INTO project_member VALUES (?, ?)').run(id, m.id);
      this.tell(id);
      return void this.emit('added', { projectId: id, by: me.name, members: [m] });
    }
    if (action === 'drop') {
      if (m.id === me.id) throw new OfficeError('You lead this project, so you can close it but not leave it.');
      if (!isIn) return undefined;
      this.store.together(() => {
        this.store.sql('DELETE FROM project_member WHERE project_id = ? AND member_id = ?').run(id, m.id);
        this.store.sql("UPDATE card SET owner_id = NULL, agent = NULL, state = 'todo', changed = ? WHERE project_id = ? AND owner_id = ? AND state <> 'done'").run(this.store.now(), id, m.id);
      });
      return this.tell(id, [m.id]);
    }
    throw new OfficeError("That isn't something a project can do.");
  }
  /** Only for a project whose lead has left the office. */
  takeLead(me, id) {
    this.project(me, id);
    if (this.store.sql('UPDATE project SET lead_id = ? WHERE id = ? AND lead_id IS NULL').run(me.id, id).changes !== 1) throw new OfficeError('Someone already leads this project.');
    this.tell(id);
  }

  // ---- cards
  makeCard(me, projectId, { title, note }) {
    const p = this.project(me, projectId), text = cleanText(title, 120);
    if (!text) throw new OfficeError('Give the card a title.');
    const number = this.nextNumber(p.id), now = this.store.now();
    const { lastInsertRowid } = this.store.sql('INSERT INTO card (project_id, number, title, note, made_by, made, changed) VALUES (?, ?, ?, ?, ?, ?, ?)').run(p.id, number, text, cleanText(note, 600), me.id, now, now);
    this.tell(p.id);
    return Number(lastInsertRowid);
  }
  nextNumber(projectId) {
    const { cards, last } = this.store.sql('SELECT count(*) AS cards, coalesce(max(number), 0) AS last FROM card WHERE project_id = ?').get(projectId);
    if (cards >= MAX_CARDS) throw new OfficeError('This project is full. Remove some finished cards first.');
    return last + 1;
  }
  /** Puts a card nobody has started in another project they're in, or with no `to`, on the board for new projects. */
  moveCard(me, id, to = null) {
    const { c, p } = this.card(me, id), t = to === null ? this.shelf() : this.project(me, to);
    if (p.lead_id !== me.id && c.made_by !== me.id) throw new OfficeError('Only the lead, or whoever made this card, can move it.');
    if (t.id !== p.id) this.put(c, t.id);
  }
  put(c, projectId) {
    if (c.state !== 'todo') throw new OfficeError('Only a card nobody has started can move.');
    if (this.store.sql('SELECT 1 FROM pull WHERE card_id = ?').get(c.id)) throw new OfficeError("There's already work on GitHub for this card, so it stays here.");
    const note = c.note.replace(/\bAfter:\s*\d+(?:(?:\s*[,&]\s*|\s+and\s+)\d+)*\.?\s*/i, ''); // those numbers belong to cards in the old project
    this.store.sql('UPDATE card SET project_id = ?, number = ?, note = ?, changed = ? WHERE id = ?').run(projectId, this.nextNumber(projectId), note, this.store.now(), c.id);
    this.tell(c.project_id); this.tell(projectId);
  }
  /** Makes an idea from the board for new projects a project of its own. Whoever does it leads it, and everyone in the office is in it, because they all saw the idea. */
  startFrom(me, id, { name = null } = {}) {
    const { c, p } = this.card(me, id);
    if (p.id !== this.shelfId()) throw new OfficeError('That already is in a project.');
    const kind = this.store.sql('SELECT kind FROM idea WHERE card_id = ?').get(id)?.kind ?? 'code';
    const made = this.makeProject(me, { name: cleanName(name) ? name : nameFrom(c.title), kind, everybody: true });
    this.put(c, made);
    return made;
  }

  /** The card reached its owner's agent. */
  given(id) {
    const c = this.store.sql('SELECT project_id FROM card WHERE id = ?').get(id);
    if (c) { this.store.sql('UPDATE card SET given = ? WHERE id = ?').run(this.store.now(), id); this.tell(c.project_id); }
  }

  changeCard(me, id, { action, agent }, { merged = false, own = false } = {}) {
    const { c, p } = this.card(me, id), now = this.store.now(), leads = p.lead_id === me.id;
    if (p.id === this.shelfId() && action !== 'remove') throw new OfficeError('This is an idea for a new project. Make it a project first.');
    // Each change names the state it starts from, so a page that is out of date can't undo someone else's move.
    const go = (from, set, values, sorry) => {
      if (this.store.sql(`UPDATE card SET ${set}, changed = ? WHERE id = ? AND state = ?`).run(...values, now, id, from).changes !== 1) throw new OfficeError(sorry);
    };
    const theirs = () => { if (c.owner_id !== me.id && !leads) throw new OfficeError('Only the person who has this card, or the lead, can do that.'); };
    const checked = (good) => { if (c.owner_id !== null && c.owner_id !== me.id) this.emit('checked', { cardId: id, project: p.name, title: c.title, by: me.name, good, merged, owner: this.store.member(c.owner_id), lead: p.lead_id === null ? null : this.store.member(p.lead_id) }); };
    const moved = 'This card has moved since you looked. Here is how it is now.';
    if (action === 'take') {
      const by = cleanName(agent) || null;
      if (this.store.sql("UPDATE card SET owner_id = ?, agent = ?, given = NULL, state = 'doing', changed = ? WHERE id = ? AND state = 'todo' AND owner_id IS NULL").run(me.id, by, now, id).changes !== 1) throw new OfficeError('Someone else took this card first.');
      this.store.sql('DELETE FROM progress WHERE card_id = ?').run(id); // what was said about it before is over
      this.emit('taken', { member: me, cardId: id });
    } else if (action === 'put-back') { theirs(); go('doing', "owner_id = NULL, agent = NULL, state = 'todo'", [], moved); this.emit('dropped', id);
    } else if (action === 'ready') {
      theirs(); go('doing', "state = 'checking'", [], moved);
      this.emit('ready', { cardId: id, members: this.people(p.id).filter((m) => m.id !== c.owner_id).map((m) => this.store.member(m.id)) });
    } else if (action === 'not-yet') { go('checking', "state = 'doing'", [], moved); checked(false);
    } else if (action === 'done') {
      if (c.owner_id === me.id && this.people(p.id).length > 1 && !own) throw new OfficeError('Someone else has to check your work before it is done.');
      go('checking', "state = 'done', checked_by = ?", [me.id], moved); checked(true);
    } else if (action === 'merged' && merged) { go('checking', "state = 'done', checked_by = NULL", [], moved); // on GitHub itself, so nobody here said that it was good
    } else if (action === 'finish' && own) { // work that leaves nothing on GitHub, such as trying something out
      if (c.owner_id !== me.id) throw new OfficeError('Only the person who has this card can say that.');
      go('doing', "state = 'done', checked_by = ?", [me.id], moved);
    } else if (action === 'reopen') { go('done', "state = 'todo', owner_id = NULL, agent = NULL, checked_by = NULL", [], moved);
    } else if (action === 'remove') {
      if (!leads && c.made_by !== me.id && !own) throw new OfficeError('Only the lead, or whoever made this card, can remove it.');
      this.store.sql('DELETE FROM card WHERE id = ?').run(id); this.store.sql('DELETE FROM progress WHERE card_id = ?').run(id);
      this.emit('dropped', id);
    } else throw new OfficeError("That isn't something a card can do.");
    this.tell(p.id);
  }
}

const WORDS = { todo: 'To do', doing: 'Doing', checking: "Waiting for a check", done: 'Done' };
/** One project as plain text, for Telegram. */
export function boardText(project) {
  const lines = [project.name];
  for (const state of STATES) {
    const cards = project.cards.filter((c) => c.state === state);
    if (!cards.length) continue;
    const shown = state === 'done' ? cards.slice(-5) : cards.slice(0, 15);
    lines.push('', `${state === 'checking' && project.people?.length === 1 ? 'Waiting for your check' : WORDS[state]} (${cards.length})`, ...shown.map((c) => `${c.number}. ${c.title}${c.owner ? ` - ${c.agent ? whose(c.owner, c.agent) : c.owner}` : ''}${c.next ? `\n   ${c.next.text}` : ''}`));
    if (shown.length < cards.length) lines.push(`and ${cards.length - shown.length} more`);
  }
  if (lines.length === 1) lines.push('', 'No cards yet.');
  return lines.join('\n').slice(0, 4000);
}
