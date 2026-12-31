// 각자 폰 모드 API. server.js(내 컴퓨터)와 api/index.js(Vercel)가 같이 쓴다.
const crypto = require('crypto');
const A = require('../public/engine.js');
const store = require('./store.js');
const err = (status, m) => Object.assign(new Error(m), { status });

const newId = () => crypto.randomBytes(4).toString('hex'), newToken = () => crypto.randomBytes(18).toString('hex');
// 방: { ver, at, code, host, tokens: { 참가자 id: 토큰 }, game }
function auth(r, token) {
  const id = Object.keys(r.tokens).find((k) => r.tokens[k] === token);
  if (!id) throw err(410, '이 방에서 나왔어요.');
  return id;
}
function enter(r) { const id = newId(); A.join(r.game, id); r.tokens[id] = newToken(); return id; }
const roomView = (r, id) => ({ ver: r.ver, code: r.code, host: r.host, game: A.view(r.game, id) });
async function load(code) {
  const r = await store.get(code);
  if (!r) throw err(404, '그 번호의 방이 없어요.');
  return r;
}
// 동시에 투표해도 표가 덮어써지지 않게, 그사이 방이 바뀌었으면 다시 읽어서 적용한다.
async function change(code, fn) {
  for (let i = 0; i < 25; i++) {
    const r = await load(code), ver = r.ver, out = fn(r);
    r.ver++; r.at = Date.now();
    if (await store.swap(code, ver, r.game.players.length ? r : null)) return out(r);
    await new Promise((ok) => setTimeout(ok, 10 + Math.random() * 60));
  }
  throw err(503, '요청이 몰렸어요. 다시 눌러 주세요.');
}
function remove(r, id) {
  A.leave(r.game, id); delete r.tokens[id];
  if (r.host === id) r.host = r.game.players[0];
}

function roomAct(r, me, { type, data, id }) {
  if (type === 'leave') return remove(r, me);
  if (['kick', 'up', 'reset'].includes(type)) {
    if (r.host !== me) throw err(403, '방장만 할 수 있어요.');
    const p = r.game.players, i = p.indexOf(data);
    if (type === 'reset') A.reset(r.game);
    else if (type === 'kick' && i >= 0 && data !== me) remove(r, data);
    else if (type === 'up' && i > 0) [p[i - 1], p[i]] = [p[i], p[i - 1]];
    return;
  }
  A.act(r.game, me, type, data, id);
}

async function body(req) {
  let j = req.body; // Vercel은 본문을 미리 해석해 준다
  if (j === undefined) {
    let b = '';
    for await (const c of req) { b += c; if (b.length > 8192) throw err(413, '요청이 너무 커요.'); }
    j = b;
  }
  if (typeof j === 'string') { try { j = JSON.parse(j); } catch { j = null; } }
  if (!j || typeof j !== 'object') throw err(400, '잘못된 요청이에요.');
  return j;
}

async function route(req) {
  const url = new URL(req.url, 'http://x');
  const at = url.searchParams.get('p') ?? url.pathname.replace(/^\/api\/?/, '');
  if (at === 'health') return { online: !!store };
  if (!store) throw err(503, '방 저장소가 아직 연결되지 않았어요.');
  if (at === 'rooms' && req.method === 'GET') { // 자리가 남아 있고 한 시간 안에 움직임이 있던 방
    const open = (await store.recent()).filter((r) => r.game.players.length < r.game.count && r.at > Date.now() - 3600e3);
    return { rooms: open.map((r) => ({ code: r.code, count: r.game.count, here: r.game.players.length })) };
  }
  if (at === 'rooms' && req.method === 'POST') {
    const b = await body(req), options = Array.isArray(b.options) ? b.options : [];
    const room = { ver: 1, at: Date.now(), tokens: {}, game: A.create(Number(b.count), options) };
    room.host = enter(room);
    for (let i = 0; i < 20; i++) {
      room.code = String(crypto.randomInt(10000, 100000));
      if (await store.create(room.code, room)) return { code: room.code, token: room.tokens[room.host] };
    }
    throw err(503, '지금은 방이 가득 찼어요.');
  }
  const m = at.match(/^rooms\/(\d{5})(?:\/(join|act))?$/);
  if (!m) throw err(404, '없는 주소예요.');
  if (!m[2] && req.method === 'GET') {
    const r = await load(m[1]), p = auth(r, req.headers['x-token']);
    return Number(url.searchParams.get('ver')) === r.ver ? { same: true } : roomView(r, p);
  }
  if (m[2] === 'join' && req.method === 'POST') {
    return change(m[1], (r) => { const id = enter(r); return () => ({ code: r.code, token: r.tokens[id] }); });
  }
  if (m[2] === 'act' && req.method === 'POST') {
    const b = await body(req);
    return change(m[1], (r) => {
      const me = auth(r, b.token);
      roomAct(r, me, b);
      return (now) => (now.tokens[me] ? roomView(now, me) : { gone: true });
    });
  }
  throw err(405, '잘못된 요청이에요.');
}

module.exports = async function handler(req, res) {
  let status = 200, out;
  try { out = await route(req); } catch (e) {
    status = e.status || (/^redis|fetch failed/.test(e.message) ? 503 : 400);
    if (status === 503) console.error(e);
    out = { error: e.message.startsWith('redis') || e.message === 'fetch failed' ? '방 저장소에 연결할 수 없어요.' : e.message };
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(out));
};
