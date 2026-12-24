// Shared by the floor and the board: who you are, staying connected, and saying so when that fails.
export const $ = (id) => document.getElementById(id);
export const el = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = text; if (className) e.className = className; return e; };

export async function ask(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const value = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(value.message ?? 'That did not work. Try again.'), { status: res.status });
  return value;
}

/** `show` gets the floor whenever it changes. `projects` gets this member's projects whenever they change. */
export function connect({ show, projects }) {
  let source = null, heard = 0, people = null;
  const notice = (text) => { if ($('notice').textContent !== text) $('notice').textContent = text; $('notice').hidden = !text; $('live').classList.toggle('stale', !!text); };
  const signedOut = () => { source?.close(); source = null; notice(''); $('online').textContent = ''; $('live').hidden = true; $('signed-out').hidden = false; document.querySelector('dialog[open]')?.close(); };
  const getProjects = async () => { try { projects((await ask('/api/projects')).projects); } catch (error) { if (error.status === 401) signedOut(); else console.error(error); } };
  const got = ({ floor, now, you }) => {
    const line = `${floor.online} of ${floor.people} online`;
    $('office').textContent = floor.office; $('online').textContent = line;
    $('signed-out').hidden = true; $('live').hidden = false;
    show({ floor, ahead: now - Date.now(), you, line });
    const names = floor.wings.map((w) => w.name).join('\n');
    if (names !== people) { people = names; getProjects(); } // someone joined or left, which can change a project too
  };
  const listen = () => {
    source?.close();
    source = new EventSource('/api/events');
    const alive = () => { heard = Date.now(); notice(''); };
    source.addEventListener('floor', (e) => { alive(); got(JSON.parse(e.data)); });
    source.addEventListener('projects', () => { alive(); getProjects(); });
    source.addEventListener('beat', alive);
    source.addEventListener('signed-out', signedOut);
    source.addEventListener('open', getProjects); // catches up after a break
  };
  const start = async () => {
    try { const first = await ask('/api/floor'); heard = Date.now(); got(first); listen(); } catch (error) {
      if (error.status === 401) return signedOut();
      notice("Can't reach the hub. Trying again.");
      setTimeout(start, 3000);
    }
  };
  setInterval(() => {
    if (!source) return;
    if (Date.now() - heard > 10_000) notice('Lost contact with the hub. This is how it looked last.');
    if (source.readyState === EventSource.CLOSED) { source = null; setTimeout(start, 2000); }
  }, 2000);
  start();
}
