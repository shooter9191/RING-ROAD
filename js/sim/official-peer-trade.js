// AI managers may exchange two existing contracts only at final summer sign-off.
// Never consume game RNG or compete with the user's accepted offseason transactions.
import {matchesSummerMovements} from './official-summer-replay.js';
import {durableOfficial} from './official-mode.js';
import {openingRosterIssues} from './ai-contract-ledger.js';
import {rotationFits} from './opponent-rotation.js';
import {positionsOf} from './ratings.js';
import {setRookieRights} from './real-rookie-draft.js';

const dims=['off','def','play','reb','phys','clutch'], maxDeals=2, minGain10=15;
const lex=(a,b)=>a<b?-1:a>b?1:0;
const peers=e=>e?.kind==='ai-trade';
const mentioned=log=>new Set(log.flatMap(e=>[e.cardId,...(e.cuts||[]),...(e.out||[]).map(a=>a.id),...(e.in||[]).map(a=>a.id)]).filter(Boolean));
const original=(a,b)=>a&&b&&a.personId===b.personId&&a.salary10===b.salary10&&a.start===b.start&&a.end===b.end;
const teamRows=(rosters,id)=>rosters?.find(t=>t.id===id)?.players;
const find=(teams,id,card)=>teamRows(teams,id)?.find(p=>p.cardId===card);
const traceable=(before,q,y)=>original(before,q)&&before.cn===q.player.cn&&Number.isSafeInteger(q.term)&&
  q.term>=q.end-y+1&&(q.start===null?before.term===q.term:q.end-q.start+1===q.term);
const receipt=(q,to,y)=>({kind:'player',id:q.cardId,personId:q.personId,cn:q.player.cn,from:q.teamId,to,salary10:q.salary10,
  start:q.start,end:q.end,term:q.term,remaining:q.end-y+1});

// Need is independent of the player under evaluation: inspect the OTHER seven contracts.
// A team still prices overall, the compensation it assumes, and the remaining guaranteed years.
function profile(t,q){
 const sums=Object.fromEntries(dims.map(k=>[k,t.rows.reduce((s,a)=>s+(a===q?0:a.player.r[k]*(a.seat<5?2:1)),0)]));
 const [first,second]=dims.slice().sort((a,b)=>sums[a]-sums[b]||lex(a,b));
 const value=c=> Math.round(10*(.50*c.player.overall+.32*c.player.r[first]+.18*c.player.r[second])
   - c.salary10*(.12+.025*Math.min(3,c.end-t.year)));
 return {value,prior:value(q)};
}
function candidates(r,f,log,year){
 if(!f.before)return []; // First adopted summer: no pre-adoption facts to establish original ownership.
 const cooldown=Object.values(r.league.officialTransactions||{}).flat().filter(e=>peers(e)&&e.season>=year-2);
 const protectedIds=mentioned([...log.slice(f.startSequence-1),...cooldown]);
 const clubs=Object.values(r.league.contractLedger.teams).slice().sort((a,b)=>lex(a.id,b.id)).map(t=>{
  const room=t.limit10-t.rows.reduce((s,c)=>s+c.salary10,0), eligible=t.rows.filter(q=>
    traceable(find(f.before,t.id,q.cardId),q,year)&&q.start!==year&&q.end>=year&&q.salary10>0&&!protectedIds.has(q.cardId)&&
    !q.player.locked&&!q.player.walkOn&&!(q.player.injury>0)&&Number.isFinite(q.player.overall)&&
    dims.every(k=>Number.isFinite(q.player.r[k]))).map(q=>({q,...profile({...t,year},q)}));return {...t,room,eligible};
 });
 const all=[];
 for(const [i,a] of clubs.entries())for(const b of clubs.slice(i+1))for(const x of a.eligible)for(const z of b.eligible){
  const p=x.q,s=z.q;if(p.personId===s.personId||Math.abs(p.player.overall-s.player.overall)>3||
    p.salary10-s.salary10>b.room||s.salary10-p.salary10>a.room||
    a.rows.some(c=>c.personId===s.personId)||b.rows.some(c=>c.personId===p.personId)||
    !rotationFits(p.player,s.seat,positionsOf)||!rotationFits(s.player,p.seat,positionsOf))continue;
  const ga=x.value(s)-x.prior,gb=z.value(p)-z.prior;
  if(Math.min(ga,gb)>=minGain10)all.push({p,s,gains:[ga,gb],key:[a.id,b.id,p.cardId,s.cardId].join('/')});
 }
 return all.sort((a,b)=>Math.min(...b.gains)-Math.min(...a.gains)||b.gains[0]+b.gains[1]-a.gains[0]-a.gains[1]||lex(a.key,b.key));
}

