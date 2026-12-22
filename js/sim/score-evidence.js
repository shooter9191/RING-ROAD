// 只记一个极值，不存整场逐球数组，不消耗模拟随机数。一个球权内只有进攻一方加分。
export function observeDeficit(game) {
  const value = game.score.them-game.score.us;
  game.maxUsDeficit = Math.max(game.maxUsDeficit || 0, value);
}
export function deficitEvidence(game) {
  if (Number.isInteger(game.maxUsDeficit) && game.maxUsDeficit>=0) return {deficit:game.maxUsDeficit, deficitSource:'possessions'};
  let margin=0, worst=0;
  for (const q of game.quarters || []) {
    if (!Number.isFinite(q?.us) || !Number.isFinite(q?.them)) return {deficit:0};
    margin+=q.them-q.us; worst=Math.max(worst,margin);
  }
  return {deficit:worst, ...(game.quarters?.length ? {deficitSource:'quarters'}:{})};
}

// 进球之后、加罚之前的比分才属于这一投。没有节次、时间、分值或投后比分就不授予绝杀。
export function buzzerEvidence(game, finalScore=game?.score, seconds=3) {
  const s=game?.lastAttempt, at=s?.score;
  if (s?.kind!=='make' || !['us','them'].includes(s.side) || ![2,3].includes(s.pts)
      || !Number.isInteger(s.q) || s.q<4 || (Number.isInteger(game.q) && game.q!==s.q)
      || !Number.isFinite(s.clock) || s.clock<0 || s.clock>seconds || !at || !finalScore
      || !['us','them'].every(k=>Number.isInteger(at[k]) && at[k]>=0 && at[k]===finalScore[k])) return null;
  if (at[s.side]<s.pts) return null;
  const other=s.side==='us'?'them':'us';
  const before={...at,[s.side]:at[s.side]-s.pts};
  return {q:s.q,clock:s.clock,side:s.side,points:s.pts,before,after:{us:at.us,them:at.them},
    decisive:!s.andOne && before[s.side]<=before[other] && at[s.side]>at[other]};
}
