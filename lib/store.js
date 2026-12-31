// 방 저장소. Redis 주소가 있으면 Redis(Vercel용), 없으면 메모리(내 컴퓨터용)를 쓴다.
const TTL = 6 * 3600; // 마지막 행동 뒤 6시간이 지나면 방을 지운다

function memory() {
  const m = new Map();
  setInterval(() => { for (const [k, v] of m) if (v.until < Date.now()) m.delete(k); }, 600e3).unref();
  const put = (code, room) => m.set(code, { text: JSON.stringify(room), until: Date.now() + TTL * 1e3 });
  return {
    async create(code, room) { if (m.has(code) || m.size >= 1000) return false; put(code, room); return true; },
    async get(code) { const v = m.get(code); return v ? JSON.parse(v.text) : null; },
    async recent() { return [...m.values()].slice(-30).reverse().map((v) => JSON.parse(v.text)); },
    async swap(code, ver, room) { // 읽은 뒤 아무도 바꾸지 않았을 때만 저장
      const cur = m.get(code);
      if (!cur || JSON.parse(cur.text).ver !== ver) return false;
      if (room) put(code, room); else m.delete(code);
      return true;
    },
  };
}

function redis(url, token) {
  const cmd = async (...args) => {
    const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(args) });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error('redis: ' + (j.error || r.status));
    return j.result;
  };
  const key = (code) => 'avalon:' + code;
  const SWAP = `local c=redis.call('GET',KEYS[1])
if not c or tostring(cjson.decode(c).ver)~=ARGV[1] then return 0 end
if ARGV[2]=='' then redis.call('DEL',KEYS[1]) else redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]) end
return 1`;
  return {
    async create(code, room) {
      if ((await cmd('SET', key(code), JSON.stringify(room), 'NX', 'EX', TTL)) !== 'OK') return false;
      await cmd('ZADD', 'avalon-rooms', Date.now(), code); // 방 목록용 색인
      await cmd('ZREMRANGEBYSCORE', 'avalon-rooms', 0, Date.now() - 864e5);
      return true;
    },
    async recent() { // 최근에 만든 방 30개
      const codes = await cmd('ZRANGE', 'avalon-rooms', 0, 29, 'REV');
      return codes.length ? (await cmd('MGET', ...codes.map(key))).filter(Boolean).map((t) => JSON.parse(t)) : [];
    },
    async get(code) { const t = await cmd('GET', key(code)); return t ? JSON.parse(t) : null; },
    async swap(code, ver, room) { return (await cmd('EVAL', SWAP, 1, key(code), ver, room ? JSON.stringify(room) : '', TTL)) === 1; },
  };
}

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
// Vercel에서 Redis 없이 메모리를 쓰면 방이 사라지므로 온라인 모드를 끈다.
module.exports = url && token ? redis(url, token) : process.env.VERCEL ? null : memory();
