import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempFolder } from './helpers.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PARTS = ['hub', 'link', 'docs', 'manage', 'compose.yaml', 'Dockerfile', '.dockerignore', '.env.example', 'package.json', 'README.md'];

/** Stand-ins for ssh, docker, curl and tailscale, so nothing leaves this computer. "The server" is a folder. */
function computers(t, { build = 0, starts = true } = {}) {
  const top = tempFolder(t), mine = join(top, 'mine'), server = join(top, 'server'), bin = join(top, 'bin'), log = join(top, 'log');
  for (const d of [mine, server, bin]) mkdirSync(d);
  for (const p of PARTS) cpSync(join(ROOT, p), join(mine, p), { recursive: true });
  writeFileSync(join(mine, '.env'), 'TELEGRAM_BOT_TOKEN=\n'); writeFileSync(log, '');
  mkdirSync(join(server, 'shared-office')); writeFileSync(join(server, 'shared-office', '.env'), 'PUBLIC_URL=https://office.tail1234.ts.net\nTELEGRAM_BOT_TOKEN=servers-own\n', { mode: 0o600 });
  const tool = (name, text) => { writeFileSync(join(bin, name), `#!/usr/bin/env bash\necho "${name} $*" >> ${log}\n${text}\n`); chmodSync(join(bin, name), 0o755); };
  tool('ssh', `cd ${server} && exec bash -c "$2"`);
  tool('ssh-agent', 'exit 0'); tool('ssh-add', '[ "$1" = -l ] && exit 2; exit 0');
  tool('curl', starts ? 'exit 0' : `case "$(grep 'compose up' ${log} | tail -1)" in *--no-build*) exit 0 ;; *up*) exit 1 ;; esac`); tool('tailscale', 'exit 0'); tool('sleep', 'exit 0');
  // The bot only shows up in the third look at the log, as it does right after a real start.
  tool('docker', `case "$*" in *'up -d --no-build'*) ;; *build*) exit ${build} ;; *'config --images'*) echo shared-office-hub ;; *'images -q'*) echo sha256:abc ;; *'admin.js copy'*) echo 'SQLite format 3' ;; *"ps -q"*) echo abc ;; *backups*) echo "office-$(date -u +%F).db" ;; *logs*) n=$(grep -c 'docker compose logs' ${log}); [ "$n" -ge 3 ] && echo "The bot is listening as @test" ;; esac; exit 0`);
  const manage = (...args) => { const r = spawnSync('bash', [join(mine, 'manage'), ...args], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, HOME: top }, timeout: 30_000 }); return { code: r.status, out: r.stdout + r.stderr }; };
  return { mine, server: join(server, 'shared-office'), manage, calls: () => readFileSync(log, 'utf8') };
}

test('one command updates the server, checks it, and leaves its .env alone', { skip: process.platform === 'win32' }, (t) => {
  const { mine, server, manage, calls } = computers(t);
  assert.match(manage('deploy').out, /Say which server/); assert.match(manage('deploy', '-oProxyCommand=x').out, /Say which server/); assert.equal(calls(), '');
  const first = manage('deploy', 'ubuntu@203.0.113.7');
  assert.equal(first.code, 0, first.out); assert.match(first.out, /The Telegram bot is listening[\s\S]*Everything looks right[\s\S]*up to date/);
  assert.equal(calls().match(/^ssh /gm).length, 1, 'one connection, so one passphrase');
  assert.ok(existsSync(join(server, 'hub', 'setup.js')));
  assert.match(readFileSync(join(server, '.env'), 'utf8'), /servers-own/); assert.ok(!existsSync(join(server, '.server')));
  assert.equal(readFileSync(join(mine, '.server'), 'utf8'), 'ubuntu@203.0.113.7\n');
  const again = manage('deploy'); assert.equal(again.code, 0, again.out); assert.match(calls(), /ssh ubuntu@203\.0\.113\.7[\s\S]*ssh ubuntu@203\.0\.113\.7/);
});

