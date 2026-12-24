// The hub serves whatever is in hub/public, so a new file needs no list. And a friend's program never swaps itself for one that doesn't start.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pagesIn } from '../hub/server.js';
import { tempFolder, testHub } from './helpers.js';

test('a new file in the folder is served by its exact name, and nothing else is', () => {
  const folder = tempFolder(), put = (name) => writeFileSync(join(folder, name), 'x'); for (const d of ['rooms', 'fonts']) mkdirSync(join(folder, d)); for (const f of ['index.html', 'board.html', 'plants.js', 'rooms/kitchen.js', 'fonts/a.woff2', 'fonts/OFL.txt', 'cup.png', '.secret.js', 'plants.js~', 'notes.md', 'odd name.js']) put(f);
  const pages = pagesIn(pathToFileURL(`${folder}/`)); assert.deepEqual(Object.keys(pages).sort(), ['/', '/board', '/cup.png', '/fonts/a.woff2', '/plants.js', '/rooms/kitchen.js']); assert.equal(pages['/plants.js'][1], 'text/javascript; charset=utf-8'); assert.equal(pages['/cup.png'][1], 'image/png'); assert.equal(readFileSync(pages['/rooms/kitchen.js'][0], 'utf8'), 'x');
});

test('the real pages are all there, and their neighbours are not', async (t) => {
  const { url } = await testHub(t), get = async (path) => { const r = await fetch(url + path); return [r.status, r.headers.get('content-type')]; };
  for (const [path, type] of [['/', /html/], ['/board', /html/], ['/enter', /html/], ['/floor.js', /javascript/], ['/scene/scene.js', /javascript/], ['/scene/wings/one.js', /javascript/], ['/style.css', /css/], ['/fonts/atkinson-400.woff2', /woff2/], ['/office.mjs', /javascript/]]) { const [status, is] = await get(path); assert.equal(status, 200, path); assert.match(is, type); }
  for (const path of ['/index.html', '/board.html', '/fonts/OFL-Atkinson.txt', '/fonts/', '/server.js', '/..%2fserver.js', '/public/floor.js', '/FLOOR.JS', '/constructor']) assert.equal((await get(path))[0], 404, path);
});

test("office update only takes a version that starts here, and keeps the one you had", async (t) => {
  const folder = tempFolder(), mine = join(folder, 'office.mjs'), LINK = fileURLToPath(new URL('../link/office.mjs', import.meta.url)), now = readFileSync(LINK, 'utf8'), version = /VERSION = '([\d.]+)'/.exec(now)[1]; let sent = now;
  const hub = createServer((q, a) => a.end(sent)); await new Promise((ok) => hub.listen(0, '127.0.0.1', ok)); t.after(() => hub.close()); copyFileSync(LINK, mine); mkdirSync(join(folder, 'me')); writeFileSync(join(folder, 'me', 'office.json'), JSON.stringify({ hub: `http://127.0.0.1:${hub.address().port}`, shared: [] }));
  const update = () => new Promise((done) => { let out = ''; const p = spawn(process.execPath, [mine, 'update'], { env: { ...process.env, OFFICE_DIR: join(folder, 'me') } }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; }); p.on('close', (code) => done({ code, out })); });
  assert.match((await update()).out, new RegExp(`already have the newest version, ${version}`)); assert.ok(!existsSync(join(folder, 'office.old.mjs')));
  sent = now.replace("import { spawn", "import { nothingLikeThis, spawn"); const bad = await update(); assert.equal(bad.code, 1); assert.match(bad.out, /doesn't start on this computer, so nothing changed/); assert.equal(readFileSync(mine, 'utf8'), now); assert.ok(!existsSync(join(folder, 'office.new.mjs')));
  sent = `${now}// changed, with the same number\n`; assert.match((await update()).out, new RegExp(`Updated\\. It is still called ${version}\\. The one you had is now office\\.old\\.mjs`)); assert.equal(readFileSync(mine, 'utf8'), sent); assert.equal(readFileSync(join(folder, 'office.old.mjs'), 'utf8'), now);
  sent = now.replace(`VERSION = '${version}'`, "VERSION = '99.0.0'"); assert.match((await update()).out, new RegExp(`Updated from ${version} to 99\\.0\\.0`)); sent = 'hello'; assert.match((await update()).out, /didn't send a usable file/);
});
