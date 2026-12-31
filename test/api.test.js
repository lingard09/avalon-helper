const test = require('node:test'), assert = require('node:assert'), http = require('http');
// REST Redis 흉내: 비동기로 섞여 도착하는 요청에서 비교 후 저장이 지켜지는지 본다
const db = new Map();
const fake = http.createServer(async (q, r) => {
  let b = ''; for await (const c of q) b += c;
  const [c, ...a] = JSON.parse(b); let out = null;
  await new Promise((ok) => setTimeout(ok, Math.random() * 8));
  if (c === 'SET') { if (!db.has(a[0])) { db.set(a[0], a[1]); out = 'OK'; } }
  if (c === 'GET') out = db.get(a[0]) ?? null;
  if (c === 'ZADD') db.set('z', [a[2], ...(db.get('z') || [])]);
  if (c === 'ZRANGE') out = db.get('z') || [];
  if (c === 'MGET') out = a.map((k) => db.get(k) ?? null);
  if (c === 'EVAL') { const cur = db.get(a[2]); out = 0; if (cur && String(JSON.parse(cur).ver) === String(a[3])) { a[4] ? db.set(a[2], a[4]) : db.delete(a[2]); out = 1; } }
  r.end(JSON.stringify({ result: out }));
});
for (const kind of ['memory', 'redis']) test(`${kind}: 10명이 동시에 확인하고 투표해도 유실이 없다`, async (t) => {
  if (kind === 'redis') { await new Promise((ok) => fake.listen(0, ok)); process.env.KV_REST_API_URL = `http://localhost:${fake.address().port}`; process.env.KV_REST_API_TOKEN = 'x'; }
  for (const k of Object.keys(require.cache)) if (k.includes('/lib/')) delete require.cache[k];
  const srv = http.createServer(require('../lib/api.js')); await new Promise((ok) => srv.listen(0, ok));
  t.after(() => { srv.close(); fake.close(); });
  const call = async (p, o) => { const r = await fetch(`http://localhost:${srv.address().port}/api?p=${p}`, o), j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
  const post = (p, o) => call(p, { method: 'POST', body: JSON.stringify(o) });
  const h = await post('rooms', { count: 10, options: ['percival', 'morgana'] }), at = `rooms/${h.code}`;
  assert.deepEqual((await call('rooms')).rooms, [{ code: h.code, count: 10, here: 1 }]);
  const ps = [h, ...await Promise.all(Array.from({ length: 9 }, () => post(at + '/join', {})))];
  const act = (p, type, data, id) => post(at + '/act', { token: p.token, type, data, id });
  await assert.rejects(post(at + '/join', {}), /가득/);
  assert.deepEqual((await call('rooms')).rooms, []); // 다 차면 목록에서 빠진다
  const see = (p) => call(at, { headers: { 'x-token': p.token } });
  let v = await see(h);
  await Promise.all(ps.map((p) => act(p, 'draw')));
  const views = await Promise.all(ps.map(see));
  assert.ok(!ps.some((p) => JSON.stringify(views).includes(p.token)));
  assert.deepEqual(views.map((x) => x.game.role).sort(), v.game.deck.slice().sort()); // 카드 한 장은 한 명에게만
  await Promise.all(ps.map((p, i) => act(p, 'vote', i < 6, v.game.vote.id)));
  assert.equal((await see(h)).game.vote.result.yes, 6);
  await assert.rejects(act(ps[2], 'reset'), /방장만/);
  await act(ps[1], 'leave'); assert.equal((await see(h)).game.players.length, 9);
  await assert.rejects(call(at, { headers: { 'x-token': 'bad' } }), /나왔어요/);
});