test('an update that fails says so and does not claim success', { skip: process.platform === 'win32' }, (t) => {
  const { mine, manage, calls } = computers(t, { build: 1 }), r = manage('deploy', 'ubuntu@203.0.113.7');
  assert.equal(r.code, 1); assert.match(r.out, /couldn't be built, so nothing was changed[\s\S]*didn't finish/); assert.doesNotMatch(r.out, /up to date/);
  assert.doesNotMatch(calls(), /compose up/); assert.ok(!existsSync(join(mine, '.server')));
});

test('unlocking is for one server and a limited time, and saves nothing', { skip: process.platform === 'win32' }, (t) => {
  const { mine, manage, calls } = computers(t);
  assert.match(manage('unlock').out, /Say which server/); // nothing to limit it to yet
  writeFileSync(join(mine, '.server'), 'ubuntu@203.0.113.7\n');
  for (const bad of ['0', '100', 'x', '-1']) assert.match(manage('unlock', bad).out, /how many hours/);
  assert.doesNotMatch(calls(), /ssh-add/);
  const r = manage('unlock', '4'); assert.equal(r.code, 0, r.out); assert.match(r.out, /Unlocked for 4h, for ubuntu@203\.0\.113\.7 only/);
  assert.match(calls(), /ssh-add -q -t 4h -h ubuntu@203\.0\.113\.7 \S+\/\.ssh\/id_ed25519$/m);
});

