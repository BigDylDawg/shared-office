// Everything the hub remembers: people, their computers, one-time codes, page sign-ins.
// What agents are doing right now is never saved. It lives in floor.js, in memory.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomInt } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const WINGS = 5;
const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;

/** How long each kind of one-time code works for. */
export const CODE_LIFE = {
  invite: DAY,        // lets a friend ask to join through Telegram
  telegram: DAY,      // ties a Telegram account to someone who is already a member
  computer: DAY,      // connects one computer
  floor: 10 * MINUTE, // signs one browser in to the floor page
};
const SESSION_LIFE = 30 * DAY;

const hash = (text) => createHash('sha256').update(text).digest('hex');
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no I, L, O, U, 0 or 1, so nobody misreads one
const letters = (n) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const tidyCode = (code) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 64);

/** Names are shown on a page and in Telegram, so only plain characters get through. */
export function cleanName(text, max = 24) {
  return String(text ?? '').normalize('NFC').replace(/[^\p{L}\p{N} .'&()+_-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

/** Text of several lines, from outside. Control characters and other hidden ones go, line breaks stay. */
export function cleanLines(text, max) {
  return String(text ?? '').replace(/\r\n?/g, '\n').normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, (c) => (c === '\n' ? c : ' ')).replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).trim();
}

/** Longer text, such as a card's title. It is only ever shown as plain text, so links and symbols can stay. */
export function cleanText(text, max) {
  return String(text ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

export class OfficeError extends Error {}

export class Store {
  constructor(folder, now = Date.now) {
    this.now = now;
    if (folder) mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = folder ? join(folder, 'office.db') : ':memory:';
    this.db = new DatabaseSync(file);
    // A damaged file is let go of again, because Windows can't move or replace one that is still open.
    try { if (folder && process.platform !== 'win32') chmodSync(file, 0o600); this.prepare(); } catch (error) { this.db.close(); throw error; }
    this.statements = new Map();
  }

  /** Makes the tables, and adds what older offices don't have yet. */
  prepare() {
    this.db.exec(`
      PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS member (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','member')),
        telegram_id INTEGER, wing INTEGER NOT NULL, added INTEGER NOT NULL, removed INTEGER);
      CREATE UNIQUE INDEX IF NOT EXISTS member_name ON member (lower(name)) WHERE removed IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS member_telegram ON member (telegram_id) WHERE removed IS NULL AND telegram_id IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS member_wing ON member (wing) WHERE removed IS NULL;
      CREATE TABLE IF NOT EXISTS code (
        hash TEXT PRIMARY KEY, kind TEXT NOT NULL, member_id INTEGER REFERENCES member (id), name TEXT,
        expires INTEGER NOT NULL, used INTEGER);
      CREATE TABLE IF NOT EXISTS request (
        id INTEGER PRIMARY KEY, telegram_id INTEGER NOT NULL, shown_name TEXT NOT NULL, name TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'waiting', made INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS computer (
        id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES member (id), public_key TEXT NOT NULL,
        link_version TEXT, added INTEGER NOT NULL, last_time INTEGER NOT NULL DEFAULT 0, last_seen INTEGER, removed INTEGER);
      CREATE UNIQUE INDEX IF NOT EXISTS computer_one ON computer (member_id) WHERE removed IS NULL;
      CREATE TABLE IF NOT EXISTS session (
        hash TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES member (id), expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS project (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('code','research')), repo TEXT,
        lead_id INTEGER REFERENCES member (id), made INTEGER NOT NULL, closed INTEGER);
      CREATE TABLE IF NOT EXISTS project_member (
        project_id INTEGER NOT NULL REFERENCES project (id), member_id INTEGER NOT NULL REFERENCES member (id),
        PRIMARY KEY (project_id, member_id));
      CREATE TABLE IF NOT EXISTS card (
        id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES project (id), number INTEGER NOT NULL,
        title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'todo' CHECK (state IN ('todo','doing','checking','done')),
        owner_id INTEGER REFERENCES member (id), agent TEXT, made_by INTEGER NOT NULL REFERENCES member (id), checked_by INTEGER REFERENCES member (id),
        made INTEGER NOT NULL, changed INTEGER NOT NULL, UNIQUE (project_id, number));
      CREATE TABLE IF NOT EXISTS github (login TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES member (id));
      CREATE TABLE IF NOT EXISTS pull (
        id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES project (id), number INTEGER NOT NULL, card_id INTEGER NOT NULL,
        member_id INTEGER NOT NULL REFERENCES member (id), login TEXT NOT NULL, url TEXT NOT NULL, state TEXT NOT NULL, UNIQUE (project_id, number));
      CREATE TABLE IF NOT EXISTS plan (
        id INTEGER PRIMARY KEY, job TEXT NOT NULL UNIQUE, card_id INTEGER NOT NULL, member_id INTEGER NOT NULL REFERENCES member (id),
        agent TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', ok INTEGER NOT NULL DEFAULT 0, writing INTEGER, added INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS progress (
        id INTEGER PRIMARY KEY, card_id INTEGER NOT NULL, member_id INTEGER NOT NULL REFERENCES member (id), text TEXT NOT NULL, added INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS question (
        id INTEGER PRIMARY KEY, ask TEXT NOT NULL, member_id INTEGER NOT NULL REFERENCES member (id), agent TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL,
        options TEXT NOT NULL DEFAULT '[]', state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','answered','gone')), writing INTEGER, added INTEGER NOT NULL, UNIQUE (member_id, ask));
      CREATE TABLE IF NOT EXISTS idea (
        id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES project (id), telegram_id INTEGER NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, chat_id INTEGER, message_id INTEGER,
        state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new','added','no')), added INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS help (
        id INTEGER PRIMARY KEY, card_id INTEGER NOT NULL, helper_id INTEGER NOT NULL REFERENCES member (id), owner_id INTEGER NOT NULL REFERENCES member (id),
        state TEXT NOT NULL CHECK (state IN ('asked','splitting','part','no','over')), part_id INTEGER, part_made INTEGER, writing INTEGER, added INTEGER NOT NULL, changed INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS reading (
        card_id INTEGER NOT NULL, sha TEXT NOT NULL, verdict TEXT NOT NULL CHECK (verdict IN ('good','unsure','clash')), added INTEGER NOT NULL, PRIMARY KEY (card_id, sha));
    `);
    // When a card reached its owner's agent. Added after the first offices opened, so older ones get the column here.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('card') WHERE name = 'given'").get()) this.db.exec('ALTER TABLE card ADD COLUMN given INTEGER');
    // Whether only the project's lead may add work to it. Added later too.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('project') WHERE name = 'lead_only'").get()) this.db.exec('ALTER TABLE project ADD COLUMN lead_only INTEGER NOT NULL DEFAULT 0');
    // Whether its owner has answered the newest message about a plan. Added later too.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('plan') WHERE name = 'answered'").get()) this.db.exec('ALTER TABLE plan ADD COLUMN answered INTEGER NOT NULL DEFAULT 0; UPDATE plan SET answered = ok');
    // Where an idea is on its way to the Board, what Claude called it and why it put it there. Added a day later than the table.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('idea') WHERE name = 'step'").get()) this.db.exec("ALTER TABLE idea ADD COLUMN step TEXT NOT NULL DEFAULT 'lead'; ALTER TABLE idea ADD COLUMN title TEXT; ALTER TABLE idea ADD COLUMN kind TEXT; ALTER TABLE idea ADD COLUMN why TEXT; ALTER TABLE idea ADD COLUMN card_id INTEGER");
    // How it came in ('command' for /idea, 'asked' for an answer to a question for ideas, 'reply' for one to anything else the bot said), and what that message said.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('idea') WHERE name = 'how'").get()) this.db.exec("ALTER TABLE idea ADD COLUMN how TEXT NOT NULL DEFAULT 'asked'; ALTER TABLE idea ADD COLUMN post TEXT");
    // Whether a project takes in everybody, also people who join later: 1 yes, 0 no, empty while nobody has said so. See takesAll() in projects.js.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('project') WHERE name = 'everyone'").get()) this.db.exec('ALTER TABLE project ADD COLUMN everyone INTEGER');
  }

  sql(text) {
    if (!this.statements.has(text)) this.statements.set(text, this.db.prepare(text));
    return this.statements.get(text);
  }

  /** All of it happens, or none of it does. */
  together(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = work(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  close() { this.db.close(); }

  // ---- settings
  setting(key) { return this.sql('SELECT value FROM setting WHERE key = ?').get(key)?.value ?? null; }
  setSetting(key, value) {
    if (value === null) this.sql('DELETE FROM setting WHERE key = ?').run(key);
    else this.sql('INSERT INTO setting VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, String(value));
  }

  // ---- people
  members() { return this.sql('SELECT * FROM member WHERE removed IS NULL ORDER BY wing').all(); }
  admins() { return this.members().filter((m) => m.role === 'admin'); }
  member(id) { return this.sql('SELECT * FROM member WHERE id = ? AND removed IS NULL').get(id) ?? null; }
  memberByName(name) { return this.sql('SELECT * FROM member WHERE lower(name) = lower(?) AND removed IS NULL').get(cleanName(name)) ?? null; }
  memberByTelegram(id) {
    return Number.isSafeInteger(id) ? this.sql('SELECT * FROM member WHERE telegram_id = ? AND removed IS NULL').get(id) ?? null : null;
  }

  addMember({ name, role = 'member', telegramId = null }) {
    const wanted = cleanName(name);
    if (!wanted) throw new OfficeError('That name has no letters or numbers in it.');
    if (this.memberByName(wanted)) throw new OfficeError(`There is already a ${wanted} in the office.`);
    if (telegramId !== null && this.memberByTelegram(telegramId)) throw new OfficeError('That Telegram account is already in the office.');
    const taken = new Set(this.members().map((m) => m.wing));
    const wing = Array.from({ length: WINGS }, (_, i) => i).find((i) => !taken.has(i));
    if (wing === undefined) throw new OfficeError(`All ${WINGS} wings are taken.`);
    const { lastInsertRowid } = this.sql('INSERT INTO member (name, role, telegram_id, wing, added) VALUES (?, ?, ?, ?, ?)')
      .run(wanted, role, telegramId, wing, this.now());
    return this.member(Number(lastInsertRowid));
  }

  /** Everything else points at the member's number, so nothing else has to change. */
  renameMember(id, name) { this.sql('UPDATE member SET name = ? WHERE id = ? AND removed IS NULL').run(name, id); return this.member(id); }

  /** One step: their Telegram access, computer key, page sign-ins and unused codes all stop together. */
  removeMember(id) {
    this.together(() => {
      const now = this.now();
      this.sql('UPDATE member SET removed = ? WHERE id = ? AND removed IS NULL').run(now, id);
      this.sql('UPDATE computer SET removed = ? WHERE member_id = ? AND removed IS NULL').run(now, id);
      this.sql('DELETE FROM session WHERE member_id = ?').run(id);
      this.sql('DELETE FROM code WHERE member_id = ?').run(id);
      // Their unfinished cards go back on the board, and projects they led wait for a new lead.
      this.sql("UPDATE card SET owner_id = NULL, agent = NULL, state = 'todo', changed = ? WHERE owner_id = ? AND state <> 'done'").run(now, id);
      this.sql('UPDATE project SET lead_id = NULL WHERE lead_id = ?').run(id);
      this.sql('DELETE FROM project_member WHERE member_id = ?').run(id);
    });
  }

  // ---- one-time codes. Only a hash is kept, so a copy of the database can't be used to get in.
  makeCode(kind, { memberId = null, name = null } = {}) {
    const now = this.now();
    this.sql('DELETE FROM code WHERE expires < ?').run(now - DAY);
    if (memberId !== null) this.sql('DELETE FROM code WHERE kind = ? AND member_id = ? AND used IS NULL').run(kind, memberId);
    const code = letters(kind === 'floor' ? 24 : 12);
    this.sql('INSERT INTO code (hash, kind, member_id, name, expires) VALUES (?, ?, ?, ?, ?)')
      .run(hash(code), kind, memberId, name, now + CODE_LIFE[kind]);
    return code.match(/.{4}/g).join('-');
  }

  /** Uses a code up. Returns null if it is wrong, spent, too old or meant for something else. */
  takeCode(kind, code) {
    const now = this.now();
    return this.sql('UPDATE code SET used = ? WHERE hash = ? AND kind = ? AND used IS NULL AND expires > ? RETURNING *')
      .get(now, hash(tidyCode(code)), kind, now) ?? null;
  }

  linkTelegram(memberId, telegramId) {
    if (this.memberByTelegram(telegramId)) throw new OfficeError('That Telegram account is already in the office.');
    this.sql('UPDATE member SET telegram_id = ? WHERE id = ? AND removed IS NULL').run(telegramId, memberId);
    return this.member(memberId);
  }

  // ---- people asking to join
  /** 'new': pressed the button in the group. 'waiting': the admin has been asked. Then 'approved' or 'declined'. */
  makeRequest({ telegramId, shownName, name, state = 'waiting' }) {
    this.sql("DELETE FROM request WHERE telegram_id = ? AND state = 'new'").run(telegramId);
    const { lastInsertRowid } = this.sql('INSERT INTO request (telegram_id, shown_name, name, state, made) VALUES (?, ?, ?, ?, ?)')
      .run(telegramId, shownName, name, state, this.now());
    return this.request(Number(lastInsertRowid));
  }
  lastRequest(telegramId) { return this.sql('SELECT * FROM request WHERE telegram_id = ? ORDER BY id DESC LIMIT 1').get(telegramId) ?? null; }
  /** Someone from the group who is still picking their name. It runs out after a day. */
  openRequest(telegramId) { const last = this.lastRequest(telegramId); return last?.state === 'new' && last.made > this.now() - DAY ? last : null; }
  nameRequest(id, name) { this.sql("UPDATE request SET name = ? WHERE id = ? AND state = 'new'").run(name, id); return this.request(id); }
  /** True only once, so pressing the button twice doesn't ask twice. */
  sendRequest(id) { return this.sql("UPDATE request SET state = 'waiting' WHERE id = ? AND state = 'new' AND made > ?").run(id, this.now() - DAY).changes === 1; }
  request(id) { return this.sql('SELECT * FROM request WHERE id = ?').get(id) ?? null; }
  /** True only for the first answer, so two taps can't both count. */
  answerRequest(id, state) {
    return this.sql("UPDATE request SET state = ? WHERE id = ? AND state = 'waiting'").run(state, id).changes === 1;
  }

  // ---- computers. Each member has one; connecting another replaces it.
  addComputer({ memberId, publicKey, linkVersion }) {
    return this.together(() => {
      const now = this.now();
      this.sql('UPDATE computer SET removed = ? WHERE member_id = ? AND removed IS NULL').run(now, memberId);
      const { lastInsertRowid } = this.sql('INSERT INTO computer (member_id, public_key, link_version, added, last_seen) VALUES (?, ?, ?, ?, ?)')
        .run(memberId, publicKey, linkVersion, now, now);
      return this.computer(Number(lastInsertRowid));
    });
  }
  computer(id) { return this.sql('SELECT * FROM computer WHERE id = ?').get(id) ?? null; }
  computerOf(memberId) { return this.sql('SELECT * FROM computer WHERE member_id = ? AND removed IS NULL').get(memberId) ?? null; }
  removeComputer(id) { this.sql('UPDATE computer SET removed = ? WHERE id = ? AND removed IS NULL').run(this.now(), id); }
  /** Each message must carry a later time than the last one, so a copied message can't be sent again. */
  moveClock(id, time) {
    return this.sql('UPDATE computer SET last_time = ? WHERE id = ? AND last_time < ? AND removed IS NULL').run(time, id, time).changes === 1;
  }
  seen(id) { this.sql('UPDATE computer SET last_seen = ? WHERE id = ?').run(this.now(), id); }

  // ---- floor page sign-ins
  makeSession(memberId) {
    const now = this.now(), token = letters(40);
    this.sql('DELETE FROM session WHERE expires < ?').run(now);
    this.sql('INSERT INTO session VALUES (?, ?, ?)').run(hash(token), memberId, now + SESSION_LIFE);
    return { token, seconds: SESSION_LIFE / 1000 };
  }
  sessionMember(token) {
    if (!token) return null;
    const row = this.sql('SELECT member_id FROM session WHERE hash = ? AND expires > ?').get(hash(token), this.now());
    return row ? this.member(row.member_id) : null;
  }
  endSession(token) { this.sql('DELETE FROM session WHERE hash = ?').run(hash(token)); }
}
