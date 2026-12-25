// A read-only edition of the league paper. No social generator, simulation, save, ranking or RNG calls.
import { ALL_BY_ID } from '../data/player-editions.js';
import { eligibleOfficial } from '../sim/official-mode.js';
import { openingRosterSnapshot } from '../sim/official-court.js';

export function hasLeagueDesk(run) {
  const a=run?.officialDynasty, b=run?.league?.officialActivation;
  return !!a && !!b && a.schema===1 && b.schema===1 && a.fromSeason===b.fromSeason &&
    a.boundary===b.boundary && eligibleOfficial(run.dynastyEnded ? {...run,dynastyEnded:false} : run);
}
function teamList(rows) {
  if(!Array.isArray(rows)||rows.length!==15||new Set(rows.map(t=>t?.id)).size!==15) return null;
  const result=[];
  for(const t of rows) {
    if(!t?.id||!t.name||!Number.isFinite(t.strength)||t.players?.length!==8)return null;
    const players=[...t.players].sort((a,b)=>a.seat-b.seat);
    if(!players.every((p,i)=>p.seat===i&&p.cardId&&p.cn&&Number.isFinite(p.overall)))return null;
    result.push({id:t.id,name:t.name,strength:t.strength,players,
      star:players.reduce((best,p)=>p.overall>best.overall?p:best)});
  }
  return result.sort((a,b)=>b.strength-a.strength||a.id.localeCompare(b.id));
}
export function openingPreview(run) {
  if(run.officialDynasty.fromSeason!==1)return null;
  const book=openingRosterSnapshot(run,1);
  const sorted=book?.season===1 && teamList(book.teams);
  return sorted?{top:sorted.slice(0,5),rest:sorted.slice(5)}:null;
}
const complete=(run,f)=>f?.schema===1&&Number.isInteger(f.season)&&f.season>=2&&f.season<=run.seasonNo&&f.season<=15&&
  f.fromSeason===f.season-1&&f.id==='summer:'+run.runId+':'+f.season&&Number.isInteger(f.startSequence)&&f.startSequence>=1&&
  Number.isInteger(f.endSequence)&&f.endSequence>=f.startSequence-1&&Array.isArray(f.after);
const kindNames={draft:'选中', 'draft-sign':'选中并签下', 'rights-release':'放弃签约权', sign:'签下','summer-sign':'签下','fa-sign':'从自由市场签下',
  renew:'续约',retire:'退役',expire:'合同到期',release:'裁掉',replacement:'补签落选球员'};
