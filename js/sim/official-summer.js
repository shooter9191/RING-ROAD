import {seasonTeams} from '../data/teams.js';
import {durableOfficial} from './official-mode.js';
import {officialRoster} from './ai-contract-ledger.js';
import {previewOfficialOpponent,openingRosterSnapshot} from './official-court.js';
const receipts=(r,y)=>r.league.officialTransactions?.[y]?.length||0;
export function beginSummerFacts(r){
 if(!durableOfficial(r))return;
 const y=r.seasonNo+1;if(y>15)return;
 const facts=r.league.officialSummers||={};if(facts[y])return;
 const migrated=r.officialDynasty.boundary==='offseason'&&r.officialDynasty.fromSeason===y;
 const before=migrated?null:seasonTeams(r).map(t=>{
  const rows=officialRoster(r,t.id),opp=previewOfficialOpponent(r,t);
  return {id:t.id,name:t.name,strength:(opp.off+opp.def)/2,players:rows.map(q=>({cardId:q.cardId,personId:q.personId,cn:q.player.cn,overall:q.player.overall,seat:q.seat,salary10:q.salary10,start:q.start,end:q.end,term:q.term}))};
 });
 facts[y]={schema:1,id:'summer:'+r.runId+':'+y,fromSeason:r.seasonNo,season:y,startSequence:receipts(r,y)+1,endSequence:null,before,after:null};
}
export function closeSummerFacts(r){
 if(!durableOfficial(r))return;
 const y=r.seasonNo,f=r.league.officialSummers?.[y];if(!f||f.endSequence!==null)throw Error('正式休赛期凭据不完整');
 const opening=openingRosterSnapshot(r,y);if(!opening)throw Error('正式开季名单未确认');
 f.endSequence=receipts(r,y);f.after=opening.teams;
}
