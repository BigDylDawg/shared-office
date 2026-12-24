// What each office is doing right now. Kept in memory only, and rebuilt within seconds after a restart.
import { EventEmitter } from 'node:events';
import { WINGS, cleanName } from './store.js';

export const OFFLINE_AFTER = 10_000; // a computer that has said nothing for this long is offline
const SAVE_SEEN_EVERY = 60_000;
const STATES = new Set(['working', 'idle', 'stuck', 'asleep', 'unknown']);
const APPS = new Set(['open', 'closed', 'unreadable']);
const MAX_AGENTS = 24;

/** Copies the four allowed facts about each agent. Anything else a link sends is dropped here. */
export function cleanStatus(body) {
  if (!body || typeof body !== 'object' || !APPS.has(body.app) || !Array.isArray(body.agents)) return null;
  const agents = [];
  for (const a of body.agents.slice(0, MAX_AGENTS)) {
    const name = cleanName(a?.name);
    if (!name || !STATES.has(a.state)) return null;
    agents.push({ name, role: cleanName(a.role, 40), boss: a.boss === true, ...(a.temp === true ? { temp: true } : {}), state: a.state });
  }
  return { app: body.app, agents: body.app === 'open' ? agents : [] };
}

export class Floor extends EventEmitter {
  constructor(store, officeName) {
    super();
    this.setMaxListeners(100);
    this.store = store;
    this.officeName = officeName;
    this.live = new Map(); // computer id -> { app, agents, at, saved }
    this.last = '';
  }

  start() { this.timer = setInterval(() => this.check(), 1000); this.timer.unref(); return this; }
  stop() { clearInterval(this.timer); }

  report(computerId, status) {
    const at = this.store.now(), before = this.live.get(computerId);
    const saved = before && at - before.saved < SAVE_SEEN_EVERY ? before.saved : at;
    if (saved === at) this.store.seen(computerId);
    this.live.set(computerId, { ...status, at, saved });
    this.check();
  }

  leave(computerId) {
    if (this.live.delete(computerId)) this.store.seen(computerId);
    this.check();
  }

  /** Tells every open page, but only when something people can see has changed. */
  check() {
    const now = this.store.now();
    for (const [id, l] of this.live) if (now - l.at > OFFLINE_AFTER) { this.live.delete(id); this.store.sql('UPDATE computer SET last_seen = ? WHERE id = ?').run(l.at, id); }
    const text = JSON.stringify(this.snapshot());
    if (text !== this.last) { this.last = text; this.emit('change', text); }
  }

  snapshot() {
    const people = this.store.members();
    const wings = Array.from({ length: WINGS }, (_, i) => {
      const m = people.find((p) => p.wing === i);
      if (!m) return { wing: i, name: null };
      const computer = this.store.computerOf(m.id);
      const live = computer && this.live.get(computer.id);
      return {
        wing: i, name: m.name,
        computer: !computer ? 'none' : live ? 'online' : 'offline',
        app: live ? live.app : null,
        lastSeen: computer && !live ? computer.last_seen : null,
        agents: live ? live.agents : [],
      };
    });
    return {
      office: this.officeName,
      online: wings.filter((w) => w.computer === 'online').length,
      people: people.length,
      wings,
    };
  }
}
