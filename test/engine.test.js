const test = require('node:test'), assert = require('node:assert');
const A = require('../public/engine.js');
const make = (n, opts = A.RECOMMENDED[n]) => { const s = A.create(n, opts); for (let i = 0; i < n; i++) A.join(s, 'p' + i); return s; };
const vote = (s, cards) => cards.forEach((c, i) => A.act(s, 'p' + i, 'vote', !!c, s.vote.id));

test('인원별 선악 수와 잘못된 설정', () => {
  for (const [n, e] of Object.entries(A.EVIL_COUNT)) { const d = A.deckFor(+n, A.RECOMMENDED[n]); assert.equal(d.length, +n); assert.equal(d.filter((r) => A.ROLES[r].side === 'evil').length, e); }
  assert.throws(() => A.deckFor(5, ['morgana', 'mordred'])); assert.throws(() => A.create(4, [])); assert.throws(() => A.join(make(5), 'x'), /가득/);
});
test('직업 뽑기: 덱과 정확히 일치하고, 다시 눌러도 그대로, 남의 직업은 안 보인다', () => {
  const s = make(10); s.players.forEach((p) => A.act(s, p, 'draw'));
  assert.deepEqual(Object.values(s.role).sort(), s.deck.slice().sort());
  const mine = s.role.p3; A.act(s, 'p3', 'draw'); assert.equal(s.role.p3, mine);
  const v = A.view(s, 'p3'); assert.equal(v.role, mine); assert.deepEqual(Object.keys(v.players[0]), ['id', 'drew', 'voted', 'carded']);
  A.leave(s, 'p3'); A.join(s, 'q'); A.act(s, 'q', 'draw'); assert.equal(s.role.q, mine);
  A.reset(s); assert.equal(A.view(s, 'q').role, null);
});
test('투표: 끝나기 전에는 새지 않고, 동수는 부결, 새 투표에 옛 표가 섞이지 않는다', () => {
  const s = make(6), old = s.vote.id; A.act(s, 'p0', 'vote', false, old);
  const v = A.view(s, 'p1'); assert.equal(v.players[0].voted, true); assert.deepEqual(v.vote, { id: old, mine: null, result: null });
  vote(s, [1, 1, 1, 0, 0, 0]); assert.equal(s.vote.result.ok, false);
  A.act(s, 'p2', 'newvote', null, old); assert.throws(() => A.act(s, 'p1', 'vote', true, old), /바뀌었어요/); assert.throws(() => A.act(s, 'p1', 'newvote', null, old), /바뀌었어요/);
  vote(s, [1, 1, 1, 1, 0, 0]); assert.equal(s.vote.result.ok, true);
});
test('원정: 실패 1장이면 실패, 2장 규칙은 7명 이상에서만, 낸 사람은 남지 않는다', () => {
  for (const [n, two, cards, ok] of [[5, false, [1, 1], true], [5, false, [1, 0], false], [5, true, [1, 0], false], [7, true, [1, 0, 1], true], [7, true, [0, 0, 1], false]]) {
    const s = make(n), team = ['p1', 'p2', 'p3'].slice(0, cards.length); A.act(s, 'p0', 'quest', { team, two }, 0);
    assert.throws(() => A.act(s, 'p0', 'card', true, s.quest.id), /원정대원만/); assert.throws(() => A.act(s, 'p0', 'quest', { team }, s.quest.id), /진행 중/);
    team.forEach((p, i) => A.act(s, p, 'card', !!cards[i], s.quest.id));
    assert.equal(s.quest.result.ok, ok); assert.deepEqual(s.quest.got, {});
  }
  assert.throws(() => A.act(make(5), 'p0', 'quest', { team: ['p1', 'x'] }, 0), /2명부터/);
});
test('선은 실패를 낼 수 없고, 인원이 차기 전에는 투표할 수 없다', () => {
  const s = make(5, []); s.players.forEach((p) => A.act(s, p, 'draw'));
  const by = (r) => s.players.find((p) => s.role[p] === r); A.act(s, 'p0', 'quest', { team: [by('merlin'), by('assassin')] }, 0);
  assert.throws(() => A.act(s, by('merlin'), 'card', false, s.quest.id), /성공만/); A.act(s, by('assassin'), 'card', false, s.quest.id);
  A.leave(s, by('servant')); assert.equal(s.quest, null); assert.throws(() => A.act(s, s.players[0], 'vote', true, s.vote.id), /모두 들어와야/);
});
