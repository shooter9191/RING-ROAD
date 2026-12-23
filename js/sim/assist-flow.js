// 只累计真实运动战命中的最后一传。使用比赛内的分队席位 ID，不用历史球员身份/同名合并。
// [传球人, 终结者, 两分命中数, 三分命中数]，只保留出现过的组合，不保存全场事件流。
export function recordAssist(flow, event) {
  if (!flow || event?.kind !== 'make' || ![2,3].includes(event.pts)
      || !event.passerId || !event.by || event.passerId === event.by) return;
  const pairs = flow[event.side];
  if (!Array.isArray(pairs)) return;
  let pair = pairs.find(([from,to]) => from === event.passerId && to === event.by);
  if (!pair) pairs.push(pair = [event.passerId, event.by, 0, 0]);
  pair[event.pts]++;
}

// 不拿旧战报的总助攻猜终结者；逐人 AST 和终结者的实际两分/三分进球数都要对得上。
export function checkedAssistFlow(flow, players) {
  for (const side of ['us','them']) {
    if (!Array.isArray(flow?.[side]) || !Array.isArray(players?.[side]) || !players[side].length) return null;
    const names = new Map(players[side].map(p => [p.id,p]));
    if (names.size !== players[side].length) return null;
    const assists = new Map(), received = new Map(), pairs = new Set();
    for (const row of flow[side]) {
      if (!Array.isArray(row) || row.length !== 4) return null;
      const [from,to,two,three] = row;
      const key = JSON.stringify([from,to]);
      if (!names.has(from) || !names.has(to) || from === to || pairs.has(key)
          || ![two,three].every(n => Number.isSafeInteger(n) && n >= 0) || !(two + three)) return null;
      pairs.add(key);
      assists.set(from,(assists.get(from) || 0) + two + three);
      const scores = received.get(to) || [0,0];
      scores[0] += two; scores[1] += three; received.set(to,scores);
    }
    for (const p of players[side]) {
      if (!Number.isSafeInteger(p.ast) || (assists.get(p.id) || 0) !== p.ast) return null;
      const r = received.get(p.id);
      if (r && (![p.fgm,p.tpm].every(Number.isSafeInteger) || r[0] > p.fgm - p.tpm || r[1] > p.tpm)) return null;
    }
  }
  return flow;
}
