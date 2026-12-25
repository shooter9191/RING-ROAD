import {durableCourt} from './official-mode.js';
// Isolated court bridge: no production entry point enrolls a save while financial writers are legacy.
import { seasonTeams } from '../data/teams.js';
import { playerName } from '../data/player-editions.js';
import { isRankedRun } from '../data/challenges.js';
import { officialPayroll, officialRoster, openingRosterIssues } from './ai-contract-ledger.js';
import { isExpandedSeason,isLongSeason,regularSeasonLength } from './season-format.js';
import { hashStr } from '../ui/hash.js';
import { teamProfile } from './ratings.js';
import { simulateLeague } from './league-life.js';

const lab = new WeakSet();
const check=(yes,msg)=>{if(!yes)throw Error('正式阵容：'+msg);};
const year=r=>r.seasonNo||1;
const copy=v=>structuredClone(v);
const eligible=r=>r?.mode==='blind' && isRankedRun(r) && !isExpandedSeason(r) && !r.dynastyEnded;
export function usesOfficialCourt(r){return (durableCourt(r)||lab.has(r))&&eligible(r);}
export function enableOfficialCourtLab(r){
  if(!eligible(r)||!officialPayroll(r,seasonTeams(r)[0]?.id))return false;
  lab.add(r);return true;
}
function playerRows(r,id){
  check(usesOfficialCourt(r),'未启用');const rows=officialRoster(r,id).sort((a,b)=>a.seat-b.seat);
  check(rows.length===8&&rows.every((q,i)=>q.seat===i&&q.end>=year(r)&&(q.start==null||q.start<=year(r))),'名单或合同无效 '+id);
  check(rows.every(q=>['PG','SG','SF','PF','C'].includes(q.player.pos)&&q.cardId===q.player.id&&
    ['off','def','reb','play','phys','clutch'].every(k=>Number.isFinite(q.player.r[k]))),'卡片评级或位置无效 '+id);
  return rows;
}
function assemble(team,rows){
  const mapped=rows.map(({seat,cardId,personId,player:p})=>({id:'o'+seat,sourceId:cardId,personId,
    en:p.en,era:p.era,faceId:p.faceId,num:p.num,pos:p.pos,altPos:p.altPos,stats:p.stats,traits:p.traits,overall:p.overall,
    ...(p.realRookie&&{realRookie:true}),
    cn:playerName(p),rosterOrigin:'official',usage:seat===0?1.55:seat<5?1:0.7,
    injured:!!p.injury,resting:!!p.injury,r:{...p.r}}));
  // First preserve intact starters, then replace a medically unavailable starter with an actual healthy bench player.
  const players=mapped.slice(),healthy=p=>!p.resting;
  for(let i=0;i<5;i++) if(!healthy(players[i])){
    const bench=players.slice(5).filter(healthy);const replacement=bench.find(p=>p.pos===players[i].pos||p.altPos===players[i].pos)||bench[0];
    check(replacement,'可出场球员不足五人 '+team.id);
    const j=players.indexOf(replacement);[players[i],players[j]]=[players[j],players[i]];
  }
  const starters=players.slice(0,5),bench=players.slice(5).filter(healthy);
  const avg=k=>Math.round((starters.reduce((v,p)=>v+p.r[k],0)+bench.reduce((v,p)=>v+p.r[k]*0.4,0))/(5+0.4*bench.length)*10)/10;
  const star=starters.reduce((x,y)=>x.overall>=y.overall?x:y);
  return {name:team.name,abbr:team.abbr,color:team.color,style:team.style,pace:team.pace,off:avg('off'),def:avg('def'),
    players,star:star.cn,tactics:{off:({快:'fast',投:'three',单:'iso'})[team.style]||'balanced',def:'man'}};
}
function seasonBook(r){
  const b=r.league?.officialCourtSeasons?.[year(r)];
  if(!b) {check(r.season?.idx===0,'已结算的轮次没有凭据，不追造');return null;}
  check(b.schema===1&&b.season===year(r)&&(b.regularLength??10)===regularSeasonLength(r)&&Array.isArray(b.rounds)&&b.rounds.length===r.season.idx&&b.fixtures&&b.opening?.teams?.length===15,'赛季凭据不完整');
  check(b.rounds.every((v,i)=>v?.season===year(r)&&v.round===i&&Array.isArray(v.matches)&&v.strength&&Number.isFinite(v.playerRating)&&r.season.games[i]?.result),'历史轮次不完整');
  return b;
}
export function previewOfficialOpponent(r,t){ return assemble(t,playerRows(r,t.id)); }
const strengthOf=o=>(o.off+o.def)/2;
const levels=r=>Object.fromEntries(seasonTeams(r).map(t=>[t.id,strengthOf(previewOfficialOpponent(r,t))]));
function freshBook(r){
  const teams=seasonTeams(r).map(t=>{const rows=playerRows(r,t.id),opp=assemble(t,rows);return {id:t.id,name:t.name,strength:strengthOf(opp),
    players:rows.map(q=>({cardId:q.cardId,personId:q.personId,cn:q.player.cn,overall:q.player.overall,seat:q.seat,salary10:q.salary10,start:q.start,end:q.end,term:q.term}))};});
  return {schema:1,season:year(r),...(isLongSeason(r)&&{regularLength:15}),opening:{season:year(r),teams},fixtures:{},rounds:[]};
}
export function openingRosterSnapshot(r,season=year(r)){
  const b=r.league?.officialCourtSeasons?.[season];return b?.season===season&&b.schema===1?copy(b.opening):null;
}
// Read-only integrity gate. An activated save must have an actual opening even at G0.
export function validCurrentCourt(r){
 try {
  const b=seasonBook(r),games=r.season?.games,i=r.season?.idx;
  const total=regularSeasonLength(r);
  if(!b || !Number.isInteger(i)||i<0||i>total||games?.length!==total||b.opening.season!==r.seasonNo)return false;
  const teams=seasonTeams(r),ids=new Set(teams.map(t=>t.id));
  if(new Set(games.map(g=>g.oppId)).size!==total||games.some(g=>!ids.has(g.oppId)))return false;
  if(b.opening.teams.some(t=>!ids.delete(t.id)||!Number.isFinite(t.strength)||t.players?.length!==8)||ids.size)return false;
  let w=0,l=0;
  for(let n=0;n<total;n++){const g=games[n],z=g?.result;
   if(n>=i){if(z)return false;continue;}
   if(!Number.isSafeInteger(z?.us)||!Number.isSafeInteger(z?.them)||z.us===z.them||!b.fixtures['r'+n])return false;
   validateFixture(r,{id:g.oppId},'r'+n,b.fixtures['r'+n]);if(z.us>z.them)w++;else l++;
  }
  if(r.season.record?.w!==w||r.season.record?.l!==l)return false;
  if(['playoffs','bracket','result','offseason','legacy'].includes(r.phase)&&i!==total)return false;
  if(i>0)officialStandingsInputs(r);
  if(['result','offseason','legacy'].includes(r.phase)&&!settledPostseason(r,b.fixtures,teams))return false;
  return true;
 }catch{return false;}
}
// A regular-season nonqualifier has no postseason. A qualified, settled result needs every actual kickoff,
 // not just a champion flag or a syntactically valid bracket. Do not invent a missing game on load.
