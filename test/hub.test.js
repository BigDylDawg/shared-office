import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { request } from 'node:http';
import { signedText } from '../hub/server.js';
import { cleanStatus } from '../hub/floor.js';
import { testHub, until, wait } from './helpers.js';

const newKey = () => { const { publicKey, privateKey } = generateKeyPairSync('ed25519'); return { privateKey, publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }; };
const post = async (url, body, headers = {}) => { const res = await fetch(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }); return { status: res.status, headers: res.headers, body: await res.json() }; };
const STATUS = { app: 'open', agents: [{ name: 'Coder', role: 'builds', boss: false, state: 'working' }] };

async function joined(t, name = 'Riley') {
  const env = await testHub(t), key = newKey(), member = env.hub.store.addMember({ name });
  const { body } = await post(`${env.url}/api/join`, { code: env.hub.store.makeCode('computer', { memberId: member.id }), publicKey: key.publicKey, version: '1' });
  const send = (path, value, { time = Date.now(), signFor = path, withKey = key, id = body.computer } = {}) => {
    const text = JSON.stringify(value);
    return post(env.url + path, text, { 'X-Office-Computer': String(id), 'X-Office-Time': String(time), 'X-Office-Signature': sign(null, Buffer.from(signedText('POST', signFor, time, text)), withKey.privateKey).toString('base64') });
  };
  return { ...env, member, send, computer: body.computer };
}
async function signIn(env) {
  const code = env.hub.floorLink(env.member.id).split('#')[1], res = await post(`${env.url}/api/enter`, { code });
  return { cookie: res.headers.get('set-cookie').split(';')[0], full: res.headers.get('set-cookie'), code };
}

test('a signed report shows up on the floor, without anything extra it carried', async (t) => {
  const env = await joined(t);
  const res = await env.send('/api/status', { ...STATUS, cwd: '/secret', agents: [{ ...STATUS.agents[0], cwd: '/secret', usd: 9, name: '<img src=x>Coder' }] });
  assert.equal(res.status, 200);
  const wing = env.hub.floor.snapshot().wings[0];
  assert.deepEqual(wing.agents, [{ name: 'img srcxCoder', role: 'builds', boss: false, state: 'working' }]);
  assert.equal(wing.computer, 'online');
  assert.ok(!JSON.stringify(env.hub.floor.snapshot()).includes('secret'));
});

test('reports that are forged, copied, redirected, late or from a removed computer are refused', async (t) => {
  const env = await joined(t), time = Date.now();
  assert.equal((await env.send('/api/status', STATUS, { withKey: newKey() })).body.error, 'bad-signature');
  assert.equal((await env.send('/api/leave', STATUS, { signFor: '/api/status' })).body.error, 'bad-signature');
  assert.equal((await env.send('/api/status', STATUS, { id: 999 })).body.error, 'unknown-computer');
  assert.equal((await env.send('/api/status', STATUS, { time })).status, 200);
  assert.equal((await env.send('/api/status', STATUS, { time })).body.error, 'repeated');
  const late = await env.send('/api/status', STATUS, { time: Date.now() - 200_000 });
  assert.equal(late.body.error, 'clock'); assert.ok(Math.abs(late.body.now - Date.now()) < 5000);
  assert.equal((await post(`${env.url}/api/status`, STATUS)).status, 401);
  env.hub.store.removeMember(env.member.id);
  assert.equal((await env.send('/api/status', STATUS)).body.error, 'removed');
  assert.equal(env.hub.floor.snapshot().wings[0].name, null);
});

test('a join code cannot be reused, and a bad key does not waste it', async (t) => {
  const { hub, url } = await testHub(t), code = hub.store.makeCode('computer', { memberId: hub.store.addMember({ name: 'Rob' }).id }), key = newKey();
  assert.equal((await post(`${url}/api/join`, { code, publicKey: 'nonsense' })).body.error, 'bad-key');
  assert.equal((await post(`${url}/api/join`, { code, publicKey: key.publicKey })).status, 200);
  assert.equal((await post(`${url}/api/join`, { code, publicKey: key.publicKey })).body.error, 'bad-code');
});

