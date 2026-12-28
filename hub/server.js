// The hub's web side: office links report in here, and members open the floor page here.
import { createServer } from 'node:http';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { cleanStatus } from './floor.js';
import { OfficeError } from './store.js';

const MAX_BODY = 16 * 1024;
const CLOCK_SLACK = 120_000;
const JOIN_TRIES = 10, JOIN_WINDOW = 10 * 60_000;
const MAX_PAGES = 40;
const COOKIE = 'office';

const here = (path) => new URL(path, import.meta.url);
const TYPES = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', woff2: 'font/woff2', png: 'image/png', svg: 'image/svg+xml' };
/** What the hub serves from a folder: address -> [file, type]. Pages lose their ending, so board.html is /board and index.html is /. Anything else in it stays private. */
export function pagesIn(folder, at = '/') {
  return Object.assign({}, ...readdirSync(folder, { withFileTypes: true }).filter((f) => !f.name.startsWith('.')).map((f) => {
    if (f.isDirectory()) return pagesIn(new URL(`${encodeURIComponent(f.name)}/`, folder), `${at}${f.name}/`);
    const [, name, ending] = /^([\w.-]+)\.(\w+)$/.exec(f.name) ?? [];
    if (!f.isFile() || !Object.hasOwn(TYPES, ending ?? '')) return {};
    return { [ending !== 'html' ? `${at}${f.name}` : name === 'index' ? at : `${at}${name}`]: [new URL(f.name, folder), TYPES[ending]] };
  }));
}
// Read once, when the hub starts. A new file needs a restart, a changed one only a refresh.
const FILES = { ...pagesIn(here('public/')), '/office.mjs': [here('../link/office.mjs'), TYPES.js] }; // the link itself, so friends can download it
const SAFETY = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};

class Refused extends Error {
  constructor(status, reason, extra = {}) { super(reason); Object.assign(this, { status, reason, extra }); }
}

/** What a link signs. The link builds exactly the same text. */
export const signedText = (method, path, time, body) =>
  `${method}\n${path}\n${time}\n${createHash('sha256').update(body).digest('hex')}`;