function settledPostseason(r,fixtures,teams){
 const seed=r.season.seed,stand=r.season.standings,keys=new Set(Object.keys(fixtures).filter(k=>k.startsWith('p')));
 if(!Number.isInteger(seed)||seed<1||seed>16||stand?.find(x=>x.id==='me')?.seed!==seed)return false;
 if(seed>8)return !r.bracket&&!r.champion&&!keys.size;
 const b=r.bracket,ids=new Set(teams.map(t=>t.id));
 if(!b||!Number.isInteger(b.round)||b.round<0||b.round>2||b.rounds?.length!==3)return false;
 let won=false;
 for(let i=0;i<=b.round;i++){
   const round=b.rounds[i],length=i===2?7:5,need=(length+1)/2;
   if(round?.bestOf!==length||!Array.isArray(round.series))return false;
   const own=round.series.filter(s=>s.a==='me'||s.b==='me');if(own.length!==1)return false;
   const s=own[0],opp=s.a==='me'?s.b:s.a,a=s.w?.a,c=s.w?.b;
   if(!ids.has(opp)||s.done!==true||!Number.isInteger(a)||!Number.isInteger(c)||Math.min(a,c)<0||
      Math.max(a,c)!==need||Math.min(a,c)>=need||s.winner!==(a>c?s.a:s.b))return false;
   for(let n=1;n<=a+c;n++){const k='p'+i+'g'+n;if(!keys.delete(k))return false;validateFixture(r,{id:opp},k,fixtures[k]);}
   won=s.winner==='me';if(i<b.round&&!won)return false;
 }
 if(keys.size)return false;
 return won?b.round===2&&r.champion===true&&b.champion==='me'&&!r.eliminated:
   !r.champion&&b.champion!=='me'&&r.eliminated===true;
}
// Foundation migration may start later than S1: never backfill another season's opening.
export function openOfficialSeason(r){
  check(usesOfficialCourt(r),'未启用');const existing=seasonBook(r);
  if(existing)return copy(existing.opening);
  check(r.season?.idx===0&&!r.season.games.some(g=>g.result),'无法补造开季名单');
  const b=freshBook(r); (r.league.officialCourtSeasons||={})[year(r)]=b;return copy(b.opening);
}
function fixtureKey(r,t,where){
  if(Number.isInteger(where?.regularIndex)){
    const i=where.regularIndex;check(i>=0&&i<regularSeasonLength(r)&&r.season.games[i]?.oppId===t.id,'比赛与赛程不符');return 'r'+i;
  }
  check(where?.oppId===t.id&&Number.isInteger(where.roundIndex)&&where.roundIndex>=0&&where.roundIndex<=2&&
    Number.isInteger(where.gameNo)&&where.gameNo>=1&&where.gameNo<=(where.roundIndex===2?7:5),'系列赛场次无效');
  return 'p'+where.roundIndex+'g'+where.gameNo;
}
// Immutable kickoff manifest: validate the actual captured owners and card/seat mapping, not today's trade ledger.
// The non-security fingerprint also catches accidental changes to skills/medical/game inputs after a saved reload.
const signature=f=>hashStr(JSON.stringify([f.season,f.key,f.teamId,f.identities,f.opponent,f.strength,f.playerRating]));
function validateFixture(r,t,key,f){
  const o=f?.opponent;
  check(f?.season===year(r)&&f.key===key&&f.teamId===t.id&&o?.players?.length===8&&f.identities?.length===8&&
    new Set(f.identities.map(x=>x?.cardId)).size===8&&new Set(f.identities.map(x=>x?.personId)).size===8&&
    new Set(o.players.map(p=>p?.id)).size===8&&o.players.every((p,i)=>{
      const m=f.identities[i];return m&&p&&m.teamId===t.id&&p.sourceId===m.cardId&&p.personId===m.personId&&
        p.id===('o'+m.seat)&&Number.isInteger(m.seat)&&m.seat>=0&&m.seat<8&&p.pos===m.pos&&
        ['PG','SG','SF','PF','C'].includes(p.pos)&&['off','def','reb','play','phys','clutch'].every(k=>Number.isFinite(p.r?.[k]));
    })&&f.fingerprint===signature(f),'开球名单凭据损坏');
}
export function lockOfficialOpponent(r,t,where){
  check(usesOfficialCourt(r),'未启用');const key=fixtureKey(r,t,where),book=seasonBook(r),old=book?.fixtures[key];
  if(old){validateFixture(r,t,key,old);return copy(old.opponent);}
  if(Number.isInteger(where.regularIndex))check(where.regularIndex===r.season.idx&&!r.season.games[where.regularIndex].result,'不能补造赛前名单');
  const opponent=previewOfficialOpponent(r,t), b=book||freshBook(r);
  const strength=Number.isInteger(where.regularIndex)?levels(r):null;
  const snap={season:year(r),key,teamId:t.id,opponent:copy(opponent),identities:opponent.players.map(p=>({teamId:t.id,seat:Number(p.id.slice(1)),cardId:p.sourceId,personId:p.personId,pos:p.pos})),...(strength&&{strength,playerRating:teamProfile(r).overall})};
  snap.fingerprint=signature(snap);validateFixture(r,t,key,snap);b.fixtures[key]=snap;
  if(!book)(r.league.officialCourtSeasons||={})[year(r)]=b;
  return opponent;
}
export function officialStandingsInputs(r){
  const b=seasonBook(r),teams=seasonTeams(r),count=b?.rounds.length||0;
  const strength=count?copy(b.rounds[count-1].strength):b?Object.fromEntries(b.opening.teams.map(t=>[t.id,t.strength])):levels(r);
  const sim=simulateLeague(teams,strength,r.seed,count,year(r),isLongSeason(r)?r.season.games:null,b?.rounds||[]);
  return {strength,playerRating:count?b.rounds[count-1].playerRating:null,...sim};
}
// The engine stores substitutions, fouls, fatigue and form elsewhere. Only compare immutable opponent inputs.
const immutableActor=p=>[p?.id,p?.sourceId,p?.personId,p?.pos,p?.altPos,p?.num,p?.cn,p?.en,p?.faceId,p?.era,
  p?.rosterOrigin,p?.realRookie,p?.injured,p?.resting,p?.usage,p?.overall,
  ...['off','def','play','reb','phys','clutch'].map(k=>p?.r?.[k]),p?.stats,p?.traits];
