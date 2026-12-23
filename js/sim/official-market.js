// Lab only: no production entry point enables these writers until the bilateral trade cutover.
import { isRankedRun } from '../data/challenges.js';
import { seasonTeams } from '../data/teams.js';
import { personIdOf } from '../data/player-editions.js';
import { isExpandedSeason } from './season-format.js';
import { officialRoster, officialPayroll, reserveUnsignedRookie, decideUnsignedRookie } from './ai-contract-ledger.js';
import { setRookieRights } from './real-rookie-draft.js';

const enabled=new WeakSet();
const fail=reason=>({ok:false,reason});
const eligible=r=>r?.mode==='blind'&&isRankedRun(r)&&!isExpandedSeason(r)&&!r.dynastyEnded;
export function enableOfficialMarketLab(r){
  if(!eligible(r)||!officialPayroll(r,seasonTeams(r)[0]?.id))return false;
  enabled.add(r);return true;
}
export const usesOfficialMarket=r=>enabled.has(r)&&eligible(r);
export function officialTransactions(r,season){return structuredClone(r.league?.officialTransactions?.[season]||[]);}
function append(r,evt){
  const logs=r.league.officialTransactions ||= {}, log=logs[evt.season]||=[];
  log.push({...evt,sequence:log.length+1});
}
const who=(p,teamId)=>({cardId:p.id,personId:personIdOf(p),cn:p.cn,teamId});
export function isOfficialDraftable(r,p){
  if(!p?.id||!p.r)return false;
  const l=r.league?.contractLedger;if(!l||!officialPayroll(r,seasonTeams(r)[0]?.id))return false;
  const claims=[...r.roster,...Object.values(l.teams).flatMap(t=>t.rows.map(q=>q.player)),...l.ending.map(q=>q.player),
    ...Object.values(l.pending).map(q=>q.player),...Object.values(l.released)];
  return !claims.some(q=>q.id===p.id||(q.realRookie||p.realRookie)&&personIdOf(q)===personIdOf(p))&&
    !r.league.rookieRights?.[personIdOf(p)]&&!(r.retiredIds||[]).includes(p.id);
}
export function decideOfficialDraftRight(r,teamId,id,action){
  if(!usesOfficialMarket(r))return fail('未开启正式市场');
  const q=r.league.contractLedger?.pending?.[id];
  if(!q||q.teamId!==teamId||q.draftYear!==r.seasonNo+1)return fail('没有本季待签权');
  const out=decideUnsignedRookie(r,teamId,id,action);
  if(!out.ok)return out;
  const signed=action==='sign', p=signed?r.league.contractLedger.teams[teamId].rows.find(c=>c.cardId===id).player:r.league.contractLedger.released[id];
  setRookieRights(r,p,signed?teamId:'fa');
  append(r,{season:q.draftYear,kind:signed?'sign':'rights-release',...who(p,teamId),
    from:signed?'draft-rights':teamId,to:signed?teamId:'fa',...(signed&&{salary10:Math.round(p.price*10),start:q.draftYear,end:q.draftYear+2,term:3})});
  return out;
}
// Before the pick/log is consumed, secure its ownership. No future box score or AI trade is inferred.
export function recordOfficialAIPick(r,slot,p,season){
  if(!usesOfficialMarket(r)||!isOfficialDraftable(r,p))return fail('选中的球员已有归属，保留签位');
  const reserved=reserveUnsignedRookie(r,slot.owner,{...p,rookie:true},season);
  if(!reserved.ok)return reserved;
  setRookieRights(r,p,slot.owner);
  append(r,{season,kind:'draft',...who(p,slot.owner),from:'draft',to:slot.owner,pick:slot.assetId,round:slot.round,originalTeam:slot.orig});
  // If affordable and a genuine slot is open, sign at 65% rookie scale/3y. Otherwise the actual pick remains pending, no salary yet.
  const sign=decideOfficialDraftRight(r,slot.owner,p.id,'sign');
  return {ok:true,status:sign.ok?'signed':'pending'};
}
