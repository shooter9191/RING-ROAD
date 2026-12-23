// Only at the beginning of an actual opponent possession. The clock and box are authoritative.
// NBA 12B V (period team fouls / last two minutes); Rule 9 (last FT live on a miss).
// https://official.nba.com/rule-no-12-fouls-and-penalties/
// https://official.nba.com/rule-no-9-free-throws-and-penalties/
// This is an on-ball, after-inbound play. No pre-inbound / away-from-play contact is simulated.
import { rng, clamp } from '../ui/dom.js';
import { hashStr } from '../ui/hash.js';
import { ftRateOf } from '../data/ft-rates.js';
import { floorCoverage, chargeShotFoul } from './foul-trouble.js';

export const LAST_DEFENSE = [['off','沿用原防守'],['arc','封三分线'],['foul','争取出手前犯规']];
export function setLastDefense(g,mode){
  if (!g?.endDefenseFouls || g.stage==='final' || !LAST_DEFENSE.some(([k])=>k===mode)) return false;
  if(mode==='off') delete g.lastDefensePlan; else g.lastDefensePlan=mode;
  return true;
}
export function trackDefensiveFoul(g,ev,clock){
  if (!g.endDefenseFouls || g.q<4 || ev?.side!=='them' || !ev.foulerId) return;
  const f = g.endDefenseFouls?.q===g.q ? g.endDefenseFouls : (g.endDefenseFouls={q:g.q,all:0,late:0});
  f.all++;
  if(clock<=120) f.late++;
}
// A newly committed common foul earns two shots if the quota had already been used.
export function inPenalty(g){
  const f=g.endDefenseFouls;
  return f?.q===g.q && (f.all>=(g.q>4?3:4) || (g.clock<=120 && f.late>=1));
}
const active=(g,s)=>g.onCourt[s].map(id=>g.rosters[s].find(p=>p.id===id)).filter(Boolean);
const pick=(ps,weight,draw)=>{
 const ws=ps.map(weight); let t=draw()*ws.reduce((a,b)=>a+b,0);
 return ps.find((p,i)=>(t-=ws[i])<=0)||ps.at(-1);
};
function useTime(g,seconds) {
  const dt=Math.min(g.clock,seconds);
  g.clock=Math.max(0,g.clock-dt);
  for(const s of ['us','them']) for(const id of g.onCourt[s]) g.box[id].sec+=dt;
}
// One execution per period even if the user reopens the board after a side-out or an offensive board.
export function readLastDefense(g,side,substitute) {
  const mode=g.lastDefensePlan;
  if(!g.endDefenseFouls || !['arc','foul'].includes(mode) || g.q<4 || g.clock<=0 || g.clock>8 ||
    side!=='them' || g.score.us-g.score.them!==3 || g.lastDefenseUsedQ===g.q) return null;
  g.lastDefenseUsedQ=g.q;
  if(mode==='arc') return {mode,arc:true};
  const off=active(g,'them'),def=active(g,'us');
  const draw=rng(hashStr(['last-defense',g.seed,g.q,g.posCount,g.clock,...g.onCourt.them].join('|')));
  const handlers=[...off].sort((a,b)=>b.r.play-a.r.play);
  const ball=pick(handlers.slice(0,2),p=>p===handlers[0]?3:1,draw);
  const {offense,defense}=floorCoverage(g,'them',off,def);
  const guard=defense[offense.findIndex(p=>p.id===ball.id)];
  // Model whether the matched defender can reach the ball handler before the gather.
  // If not, abort the reach; regular play (and genuine shooting fouls) continues, never reclassified.
  const reach=Math.max(.4,.65+draw()*1.1+(ball.r.phys-guard.r.def)*.012);
  const gather=.5+draw()*1.65;
  if(reach>=Math.min(gather,g.clock)) return {mode,late:true};
  const two=inPenalty(g);
  const oldFive={us:[...g.onCourt.us],them:[...g.onCourt.them]};
  useTime(g,reach);
  const ev={side,by:ball.id,kind:two?'ft':'commonFoul',lastDefense:mode,beforeShotFoul:true,
    contact:{id:guard.id,role:'贴身'},q:g.q,clock:g.clock,onCourt:oldFive,
    text:'最后一防：'+ball.cn+' 已接球，起手前被犯规'};
  chargeShotFoul(g,side,ev);
  trackDefensiveFoul(g,ev,g.clock);
  if(ev.foulSub) substitute(g,ev.foulSub.side,ev.foulSub.out,ev.foulSub.in);
  if(!two){
    ev.text+='；未到罚球，仍由对手发边线球';
    return {mode,ev,continues:true};
  }
  const throws=[draw()<ftRateOf(ball),draw()<ftRateOf(ball)],pts=Number(throws[0])+Number(throws[1]);
  const box=g.box[ball.id];box.fta+=2;box.ftm+=pts;box.pts+=pts;g.score.them+=pts;g.cur.them+=pts;
  Object.assign(ev,{ftShots:throws,pts,shotFive:{us:[...g.onCourt.us],them:[...g.onCourt.them]}});
  ev.text+='；进入罚球，'+ball.cn+' '+(throws[0]?'先中':'先失')+'、'+(throws[1]?'后中':'后失');
  if(throws[1]) return {mode,ev};
  const attack=active(g,'them'),defend=active(g,'us'),sum=ps=>ps.reduce((n,p)=>n+p.r.reb,0);
  const offensive=draw()<clamp(.15+(sum(attack)-sum(defend))*.0005,.08,.25);
  const player=pick(offensive?attack:defend,p=>Math.pow(p.r.reb/60,3),draw);
  useTime(g,.25+draw()*.35);
  g.box[player.id][offensive?'orb':'drb']++;
  if(offensive)ev.offensiveBoard=player.id;else ev.rebounder=player.id;
  ev.reboundClock=g.clock;
  ev.text+='，'+player.cn+(offensive?' 抢下前板':' 收下后板');
  return {mode,ev,continues:offensive && g.clock>0};
}
export function annotateLastDefense(e,read){
  if(!read || read.ev || !e) return;
  e.lastDefense=read.mode;
  e.text=(read.arc?'最后一防，外线贴防、让出两分空间；':'最后一防，未能在起手前安全下手，收手正常防守；')+e.text;
}