test('guessing codes is cut off after ten tries', async (t) => {
  const { url } = await testHub(t), key = newKey(), seen = [];
  for (let i = 0; i < 12; i++) seen.push((await post(`${url}/api/join`, { code: `GUESS${i}`, publicKey: key.publicKey })).status);
  assert.deepEqual(seen, [...Array(10).fill(403), 429, 429]);
});

test('the floor needs a sign-in, and a floor link works once', async (t) => {
  const env = await joined(t);
  for (const path of ['/api/floor', '/api/events']) assert.equal((await fetch(env.url + path)).status, 401);
  assert.equal((await fetch(`${env.url}/api/floor`, { headers: { cookie: 'office=GUESS' } })).status, 401);
  const { cookie, full, code } = await signIn(env);
  assert.match(full, /HttpOnly; SameSite=Strict/);
  assert.equal((await (await fetch(`${env.url}/api/floor`, { headers: { cookie } })).json()).you, 'Riley');
  assert.equal((await post(`${env.url}/api/enter`, { code })).status, 403);
});

test('an open page hears about changes quickly, and closes when its owner is removed', async (t) => {
  const env = await joined(t), { cookie } = await signIn(env);
  const res = await fetch(`${env.url}/api/events`, { headers: { cookie } });
  let text = '', ended = false;
  (async () => { for await (const part of res.body) text += Buffer.from(part).toString(); ended = true; })().catch(() => { ended = true; });
  await until(() => text.includes('"computer":"offline"'));
  const began = Date.now();
  await env.send('/api/status', STATUS);
  await until(() => text.includes('"state":"working"'));
  assert.ok(Date.now() - began < 500);
  env.hub.store.removeMember(env.member.id);
  await until(() => ended, 6000);
  assert.ok(text.includes('event: signed-out'));
  assert.ok(!text.split('event: signed-out')[0].includes('"name":null,"computer"'));
});

test('a silent computer goes offline within about ten seconds, and a goodbye is instant', async (t) => {
  const env = await joined(t), online = () => env.hub.floor.snapshot().online;
  await env.send('/api/status', STATUS); assert.equal(online(), 1);
  await env.send('/api/bye', {}); assert.equal(online(), 0);
  await env.send('/api/status', STATUS); assert.equal(online(), 1);
  const real = env.hub.store.now; env.hub.store.now = () => real() + 9_000; env.hub.floor.check(); assert.equal(online(), 1);
  env.hub.store.now = () => real() + 10_500; env.hub.floor.check(); assert.equal(online(), 0);
  env.hub.store.now = real;
});

test('odd requests get a plain refusal and the hub keeps going', async (t) => {
  const env = await joined(t);
  assert.equal((await post(`${env.url}/api/join`, 'x'.repeat(20_000))).status, 413);
  assert.equal((await post(`${env.url}/api/join`, '{oops')).status, 400);
  assert.equal((await env.send('/api/status', { app: 'open', agents: [{ name: 'A', state: 'dancing' }] })).body.error, 'bad-status');
  for (const path of ['/../package.json', '/%2e%2e/.env', '/.env', '/hub/store.js', '/constructor', '/api/nothing']) assert.equal((await fetch(env.url + path)).status, 404, path);
  const status = await new Promise((done) => request(`${env.url}/`, { headers: { host: 'evil.example' } }, (res) => { res.resume(); done(res.statusCode); }).end());
  assert.equal(status, 421, 'another site pointing its name here');
  const page = await fetch(`${env.url}/`);
  assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.ok((await (await fetch(`${env.url}/office.mjs`)).text()).startsWith('#!/usr/bin/env node'));
  await wait(20);
  assert.equal((await env.send('/api/status', STATUS)).status, 200);
});

test('statuses are checked piece by piece', () => {
  assert.equal(cleanStatus(null), null);
  assert.equal(cleanStatus({ app: 'open' }), null);
  assert.equal(cleanStatus({ app: 'maybe', agents: [] }), null);
  assert.equal(cleanStatus({ app: 'open', agents: [null] }), null);
  assert.deepEqual(cleanStatus({ app: 'closed', agents: STATUS.agents }), { app: 'closed', agents: [] });
  assert.equal(cleanStatus({ app: 'open', agents: Array(100).fill(STATUS.agents[0]) }).agents.length, 24);
});