// Check the append interval as well as both ends of BOTH actual movements. Old completed summers
// without this marker and without peer trades remain valid; no legacy headlines are synthesized.
export function validPeerFacts(f,log,final){
 if(!matchesSummerMovements(f,log,final))return false;
 const m=f.peerTrades,pe=log.filter(peers);if(!m)return pe.length===0;
 if(m.schema!==1||!Number.isInteger(m.firstSequence)||m.firstSequence<f.startSequence||
    !Number.isInteger(m.count)||m.count<0||m.count>maxDeals||pe.length!==m.count||
    m.firstSequence+m.count-1!==(f.endSequence??log.length))return false;
 const touched=mentioned(log.slice(f.startSequence-1,m.firstSequence-1)),teams=new Set(),people=new Set();
 return pe.every((e,i)=>{
  if(log[m.firstSequence+i-1]!==e||e.sequence!==m.firstSequence+i||e.season!==f.season||
   e.source!=='ai-offseason'||e.phase!=='offseason'||e.from===e.to||teams.has(e.from)||teams.has(e.to)||
   !Array.isArray(e.out)||e.out.length!==1||!Array.isArray(e.in)||e.in.length!==1||
   !Array.isArray(e.gains10)||e.gains10.length!==2||!e.gains10.every(n=>Number.isInteger(n)&&n>=minGain10)||e.subsidyRule!==undefined)return false;
  teams.add(e.from);teams.add(e.to);
  return [[e.out[0],e.from,e.to],[e.in[0],e.to,e.from]].every(([a,from,to])=>{
   if(!a||people.has(a.personId)||a.kind!=='player'||a.from!==from||a.to!==to||touched.has(a.id)||a.subsidy10!==undefined||
      !Number.isSafeInteger(a.term)||a.term<1||a.remaining!==a.end-f.season+1||a.remaining<1||a.remaining>a.term||
      (a.start!==null&&a.end-a.start+1!==a.term))return false;
   people.add(a.personId);const b=find(f.before,from,a.id),c=find(final,to,a.id);
   return original(a,b)&&original(a,c)&&(a.start!==null||a.term===b.term&&a.term===c.term)&&b.cn===a.cn&&c.cn===a.cn&&!find(final,from,a.id);
  });
 });
}
export const currentPeerRows=l=>Object.values(l.teams).map(t=>({id:t.id,players:t.rows.map(q=>({...q,cn:q.player.cn}))}));
export function settlePeerTrades(r){
 if(!durableOfficial(r)||r.phase!=='offseason')return false;
 const y=r.seasonNo+1,l=r.league.contractLedger,f=r.league.officialSummers?.[y],logs=r.league.officialTransactions||{},log=logs[y]||[];
 if(!f||f.endSequence!==null||y>15||l?.year!==y||!Array.isArray(log)||openingRosterIssues(r,y).length)return false;
 if(f.peerTrades)return validPeerFacts(f,log,currentPeerRows(l));
 if(!validPeerFacts(f,log,currentPeerRows(l)))return false;
 const teams={...l.teams},rights={...r.league.rookieRights},newLog=[...log],busy=new Set(),people=new Set();
 const stage={...r,league:{...r.league,contractLedger:{...l,teams},rookieRights:rights}};
 for(const {p,s,gains} of candidates(r,f,log,y)){
  const a=p.teamId,b=s.teamId;if(busy.has(a)||busy.has(b)||people.has(p.personId)||people.has(s.personId))continue;
  const replace=(from,to)=>{const t=teams[from.teamId];teams[t.id]={...t,rows:t.rows.map(q=>q===from?{...to,teamId:t.id,seat:from.seat}:q)};setRookieRights(stage,to.player,t.id);};
  replace(p,s);replace(s,p);busy.add(a);busy.add(b);people.add(p.personId);people.add(s.personId);
  newLog.push({kind:'ai-trade',source:'ai-offseason',phase:'offseason',season:y,sequence:newLog.length+1,from:a,to:b,
   out:[receipt(p,b,y)],in:[receipt(s,a,y)],gains10:gains});
  if(busy.size>=2*maxDeals)break;
 }
 const mark={schema:1,firstSequence:log.length+1,count:newLog.length-log.length};
 if(openingRosterIssues(stage,y).length||!validPeerFacts({...f,peerTrades:mark},newLog,currentPeerRows(stage.league.contractLedger)))return false;
 if(mark.count){
  l.teams=teams;if(r.league.rookieRights||Object.keys(rights).length)r.league.rookieRights=rights;
  (r.league.officialTransactions||={})[y]=newLog;
 }
 f.peerTrades=mark;return true;
}
