import { generateKeyPairSync, createPublicKey, verify } from 'node:crypto';
import worker, { vapidHeader, dueSlot, localNow, runCron } from '../push-server/worker.js';
import assert from 'node:assert';
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = privateKey.export({ format: 'jwk' });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
const store = {};
const env = { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_JWK: JSON.stringify(jwk), VAPID_SUBJECT: 'mailto:test@example.com',
  SUBS: { get: async (k) => store[k] ? JSON.parse(store[k]) : null, put: async (k, v) => { store[k] = v; } } };
// 1. JWT signature verifies
const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', env);
const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/); assert(m);
const pk = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, format: 'jwk' });
assert(verify('sha256', Buffer.from(m[1] + '.' + m[2]), { key: pk, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url')));
const claims = JSON.parse(Buffer.from(m[2], 'base64url'));
assert.equal(claims.aud, 'https://fcm.googleapis.com'); assert.equal(m[4], pub);
// 2. localNow in KST
const d = new Date('2026-11-17T11:50:30Z'); // 20:50 KST
assert.deepEqual(localNow('Asia/Seoul', d), { day: '2026-11-17', min: 20 * 60 + 50 });
// 3. dueSlot
const now = { day: '2026-11-17', min: 20 * 60 + 53 };
assert.equal(dueSlot({ times: ['08:00', '20:50'] }, now), '20:50');
assert.equal(dueSlot({ times: ['20:50'], doneDate: '2026-11-17' }, now), null);
assert.equal(dueSlot({ times: ['20:50'], lastSlot: '2026-11-17 20:50' }, now), null);
assert.equal(dueSlot({ times: ['20:30'] }, now), null);
// 4. routes + cron with mocked fetch
const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => { calls.push({ url, opt }); return new Response('', { status: url.includes('gone') ? 410 : 201 }); };
const post = (p, b) => worker.fetch(new Request('https://w.dev' + p, { method: 'POST', body: JSON.stringify(b) }), env);
let r = await post('/subscribe', { id: 'user12345678', subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: {} }, times: ['20:50', 'bad'], tz: 'Asia/Seoul' });
assert.equal(r.status, 200); assert.deepEqual((await r.json()).times, ['20:50']);
await post('/subscribe', { id: 'goneuser1234', subscription: { endpoint: 'https://web.push.apple.com/gone' }, times: ['20:50'], tz: 'Asia/Seoul' });
let sent = await runCron(env, d);
assert.deepEqual(sent, ['user12345678']); assert.equal(calls.length, 2);
assert(!JSON.parse(store.subs).goneuser1234, 'gone sub removed');
assert.equal(calls[0].opt.headers.TTL, '3600');
sent = await runCron(env, new Date('2026-11-17T11:52:00Z')); assert.deepEqual(sent, []); // no duplicate
await post('/done', { id: 'user12345678', date: '2026-11-18' });
sent = await runCron(env, new Date('2026-11-18T11:50:00Z')); assert.deepEqual(sent, []); // done today
sent = await runCron(env, new Date('2026-11-19T11:51:00Z')); assert.deepEqual(sent, ['user12345678']);
r = await post('/test', { id: 'user12345678' }); assert.equal(r.status, 200);
r = await worker.fetch(new Request('https://w.dev/vapid'), env); assert.equal(await r.text(), pub);
r = await post('/subscribe', { id: 'x', subscription: {} }); assert.equal(r.status, 400);
globalThis.fetch = realFetch;
console.log('worker tests passed');
