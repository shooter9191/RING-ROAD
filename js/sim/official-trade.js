import {durableOfficial} from './official-mode.js';
import {makeWalkOn,makeFreeAgents} from '../data/rookies.js';
import {setRookieRights} from './real-rookie-draft.js';
// Gated, bilateral only: the live path never enables this until every ownership consumer is ready.
import {seasonTeams} from '../data/teams.js';
import {personIdOf} from '../data/player-editions.js';
import {positionsOf} from './ratings.js';
import {openingRosterIssues,publicFreeAgents,officialRoster,officialPayroll} from './ai-contract-ledger.js';
import {enableOfficialMarketLab,usesOfficialMarket,aiSigningPrice} from './official-market.js';
import {usesOfficialCourt,enableOfficialCourtLab} from './official-court.js';
import {regularTradeWindow} from './market.js';
import {markSubsidyMode,subsidyRate,tradeReceiptIssue} from './trade-subsidy.js';
const lab=new WeakSet(),POS=['PG','SG','SF','PF','C'];
export const usesOfficialTrade=r=>(durableOfficial(r)||lab.has(r))&&usesOfficialMarket(r);
export function enableOfficialTradeLab(r){if(!usesOfficialMarket(r))return false;lab.add(r);markSubsidyMode(r);return true;}
export function trialOfficialTrade(r){
 const d=structuredClone(r);if(!enableOfficialMarketLab(d)||!enableOfficialTradeLab(d))return null;
 if(usesOfficialCourt(r))enableOfficialCourtLab(d);return d;
}
const when=r=>r.seasonNo+(r.phase==='offseason'?1:0);
const before=q=>({start:q.start,end:q.end,term:q.term,originalTerm:q.start==null?null:q.end-q.start+1,salary10:q.salary10,origin:q.source});
export function tradeContract(r,p){
 if(p.officialContract){const c=p.officialContract;if(c.end>=when(r)&&c.salary10===Math.round(p.price*10))return {...c};}
 if(!Number.isInteger(p.contract)||p.contract<=0||!Number.isFinite(p.price)||p.price<0)return null;
 const season=when(r);return {start:r.seasonNo===1&&r.phase!=='offseason'?1:null,end:season+p.contract-1,term:p.contract,salary10:Math.round(p.price*10),origin:'player-contract'};
}
export const officialAssets=(r,id)=>officialRoster(r,id).map(q=>({...q.player,price:q.salary10/10,salary:q.salary10/10,
 contract:q.end-when(r)+1,officialContract:before(q),market:true}));
