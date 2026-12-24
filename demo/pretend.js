// A pretend Munder Difflin office: a folder with a fleet.json in the shape the app writes (checked against 0.6.1).
// It holds private details on purpose, so the demo and the tests show that they stay behind.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const PRIVATE = ['/home/someone/secret-plans', 'SECRET-TOOL', 987654321, 41.4242];

export function pretendOffice(parent, agents) {
  const folder = mkdtempSync(join(parent, 'office-'));
  mkdirSync(join(folder, 'hive'));
  const office = {
    folder, agents,
    /** `quiet` is seconds since the agent last used its AI, or null if the app doesn't know. */
    write({ age = 0 } = {}) {
      writeFileSync(join(folder, 'hive', 'fleet.json'), JSON.stringify({
        ts: Date.now() - age * 1000, floor: 'started', hooks: { ok: true },
        agents: office.agents.map(({ id, name, role, boss = false, quiet = 0, sleeping = false, breaker = 'healthy' }) => ({
          id, sleeping, status: sleeping ? 'sleeping' : 'idle', name, role, cwd: PRIVATE[0], isGod: boss, breaker,
          tokens: PRIVATE[2], usd: PRIVATE[3], sessionUsd: PRIVATE[3], lastTool: PRIVATE[1], lastActiveSecAgo: quiet,
          inboxBacklog: 3, onHold: false, contextTokens: 1000, contextLimit: 200000, contextPct: 1,
        })),
      }, null, 2));
      return office;
    },
  };
  return office.write();
}
