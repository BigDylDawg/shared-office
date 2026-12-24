import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHub } from '../hub/main.js';
import { pretendOffice } from '../demo/pretend.js';

export const TOKEN = '123456789:TEST-token-that-must-never-be-logged';
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export async function until(check, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) throw new Error(`Still not true after ${ms} ms: ${check}`); await wait(40); }
}
const folders = [];
process.once('exit', () => { for (const f of folders) try { rmSync(f, { recursive: true, force: true }); } catch { /* it's only a temporary folder */ } }); // not after each test, because Windows can't delete a file the hub still has open
export function tempFolder() {
  const folder = mkdtempSync(join(tmpdir(), 'office-test-'));
  folders.push(folder);
  return folder;
}
/** With a pretend Telegram, wait for `hub.pulls.timer` before you start: the hub's first look at GitHub comes a little after the bot listens. */
export async function testHub(t, more = {}) {
  const folder = tempFolder(t), logs = [];
  const hub = await startHub({ officeName: 'Test office', host: '127.0.0.1', port: 0, publicUrl: 'http://127.0.0.1', dataFolder: folder, token: null, get: async () => ({ ok: false, status: 404 }), ...more }, { log: (line) => logs.push(line) });
  t.after(() => hub.stop());
  return { hub, logs, folder, url: `http://127.0.0.1:${hub.port}` };
}

export const AGENTS = [{ id: 'god', name: 'Michael', role: 'orchestrator', boss: true }, { id: 'c1', name: 'Coder', role: 'builds' }, { id: 'c2', name: 'Diary', role: 'private' }];
/** A pretend app: its folder with an inbox for each agent, and its config, which says whether it asks first. */
export function pretendApp(t, agents = AGENTS) {
  const temp = tempFolder(t), app = pretendOffice(temp, agents), config = join(temp, 'config');
  for (const a of agents) mkdirSync(join(app.folder, 'hive', 'agents', a.id, 'inbox', '.done'), { recursive: true });
  const autoMode = (value) => { for (const base of [config, join(config, 'Library', 'Application Support')]) { mkdirSync(join(base, 'munder-difflin'), { recursive: true }); writeFileSync(join(base, 'munder-difflin', 'config.json'), JSON.stringify({ harnessHome: app.folder, ...(value === undefined ? {} : { autoMode: value }) })); } };
  autoMode(false);
  const inbox = (id) => join(app.folder, 'hive', 'agents', id, 'inbox'), mail = (id) => readdirSync(inbox(id)).filter((f) => f !== '.done');
  return { temp, app, autoMode, inbox, mail, env: { XDG_CONFIG_HOME: config, APPDATA: config, HOME: config }, settings: { appFolder: app.folder, shared: ['god', 'c1'], jobs: true } };
}
