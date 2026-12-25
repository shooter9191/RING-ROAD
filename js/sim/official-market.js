import {durableOfficial} from './official-mode.js';
import {signPlayer,signingPrice,signingQuote,marketMul} from '../dynasty.js';
import {makeWalkOn,makeFreeAgents} from '../data/rookies.js';
import {bumpDex} from '../ui/dex.js';
import {openBidding} from './summer-contracts.js';
// Lab only: no production entry point enables these writers until the bilateral trade cutover.
import { isRankedRun } from '../data/challenges.js';
import { seasonTeams } from '../data/teams.js';
import { personIdOf } from '../data/player-editions.js';
import { isExpandedSeason } from './season-format.js';
import { openingRosterIssues, publicFreeAgents, officialRoster, officialPayroll, reserveUnsignedRookie, decideUnsignedRookie } from './ai-contract-ledger.js';
import { rotationFits } from './opponent-rotation.js';
import { positionsOf } from './ratings.js';
import { setRookieRights } from './real-rookie-draft.js';

const enabled=new WeakSet(),draftTransaction=new WeakSet(),auctionTurn=new WeakMap();
export const aiSigningPrice=(r,p,rookie=false)=>p.walkOn?0:Math.round((rookie?p.salary*0.65:p.salary*marketMul(r))*2)/2;
export const officialUserTurn=(r,p)=>draftTransaction.has(r)||auctionTurn.get(r)===p?.id;
export function withinRevealedBid(r,id,apply){auctionTurn.set(r,id);try{return apply();}finally{auctionTurn.delete(r);}}
export function atomicHumanDraft(r,p,options){
  const d=structuredClone(r);enabled.add(d);draftTransaction.add(d);
  let result;try{result=signPlayer(d,p,options);}catch{return {ok:false,msg:'后续 AI 签位存在归属冲突，本次选秀整笔未提交'};}
  if(!result.ok||!foundLedger(d))return {ok:false,msg:result.msg||'选秀后权属校验未通过'};
  const off=r.offseason;Object.assign(off,d.offseason);d.offseason=off;Object.assign(r,d);bumpDex(r,p.id);return result;
}
export function noteOfficialRenewal(r,p,term){
  if(!usesOfficialMarket(r))return;const season=nextYear(r),salary10=Math.round(p.price*10);
  p.officialContract={salary10,start:season,end:season+term-1,term,origin:'renewal'};
  append(r,{season,kind:'renew',...who(p,'me'),from:'me',to:'me',...p.officialContract});
}

