// 标准局的 AI 独立互赛（含轮空）；玩家和同轮对手的比赛只进入玩家自己的战绩。
// 必须沿用现行 W-L 排序，而非按胜率或净胜分。并列时阵容强度仍可变，不预支赛末资格。
import { settledLeagueRounds } from './league-life.js';
import { isExpandedSeason } from './season-format.js';
import { isRankedRun } from '../data/challenges.js';

export const standardBooks = run => !!run && isRankedRun(run) && !isExpandedSeason(run);
const nat = n => Number.isSafeInteger(n) && n >= 0;

export function publicRace(run, teams, standings) {
  if (!standardBooks(run) || run.phase !== 'season') return null;
  const { idx, games, record } = run.season || {};
  if (![8, 9].includes(idx) || games?.length !== 10 || !Array.isArray(teams) || teams.length !== 15
      || !Array.isArray(standings) || standings.length !== 16) return null;
  const settled = games.slice(0, idx);
  if (!settled.every(g => typeof g?.result?.win === 'boolean') || games.slice(idx).some(g => !g || g.result)
      || !record || record.w !== settled.filter(g => g.result.win).length || record.w + record.l !== idx) return null;
  const byId = new Map(standings.map(r => [r.id, r]));
  const us = byId.get('me'), ai = teams.map(t => byId.get(t.id));
  if (byId.size !== 16 || new Set(teams.map(t => t.id)).size !== 15 || !us?.me
      || us.w !== record.w || us.l !== record.l || ai.some(r => !r || r.me || !nat(r.w) || !nat(r.l))) return null;
  const ix = new Map(ai.map((r, i) => [r.id, i]));
  const rounds = [...settledLeagueRounds(teams, 10)]; // 只读固定的配对；不调用 simulateLeague 生成未打赛果。
  const played = Array(15).fill(0);
  for (const {roundGames} of rounds.slice(0, idx)) for (const [a,b] of roundGames) { played[ix.get(a)]++; played[ix.get(b)]++; }
  if (ai.some((r,i) => r.w+r.l !== played[i]) || ai.reduce((n,r) => n+r.w,0) !== 7*idx) return null;
  const left = rounds.slice(idx);
  const fixtures = left.flatMap(q => q.roundGames.map(([a,b]) => [ix.get(a),ix.get(b)]));
  const diff = ai.map(r => r.w-r.l);
  const remaining = 10-idx;
  const cases = Array.from({length:remaining+1}, (_,w) => ({w, diff:us.w-us.l+2*w-remaining,
    best:16, worst:1, assured:0, excluded:0, tied:0}));
  // 最多 2^14 = 16384 组。相互交手的队不可能都赢；胜负成对翻转。
  const full=(1<<fixtures.length)-1;
  const conditions=cases.map(()=>({mustA:full,mustB:full,unsafeA:0,unsafeB:0}));
  function visit(i, mask) {
    if (i < fixtures.length) {
      const [a,b] = fixtures[i];
      diff[a]++; diff[b]--; visit(i+1,mask | (1<<i));
      diff[a]-=2; diff[b]+=2; visit(i+1,mask);
      diff[a]++; diff[b]--; return;
    }
    for (const row of cases) {
      let first=1, last=1;
      for (const d of diff) { if (d>row.diff) first++; if (d>=row.diff) last++; }
      row.best=Math.min(row.best,first); row.worst=Math.max(row.worst,last);
      const q=conditions[row.w];
      if(first<=8){ q.mustA &=mask; q.mustB &=full^mask; }
      if(last>8){ q.unsafeA |=mask; q.unsafeB |=full^mask; }
      if (last<=8) row.assured++; else if (first>8) row.excluded++; else row.tied++;
    }
  }
  visit(0,0);
  // 只点名经过全组合验证的确定条件：要么这个赛果本身足够，要么所有晋级路径都需要它。
  for(const c of cases){
    if(c.assured===2**fixtures.length || c.excluded===2**fixtures.length) continue;
    const q=conditions[c.w];
    for(const [kind,ma,mb] of [['enough',full^q.unsafeA,full^q.unsafeB],['needed',q.mustA,q.mustB]]){
      const j=fixtures.findIndex((_,k)=>(ma|mb)&(1<<k));
      if(j<0) continue;
      const [a,b]=fixtures[j],aWins=!!(ma&(1<<j));
      c.hint={kind,index:j,round:idx+1+Math.floor(j/7),winner:ai[aWins?a:b].name,loser:ai[aWins?b:a].name,aWins};
      break;
    }
  }
  return {cases, rounds:left, scenarios:2**fixtures.length};
}

export function qualification(row, scenarios) {
  if (row.assured === scenarios) return '锁定前八';
  if (row.excluded === scenarios) return '无缘前八';
  if (row.tied === scenarios) return '要看同战绩排序';
  return row.tied ? '要看其他赛果或同战绩排序' : '要看其他赛果';
}