const draftType=id=>ALL_BY_ID[id]?.edition?.kind==='rookie'?'真人新秀':/^rk\d+-\d+$/.test(id)?'虚拟新秀':'新秀';
function item(e,names,players) {
  const club=id=>names.get(id)||(id==='me'?'你的球队':null);
  if(e.kind==='ai-trade'||e.kind==='trade'){
    const peer=e.kind==='ai-trade';
    if(peer?e.source!=='ai-offseason'||e.phase!=='offseason'||!names.has(e.from)||!names.has(e.to)||e.from===e.to:
      e.from!=='me'||!names.has(e.to))return null;
    const legs=(arr,from,to)=>Array.isArray(arr)&&arr.length&&arr.every(a=>a?.from===from&&a.to===to&&(
      a.kind==='player'&&a.cn&&a.id||!peer&&a.kind==='pick'&&Number.isInteger(a.year)&&Number.isInteger(a.round)));
    if(!legs(e.out,e.from,e.to)||!legs(e.in,e.to,e.from))return null;
    const asset=a=>a.kind==='pick'?'第'+a.year+'季第'+a.round+'轮签':a.cn;
    const give=e.out.map(asset).join('、'),get=e.in.map(asset).join('、');
    return {sequence:e.sequence,peer,score:peer?210:150,who:[e.from,e.to],title:club(e.from)+'送出'+give+'，从'+club(e.to)+'换来'+get,
      label:peer?'AI 队际交易':'本队交易',detail:'双方筹码已正式交割。'};
  }
  const kind=e.kind;
  const departing=['rights-release','expire','release','retire'].includes(kind),teamId=departing?e.from:e.to,t=club(teamId);
  const valid={
    draft:e.from==='draft','draft-sign':e.from==='draft','rights-release':e.to==='fa',sign:['fa','draft-rights'].includes(e.from),
    'summer-sign':e.from==='fa','fa-sign':e.from==='fa',renew:e.from===e.to,expire:e.to==='fa',release:e.to==='fa',
    retire:e.to==='retired',replacement:e.from==='fa',
  };
  if(!Object.hasOwn(valid,kind)||!valid[kind]||!t||!e.cardId||(e.teamId&&e.teamId!==teamId))return null;
  const p=players.get(e.cardId), name=e.cn||p?.cn||ALL_BY_ID[e.cardId]?.cn||('未记名球员（'+e.cardId+'）');
  const rookie=kind==='draft'||kind==='draft-sign'||kind==='sign'&&e.from==='draft-rights';
  const who=rookie?draftType(e.cardId)+' '+name:name;
  const title=kind==='expire'||kind==='retire'?t+'：'+name+kindNames[kind]:t+kindNames[kind]+who;
  const details=[];
  if(kind==='draft'&&Number.isInteger(e.round))details.push('第 '+e.round+' 轮');
  if(kind==='draft')details.push('取得选秀权利，不等于已经签约');
  if(kind==='rights-release')details.push('放弃的是签约权，不是裁掉合同球员');
  if(Number.isSafeInteger(e.salary10)&&e.salary10>=0)details.push((['expire','release'].includes(kind)?'原薪资 ':'薪资 ')+'$'+(e.salary10/10)+'M');
  if(Number.isInteger(e.term)&&e.term>0&&!['expire','release'].includes(kind))details.push(e.term+' 季合同');
  const score=(p?.overall??55)+(rookie&&draftType(e.cardId)==='真人新秀'?28:0)+(['expire','release','renew','fa-sign'].includes(kind)?8:0)+(kind==='replacement'?-70:0);
  return {sequence:e.sequence,peer:false,score,who:[teamId],subject:e.cardId,title,label:kindNames[kind],detail:details.join(' · ')};
}
// Peer producer commits a closed marker and both contract transfers at once. A lookalike line alone is not a deal.
function verifiedPeerWindow(f,range,before,after){
  const deals=range.filter(e=>e.kind==='ai-trade'), mark=f.peerTrades;
  if(!mark)return deals.length===0;
  if(mark.schema!==1||!Number.isSafeInteger(mark.count)||mark.count!==deals.length||
    mark.firstSequence!==f.endSequence-mark.count+1||mark.firstSequence<f.startSequence)return false;
  const owns=(teams,team,a)=>teams?.find(t=>t.id===team)?.players.some(p=>p.cardId===a.id&&p.personId===a.personId&&
    p.cn===a.cn&&p.salary10===a.salary10&&p.start===a.start&&p.end===a.end);
  return deals.every((e,i)=>e.source==='ai-offseason'&&e.phase==='offseason'&&e.sequence===mark.firstSequence+i&&e.from!==e.to&&
    e.out?.length===1&&e.in?.length===1&&[[e.out[0],e.from,e.to],[e.in[0],e.to,e.from]].every(([a,from,to])=>
      a?.kind==='player'&&a.from===from&&a.to===to&&owns(before,from,a)&&owns(after,to,a)&&!owns(after,from,a)));
}
function edition(run,f) {
  if(!complete(run,f))return null;
  const teams=teamList(f.after),before=f.before===null?null:teamList(f.before);
  const migration=run.officialDynasty.boundary==='offseason'&&run.officialDynasty.fromSeason===f.season;
  if(!teams||(!before&&!migration)||(!before&&f.before!==null))return null;
  const log=run.league.officialTransactions?.[f.season]??[];
  if(!Array.isArray(log)||f.endSequence>log.length||f.startSequence>log.length+1)return null;
  const range=log.slice(f.startSequence-1,f.endSequence);
  if(!range.every((e,i)=>e?.season===f.season&&e.sequence===i+f.startSequence)||!verifiedPeerWindow(f,range,before,teams))return null;
  const names=new Map(teams.map(t=>[t.id,t.name])), cards=new Map();
  for(const t of [...(before||[]),...teams])for(const p of t.players)cards.set(p.cardId,p);
  const events=range.map(e=>item(e,names,cards)).filter(Boolean);
  const top=[],seen=new Set();
  for(const e of [...events].sort((a,b)=>b.score-a.score||a.sequence-b.sequence)){
    const id=e.subject||e.sequence;if(seen.has(id))continue;seen.add(id);top.push(e);if(top.length===3)break;
  }
  const old=new Map((before||[]).map(t=>[t.id,t.strength]));
  return {year:f.season,events,top,peerCount:events.filter(e=>e.peer).length,
    teams:teams.map(t=>({id:t.id,name:t.name,before:old.get(t.id)??null,after:t.strength}))};
}
export function leagueDesk(run,year) {
  if(!hasLeagueDesk(run))return null;
  const facts=run.league.officialSummers||{}, years=Object.values(facts).filter(f=>complete(run,f)).map(f=>f.season).sort((a,b)=>b-a);
  const target=year??years[0];
  return {preview:openingPreview(run),years,report:edition(run,facts[target]),year:target,
    openSummer:run.phase==='offseason'&&facts[run.seasonNo+1]?.endSequence===null?run.seasonNo+1:null};
}
