// Copies of the office: one a day while the hub runs, and one whenever you ask.
// A copy holds everything the hub remembers, including every project and card. It leaves out page
// sign-ins and one-time codes, so bringing a copy back never brings old ways in back to life.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OfficeError, Store } from './store.js';

export const KEEP = 14; // daily copies
const LOOK_EVERY = 60 * 60_000;
const DAILY = /^office-\d{4}-\d{2}-\d{2}\.db$/;
const NAME = /^[a-z0-9-]+\.db$/;
const NEEDED = ['member', 'computer', 'setting', 'project', 'project_member', 'card'];

export const backupsFolder = (folder) => join(folder, 'backups');
const stamp = (now) => new Date(now).toISOString().slice(0, 19).replace(/[-:]/g, '').toLowerCase();

/** Opens a copy, checks that it is whole and really an office, and hands it to `work`. */
function withCopy(file, work = () => {}) {
  let db;
  try {
    db = new DatabaseSync(file);
    const whole = db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok';
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name));
    if (!whole || !NEEDED.every((t) => tables.has(t))) throw new Error('not whole');
    return work(db);
  } catch (error) {
    if (error instanceof OfficeError) throw error;
    throw new OfficeError('That file is damaged, or is not a copy of an office.');
  } finally { db?.close(); }
}

/** Writes a checked copy to `file`. Safe while the hub is running. The name only appears once the copy is good. */
export function copyOffice(store, file) {
  const part = `${file}.part`;
  rmSync(part, { force: true });
  try {
    store.db.prepare('VACUUM INTO ?').run(part);
    if (process.platform !== 'win32') chmodSync(part, 0o600);
    withCopy(part, (db) => db.exec("PRAGMA secure_delete = ON; DELETE FROM session; DELETE FROM code; DELETE FROM setting WHERE key = 'tailscale_invite';"));
    renameSync(part, file);
  } catch (error) { rmSync(part, { force: true }); throw error; }
  return file;
}

export function listBackups(folder) {
  try { return readdirSync(backupsFolder(folder)).filter((f) => NAME.test(f)).sort(); } catch { return []; }
}

/** Makes today's copy if there isn't one yet, then drops the oldest daily ones. Returns its name, or null if it was there. */
export function dailyBackup(store, folder) {
  const name = `office-${new Date(store.now()).toISOString().slice(0, 10)}.db`, where = backupsFolder(folder);
  if (existsSync(join(where, name))) return null;
  mkdirSync(where, { recursive: true, mode: 0o700 });
  copyOffice(store, join(where, name));
  for (const old of listBackups(folder).filter((f) => DAILY.test(f)).slice(0, -KEEP)) rmSync(join(where, old), { force: true });
  return name;
}

/**
 * Looks every hour, so a hub that was off at midnight still gets its copy. When copies start failing it
 * says so once. `onTrouble` returns whether anyone could be told, so it tries again if nobody was.
 */
export function startBackups({ store, folder, log, onTrouble = () => true }) {
  let told = false;
  const look = () => {
    try {
      const made = dailyBackup(store, folder);
      if (made) log(`Saved today's copy: ${made}`);
      told = false;
    } catch (error) {
      log(`Could not save today's copy: ${error.message}`);
      told ||= onTrouble("I couldn't save today's copy of the office. The disk may be full. I'll keep trying every hour.");
    }
  };
  look();
  const timer = setInterval(look, LOOK_EVERY).unref();
  return { look, stop: () => clearInterval(timer) };
}

/**
 * Only one program may run an office, or replace its data, at a time. The operating system lets go
 * of this by itself if the program dies, so there is never a stale lock to clean up.
 */
export function holdOffice(folder) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(folder, 'running.lock'));
  try { db.exec('BEGIN EXCLUSIVE'); } catch (error) {
    db.close();
    if (error.errcode === 5) throw new OfficeError('The hub is already running with this data. Stop it first.');
    throw error;
  }
  return () => db.close();
}

const namesIn = (db) => db.prepare('SELECT name FROM member WHERE removed IS NULL ORDER BY wing').all().map((m) => m.name);

/**
 * Puts a copy back in place of the office. `from` is the name of a saved copy, or a copy's bytes.
 * What was there is kept in the backups folder, whatever state it is in.
 */
export function restoreOffice(folder, from, now = Date.now()) {
  const release = holdOffice(folder), part = join(folder, 'restore.part'), live = join(folder, 'office.db'), where = backupsFolder(folder);
  try {
    mkdirSync(where, { recursive: true, mode: 0o700 });
    if (typeof from === 'string') {
      if (!listBackups(folder).includes(from)) throw new OfficeError(`There is no saved copy called ${from}.`);
      from = join(where, from);
      rmSync(part, { force: true });
      withCopy(from, (db) => db.prepare('VACUUM INTO ?').run(part));
    } else writeFileSync(part, from, { mode: 0o600 });
    if (process.platform !== 'win32') chmodSync(part, 0o600);
    const people = withCopy(part, (db) => { db.exec('DELETE FROM session; DELETE FROM code;'); return namesIn(db); });

    let before = [], kept = null;
    if (existsSync(live)) {
      kept = `before-restore-${stamp(now)}.db`;
      try {
        const store = new Store(folder);
        try { before = store.members().map((m) => m.name); copyOffice(store, join(where, kept)); } finally { store.close(); }
        for (const end of ['', '-wal', '-shm']) rmSync(live + end, { force: true });
      } catch { // too damaged to copy properly, so the files are moved aside as they are
        kept = `damaged-${stamp(now)}.db`;
        for (const end of ['', '-wal', '-shm']) if (existsSync(live + end)) renameSync(live + end, join(where, kept + end));
      }
    }
    renameSync(part, live);
    const missing = (list, other) => list.filter((n) => !other.includes(n));
    return { people, kept, back: before.length ? missing(people, before) : [], gone: missing(before, people) };
  } finally { rmSync(part, { force: true }); release(); }
}