export const deferMarketDex=r=>draftTransaction.has(r);
const fail=reason=>({ok:false,reason});
const eligible=r=>r?.mode==='blind'&&isRankedRun(r)&&!isExpandedSeason(r)&&!r.dynastyEnded;
export function enableOfficialMarketLab(r){
  if(!eligible(r)||!officialPayroll(r,seasonTeams(r)[0]?.id))return false;
  enabled.add(r);return true;
}
export const usesOfficialMarket=r=>(durableOfficial(r)||enabled.has(r))&&eligible(r);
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
export function noteUserDeparture(r,p){
  if(!usesOfficialMarket(r))return;
  const l=r.league.contractLedger;l.released[p.id]={...structuredClone(p),contract:0,fa:true};
  if(r.offseason&&!r.offseason.fa.some(q=>q.id===p.id))r.offseason.fa.push(l.released[p.id]);
  append(r,{season:r.phase==='offseason'?r.seasonNo+1:r.seasonNo,kind:'release',...who(p,'me'),from:'me',to:'fa'});
}
export function noteUserSigning(r,p,rookie){
  if(!usesOfficialMarket(r))return;
  const year=r.phase==='offseason'?r.seasonNo+1:r.seasonNo;
  delete r.league.contractLedger.released[p.id];
  p.officialContract={salary10:Math.round(p.price*10),start:year,end:year+p.contract-1,term:p.contract,origin:rookie?'draft':'fa'};
  append(r,{season:year,kind:rookie?'draft-sign':'sign',...who(p,'me'),from:rookie?'draft':'fa',to:'me',
    salary10:Math.round(p.price*10),start:year,end:year+p.contract-1,term:p.contract});
}
export function syncOfficialRookieGrowth(r,right,retired){
  if(!usesOfficialMarket(r))return false;
  const l=r.league.contractLedger,p=right.player,team=l.teams[right.owner],row=team?.rows.find(q=>q.cardId===p.id);
  if(row){
    p.contract=Math.max(0,row.end-l.year+1);p.price=row.salary10/10;
    if(retired){
      team.rows=team.rows.filter(q=>q.cardId!==p.id);
      append(r,{season:l.year,kind:'retire',...who(p,team.id),from:team.id,to:'retired'});
    }else row.player={...structuredClone(p),salary:row.salary10/10};
  }else if(right.owner==='fa'){
    p.contract=0;if(retired)delete l.released[p.id];else l.released[p.id]=structuredClone(p);
  }
  return true;
}
const nextYear=r=>(r.seasonNo||1)+1;
const cap10=y=>Math.min(1580,1400+18*(y-1));
const foundLedger=r=>officialPayroll(r,seasonTeams(r)[0]?.id)?r.league.contractLedger:null;
// Open once before the next draft. No legacy pseudo-roster renewals or guessed old bargains.
export function beginOfficialMarketYear(r){
  const l=usesOfficialMarket(r)&&foundLedger(r), season=nextYear(r);
  if(!l||season>15)return fail('正式市场年份无效');
  if(l.marketOpened===season)return {ok:true,existing:true};
  if(l.year!==season&&l.year!==season-1)return fail('正式合同年份不连续');
  if(Object.values(l.pending).some(q=>q.expiresBeforeSeason<season))return fail('有往年未处理的新秀权利');
  // A completed offseason clears old ordinary AI injury flags just as the
  // tracked rookie recovery does; do this before an expired contract is released.
  const healOrdinary=p=>{if(p&&!p.realRookie&&(p.injury||p.playHurt)){p.injury=0;p.playHurt=false;}};
  for(const team of Object.values(l.teams)){
    for(const q of team.rows)healOrdinary(q.player);
    const remove=team.rows.filter(q=>q.end<season);
    team.rows=team.rows.filter(q=>q.end>=season);team.limit10=cap10(season);
    for(const q of team.rows)q.player.contract=q.end-season+1;
    for(const q of remove){
      const p={...q.player,contract:0,fa:true};l.released[q.cardId]=p;setRookieRights(r,p,'fa');
      append(r,{season,kind:'expire',...who(p,team.id),from:team.id,to:'fa',salary10:q.salary10,start:q.start,end:q.end,term:q.term});
    }
  }
  for(const q of l.ending){
    healOrdinary(q.player);
    const p={...q.player,contract:0,fa:true};l.released[q.cardId]=p;setRookieRights(r,p,'fa');
    append(r,{season,kind:'expire',...who(p,q.teamId),from:q.teamId,to:'fa',salary10:q.salary10,start:q.start,end:q.end,term:q.term});
  }
  l.year=season;l.marketOpened=season;l.ending=[];
  return {ok:true};
}
export function refreshOfficialFreeAgency(r){
  if(!usesOfficialMarket(r)||!foundLedger(r)||!r.offseason)return false;
  r.offseason.fa=publicFreeAgents(r).map(p=>({...p,fa:true}));return true;
}
export function officialTeamNeeds(r,team){
  const fixed=officialRoster(r,team.id), pay=officialPayroll(r,team.id);
  if(!pay)return {open:[],room:0,fixed:[]};
  const used=new Set(fixed.map(q=>q.seat));
  return {open:Array.from({length:8},(_,i)=>i).filter(i=>!used.has(i)),room:pay.room10/10,fixed:fixed.map(q=>q.player)};
}
// UI rows are previews. Resolve the current instance before quoting and signing (may have grown or been released).
// One read-only filter pass shares one authoritative catalog and ownership index. Otherwise showing 300
// affordable candidates rebuilds/clones the entire public catalog 300 times on the user's phone.
const quoteFrame=new WeakMap();
export function withPublicQuotePreview(r,fn){
 if(!usesOfficialMarket(r)||!r.offseason||quoteFrame.has(r))return fn();
 const l=foundLedger(r),catalog=l?publicFreeAgents(r):[],ids=new Set(r.retiredIds||[]),people=new Set(),real=new Set();
 if(l)for(const a of [...Object.values(l.teams).flatMap(t=>t.rows),...Object.values(l.pending),...l.ending,...r.roster.map(player=>({cardId:player.id,personId:personIdOf(player),player}))]){
   ids.add(a.cardId);people.add(a.personId);if(a.player.realRookie)real.add(a.personId);
 }
 quoteFrame.set(r,{cards:new Map(catalog.map(p=>[p.id,p])),available:p=>!!l&&!!p?.id&&!ids.has(p.id)&&!real.has(personIdOf(p))&&(!p.realRookie||!people.has(personIdOf(p)))});
 try{return fn();}finally{quoteFrame.delete(r);}
}
export function signingCard(r,p,options={}){
  if(!usesOfficialMarket(r))return p;
  if(options.rookie)return r.offseason?.rookies?.find(q=>q.id===p?.id)||null;
  if(p?.walkOn)return p;
  const frame=quoteFrame.get(r),card=frame?frame.cards.get(p?.id):publicFreeAgents(r).find(q=>q.id===p?.id);
  // Ordinary midseason generated candidates are sourced by regularFreeAgents and validated again in its-signing entry.
  if(card||r.offseason)return card||null;
  const m=/^regfa-([0-9]+)-([0-5])$/.exec(p?.id);if(!m||Number(m[1])!==r.seasonNo)return null;
  const candidates=makeFreeAgents({...r,seed:(r.seed^0x78164401)>>>0,virtualNameMap:{}},6),candidate=candidates[Number(m[2])];
  return candidate&&!r.virtualNameMap?.[candidate.cn]?{...candidate,id:p.id,en:'Season '+r.seasonNo+' Free Agent '+(Number(m[2])+1)}:null;
}
export function availableToSign(r,p){
  const frame=quoteFrame.get(r);if(frame)return frame.available(p);
  if(!foundLedger(r)||!p?.id)return false;
  const l=r.league.contractLedger,persons=Object.values(l.teams).flatMap(t=>t.rows).concat(Object.values(l.pending),l.ending);
  return !(r.retiredIds||[]).includes(p.id)&&!persons.some(q=>q.cardId===p.id||((p.realRookie||q.player.realRookie)&&q.personId===personIdOf(p)))&&
    !r.roster.some(q=>q.id===p.id||((p.realRookie||q.realRookie)&&personIdOf(q)===personIdOf(p)));
}
export function officialMarketSigning(r,teamId,p,{seat,price,season,source='summer-sign'}){
  if(!usesOfficialMarket(r)||season!==nextYear(r)||r.phase!=='offseason'||!r.offseason||!availableToSign(r,p))return fail('不是尚可签的公开球员');
  const salary10=Math.round(price*10), t=r.league.contractLedger.teams[teamId], original=publicFreeAgents(r).find(x=>x.id===p.id);
  if(!original||!Number.isFinite(price)||(price<=0&&!(price===0&&original.walkOn&&source==='replacement'))||Math.abs(price*10-salary10)>1e-6||!t||
    !Number.isInteger(seat)||seat<0||seat>=8||t.rows.length>=8||t.rows.some(q=>q.seat===seat||q.personId===personIdOf(original))||
    officialPayroll(r,teamId).room10<salary10)return fail('空位、归属或薪资不满足');
  if(!rotationFits(original,seat,positionsOf))return fail('位置不符');
  const p2={...structuredClone(original),salary:price,price,contract:2,market:true,...(source==='summer-sign'&&{summerTeam:teamId,summerSeat:seat,summerStart:season,summerEnd:season+1})};
  const q={teamId,cardId:p2.id,personId:personIdOf(p2),player:p2,salary10,start:season,end:season+1,term:2,seat,source};
  delete r.league.contractLedger.released[p2.id];setRookieRights(r,p2,teamId);
  t.rows.push(q);t.rows.sort((a,b)=>a.seat-b.seat);r.offseason.fa=r.offseason.fa.filter(x=>x.id!==p2.id);
  append(r,{season,kind:source,...who(p2,teamId),from:'fa',to:teamId,salary10,start:season,end:season+1,term:2});
  return {ok:true};
}
export function officialOpeningBlock(r){
  if(!foundLedger(r))return '正式名册损坏';
  if(!r.offseason?.draft?.complete)return '先完成本届选秀';
  if(r.roster?.length!==8)return '本队常规赛必须恰好八人';
  const issues=openingRosterIssues(r,nextYear(r));
  if(issues.length)return '正式名单尚未就绪：'+issues.slice(0,4).map(e=>[e.teamId,e.code].filter(Boolean).join('/')).join('、');
  return null;
}
const order=(a,b)=>String(a).localeCompare(String(b));
function releaseAI(r,t,q){
  const l=r.league.contractLedger,p={...structuredClone(q.player),contract:0,fa:true};
  t.rows=t.rows.filter(row=>row.cardId!==q.cardId);l.released[p.id]=p;setRookieRights(r,p,'fa');
  append(r,{season:l.year,kind:'release',...who(p,t.id),from:t.id,to:'fa',salary10:q.salary10,priorEnd:q.end});
}
// One explicit player turn, then a deterministic turn for each AI club. Browsing has no side effects.
export function playOfficialMarketRound(r,{round,pass=false,playerId=null,cutId=null,deferDex=false}={}){
  if(!usesOfficialMarket(r)||!foundLedger(r)||!r.offseason?.draft?.complete||r.phase!=='offseason'||openBidding(r)||
    r.league.contractLedger.marketOpened!==nextYear(r)||round!==(r.offseason.publicRound||0)+1||(!pass===!playerId)||pass&&cutId)
    return fail('本轮不可操作或已结算');
  const d=structuredClone(r);enabled.add(d);draftTransaction.add(d);const season=nextYear(d),l=d.league.contractLedger;
  refreshOfficialFreeAgency(d);
  if(!pass){
    const p=d.offseason.fa.find(x=>x.id===playerId);
    if(!p||!signingQuote(d,p,{market:true,cutId}).ok||!signPlayer(d,p,{market:true,cutId}).ok)return fail('本队报价未通过');
  }
  const teams=Object.values(l.teams).sort((a,b)=>order(a.id,b.id));
  for(const t of teams){
    let {open,room}=officialTeamNeeds(d,t);
    const claims=Object.values(l.pending).filter(q=>q.teamId===t.id).sort((a,b)=>b.player.overall-a.player.overall||order(a.cardId,b.cardId));
    if(claims.length){
      const q=claims[0],p=q.player,wage=aiSigningPrice(d,p,true);
      // Preserve paid starters and guaranteed summer or draft deals. Only a stronger compatible new pick can displace an initial bench card.
      if(t.rows.length===8){
        const upgrade=t.rows.filter(c=>c.seat>=5&&c.source==='initial'&&rotationFits(p,c.seat,positionsOf)&&
          p.overall>c.player.overall&&wage<=room+c.salary10/10&&!t.rows.some(x=>x!==c&&x.personId===q.personId))
          .sort((a,b)=>a.player.overall-b.player.overall||order(a.cardId,b.cardId))[0];
        if(upgrade)releaseAI(d,t,upgrade);
      }
      const ok=decideOfficialDraftRight(d,t.id,q.cardId,'sign');
      if(!ok.ok&&!decideOfficialDraftRight(d,t.id,q.cardId,'release').ok)return fail('无法结算新秀权利 '+q.cardId);
      continue;
    }
    if(!open.length)continue;
    const seat=Math.min(...open),pool=publicFreeAgents(d);
    const candidate=pool.filter(p=>!t.rows.some(q=>q.personId===personIdOf(p))&&rotationFits(p,seat,positionsOf)&&
      Number.isFinite(aiSigningPrice(d,p))&&aiSigningPrice(d,p)>0&&aiSigningPrice(d,p)<=room)
      .sort((a,b)=>b.overall-a.overall||aiSigningPrice(d,a)-aiSigningPrice(d,b)||order(a.id,b.id))[0];
    let p=candidate,src='fa-sign';
    if(!p){
      p=makeWalkOn(d,['PG','SG','SF','PF','C','PG','SF','C'][seat]);src='replacement';l.released[p.id]={...p,fa:true};
    }
    const signed=officialMarketSigning(d,t.id,p,{seat,price:aiSigningPrice(d,p),season,source:src});
    if(!signed.ok)return fail('公开市场报价失效 '+t.id+' '+signed.reason);
  }
  if(!foundLedger(d))return fail('结算后的归属冲突');d.offseason.publicRound=round;refreshOfficialFreeAgency(d);
  // Commit only when every participant succeeded. A rejected quote does not unlock the user's local player collection.
  Object.assign(r,d);if(playerId&&!deferDex)bumpDex(r,playerId);
  return {ok:true,round};
}