export function matchesOfficialGame(r,game,teamId,where){
  if(!usesOfficialCourt(r))return true;
  try{
    const t={id:teamId},key=fixtureKey(r,t,where),snap=seasonBook(r)?.fixtures[key];validateFixture(r,t,key,snap);
    const opp=snap.opponent,ps=game?.rosters?.them;
    return Array.isArray(ps)&&ps.length===8&&game.oppName===opp.name&&game.oppAbbr===opp.abbr&&game.oppStyle===opp.style&&
      ps.every((p,i)=>JSON.stringify(immutableActor(p))===JSON.stringify(immutableActor(opp.players[i])));
  }catch{return false;}
}
// Prepare before any player stats or settlement writes. Existing receipts only replay recorded win/loss, never today's roster.
export function prepareOfficialRound(r,fixture,game){
  const b=seasonBook(r),i=r.season.idx, snap=b?.fixtures['r'+i];
  check(snap&&snap.teamId===fixture.oppId,'缺少开球凭据');
  validateFixture(r,{id:fixture.oppId},'r'+i,snap);
  check(game?.stage==='final'&&Number.isSafeInteger(game.score.us)&&Number.isSafeInteger(game.score.them)&&game.score.us!==game.score.them,'缺少有效终场');
  check(matchesOfficialGame(r,game,fixture.oppId,{regularIndex:i}),'比赛名单与开球凭据不符');
  const games=isLongSeason(r)?r.season.games.map((g,j)=>j===i?{...g,result:{us:game.score.us,them:game.score.them}}:g):null;
  const inputs=[...b.rounds,{strength:snap.strength}],computed=simulateLeague(seasonTeams(r),snap.strength,r.seed,i+1,year(r),games,inputs);
  check(!games||computed.lastMatches?.length===8,'联盟同轮赛果不完整');
  return {season:year(r),round:i,playerRating:snap.playerRating,strength:copy(snap.strength),matches:computed.lastMatches};
}
