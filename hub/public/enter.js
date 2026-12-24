// The code sits after the # in the link, so it never reaches server logs or link previews.
const code = location.hash.slice(1);
history.replaceState(null, '', '/enter');
const fail = (title, more) => { document.getElementById('title').textContent = title; document.getElementById('more').textContent = more; };
try {
  const res = await fetch('/api/enter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  if (res.ok) location.replace('/');
  else if (res.status === 429) fail('Too many tries', 'Wait ten minutes, then ask for a new link.');
  else {
    const signedIn = (await fetch('/api/floor')).ok;
    if (signedIn) location.replace('/');
    else fail('This link has run out', 'Each link works once, for 10 minutes. Send /floor to the office bot, or run "node office.mjs floor", to get a new one.');
  }
} catch { fail("Can't reach the hub", 'Check that the private network is on, then open the link again.'); }
