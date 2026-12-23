// 离线取证/生成，不在浏览器里循环搜索种子。整季、休赛期和七场接手前赛果都由既有规则产生。
import { newRun, dealHand, pickCard, autoLineup, buildSchedule } from '../js/state.js';
import { ALL_PLAYERS } from '../js/data/player-editions.js';
import { findTeam } from '../js/data/teams.js';
import { seedContracts, runOffseason, resign, release, canStartSeason, startNextSeason } from '../js/dynasty.js';
import { quickSim } from '../js/screens/season.js';
import { currentSeries, quickPlayoffGame, settleQuickPlayoffGame, simOthers, advanceRound, applyReward } from '../js/screens/bracket.js';
import { teamProfile } from '../js/sim/ratings.js';
import { selectGoal } from '../js/sim/season-goals.js';
import { fillRoster } from './fill-roster.mjs';

export function playRegular(r,n) {
  for (let i=0;i<n;i++) {
    const game=r.season.games[r.season.idx];
    if (!quickSim(r,findTeam(game.oppId),game).g) throw Error('fixture');
  }
}
export function finishPlayoffs(r) {
  while (r.phase==='playoffs') {
    const s=currentSeries(r);
    const g=quickPlayoffGame(r,findTeam(s.oppId),s,teamProfile(r));
    if(!settleQuickPlayoffGame(r,g,s))throw Error('playoffs');
    if(r.rewardPending){simOthers(r);if(advanceRound(r)){r.champion=r.bracket.champion==='me';r.phase='result';break;}applyReward(r,'off');}
  }
}
export function sourceOpening(seed) {
  const r=newRun({seed,seasonFormat:'expanded15'});
  r.system='system'; r.systemLocked=true;
  while(r.roster.length<8){
    dealHand(r,ALL_PLAYERS);
    const c=r.draft.hand.map((c,i)=>({...c,i})).filter(c=>r.cap-c.price>=(7-r.roster.length)*4).sort((a,b)=>b.price-a.price)[0];
    if(!c||!pickCard(r,ALL_PLAYERS,c.i).ok)return null;
  }
  autoLineup(r);seedContracts(r);buildSchedule(r);r.phase='season';r.revealDone=true;selectGoal(r,'wins');
  playRegular(r,15);finishPlayoffs(r);
  const off=runOffseason(r);
  for(const id of [...off.expiring])if(!resign(r,id).ok)release(r,id);
  fillRoster(r);if(!canStartSeason(r).ok)return null;startNextSeason(r);
  selectGoal(r,'wins');playRegular(r,7);
  return r;
}

// 固定历史只生成一次。游戏更新后旧局不应换比分、换受伤者；复核时使用该发布版本的源码。
export function stripInstance(run) {
  const out=JSON.parse(JSON.stringify(run));
  delete out.onlineKeyId;delete out.createdAt;
  // 历史日志中只保留相对顺序，开新局前的墙上时间不属于比赛事实。
  for (const entry of out.almanac?.moments||[]) delete entry.at;
  return out;
}

// 只供离线验收：两条公开部署轮换要能在同一残局里分别打进/错过前八。
// 不存进模板、不在运行时挑胜者；阵容、能力、赛程和种子始终相同。
export function possibleRoutes(opening) {
  const ids=[null,'lock-star','pack-paint','run-and-gun','slow-down'];
  const candidates=[[null],['lock-star',null,'lock-star'],...ids.slice(1).map(p=>[p])];
  for(const first of ids)for(const second of ids)for(const third of ids)candidates.push([first,second,third]);
  const found={made:null,missed:null},seen=new Set();
  for(const plans of candidates){
    const key=JSON.stringify(plans);if(seen.has(key))continue;seen.add(key);
    const r=structuredClone(opening);
    r.season.games.slice(7).forEach((g,i)=>g.plan=plans[i%plans.length]);
    playRegular(r,8);
    found[r.season.seed<=8?'made':'missed'] ||= {plans,record:r.season.record,rank:r.season.seed};
    if(found.made&&found.missed)break;
  }
  return found;
}

// 每段事实独立一行，便于审阅两版固定开局的差异；不把整份存档塞进一行。
export function frozenModule(object, rev) {
  const format=(value,depth=0)=>{
    const json=JSON.stringify(value,null,0);
    if(json.length<800 || value==null || typeof value!=='object')return json;
    const ar=Array.isArray(value),indent='  '.repeat(depth+1);
    const rows=Object.entries(value).map(([k,v])=>indent+(ar?'':JSON.stringify(k)+':')+format(v,depth+1));
    return (ar?'[':'{')+'\n'+rows.join(',\n')+'\n'+'  '.repeat(depth)+(ar?']':'}');
  };
  return '// 固定开局：规则版本 '+rev+'、种子 '+object.seed+'；由 tools/rescue-opening-source.mjs 生成。仅在打开救火经理时载入。\nexport default '+format(object)+';\n';
}