function readKey(text) {
  try {
    const key = createPublicKey({ key: Buffer.from(String(text), 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch { return null; }
}

async function readBody(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BODY) throw new Refused(413, 'too-big');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function asJson(body) {
  try { const value = JSON.parse(body.toString('utf8')); if (value && typeof value === 'object') return value; } catch { /* refused below */ }
  throw new Refused(400, 'not-json');
}

const cookieOf = (req) => (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? null;

export function makeServer({ store, floor, projects, jobs, publicUrl, behindProxy = false, onJoined = () => {}, onBlocked = () => {}, log = () => {} }) {
  const home = new URL(publicUrl);
  const hosts = new Set([home.hostname, '127.0.0.1', 'localhost', '[::1]']);
  const tries = new Map(); // address -> { count, until }
  const pages = new Map(); // each open page, and whose it is

  /**
   * Who to count tries against. Behind Tailscale's proxy every visitor arrives from the proxy, so it says who they are.
   * That header is only believed when the hub was told it is behind one, because anyone else could make it up.
   */
  const addressOf = (req) => (behindProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress || '?';

  function slowDown(req) {
    const now = store.now(), who = addressOf(req);
    for (const [k, t] of tries) if (t.until < now) tries.delete(k);
    const t = tries.get(who) ?? { count: 0, until: now + JOIN_WINDOW };
    tries.set(who, t);
    if (++t.count > JOIN_TRIES) throw new Refused(429, 'too-many-tries');
  }

  /** Checks that a message really comes from a computer in the office, and is new. */
  function signedBy(req, path, body) {
    const id = Number(req.headers['x-office-computer']), time = Number(req.headers['x-office-time']);
    const computer = Number.isSafeInteger(id) ? store.computer(id) : null;
    const key = computer && readKey(computer.public_key);
    if (!key || !Number.isSafeInteger(time)) throw new Refused(401, 'unknown-computer');
    const good = verify(null, Buffer.from(signedText(req.method, path, time, body)), key, Buffer.from(String(req.headers['x-office-signature'] ?? ''), 'base64'));
    if (!good) throw new Refused(401, 'bad-signature');
    if (computer.removed !== null) throw new Refused(403, 'removed');
    const now = store.now();
    if (Math.abs(now - time) > CLOCK_SLACK) throw new Refused(409, 'clock', { now });
    if (!store.moveClock(id, time)) throw new Refused(409, 'repeated', { now: Math.max(now, computer.last_time + 1) });
    return computer;
  }

  /**
   * Who is asking from a page. Another site can't send JSON here without the browser asking us first,
   * and we never agree, so insisting on JSON stops other pages acting for someone who is signed in.
   */
  function signedIn(req, { changes = false } = {}) {
    if (changes && !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Refused(415, 'json-only');
    const member = store.sessionMember(cookieOf(req));
    if (!member) throw new Refused(401, 'signed-out');
    return member;
  }
  const change = (work) => async (req) => { const me = signedIn(req, { changes: true }); work(me, asJson(await readBody(req))); return { projects: projects.view(me) }; };

  const floorLink = (memberId) => `${home.origin}/enter#${store.makeCode('floor', { memberId })}`;

  const routes = {
    'GET /healthz': async () => ({ ok: true }),

    'POST /api/join': async (req) => {
      slowDown(req);
      const body = asJson(await readBody(req));
      if (!readKey(body.publicKey)) throw new Refused(400, 'bad-key'); // checked first, so a bad key doesn't use up the code
      const code = store.takeCode('computer', body.code);
      const member = code && store.member(code.member_id);
      if (!member) throw new Refused(403, 'bad-code');
      const first = !store.sql('SELECT 1 FROM computer WHERE member_id = ?').get(member.id), computer = store.addComputer({ memberId: member.id, publicKey: body.publicKey, linkVersion: String(body.version ?? '').slice(0, 20) });
      floor.check();
      onJoined(member, { first });
      log(`${member.name}'s computer joined`);
      return { computer: computer.id, member: member.name, office: floor.officeName, now: store.now() };
    },

    'POST /api/status': async (req, path) => {
      const body = await readBody(req), computer = signedBy(req, path, body);
      const said = asJson(body), status = cleanStatus(said);
      if (!status) throw new Refused(400, 'bad-status');
      const version = /^\d+\.\d+\.\d+$/.test(said.version) ? said.version : null;
      if (!jobs.heard(computer, said.jobs, said.reads, said.plans, version, said.sorts)) return { ok: true }; // an old program left running beside a new one
      if (version && version !== computer.link_version) { store.sql('UPDATE computer SET link_version = ? WHERE id = ?').run(version, computer.id); log(`${projects.nameOf(computer.member_id)}'s office program is now ${version}`); }
      floor.report(computer.id, status);
      if (version !== computer.link_version && said.plans === true && !store.setting(`plans:${computer.id}`)) { store.setSetting(`plans:${computer.id}`, version ?? 'yes'); jobs.catchUp(store.member(computer.member_id)); }
      if (said.plans === true && said.folders !== true) jobs.folders(store.member(computer.member_id), computer);
      if (said.plans === true && said.notes !== true) jobs.progress(store.member(computer.member_id), computer);
      const job = jobs.next(computer.id);
      return { ok: true, ...(job ? { job } : {}) };
    },

    'POST /api/job': async (req, path) => {
      const body = await readBody(req), computer = signedBy(req, path, body), { id, result, text } = asJson(body);
      jobs.answer(computer.id, id, result, text);
      return { ok: true };
    },

    'POST /api/word': async (req, path) => {
      const body = await readBody(req), computer = signedBy(req, path, body), { id, text } = asJson(body);
      jobs.word(computer, id, text);
      return { ok: true };
    },

    'POST /api/asks': async (req, path) => {
      const body = await readBody(req), computer = signedBy(req, path, body);
      jobs.questions(computer, asJson(body).asks);
      return { ok: true };
    },

    'POST /api/bye': async (req, path) => {
      floor.leave(signedBy(req, path, await readBody(req)).id);
      return { ok: true };
    },

    'POST /api/leave': async (req, path) => {
      const computer = signedBy(req, path, await readBody(req));
      store.removeComputer(computer.id);
      floor.leave(computer.id);
      return { ok: true };
    },

    'POST /api/floor-link': async (req, path) => ({ url: floorLink(signedBy(req, path, await readBody(req)).member_id) }),

    'POST /api/enter': async (req, path, res) => {
      slowDown(req);
      const code = store.takeCode('floor', asJson(await readBody(req)).code);
      const member = code && store.member(code.member_id);
      if (!member) throw new Refused(403, 'bad-code');
      const { token, seconds } = store.makeSession(member.id);
      res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${home.protocol === 'https:' ? '; Secure' : ''}`);
      return { member: member.name };
    },

    'GET /api/floor': async (req) => {
      const member = signedIn(req);
      return { you: member.name, floor: floor.snapshot(), now: store.now() };
    },

    'GET /api/projects': async (req) => ({ projects: projects.view(signedIn(req)) }),
    'POST /api/project/new': change((me, body) => projects.makeProject(me, body)),
    'POST /api/project': change((me, body) => projects.changeProject(me, body.id, body)),
    'POST /api/card/new': change((me, body) => projects.makeCard(me, body.project, body)),
    'POST /api/card': async (req) => {
      const me = signedIn(req, { changes: true }), body = asJson(await readBody(req));
      if (body.action === 'move') { projects.moveCard(me, body.id, body.to ?? null); return { projects: projects.view(me) }; }
      if (body.action === 'start') { const started = projects.startFrom(me, body.id, { name: body.name }); return { projects: projects.view(me), started }; }
      if (body.action === 'help') { const { owner } = jobs.help.ask(me, body.id); return { projects: projects.view(me), owner }; }
      if (body.action === 'send') { const card = projects.card(me, body.id).c, sent = await jobs[card.state === 'checking' ? 'check' : 'card'](me, body.id, { pressed: true }); if (sent.why) onBlocked(me, sent.why); return { projects: projects.view(me), ...sent }; }
      if (body.action === 'finish') { await jobs.finish(me, body.id); return { projects: projects.view(me) }; }
      const anyway = body.action === 'done' && body.anyway === true && projects.card(me, body.id).p.lead_id === me.id; // the lead can still say so, in case the hub can't see the work
      const good = body.action === 'done' && !anyway, wait = good ? await jobs.looksGood(me, body.id, /^[a-f0-9]{40}$/.test(body.version) ? body.version : null) : body.action === 'ready' ? await jobs.unfinished(me, body.id) : null;
      if (wait) throw new OfficeError(wait); // so nobody checks, or approves, something that isn't there
      if (!good) projects.changeCard(me, body.id, { action: body.action, agent: body.agent });
      return { projects: projects.view(me), going: jobs.going(body.id) };
    },

    'GET /api/events': async (req, path, res) => {
      const token = cookieOf(req), me = signedIn(req);
      const own = [...pages].filter(([, id]) => id === me.id).map(([page]) => page);
      if (own.length >= 8) own[0].destroy(); // so one person can't take all the places
      else if (pages.size >= MAX_PAGES) throw new Refused(503, 'too-many-pages');
      res.writeHead(200, { ...SAFETY, 'Content-Type': 'text/event-stream; charset=utf-8', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      // The sign-in is checked again on every send, so removing someone closes the page they have open.
      const send = (text) => { if (res.writableEnded || res.destroyed) return; if (res.writableLength > 1_000_000) return void res.destroy(); // a page that stopped listening
        if (store.sessionMember(token)) res.write(text); else res.end('event: signed-out\ndata: {}\n\n'); };
      const onChange = (text) => send(`event: floor\ndata: {"now":${store.now()},"floor":${text}}\n\n`);
      const beat = setInterval(() => send('event: beat\ndata: {}\n\n'), 4000);
      // Says only that something changed, and only to people in that project. The page then asks for its own view.
      const onProjects = (who) => { if (who.has(me.id)) send('event: projects\ndata: {}\n\n'); };
      pages.set(res, me.id);
      floor.on('change', onChange);
      projects.on('change', onProjects);
      res.on('close', () => { clearInterval(beat); floor.off('change', onChange); projects.off('change', onProjects); pages.delete(res); });
      onChange(JSON.stringify(floor.snapshot()));
      return null; // stays open
    },
  };

  const server = createServer(async (req, res) => {
    const path = (req.url ?? '/').split(/[?#]/)[0];
    const reply = (status, value) => { if (res.headersSent) return res.end(); res.writeHead(status, { ...SAFETY, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); };
    try {
      // A web page elsewhere can point its own name at this address. Only our own names are answered.
      let host = ''; try { host = new URL(`http://${req.headers.host}`).hostname; } catch { /* refused below */ }
      if (!hosts.has(host)) throw new Refused(421, 'wrong-address');
      if (req.method === 'GET' && Object.hasOwn(FILES, path)) {
        const [file, type] = FILES[path];
        res.writeHead(200, { ...SAFETY, 'Content-Type': type, ...(type === 'font/woff2' ? { 'Cache-Control': 'max-age=86400' } : {}) });
        return res.end(readFileSync(file));
      }
      const route = Object.hasOwn(routes, `${req.method} ${path}`) && routes[`${req.method} ${path}`];
      if (!route) throw new Refused(404, 'not-found');
      const value = await route(req, path, res);
      if (value) reply(200, value);
    } catch (error) {
      if (error instanceof Refused) return reply(error.status, { error: error.reason, ...error.extra });
      if (error instanceof OfficeError) return reply(400, { error: 'no', message: error.message });
      log(`Something went wrong on ${req.method} ${path}: ${error.message}`);
      reply(500, { error: 'broken' });
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  return { server, floorLink, closePages: () => { for (const page of pages.keys()) page.end(); } };
}
