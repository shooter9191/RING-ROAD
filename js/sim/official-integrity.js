import {currentPeerRows,validPeerFacts} from './official-peer-trade.js';
import {markedOfficial,eligibleOfficial} from './official-mode.js';
import {officialPayroll} from './ai-contract-ledger.js';import {validCurrentCourt} from './official-court.js';
import {seasonTeams} from '../data/teams.js';import {tradeReceiptIssue} from './trade-subsidy.js';
const recovery='正式阵容存档损坏，请从存档管理恢复备份，不会切回旧制。';
const same=(a,b)=>a?.schema===1&&b?.schema===1&&a.fromSeason===b.fromSeason&&Number.isInteger(a.fromSeason)&&a.fromSeason>=1&&a.fromSeason<=15&&['new','offseason'].includes(a.boundary)&&a.boundary===b.boundary&&a.competitionFormat===b.competitionFormat;
// Summer inventory is evidence, not decorative news. Replay only actual post-opening financial receipts
// against that year's frozen opening, never reconstruct a missing legacy roster from today's market.
function rosterShape(rows,teams,y){
 if(!Array.isArray(rows)||rows.length!==15)return false;
 const ids=new Map(teams.map(t=>[t.id,t.name])),cards=new Set();
 return rows.every(t=>{
  if(!t||!ids.has(t.id)||ids.get(t.id)!==t.name||!ids.delete(t.id)||!Number.isFinite(t.strength)||!Array.isArray(t.players)||t.players.length!==8)return false;
  const people=new Set(),seats=new Set();return t.players.every(p=>{
   if(!p||typeof p.cardId!=='string'||!p.cardId||cards.has(p.cardId)||typeof p.personId!=='string'||!p.personId||people.has(p.personId)||
    typeof p.cn!=='string'||!p.cn||!Number.isFinite(p.overall)||!Number.isSafeInteger(p.salary10)||p.salary10<0||
    !Number.isSafeInteger(p.end)||p.end<y||(p.start!==null&&(!Number.isSafeInteger(p.start)||p.start>y))||
    !Number.isInteger(p.seat)||p.seat<0||p.seat>7||seats.has(p.seat))return false;
   cards.add(p.cardId);people.add(p.personId);seats.add(p.seat);return true;
  });
 });
}
const contract=p=>[p.personId,p.salary10,p.start,p.end,p.term];
function sourceBefore(r,f,teams,y){
 const book=r.league.officialCourtSeasons?.[y],opening=book?.opening?.teams;
 if(!rosterShape(f.before,teams,y)||!rosterShape(opening,teams,y))return false;
 const wanted=new Map(opening.map(t=>[t.id,new Map(t.players.map(p=>[p.cardId,contract(p)]))]));
 const from=r.league.officialSummers?.[y]?.endSequence??0,events=r.league.officialTransactions?.[y]??[];
 const move=(e,id)=>{if(wanted.has(e.from)&&!wanted.get(e.from).delete(id))return false;
  if(wanted.has(e.to)){const tm=wanted.get(e.to);if(!id||tm.has(id))return false;tm.set(id,contract(e));}return true;};
 for(const e of events.slice(from)){
   if(e.kind==='trade'){for(const a of [...e.out,...e.in])if(a.kind==='player'&&!move(a,a.id))return false;}
   else if((wanted.has(e.from)||wanted.has(e.to))&&!move(e,e.cardId))return false;
 }
 return f.before.every(t=>{const m=wanted.get(t.id);return m.size===8&&t.players.every(p=>{const c=m.get(p.cardId);return c&&contract(p).every((v,i)=>v===c[i]||i===4&&(v===undefined||c[i]===undefined));});});
}
export function officialHealth(r){
 if(!markedOfficial(r))return null;
 try{
  const ended=r.dynastyEnded===true,view=ended?{...r,dynastyEnded:false}:r,y=r.seasonNo,
    active=r.officialDynasty,ledger=r.league?.contractLedger,summer=r.phase==='offseason'||ended&&!!r.offseason;
  if(!eligibleOfficial(view)||!same(active,r.league?.officialActivation)||!Number.isInteger(y)||y<1||y>15||
     ledger?.year!==y+(summer?1:0)||!officialPayroll(view,seasonTeams(view)[0]?.id))return recovery;
  if(active.competitionFormat==='unified15'&&(r.seasonFormat!=='unified15'||r.seasonFormatHistory?.length!==1||r.seasonFormatHistory[0]?.fromSeason!==1||r.seasonFormatHistory[0]?.format!=='unified15'))return recovery;
  if(ended&&(r.phase!=='legacy'||r.legacy?.seasons!==r.career?.seasons||r.history?.at(-1)?.seasonNo!==y))return recovery;
  if(y>=active.fromSeason){if(!validCurrentCourt(view))return recovery;}
  else if(!(summer&&active.boundary==='offseason'&&active.fromSeason===y+1))return recovery;
  const teams=seasonTeams(r);
  const start=active.boundary==='new'?2:active.fromSeason;
  for(let sy=start;sy<=y+(summer?1:0);sy++){
    const f=r.league?.officialSummers?.[sy],open=summer&&sy===y+1,log=r.league.officialTransactions?.[sy]??[];
    if(!f||f.schema!==1||f.id!=='summer:'+r.runId+':'+sy||f.fromSeason!==sy-1||f.season!==sy||
       !Array.isArray(log)||!Number.isInteger(f.startSequence)||f.startSequence<1||f.startSequence>log.length+1||
       (open?f.endSequence!==null||f.after!==null:!Number.isInteger(f.endSequence)||f.endSequence<f.startSequence-1||f.endSequence>log.length||f.after?.length!==15))
      return recovery;
    const firstMigration=active.boundary==='offseason'&&sy===active.fromSeason;
    if(firstMigration?f.before!==null:!sourceBefore(r,f,teams,sy-1))return recovery;
    if(!validPeerFacts(f,log,open?currentPeerRows(ledger):f.after))return recovery;
    if(!open&&(!rosterShape(f.after,teams,sy)||JSON.stringify(f.after)!==JSON.stringify(r.league.officialCourtSeasons?.[sy]?.opening?.teams)))return recovery;
  }
  return tradeReceiptIssue(view)||null;
 }catch{return recovery;}
}