/** The same, but this computer's folder is a clone of a pretend GitHub, with a stand-in for GitHub's own tool that says how the tests went. */
function clone(t, more) {
  const c = computers(t, more), { mine } = c, bin = join(mine, '..', 'bin'), hub = join(mine, '..', 'hub.git'), says = join(mine, '..', 'says');
  const git = (...args) => { const r = spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: mine, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: join(mine, '..'), GIT_CONFIG_NOSYSTEM: '1' } }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  spawnSync('git', ['init', '-q', '--bare', hub]); for (const f of ['.gitignore', '.gitattributes']) cpSync(join(ROOT, f), join(mine, f)); git('init', '-q', '-b', 'main'); git('remote', 'add', 'origin', hub);
  const save = (title, change) => { change?.(); git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', title); git('push', '-q', 'origin', 'HEAD:main'); return git('rev-parse', 'HEAD'); }, tests = (word) => writeFileSync(says, word);
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash\necho "gh $*" >> ${join(mine, '..', 'log')}\ncat ${says}\n`); chmodSync(join(bin, 'gh'), 0o755); tests('success');
  return { ...c, git, save, tests, file: (path) => join(mine, path), live: (path) => join(c.server, path), SERVER: 'ubuntu@203.0.113.7' };
}

test('in a clone, what goes live is the newest merged version whose tests passed, whatever is in the folder', { skip: process.platform === 'win32' }, (t) => {
  const o = clone(t), one = o.save('One', () => writeFileSync(o.file('hub/old.js'), '1')); assert.ok(!o.git('ls-files').split('\n').some((f) => f === '.env'), 'the private file is never in a version');
  for (const [word, says] of [['running', /still running for \w+, "One"/], ['none', /hasn't run the tests/], ['failure', /tests didn't pass/], ['cancelled', /tests didn't pass/]]) { o.tests(word); const r = o.manage('deploy', o.SERVER); assert.equal(r.code, 1); assert.match(r.out, says); assert.match(r.out, /othing was sent/); } assert.doesNotMatch(o.calls(), /^ssh /m);
  o.tests('success'); writeFileSync(o.file('hub/stray.js'), 'not finished'); o.git('checkout', '-q', '-b', 'try-out'); writeFileSync(o.file('hub/main.js'), 'broken'); const r = o.manage('deploy', o.SERVER); assert.equal(r.code, 0, r.out); assert.match(r.out, /Sending \w+, "One"[\s\S]*up to date/); assert.match(o.calls(), new RegExp(`--commit ${one} --event push`)); assert.equal(o.calls().match(/^ssh /gm).length, 1);
  assert.ok(existsSync(o.live('hub/old.js'))); assert.ok(!existsSync(o.live('hub/stray.js'))); assert.notEqual(readFileSync(o.live('hub/main.js'), 'utf8'), 'broken'); assert.match(readFileSync(o.live('.env'), 'utf8'), /servers-own/); assert.ok(!existsSync(o.live('.new')));
  o.git('checkout', '-q', '-f', 'main'); rmSync(o.file('hub/stray.js')); writeFileSync(o.live('mine.txt'), 'kept'); const two = o.save('Two', () => rmSync(o.file('hub/old.js'))); assert.equal(o.manage('deploy').code, 0); assert.ok(!existsSync(o.live('hub/old.js')), 'a file that is gone from the project is gone there too'); assert.ok(existsSync(o.live('mine.txt')));
  assert.deepEqual(readFileSync(o.file('.deployed'), 'utf8').trim().split('\n').map((l) => l.split(' ')[0]), [one, two]); o.manage('deploy'); assert.equal(readFileSync(o.file('.deployed'), 'utf8').trim().split('\n').length, 2, 'the same one twice is one step');
  assert.match(readFileSync(o.live('hub/version.js'), 'utf8'), new RegExp(`COMMIT = '${two}'`), 'the server knows which version it has'); assert.match(readFileSync(o.file('hub/version.js'), 'utf8'), /\$Format:%H\$/); assert.equal(readFileSync(o.live('hub/from.txt'), 'utf8'), '~/mine\n');
  o.tests('failure'); const back = o.manage('deploy', 'back'); assert.equal(back.code, 0, back.out); assert.match(readFileSync(o.live('hub/version.js'), 'utf8'), new RegExp(one)); assert.match(back.out, /Going back to \w+, "One"[\s\S]*from before is live again/); assert.ok(existsSync(o.live('hub/old.js'))); assert.match(o.manage('deploy', 'back').out, /don't know of a version from before/);
});

test("a changed program for friends' computers needs a new number, and without GitHub's tool nothing is sent", { skip: process.platform === 'win32' }, (t) => {
  const o = clone(t), link = o.file('link/office.mjs'), change = (from, to) => writeFileSync(link, readFileSync(link, 'utf8').replace(from, to)); o.save('One'); assert.equal(o.manage('deploy', o.SERVER).code, 0);
  o.save('Two', () => change('// The office link.', '// The changed link.')); const r = o.manage('deploy'); assert.equal(r.code, 1); assert.match(r.out, /its VERSION didn't/); o.save('Three', () => change(/VERSION = '[\d.]+'/, "VERSION = '99.0.0'")); assert.equal(o.manage('deploy').code, 0);
  assert.match(o.manage('send').out, /The code is on the server/); o.tests('failure'); assert.match(o.manage('send').out, /tests didn't pass/); rmSync(o.file('../bin/gh'));
  const bare = o.file('../bare'); mkdirSync(bare); spawnSync('bash', ['-c', `for d in \${PATH//:/ }; do ln -s "$d"/* ${bare}/ 2>/dev/null; done; rm -f ${bare}/gh`]); // the same tools, but without gh
  const r2 = spawnSync(join(bare, 'bash'), [o.file('manage'), 'deploy'], { encoding: 'utf8', env: { PATH: `${o.file('../bin')}:${bare}`, HOME: o.file('..') }, timeout: 30_000 }); assert.equal(r2.status, 1); assert.match(r2.stdout + r2.stderr, /need GitHub's own tool.*Nothing was sent/);
});

test("a new version that doesn't start is swapped for the one from before, and the data is copied first", { skip: process.platform === 'win32' }, (t) => {
  const o = computers(t, { starts: false }), r = o.manage('deploy', 'ubuntu@203.0.113.7'); assert.equal(r.code, 1); assert.match(r.out, /didn't start, so the one from before is running again[\s\S]*didn't finish/); assert.doesNotMatch(r.out, /up to date/); assert.match(readFileSync(join(o.server, 'data', 'before-update.db'), 'utf8'), /^SQLite/);
  assert.match(o.calls(), /admin\.js copy[\s\S]*docker tag sha256:abc shared-office-hub:before[\s\S]*compose build[\s\S]*compose up -d\n[\s\S]*docker tag shared-office-hub:before shared-office-hub\n[\s\S]*compose up -d --no-build/);
});
