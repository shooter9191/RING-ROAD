// Gated, bilateral only: the live path never enables this until every ownership consumer is ready.
import {seasonTeams} from '../data/teams.js';
import {personIdOf} from '../data/player-editions.js';
import {positionsOf} from './ratings.js';
import {officialRoster,officialPayroll} from './ai-contract-ledger.js';
import {enableOfficialMarketLab,usesOfficialMarket} from './official-market.js';
import {usesOfficialCourt,enableOfficialCourtLab} from './official-court.js';
import {regularTradeWindow} from './market.js';
import {tradeDiscount} from './social.js';
const lab=new WeakSet(),POS=['PG','SG','SF','PF','C'];
export const usesOfficialTrade=r=>lab.has(r)&&usesOfficialMarket(r);
export function enableOfficialTradeLab(r){if(!usesOfficialMarket(r))return false;lab.add(r);return true;}
export function trialOfficialTrade(r){
 const d=structuredClone(r);if(!enableOfficialMarketLab(d)||!enableOfficialTradeLab(d))return null;
 if(usesOfficialCourt(r))enableOfficialCourtLab(d);return d;
}
const when=r=>r.seasonNo+(r.phase==='offseason'?1:0);
const before=(q,season)=>({start:q.start,end:q.end,term:q.term,salary10:q.salary10,origin:q.source});
export function tradeContract(r,p){
 if(p.officialContract){const c=p.officialContract;if(c.end>=when(r)&&c.salary10===Math.round(p.price*10))return {...c};}
 if(!Number.isInteger(p.contract)||p.contract<=0||!Number.isFinite(p.price)||p.price<0)return null;
 const season=when(r);return {start:r.seasonNo===1&&r.phase!=='offseason'?1:null,end:season+p.contract-1,term:p.contract,salary10:Math.round(p.price*10),origin:'player-contract'};
}
export const officialAssets=(r,id)=>officialRoster(r,id).map(q=>({...q.player,price:q.salary10/10,salary:q.salary10/10,
 contract:q.end-when(r)+1,officialContract:before(q),market:true}));
export const officialTradeLists=r=>Object.fromEntries(seasonTeams(r).map(t=>[t.id,officialAssets(r,t.id)]));
export function checkOfficialTrade(r,e){
 const pay=officialPayroll(r,e.teamId);
 if(!pay){e.reasons.push('对方正式名册或工资账损坏');e.ok=false;return e;}
 if(!(r.phase==='offseason'||regularTradeWindow(r).open)||r.regularBreak)e.reasons.push('当前不在可成交的交易窗口');
 if((r.trades?.count||0)>=3)e.reasons.push('本季交易额度已用完');
 if(tradeDiscount(r)>0)e.reasons.push('交易折扣尚未适配真实合同，本实验分支暂不成交');
 if(e.outPlayers.some(p=>!tradeContract(r,p))||e.inPlayers.some(p=>!p.officialContract||p.contract<=0))e.reasons.push('转出或转入合同到期或不完整');
 const income=e.outPlayers.reduce((n,p)=>n+Math.round(p.price*10),0),spared=e.inPlayers.reduce((n,p)=>n+p.officialContract.salary10,0);
 e.otherRoom10=pay.room10+spared-income;e.otherCount=pay.count-e.inPlayers.length+e.outPlayers.length;
 if(e.otherRoom10<0)e.reasons.push('对方球队超出工资帽 '+(-e.otherRoom10/10)+'M');
 if(e.otherCount<5||e.otherCount>9||e.newCount>9)e.reasons.push('交易后双方须保留5至9人，开赛前都须回到8人');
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
 for(const q of ordered)fit(q,new Set());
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
 t.rows.push(...shipped);reseat(t.rows);
 for(const p of cuts)l.released[p.id]={...structuredClone(p),fa:true,contract:0};
 const asset=(q,from,to)=>({kind:'player',id:q.cardId,personId:q.personId,from,to,cn:q.player.cn,
   salary10:q.salary10,start:q.start,end:q.end,term:q.term});
 const picks=(xs,from,to)=>xs.map(x=>({kind:'pick',id:x.id,from,to,year:x.year,round:x.round,originalTeam:x.orig}));
 const log=r.league.officialTransactions||={},events=log[season]||=[];
 const out=[...shipped.map(q=>asset(q,'me',t.id)),...picks(e.outPicks,'me',t.id)];
 const inc=[...removed.map(q=>asset(q,t.id,'me')),...picks(e.inPicks,t.id,'me')];
 events.push({season,sequence:events.length+1,kind:'trade',teamId:t.id,from:'me',to:t.id,out,in:inc,cuts:cuts.map(p=>p.id)});
 for(const p of cuts)events.push({season,sequence:events.length+1,kind:'release',cardId:p.id,personId:personIdOf(p),from:'me',to:'fa'});
 const journal=r.tradeJournal||=[];journal.push({schema:1,seasonNo:r.seasonNo,phase:r.phase,teamId:t.id,out:structuredClone(out),in:structuredClone(inc),cutIds:cuts.map(p=>p.id)});
}
