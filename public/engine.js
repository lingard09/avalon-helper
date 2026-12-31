// 아발론 도구 상자: 직업 뽑기, 투표, 원정 판정. 밤 진행과 점수는 사람들이 직접 한다.
// 서버가 쓰고, 서버가 없는 체험 모드에서는 브라우저가 쓴다.
// 비밀 정보는 view(state, pid)를 거쳐서만 나간다. state를 그대로 다른 사람에게 보내지 말 것.
(function (root) {
  const EVIL_COUNT = { 5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4 };
  const ROLES = {
    merlin: { name: '멀린', side: 'good', desc: '암살자에게 정체를 들키지 마세요.' },
    percival: { name: '퍼시벌', side: 'good', desc: '멀린을 알아보고 지켜야 합니다.' },
    servant: { name: '아서의 충신', side: 'good', desc: '추리로 악을 찾아내세요.' },
    assassin: { name: '암살자', side: 'evil', desc: '선이 원정 3번을 성공하면 마지막에 멀린을 지목합니다.' },
    morgana: { name: '모르가나', side: 'evil', desc: '퍼시벌에게 멀린처럼 보입니다.' },
    mordred: { name: '모드레드', side: 'evil', desc: '멀린도 당신의 정체를 모릅니다.' },
    oberon: { name: '오베론', side: 'evil', desc: '동료 악을 모르고, 동료도 당신을 모릅니다.' },
    minion: { name: '모드레드의 하수인', side: 'evil', desc: '동료와 함께 원정을 실패로 이끄세요.' },
  };
  const OPTIONAL = ['percival', 'morgana', 'mordred', 'oberon'];
  const RECOMMENDED = {
    5: ['percival', 'morgana'], 6: ['percival', 'morgana'],
    7: ['percival', 'morgana', 'oberon'], 8: ['percival', 'morgana'],
    9: ['percival', 'morgana', 'mordred'], 10: ['percival', 'morgana', 'mordred', 'oberon'],
  };

  const fail = (m) => { throw new Error(m); };
  function rnd(n) { // 치우침 없는 난수
    const max = Math.floor(4294967296 / n) * n, a = new Uint32Array(1);
    do root.crypto.getRandomValues(a); while (a[0] >= max);
    return a[0] % n;
  }
  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  function deckFor(count, options) {
    if (!EVIL_COUNT[count]) fail('인원은 5명부터 10명까지예요.');
    const opts = OPTIONAL.filter((r) => options.includes(r));
    const good = ['merlin', ...opts.filter((r) => ROLES[r].side === 'good')];
    const evil = ['assassin', ...opts.filter((r) => ROLES[r].side === 'evil')];
    if (evil.length > EVIL_COUNT[count]) fail(`${count}명 게임의 악은 ${EVIL_COUNT[count]}명이에요. 악 직업을 줄여 주세요.`);
    while (evil.length < EVIL_COUNT[count]) evil.push('minion');
    while (good.length < count - EVIL_COUNT[count]) good.push('servant');
    return [...good, ...evil];
  }

  // 방 하나. 직업 뽑기, 투표, 원정은 서로 독립이고 순서를 강제하지 않는다.
  const create = (count, options) => ({
    count, deck: deckFor(count, options), players: [], role: {}, last: 1, vote: { id: 1, got: {}, result: null }, quest: null,
  });
  const newVote = (s) => { s.vote = { id: ++s.last, got: {}, result: null }; };
  function join(s, id) {
    if (s.players.length >= s.count) fail('방이 가득 찼어요.');
    s.players.push(id);
  }
  function leave(s, id) { // 뽑은 카드는 더미로 돌아가고, 끝나지 않은 투표는 다시 받는다
    s.players = s.players.filter((p) => p !== id);
    delete s.role[id];
    if (!s.vote.result) newVote(s);
    if (s.quest) delete s.quest.got[id];
  }
  function reset(s) { s.role = {}; s.quest = null; newVote(s); } // 새 게임

  const tally = (got) => { const no = Object.values(got).filter((x) => !x).length; return { yes: Object.keys(got).length - no, no }; };
  function act(s, pid, type, data, id) {
    if (!s.players.includes(pid)) fail('이 방의 참가자가 아니에요.');
    const full = () => { if (s.players.length !== s.count) fail(`${s.count}명이 모두 들어와야 해요.`); };
    const same = (x) => { if (id !== x) fail('그사이 바뀌었어요. 다시 확인해 주세요.'); };
    const card = () => { if (typeof data !== 'boolean') fail('둘 중 하나를 골라 주세요.'); };
    const { vote, quest } = s;
    if (type === 'draw') { // 남은 카드 중 한 장. 이미 뽑았으면 그대로
      if (s.role[pid]) return s;
      const rest = s.deck.slice();
      for (const r of Object.values(s.role)) rest.splice(rest.indexOf(r), 1);
      s.role[pid] = rest[rnd(rest.length)];
    } else if (type === 'vote') {
      full(); same(vote.id); card();
      if (vote.result) fail('이미 끝난 투표예요.');
      vote.got[pid] = data;
      if (Object.keys(vote.got).length === s.count) { const t = tally(vote.got); vote.result = { ...t, ok: t.yes > t.no }; vote.got = {}; } // 누가 무엇을 냈는지는 남기지 않는다
    } else if (type === 'newvote') { same(vote.id); newVote(s); }
    else if (type === 'quest') {
      full(); same(quest ? quest.id : 0);
      if (quest && !quest.result) fail('이미 원정이 진행 중이에요.');
      const size = data?.size;
      if (!Number.isInteger(size) || size < 2 || size > 5) fail('원정대는 2명부터 5명까지예요.');
      s.quest = { id: ++s.last, size, two: data.two === true && s.count >= 7, got: {}, result: null };
    } else if (type === 'dropquest') { same(quest ? quest.id : 0); s.quest = null; }
    else if (type === 'card') {
      same(quest ? quest.id : 0); card();
      if (!quest || quest.result) fail('진행 중인 원정이 없어요.');
      if (!data && s.role[pid] && ROLES[s.role[pid]].side === 'good') fail('선의 세력은 성공만 낼 수 있어요.');
      quest.got[pid] = data;
      if (Object.keys(quest.got).length === quest.size) {
        const t = tally(quest.got);
        quest.result = { ...t, ok: t.no < (quest.two ? 2 : 1) };
        quest.got = {};
      }
    } else fail('알 수 없는 행동이에요.');
    return s;
  }

  // 참가자를 가리키는 정보는 내보내지 않는다. 숫자와 내 것만 보인다.
  function view(s, pid) {
    const { vote, quest } = s, n = (o) => Object.keys(o).length;
    return {
      count: s.count, here: s.players.length, deck: s.deck, role: s.role[pid] || null, drew: n(s.role),
      vote: { id: vote.id, mine: vote.got[pid] ?? null, in: n(vote.got), result: vote.result },
      quest: quest && { id: quest.id, size: quest.size, two: quest.two, mine: quest.got[pid] ?? null, in: n(quest.got), result: quest.result },
    };
  }

  const api = { ROLES, OPTIONAL, RECOMMENDED, EVIL_COUNT, deckFor, create, join, leave, reset, act, view };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Avalon = api;
})(globalThis);
