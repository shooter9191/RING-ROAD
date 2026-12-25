// 标准局的 AI 独立互赛（含轮空）；玩家和同轮对手的比赛只进入玩家自己的战绩。
// 必须沿用现行 W-L 排序，而非按胜率或净胜分。并列时阵容强度仍可变，不预支赛末资格。
import { settledLeagueRounds, expandedRoundPairs } from './league-life.js';
import { isExpandedSeason } from './season-format.js';
import { isRankedRun } from '../data/challenges.js';

export const standardBooks = run => !!run && isRankedRun(run) && !isExpandedSeason(run);
const nat = n => Number.isSafeInteger(n) && n >= 0;

export function publicRace(run, teams, standings) {
  if (!standardBooks(run) || run.phase !== 'season') return null;
  if(run.seasonFormat==='unified15')return unifiedRace(run,teams,standings);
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

// True sixteen-team competition. Player's opponent necessarily loses if the player wins.
// Enumerate all 8 paired matches in each final round, stratified by the player's win total.
function unifiedRace(run,teams,rows){
 const {idx,games,record}=run.season||{};
 if(![13,14].includes(idx)||games?.length!==15||!Array.isArray(teams)||teams.length!==15||
   !Array.isArray(rows)||rows.length!==16)return null;
 const ids=['me',...teams.map(t=>t.id)],ix=new Map(ids.map((id,i)=>[id,i])),byId=new Map(rows.map(r=>[r.id,r]));
 if(ix.size!==16||byId.size!==16||new Set(games.map(g=>g?.oppId)).size!==15||games.some(g=>!g||g.oppId==='me'||!ix.has(g.oppId)))return null;
 const current=ids.map(id=>byId.get(id));if(current.some((r,i)=>!r||Boolean(r.me)!==(i===0)||!nat(r.w)||!nat(r.l)||r.w+r.l!==idx)||
   current.reduce((n,r)=>n+r.w,0)!==8*idx||record?.w!==current[0].w||record?.l!==current[0].l)return null;
 const played=[...settledLeagueRounds(teams,idx,games)];
 if(played.length!==idx||games.slice(idx).some(g=>g.result)||played.filter(q=>q.playerWin).length!==record.w||
   played.some(q=>games[q.round].result.win!==undefined&&games[q.round].result.win!==q.playerWin))return null;
 const need=current.map(q=>q.w), pastPairs=[],locked=run.league?.officialCourtSeasons?.[run.seasonNo]?.rounds;
 if(locked&&(!Array.isArray(locked)||locked.length!==idx))return null;
 for(const q of played){
  const actual=locked?.[q.round]?.matches;if(locked&&(!Array.isArray(actual)||actual.length!==8))return null;
  for(const [k,[a,b]] of q.roundGames.entries()){
   const e=actual?.[k],player=a==='me'||b==='me';
   const winner=player?(q.playerWin?'me':a==='me'?b:a):null;
   if(e){if(e.a!==a||e.b!==b||![a,b].includes(e.winner)||winner&&winner!==e.winner)return null;need[ix.get(e.winner)]--;}
   else if(winner)need[ix.get(winner)]--;else pastPairs.push([ix.get(a),ix.get(b)]);
  }
 }
 // For non-official saves, reject even mathematically impossible historical standings.
 // Each past AI match must contribute exactly one win to one eligible team.
 if(need.some(n=>n<0)||need.reduce((n,v)=>n+v,0)!==pastPairs.length)return null;
 const used=need.map(()=>[]);
 function assign(i,seen){
  for(const t of pastPairs[i]){
   if(seen.has(t))continue;seen.add(t);
   if(used[t].length<need[t]){used[t].push(i);return true;}
   for(let j=0;j<used[t].length;j++)if(assign(used[t][j],seen)){used[t][j]=i;return true;}
  }return false;
 }
 if(pastPairs.some((_,i)=>!assign(i,new Set())))return null;
 const left=Array.from({length:15-idx},(_,i)=>({round:idx+i,roundGames:expandedRoundPairs(games,idx+i)}));
 const fixtures=left.flatMap(q=>q.roundGames.map(pair=>pair.map(id=>ix.get(id))));
 const diff=current.map(r=>r.w-r.l),remaining=15-idx,full=(1<<fixtures.length)-1;
 const cases=Array.from({length:remaining+1},(_,w)=>({w,diff:diff[0]+2*w-remaining,best:16,worst:1,assured:0,excluded:0,tied:0,scenarios:0}));
 const proof=cases.map(()=>({mustA:full,mustB:full,unsafeA:0,unsafeB:0,seenA:0,seenB:0}));
 function visit(i,mask,w){
  if(i<fixtures.length){const [a,b]=fixtures[i];diff[a]++;diff[b]--;visit(i+1,mask|(1<<i),w+Number(a===0));
   diff[a]-=2;diff[b]+=2;visit(i+1,mask,w+Number(b===0));diff[a]++;diff[b]--;return;}
  let first=1,last=1;for(const d of diff.slice(1)){if(d>diff[0])first++;if(d>=diff[0])last++;}
  const c=cases[w],q=proof[w];c.scenarios++;c.best=Math.min(c.best,first);c.worst=Math.max(c.worst,last);
  q.seenA|=mask;q.seenB|=full^mask;
  if(first<=8){q.mustA&=mask;q.mustB&=full^mask;}
  if(last>8){q.unsafeA|=mask;q.unsafeB|=full^mask;}
  if(last<=8)c.assured++;else if(first>8)c.excluded++;else c.tied++;
 }
 visit(0,0,0);
 for(const c of cases){
  if(c.assured===c.scenarios||c.excluded===c.scenarios)continue;
  const q=proof[c.w];
  for(const [kind,ma,mb] of [['enough',q.seenA&~q.unsafeA,q.seenB&~q.unsafeB],['needed',q.mustA,q.mustB]]){
   const j=fixtures.findIndex(([a,b],i)=>a!==0&&b!==0&&((ma|mb)&(1<<i)));
   if(j<0)continue;const [a,b]=fixtures[j],aWins=!!(ma&(1<<j));c.hint={kind,index:j,round:idx+1+Math.floor(j/8),winner:current[aWins?a:b].name,loser:current[aWins?b:a].name,aWins};break;
  }
 }
 return {cases,rounds:left,scenarios:2**fixtures.length,unified:true};
}