export const officialTradeLists=r=>Object.fromEntries(seasonTeams(r).map(t=>[t.id,officialAssets(r,t.id)]));
export function checkOfficialTrade(r,e){
 const issue=tradeReceiptIssue(r);if(issue){e.reasons.push(issue);e.ok=false;return e;}
 const pay=officialPayroll(r,e.teamId);
 if(!pay){e.reasons.push('对方正式名册或工资账损坏');e.ok=false;return e;}
 if(!(r.phase==='offseason'||regularTradeWindow(r).open)||r.regularBreak)e.reasons.push('当前不在可成交的交易窗口');
 if((r.trades?.count||0)>=3)e.reasons.push('本季交易额度已用完');
 if(e.outPlayers.some(p=>!tradeContract(r,p))||e.inPlayers.some(p=>!p.officialContract||p.contract<=0))e.reasons.push('转出或转入合同到期或不完整');
 const income=e.outPlayers.reduce((n,p)=>n+Math.round(p.price*10),0),spared=e.inPlayers.reduce((n,p)=>n+p.officialContract.salary10,0);
 e.otherRoom10=pay.room10+spared-income;e.otherCount=pay.count-e.inPlayers.length+e.outPlayers.length;
 if(e.otherRoom10<0)e.reasons.push('对方球队超出工资帽 '+(-e.otherRoom10/10)+'M');
 const completed=e.newCount-e.cutPlayers.length;
 if(e.otherCount<5||e.otherCount>10||completed>10)e.reasons.push('交易后双方须保留5至10人，开赛前都须回到8人');
 const drop=new Set(e.inPlayers.map(p=>p.id));const rows=trySeats([...officialRoster(r,e.teamId).filter(q=>!drop.has(q.cardId)),
  ...e.outPlayers.map(p=>({seat:null,cardId:p.id,player:p}))]);
 const lacking=POS.filter((pos,i)=>!rows.some(q=>q.seat===i&&positionsOf(q.player).includes(pos)));
 if(lacking.length>Math.max(0,8-rows.length))e.reasons.push('对方无法在补裁到八人时覆盖 '+lacking.join('/'));

 e.ok=e.reasons.length===0;e.rosterAction={me:e.newCount-e.cutPlayers.length-8,other:e.otherCount-8};return e;
}
// Preserve compatible contracted seat; if a trade changes positions, match genuine candidates rather than inventing a player.
function reseat(rows){
 const ordered=[...rows].sort((a,b)=>(a.seat??99)-(b.seat??99)||a.cardId.localeCompare(b.cardId)),matches=new Map();
 const fit=(q,seen)=>{const si=Number.isInteger(q.seat)&&q.seat<5?q.seat:null;
   for(const i of [...new Set([si,...POS.map((_,i)=>i)])]){
     if(i==null||seen.has(i)||!positionsOf(q.player).includes(POS[i]))continue;seen.add(i);
     if(!matches.has(i)||fit(matches.get(i),seen)){matches.set(i,q);return true;}
   }return false;};
 for(const q of ordered)if(q.seat>=0&&Number.isInteger(q.seat)&&q.seat<5&&!matches.has(q.seat)&&positionsOf(q.player).includes(POS[q.seat]))matches.set(q.seat,q);
 for(const q of ordered){if(matches.size===5)break;if(![...matches.values()].includes(q))fit(q,new Set());}
 const assigned=new Set(matches.values());for(const [seat,q] of matches)q.seat=seat;
 let j=5;for(const q of ordered)if(!assigned.has(q))q.seat=j++;rows.sort((a,b)=>a.seat-b.seat);
}
export function transferOfficials(r,e,proposal,incoming,cuts){
 const l=r.league.contractLedger,t=l.teams[e.teamId],season=when(r),incomingIds=new Set(e.inPlayers.map(p=>p.id));
 const removed=t.rows.filter(q=>incomingIds.has(q.cardId));
 if(removed.length!==incomingIds.size)throw Error('原球队合同已变化');
 t.rows=t.rows.filter(q=>!incomingIds.has(q.cardId));
 const shipped=e.outPlayers.map(p=>{const m=tradeContract(r,p);
   return {teamId:t.id,cardId:p.id,personId:personIdOf(p),player:{...structuredClone(p),market:true,price:m.salary10/10,contract:m.end-season+1,officialContract:m},
     salary10:m.salary10,term:m.term,start:m.start,end:m.end,source:'trade',seat:null};
 });
 // For an actual departure, test the incoming player's positional eligibility in the vacated rotation seat
 // before promoting an unrelated bench player. Real performance still decides minutes; no forced appearance.
 const free=removed.map(q=>q.seat).sort((a,b)=>a-b);
 for(const q of [...shipped].sort((a,b)=>b.player.overall-a.player.overall||a.cardId.localeCompare(b.cardId))){
   const j=free.findIndex(seat=>seat<5&&positionsOf(q.player).includes(POS[seat]));
   if(j>=0)q.seat=free.splice(j,1)[0];
 }
 t.rows.push(...shipped);reseat(t.rows);
 for(const p of cuts)l.released[p.id]={...structuredClone(p),fa:true,contract:0};
 const asset=(q,from,to)=>({kind:'player',id:q.cardId,personId:q.personId,from,to,cn:q.player.cn,value:e.assetValues?.[q.cardId],pos:q.player.pos,overall:q.player.overall,
   salary10:q.salary10,start:q.start,end:q.end,term:q.term,originalTerm:q.start==null?null:q.end-q.start+1,remaining:q.end-season+1});
 const picks=(xs,from,to)=>xs.map(x=>({kind:'pick',id:x.id,from,to,year:x.year,round:x.round,originalTeam:x.orig,value:e.assetValues?.[x.id]}));
 const log=r.league.officialTransactions||={},events=log[season]||=[];
 const out=[...shipped.map(q=>asset(q,'me',t.id)),...picks(e.outPicks,'me',t.id)];
 const inc=[...removed.map(q=>{const a=asset(q,t.id,'me');const g=e.grants.find(x=>x.id===a.id);return g?{...a,subsidy10:g.amount10}:a;}),...picks(e.inPicks,t.id,'me')];
 events.push({season,sequence:events.length+1,kind:'trade',phase:r.phase,gameIndex:r.season?.idx??null,seasonNo:r.seasonNo,
   balance:{outValue:e.outValue,inValue:e.inValue,ask:e.ask,gap:e.gap,accepted:e.accepted,rawValue:e.rawValue},teamId:t.id,from:'me',to:t.id,out,in:inc,cuts:cuts.map(p=>p.id),
   ...(subsidyRate(r)&&{subsidyRule:{source:'social-rumor',ratePct:8,beneficiary:'me',season}})});
 for(const p of cuts)events.push({season,sequence:events.length+1,kind:'release',cardId:p.id,personId:personIdOf(p),from:'me',to:'fa'});
 const journal=r.tradeJournal||=[];journal.push({schema:1,seasonNo:r.seasonNo,phase:r.phase,teamId:t.id,out:structuredClone(out),in:structuredClone(inc),cutIds:cuts.map(p=>p.id)});
}
export function officialTradeRosterIssue(r){
 if(!usesOfficialTrade(r))return null;
 const receiptIssue=tradeReceiptIssue(r);if(receiptIssue)return receiptIssue;
 if(r.roster.length!==8)return '本队现有 '+r.roster.length+' 人，补签或裁员回到八人才能继续';
 const issues=openingRosterIssues(r,when(r)).filter(e=>e.code!=='pending');
 return issues.length?'正式名单尚需补裁：'+issues.map(e=>[e.teamId,e.code].join('/')).slice(0,3).join('、'):null;
}
const coreOK=rows=>POS.every((pos,i)=>rows.some(q=>q.seat===i&&positionsOf(q.player).includes(pos)));
function trySeats(rows){
 const next=rows.map(q=>({...q}));reseat(next);return next;
}
// Explicit, post-trade action; never force the user's cut or invent a replacement out of the old dynasty inventory.
export function reconcileTradeTeam(r,id){
 if(!usesOfficialTrade(r)||r.roster.length!==8||!['season','offseason'].includes(r.phase))return {ok:false,reason:'请先决定本队的补签或裁员'};
 const issue=tradeReceiptIssue(r);if(issue)return {ok:false,reason:issue};
 const events=r.league.officialTransactions?.[when(r)]||[];
 if(!events.some(e=>e.kind==='trade'&&e.teamId===id))return {ok:false,reason:'没有这支球队的真实交易'};
 const d=trialOfficialTrade(r),l=d?.league.contractLedger,t=l?.teams[id];if(!t)return {ok:false,reason:'球队账本无效'};
 if(t.rows.length===8&&coreOK(t.rows))return {ok:true,existing:true};
 const season=when(r),log=d.league.officialTransactions[season],room=officialPayroll(d,id).room10;
 const write=(q,from,to,kind)=>log.push({season,sequence:log.length+1,kind,from,to,teamId:id,cardId:q.cardId,personId:q.personId,salary10:q.salary10,start:q.start,end:q.end,term:q.term});
 if(t.rows.length>8){
  const options=t.rows.filter(q=>!q.player.locked).sort((x,y)=>x.player.overall-y.player.overall||x.cardId.localeCompare(y.cardId));
  const cut=options.find(q=>coreOK(trySeats(t.rows.filter(c=>c!==q))));
  if(!cut)return {ok:false,reason:'没有可安全裁掉并保留五个位置的球员'};
  t.rows=trySeats(t.rows.filter(q=>q!==cut));l.released[cut.cardId]={...structuredClone(cut.player),contract:0,fa:true};
  setRookieRights(d,l.released[cut.cardId],'fa');write(cut,id,'fa','release');
 }else if(t.rows.length<8&&t.rows.length>=5){
  const reg=r.phase==='season'?makeFreeAgents({...d,seed:(d.seed^0x78164401)>>>0,virtualNameMap:{}},6).map((p,i)=>({...p,id:'regfa-'+season+'-'+i,en:'Season '+season+' Free Agent '+(i+1)})).filter(p=>!d.virtualNameMap?.[p.cn]):[];
  const taken=new Set([...d.roster.map(p=>p.id),...Object.values(l.teams).flatMap(t=>t.rows.map(q=>q.cardId)),...Object.keys(l.pending),...(d.retiredIds||[])]);
  const pool=[...publicFreeAgents(d),...reg].filter(p=>!taken.has(p.id)&&!t.rows.some(q=>q.personId===personIdOf(p)))
    .sort((a,b)=>b.overall-a.overall||a.id.localeCompare(b.id));
  const make=(p,price)=>({teamId:id,cardId:p.id,personId:personIdOf(p),salary10:Math.round(price*10),start:season,end:season+1,term:2,seat:null,source:'fa-sign',
    player:{...structuredClone(p),price,salary:price,contract:2,market:true}});
  let added;for(const p of pool){const price=aiSigningPrice(d,p);if(!Number.isFinite(price)||price*10>room)continue;
    const q=make(p,price);if(POS.filter((pos,i)=>!trySeats([...t.rows,q]).some(y=>y.seat===i&&positionsOf(y.player).includes(pos))).length<=7-t.rows.length){added=q;break;}}
  if(!added){
    const sorted=trySeats(t.rows),pos=POS.find((x,i)=>!sorted.some(q=>q.seat===i&&positionsOf(q.player).includes(x)))||'SF';
    const p=makeWalkOn(d,pos);added=make(p,0);added.source='replacement';
  }
  const rows=trySeats([...t.rows,added]);if(rows.length===8&&!coreOK(rows))return {ok:false,reason:'签约后仍缺少首发位置'};
  t.rows=rows;delete l.released[added.cardId];setRookieRights(d,added.player,id);
  if(d.offseason)d.offseason.fa=d.offseason.fa.filter(p=>p.id!==added.cardId);
  write(added,'fa',id,added.source);
 }else return {ok:false,reason:'需要显式处理其他人数或位置冲突'};
 if(!officialPayroll(d,id))return {ok:false,reason:'正式合同校验未通过'};Object.assign(r,d);return {ok:true};
}
