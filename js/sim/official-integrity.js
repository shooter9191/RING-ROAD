import {markedOfficial,eligibleOfficial} from './official-mode.js';
import {officialPayroll} from './ai-contract-ledger.js';import {validCurrentCourt} from './official-court.js';
import {seasonTeams} from '../data/teams.js';import {tradeReceiptIssue} from './trade-subsidy.js';
const recovery='正式阵容存档损坏，请从存档管理恢复备份，不会切回旧制。';
const same=(a,b)=>a?.schema===1&&b?.schema===1&&a.fromSeason===b.fromSeason&&Number.isInteger(a.fromSeason)&&a.fromSeason>=1&&a.fromSeason<=15&&['new','offseason'].includes(a.boundary)&&a.boundary===b.boundary;
export function officialHealth(r){
 if(!markedOfficial(r))return null;
 try{
  const ended=r.dynastyEnded===true,view=ended?{...r,dynastyEnded:false}:r,y=r.seasonNo,
    active=r.officialDynasty,ledger=r.league?.contractLedger,summer=r.phase==='offseason'||ended&&!!r.offseason;
  if(!eligibleOfficial(view)||!same(active,r.league?.officialActivation)||!Number.isInteger(y)||y<1||y>15||
     ledger?.year!==y+(summer?1:0)||!officialPayroll(view,seasonTeams(view)[0]?.id))return recovery;
  if(ended&&(r.phase!=='legacy'||r.legacy?.seasons!==r.career?.seasons||r.history?.at(-1)?.seasonNo!==y))return recovery;
  if(y>=active.fromSeason){if(!validCurrentCourt(view))return recovery;}
  else if(!(summer&&active.boundary==='offseason'&&active.fromSeason===y+1))return recovery;
  const start=active.boundary==='new'?2:active.fromSeason;
  for(let sy=start;sy<=y+(summer?1:0);sy++){
    const f=r.league?.officialSummers?.[sy],open=summer&&sy===y+1,log=r.league.officialTransactions?.[sy]??[];
    if(!f||f.schema!==1||f.id!=='summer:'+r.runId+':'+sy||f.fromSeason!==sy-1||f.season!==sy||
       !Array.isArray(log)||!Number.isInteger(f.startSequence)||f.startSequence<1||f.startSequence>log.length+1||
       (open?f.endSequence!==null||f.after!==null:!Number.isInteger(f.endSequence)||f.endSequence<f.startSequence-1||f.endSequence>log.length||f.after?.length!==15))
      return recovery;
  }
  return tradeReceiptIssue(view)||null;
 }catch{return recovery;}
}
