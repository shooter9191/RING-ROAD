// 模拟真实建队、成交和快模入口；可在 Node 和本地浏览器中复用。
import { newRun, buildSchedule, autoLineup } from '../js/state.js';
import { initLeague, seedContracts, leagueStarBoard, release } from '../js/dynasty.js';
import { findTeam } from '../js/data/teams.js';
import { ALL_PLAYERS, ALL_BY_ID, personIdOf } from '../js/data/player-editions.js';
import { quickSim } from '../js/screens/season.js';
import { selectGoal } from '../js/sim/season-goals.js';
import { setRookieRights } from '../js/sim/real-rookie-draft.js';
import { ensureLeagueRosters, evaluateTrade, executeTrade } from '../js/sim/trade-market.js';

export function fixture(seed, cards, expanded=false) {
  const r=newRun({seed});
  if (expanded) r.seasonFormat='expanded15';
  r.phase='season';r.system='twin-towers';r.revealDone=true;
  r.roster=cards.map(p=>({...structuredClone(p),contract:3,price:6,age:23}));
  initLeague(r);seedContracts(r);autoLineup(r);buildSchedule(r);selectGoal(r,'attack');
  return r;
}
export function play(r) {
  const f=r.season.games[r.season.idx];
  return quickSim(r,findTeam(f.oppId),f).g;
}
export function haywood(injury=2,expanded=false) {
  const src=ALL_BY_ID['p036-rookie'];
  const cards=[src,...ALL_PLAYERS.filter(p=>p.id===personIdOf(p)&&p.id!==src.personId).slice(0,7)];
  const r=fixture(18326,cards,expanded),mine=r.roster[0];
  for(let i=0;i<(expanded?7:5);i++) play(r); // 正常球员进交易窗口的时点。
  Object.assign(mine,{realRookie:true,rookie:true,age:22,injury,playHurt:false,contract:3,price:6});
  r.cap=150;setRookieRights(r,mine,'me');
  const teamId=expanded?'ch1972':'ch1993';
  const row=ensureLeagueRosters(r)[teamId].find(p=>{
    const offer=evaluateTrade(r,{teamId,outIds:[mine.id],inIds:[p.id]});
    return offer.ok && offer.accepted;
  });
  if (!row || !executeTrade(r,{teamId,outIds:[mine.id],inIds:[row.id]}).done) throw Error('海伍德实际交易未成交');
  return r;
}
export function mvpSeason() {
  const cards=['p047','p074','p099','p051','p002','p127','p049','p048'].map(id=>ALL_BY_ID[id]);
  // 引擎可合理改变比分；以真正符合/冲突的局面为证，而非固定得分。
  for (let seed=1;seed<=96;seed++) {
    const r=fixture(seed,cards);
    for (const f of r.season.games) play(r);
    const [leader]=leagueStarBoard(r);
    const value=p=>p.pts+(p.reb+p.ast)*.7;
    const [internalBest]=Object.entries(r.stats.players).sort((a,b)=>value(b[1])-value(a[1]))[0];
    if (leader.mine && leader.id!==internalBest && leader.ppg>=20 && r.season.seed<=2) return {r,leader,internalBest};
  }
  throw Error('没找到真实模拟中公开榜首与旧公式不同的达标赛季');
}
export function retiredRun() {
  const cards=['p049','p106','p108','p002','p109','p047','p074','p099'].map(id=>ALL_BY_ID[id]);
  const r=fixture(271,cards);
  // 已挂 34 与 13 号；后两名同号离队者的履历恰为 351/278，无荣誉加分。
  const totals=[[8,2,800],[8,2,800],[8,4,4720],[9,3,2640]];
  for (const [i,[teamSeasons,teamTitles,teamPts]] of totals.entries()) {
    const p=r.roster.find(p=>p.id===cards[i].id);
    Object.assign(p,{teamSeasons,teamTitles,teamPts,peakOvr:95});
    release(r,p.id);
  }
  release(r,'p109'); // 雷·阿伦也穿34号，但未达标不能上架。
  return r;
}
