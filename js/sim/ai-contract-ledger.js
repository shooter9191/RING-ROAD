// 阶段一：尚未接到比赛或交易入口。开启前须让全部产权写口与比赛装配一起切换。
// 用户已有名单不在 AI 账本复制；已成交合同不根据历史库存顺序或模拟轮换倒推。
import { ALL_BY_ID, ALL_PLAYERS, personIdOf } from '../data/player-editions.js';
import { seasonTeams } from '../data/teams.js';
import { isRankedRun, DYNASTY_MAX_SEASONS } from '../data/challenges.js';
import { isExpandedSeason } from './season-format.js';
import { salaryOf, overallOf, positionsOf } from './ratings.js';
import { lockedRealRookiePersons } from './real-rookie-draft.js';
import { marketAgeOf } from './market.js';
import { opponentYear, seasonForYear } from './opponent-rotation.js';
import { hashStr } from '../ui/hash.js';

const SLOTS=['PG','SG','SF','PF','C'];
const fail=(reason,details={})=>({ok:false,reason,...details});
const clone=x=>structuredClone(x);
const idSort=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const cash10=n=>Number.isFinite(n)&&n>=0&&Math.abs(n*10-Math.round(n*10))<1e-6?Math.round(n*10):null;
const eligible=r=>r?.mode==='blind' && isRankedRun(r) && !isExpandedSeason(r) && !r.dynastyEnded;
const capAt=year=>Math.min(1580,1400+18*(year-1)); // 开账前没有逐队税收凭据；不继承玩家的球市加成或欠税。
const validYear=y=>Number.isInteger(y)&&y>=1&&y<=DYNASTY_MAX_SEASONS;
const has=(obj,key)=>Object.hasOwn(obj,key);
const listed=(ledger,id)=>Object.values(ledger.teams).some(t=>t.rows.some(row=>row.cardId===id));
// 只供日后 newRun 创建标准新档时调用，不在 loadState/阵容页面补标。
export function enrollNewRosterSave(run){
  if(!eligible(run)||run.phase!=='system'||run.seasonNo!==1||run.roster?.length!==0||
    run.league||run.offseason||run.season?.games?.length)return false;
  run.rosterLedgerEnrollment=1;return true;
}
// 旧真人权属是合同/落选/退役事实的镜像，不把这份镜像再算一个人。
function exclusiveOwnership(run,l){
  const people=new Map(),rights=run.league.rookieRights||{};
  const see=(player,owner)=>{
    const id=personIdOf(player),a=people.get(id)||[];
    a.push({card:player.id,owner,real:!!player.realRookie});people.set(id,a);
  };
  for(const p of run.roster)see(p,'me');
  for(const t of Object.values(l.teams))for(const c of t.rows)see(c.player,c.teamId);
  for(const c of l.ending)see(c.player,c.teamId);
  for(const c of Object.values(l.pending))see(c.player,c.teamId);
  for(const p of Object.values(l.released))see(p,'fa');
  for(const [id,claims] of people)if((rights[id]||claims.some(c=>c.real))&&claims.length!==1)return false;
  for(const [id,right] of Object.entries(rights)){
    if(!right?.player?.id||personIdOf(right.player)!==id)return false;
    const claim=people.get(id)?.[0];
    if(claim&&(claim.card!==right.player.id||claim.owner!==right.owner))return false;
    if(!claim&&!['retired','draft','fa'].includes(right.owner))return false;
  }
  return true;
}
function recognized(run,l){
  if(!l||l.schema!==1||!validYear(l.year)||!Array.isArray(l.ending)||!Array.isArray(l.needsResolution))return false;
  const record=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
  if(!record(l.teams)||!record(l.pending)||!record(l.released))return false;
  const teams=seasonTeams(run);
  if(Object.keys(l.teams).length!==teams.length||!Array.isArray(run.roster)||run.roster.some(p=>!p?.id)||!run.league?.debut)return false;
  const ids=new Set(run.roster.map(p=>p.id));
  if(ids.size!==run.roster.length||new Set(run.roster.map(personIdOf)).size!==run.roster.length)return false;
  const playerOK=p=>record(p)&&typeof p.id==='string'&&p.id.length>0&&record(p.r);
  const rowOK=c=>record(c)&&playerOK(c.player)&&c.cardId===c.player.id&&c.personId===personIdOf(c.player)&&
    Number.isInteger(c.salary10)&&c.salary10>=0&&Number.isInteger(c.term)&&c.term>0&&Number.isInteger(c.end)&&
    (c.start==null||Number.isInteger(c.start)&&c.start<=c.end)&&!ids.has(c.cardId);
  for(const {id} of teams){
    const t=l.teams[id],persons=new Set(),seats=new Set();
    if(!t||t.id!==id||!Number.isInteger(t.limit10)||t.limit10<0||!Array.isArray(t.rows))return false;
    for(const c of t.rows){
      if(!rowOK(c)||c.teamId!==id||persons.has(c.personId)||!Number.isInteger(c.seat)||c.seat<0||seats.has(c.seat))return false;
      ids.add(c.cardId);persons.add(c.personId);seats.add(c.seat);
    }
  }
  for(const row of l.ending){
    if(!rowOK(row)||!has(l.teams,row.teamId))return false;
    ids.add(row.cardId);
  }
  for(const [id,q] of Object.entries(l.pending)){
    if(!q||!playerOK(q.player)||q.cardId!==id||q.player.id!==id||q.personId!==personIdOf(q.player)||!has(l.teams,q.teamId)||
      !validYear(q.draftYear)||q.expiresBeforeSeason!==q.draftYear||ids.has(id))return false;
    ids.add(id);
  }
  return Object.entries(l.released).every(([id,p])=>playerOK(p)&&p.id===id&&!ids.has(id))&&
    l.needsResolution.every(id=>has(l.teams,id))&&exclusiveOwnership(run,l);
}
function readableLedger(run){
  const l=run?.league?.contractLedger;
  return eligible(run)&&recognized(run,l)?l:null;
}
const guarded=(r,b)=>{
  if (!eligible(r)||!r.league?.debut||!validYear(r.seasonNo))return false;
  if (r.offseason || (r.roster?.length??0)===0)return false;
  if (b==='new')return r.rosterLedgerEnrollment===1&&r.phase==='lineup'&&r.roster.length===8&&r.seasonNo===1&&r.season?.idx===0&&!r.season?.games?.length;
  return b==='offseason'&&r.phase==='result'&&r.seasonNo<DYNASTY_MAX_SEASONS;
};
function historicalPool(run,ledger,year) {
  const occupied=new Set([...(run.roster||[]).map(p=>p.id),...(run.retiredIds||[]),...ledger.ending.map(x=>x.cardId),...Object.keys(ledger.pending)]);
  for(const t of Object.values(ledger.teams))for(const row of t.rows)occupied.add(row.cardId);
  const rights=run.league.rookieRights||{},locked=lockedRealRookiePersons(run);
  for(const p of Object.values(ledger.pending))if(p.player.realRookie)locked.add(p.personId);
  for(const t of Object.values(ledger.teams))for(const row of t.rows)if(row.player.realRookie)locked.add(row.personId);
  const released=new Map(Object.values(ledger.released).filter(p=>p.realRookie).map(p=>[personIdOf(p),p]));
  const out=[];
  for(const p of ALL_PLAYERS){
    const who=personIdOf(p),right=rights[who];
    if(occupied.has(p.id))continue;
    if(released.has(who)){const exact=released.get(who);if(exact.id===p.id)out.push(exact);continue;}
    if(right){
      // 已落选/被裁的只放这一张真实实例，不把原始数值/其他时期冒充成他。
      if(right.owner==='fa'&&right.player?.id===p.id)out.push(right.player);
      continue;
    }
    if(locked.has(who))continue;
    const debut=run.league.debut[p.id]??run.league.debut[who]??1;
    const until=run.league.until?.[p.id]??run.league.until?.[who]??DYNASTY_MAX_SEASONS;
    if(debut<=year&&year<=until)out.push(ledger.released[p.id]||p);
  }
  return out;
}
export function publicHistoricalMarket(run){
  const ledger=readableLedger(run);
  if(!ledger)return [];
  return historicalPool(run,ledger,ledger.year).map(clone);
}
export function officialRoster(run,teamId){
  return clone(readableLedger(run)?.teams[teamId]?.rows||[]);
}
export function officialPayroll(run,teamId){
  const t=readableLedger(run)?.teams[teamId];if(!t)return null;
  const salary10=t.rows.reduce((n,e)=>n+e.salary10,0);
  return {salary10,limit10:t.limit10,room10:t.limit10-salary10,count:t.rows.length};
}
// 固定合同先用二分匹配填 PG–C；不能让一张双位置卡阻塞只能打一个位置的队友。
function seatExisting(rows){
  const bySeat=new Map();
  const fit=(row,seen)=>{
    for(const [i,pos] of SLOTS.entries()){
      if(seen.has(i)||!positionsOf(row.player).includes(pos))continue;
      seen.add(i);
      if(!bySeat.has(i)||fit(bySeat.get(i),seen)){bySeat.set(i,row);return true;}
    }
    return false;
  };
  for(const row of rows)fit(row,new Set());
  for(const [i,row] of bySeat)row.seat=i;
  let bench=5;for(const row of rows)if(row.seat==null)row.seat=bench++;
}
function anchorContracts(run,ledger,clubs){
  const owners=new Map();
  const rights=run.league.rookieRights||{},stored=run.league.aiRosters||{};
  for(const p of run.roster){
    if(!p.id||owners.has(p.id))return fail('玩家名单有重复或无编号实例');
    owners.set(p.id,'me');
    const right=rights[personIdOf(p)];
    if(right&&(right.owner!=='me'||p.id!==right.player?.id))return fail('玩家合同与真人权属冲突',{cardId:p.id});
  }
  const put=(teamId,p,source,start,end)=>{
    if(!p?.id||!p.r||!ledger.teams[teamId])return fail('原合同缺球员或球队',{teamId});
    if(owners.has(p.id))return fail('有凭据的合同拥有者冲突',{teamId,cardId:p.id,other:owners.get(p.id)});
    const right=rights[personIdOf(p)];
    if(right&&(right.owner!==teamId||right.player?.id!==p.id))return fail('合同与真人独占权冲突',{teamId,cardId:p.id});
    const term=p.contract, salary10=cash10(p.price??p.salary);
    if(!Number.isInteger(term)||term<=0||salary10==null||!Number.isInteger(end)||(start!=null&&(!Number.isInteger(start)||start>end)))return fail('原合同期限或金额不完整',{teamId,cardId:p.id});
    const row={teamId,cardId:p.id,personId:personIdOf(p),player:clone(p),salary10,term,start,end,source,seat:null};
    const list=end<ledger.year?ledger.ending:ledger.teams[teamId].rows;
    if(list!==ledger.ending&&list.some(x=>x.personId===row.personId))return fail('同队已有同人合同',{teamId,cardId:p.id});
    owners.set(p.id,teamId);list.push(row);return null;
  };
  // 真正签约的真人；FA、待选及已退役不是 AI 合同。
  for(const [who,right] of Object.entries(rights)){
    if(!right?.player?.id||personIdOf(right.player)!==who)return fail('真人权属实例不完整',{personId:who});
    if(right.owner==='me'&&!run.roster.some(p=>p.id===right.player.id))return fail('玩家真人合同缺少名单实例',{personId:who});
    if(['me','fa','draft','retired'].includes(right.owner))continue;
    const p=right.player, err=put(right.owner,p,'draft',null,run.seasonNo+p.contract-1);
    if(err)return err;
  }
  // 只接受 #55 的实际赢家行。经交易再转手时夏约原队字段不是当前拥有者。
  for(const t of clubs){
    for(const p of stored[t.id]||[]){
      if(p.summerTeam!==t.id||p.traded)continue;
      if(!Number.isInteger(p.summerStart)||!Number.isInteger(p.summerEnd))return fail('夏季合同日期缺失',{cardId:p.id});
      const err=put(t.id,p,'summer',p.summerStart,p.summerEnd);if(err)return err;
    }
  }
  // 只有实际成交记录 + 同队仍保存的精确实例同时成立，才确认为转入合同。
  const latest=new Map();
  for(const tx of run.trades?.history||[]){
    if(!ledger.teams[tx.teamId]||tx.seasonNo!==run.seasonNo)continue;
    for(const id of tx.outIds||[])latest.set(id,tx.teamId);
    for(const id of tx.inIds||[])latest.delete(id);
  }
  for(const [id,teamId] of latest){
    if(owners.get(id)===teamId)continue;
    const p=(stored[teamId]||[]).find(card=>card.id===id);
    if(!p) return fail('成交记录缺少当前合同实例',{teamId,cardId:id});
    const err=put(teamId,p,'trade',null,run.seasonNo+p.contract-1);if(err)return err;
  }
  // 旧制换季会清 trades.history。生成球员从未由历史库存分配；
  // 只要他仍在 AI 资产库就不能忽略。先用实际成交小票，缺时间证据宁可拒绝迁移。
  const receipts=new Map();
  for(const tx of Array.isArray(run.tradeJournal)?run.tradeJournal:[]){
    if(tx.schema!==1||!ledger.teams[tx.teamId]||!validYear(tx.seasonNo)||!['season','offseason'].includes(tx.phase))continue;
    for(const a of tx.out||[])if(a.kind==='player')receipts.set(a.id,{teamId:tx.teamId,asOf:tx.seasonNo+(tx.phase==='offseason'?1:0)});
    for(const a of tx.in||[])if(a.kind==='player')receipts.delete(a.id);
  }
  for(const [teamId,rows] of Object.entries(stored)){
    if(!Array.isArray(rows))return fail('旧队伍持有记录损坏',{teamId});
    for(const p of rows){
      if(!p?.id)return fail('旧阵容有无法辨认的实例',{teamId});
      // 旧 AI 资产库也缓存官方真人权益的副本；镜像本身不是又一份合同。
      if(owners.get(p.id)===teamId)continue;
      const receipt=receipts.get(p.id);
      // 唯有普通目录卡且不带真实签约痕迹，才可视作纯库存。
      const paid=!ALL_BY_ID[p.id]||receipt||p.traded||p.summerTeam||p.pickRound||p.ownDraftSeason||p.discount!=null||
        p.realRookie||p.teamSeasons>0;
      if(!paid)continue;
      if(!ledger.teams[teamId]||owners.has(p.id))return fail('旧签约实例有冲突归属',{teamId,cardId:p.id});
      let start=null,end=null;
      if(receipt?.teamId===teamId&&receipt.asOf<=run.seasonNo){
        end=receipt.asOf+p.contract-1;
      }else if(!receipt&&run.teamCareerArchive?.[p.id]&&!p.traded&&p.teamSeasons===0){
        // 仅在首个可出场赛季：该 FA 当届才第一次生成，旧档仍持两年初签；
        // 自选虚拟新秀则有明确 ownDraftSeason。不能把更早届别的到期/续约按编号猜出来。
        const birth=/^fa([1-9][0-9]*)-[0-9]+$/.exec(p.id);
        if(p.fa&&birth&&Number(birth[1])+1===run.seasonNo&&p.contract===2)start=run.seasonNo;
        else if(p.rookie&&p.ownDraftSeason===run.seasonNo&&p.contract===3)start=run.seasonNo;
        if(start!=null)end=start+p.contract-1;
      }
      if(end==null)return fail('旧签约实例缺少可核实期限，暂沿用原存档',{teamId,cardId:p.id});
      const err=put(teamId,p,'trade',start,end);if(err)return err;
    }
  }
  return null;
}
function allocate(run,ledger,clubs,cheap){
  const pool=historicalPool(run,ledger,ledger.year).filter(p=>!p.realRookie); // 已落选的真实人留给公开签约。
  const used=new Set(),metadata=new Map(pool.map(p=>[p.id,{salary10:cash10(salaryOf(p)),pos:positionsOf(p),person:personIdOf(p)}]));
  for(const team of clubs)seatExisting(ledger.teams[team.id].rows);
  for(let slot=0;slot<8;slot++){
    for(const team of clubs){
      const t=ledger.teams[team.id],rows=t.rows;
      if(rows.length>=8||rows.some(q=>q.seat===slot))continue;
      const remaining=t.limit10-rows.reduce((s,q)=>s+q.salary10,0);
      const persons=new Set(rows.map(q=>q.personId)), season=seasonForYear(opponentYear(team));
      let best=null, bestRank=-Infinity, bestTie=Infinity;
      for(const p of pool){
        const m=metadata.get(p.id);
        if(used.has(p.id)||persons.has(m.person)||m.salary10>remaining||slot<5&&!m.pos.includes(SLOTS[slot]))continue;
        // 保留最低薪资余量，避免第一轮把钱花光。若全联分配有死角，廉价重排；不擅自打折。
        if(m.salary10+55*(7-rows.length)>remaining&&!cheap)continue;
        const named=team.star===p.en?4:team.five?.includes(p.en)?3:team.assets?.includes(p.en)?2:0;
        const era=named&&p.edition?.team===team.abbr&&!p.edition?.estimated?(p.edition.season===season?2:1):0;
        const score=(cheap?-10000*m.salary10:0)+10000*named+1000*era+10*(p.overall??overallOf(p.r))+(slot<5&&p.pos===SLOTS[slot]?5:0);
        if(score<bestRank)continue;
        const tie=hashStr(run.seed+':'+team.id+':'+p.id);
        if(score>bestRank||tie<bestTie){best=p;bestRank=score;bestTie=tie;}
      }
      if(!best)return fail('没有同时符合位置和工资帽的球员',{teamId:team.id,seat:slot,room10:remaining});
      const price=metadata.get(best.id).salary10/10;
      const player={...clone(best),age:marketAgeOf(best),price,salary:price,contract:2};
      rows.push({teamId:team.id,cardId:player.id,personId:personIdOf(player),player,salary10:metadata.get(best.id).salary10,
        term:2,start:ledger.year,end:ledger.year+1,source:'initial',seat:slot});
      used.add(player.id);
    }
  }
  for(const t of Object.values(ledger.teams)){
    t.rows.sort((a,b)=>a.seat-b.seat);
    if(t.rows.length<8)return fail('未能建立完整八人名单',{teamId:t.id});
    const pay=t.rows.reduce((n,c)=>n+c.salary10,0);
    if(t.rows.length>8||pay>t.limit10||SLOTS.some((p,i)=>!t.rows.some(c=>c.seat===i)))ledger.needsResolution.push(t.id);
  }
  return {ok:true,ledger};
}
/** boundary 只能在真正入口传入。旧档必须在当前休赛期开始前备份成功才写；无部分成功。 */
export function installRosterLedger(run,{boundary,backup}={}){
  if(!eligible(run))return fail('不是可启用正式阵容的标准王朝');
  if(run.league?.contractLedger){
    return recognized(run,run.league.contractLedger)?{ok:true,status:'existing'}:fail('未知或损坏的名册，保留原档');
  }
  if(!guarded(run,boundary))return fail('未到安全建账边界');
  const clubs=seasonTeams(run).slice().sort(idSort);
  const year=run.seasonNo+(boundary==='offseason'?1:0);
  const seed={schema:1,year,createdAtSeason:run.seasonNo,boundary,teams:Object.fromEntries(clubs.map(t=>[t.id,{id:t.id,limit10:capAt(year),rows:[]} ])),pending:{},released:{},ending:[],needsResolution:[]};
  const bad=anchorContracts(run,seed,clubs);if(bad)return bad;
  let result=allocate(run,clone(seed),clubs,false);
  if(!result.ok)result=allocate(run,clone(seed),clubs,true);
  if(!result.ok)return result;
  if(!recognized(run,result.ledger))return fail('合同或真人独占权冲突，保留原档');
  if(boundary==='offseason'){
    try{if(typeof backup!=='function'||backup(JSON.stringify(run))!==true)return fail('旧档备份未成功');}
    catch{return fail('旧档备份未成功');}
  }
  // Only a fresh S1 opening proves when an existing player contract began. Never infer a migrated start.
  if(boundary==='new')for(const p of run.roster)if(!p.officialContract&&Number.isInteger(p.contract)&&p.contract>0&&Number.isFinite(p.price))
    p.officialContract={start:year,term:p.contract,end:year+p.contract-1,salary10:Math.round(p.price*10),origin:'initial'};
  run.league.contractLedger=result.ledger;
  return {ok:true,status:'installed',year,needsResolution:[...result.ledger.needsResolution]};
}
/** 单独保存当届完整实例，不占出场位或工资；不从旧日志造虚拟新秀。调用方须与扣签及正式选秀同事务。 */
export function reserveUnsignedRookie(run,teamId,player,draftYear){
  const l=readableLedger(run);
  if(!l||!l.teams[teamId]||run.phase!=='offseason'||!run.offseason||draftYear!==run.seasonNo+1||
    !player?.id||!player.r||!player.rookie||!validYear(draftYear))return fail('无效待签权利');
  if(has(l.pending,player.id)||has(l.released,player.id)||listed(l,player.id)||run.roster.some(p=>p.id===player.id)||
     l.ending.some(p=>p.cardId===player.id)||(run.retiredIds||[]).includes(player.id))return fail('已有合同或权利');
  const who=personIdOf(player);
  if(run.league.rookieRights?.[who]||Object.values(l.pending).some(p=>p.personId===who&&p.player.realRookie)||
    Object.values(l.released).some(p=>personIdOf(p)===who&&p.realRookie)||l.ending.some(p=>p.personId===who&&p.player.realRookie)||
    Object.values(l.teams).some(t=>t.rows.some(p=>p.personId===who&&p.player.realRookie))||
    run.roster.some(p=>personIdOf(p)===who&&p.realRookie))return fail('真人身份已有权属');
  if(player.realRookie&&(run.league.rookieRights?.[who]||Object.values(l.pending).some(p=>p.personId===who)||
    Object.values(l.released).some(p=>personIdOf(p)===who)||l.ending.some(p=>p.personId===who)||
    Object.values(l.teams).some(t=>t.rows.some(p=>p.personId===who))||run.roster.some(p=>personIdOf(p)===who)))return fail('真人身份已有权属');
  l.pending[player.id]={teamId,cardId:player.id,personId:who,player:clone(player),draftYear,expiresBeforeSeason:draftYear};
  return {ok:true};
}
// 公共自由人清单在正式接入时供所有人读取；进行中的竞价报价不是产权。
export function publicFreeAgents(run){
  const l=readableLedger(run);if(!l)return [];
  const historical=historicalPool(run,l,l.year);
  const catalog=new Set(ALL_PLAYERS.map(p=>p.id));
  const extras=new Map();
  for(const p of [...(run.offseason?.fa||[]),...Object.values(l.released)]){
    if(!p?.id||catalog.has(p.id)||extras.has(p.id)||listed(l,p.id)||has(l.pending,p.id)||
      run.roster.some(c=>c.id===p.id)||(run.retiredIds||[]).includes(p.id)||l.ending.some(c=>c.cardId===p.id))continue;
    extras.set(p.id,p);
  }
  return [...historical,...extras.values()].map(p=>({...clone(p),age:Number.isFinite(p.age)?p.age:marketAgeOf(p)}));
}
export function openingRosterIssues(run,year){
  const l=readableLedger(run);
  if(!l)return [{code:run?.league?.contractLedger?'invalid-ledger':'no-ledger'}];
  if(!validYear(year))return [{code:'invalid-year'}];
  const issues=[];
  for(const [id,t] of Object.entries(l.teams)){
    if(t.rows.length!==8)issues.push({code:'count',teamId:id,count:t.rows.length});
    if(t.rows.some(q=>q.start!=null&&q.start>year||q.end<year))issues.push({code:'term',teamId:id});
    if(t.rows.reduce((sum,row)=>sum+row.salary10,0)>t.limit10)issues.push({code:'cap',teamId:id});
    if(SLOTS.some((pos,i)=>!t.rows.some(q=>q.seat===i&&positionsOf(q.player).includes(pos))))issues.push({code:'positions',teamId:id});
  }
  for(const q of Object.values(l.pending))if(q.expiresBeforeSeason<=year)issues.push({code:'pending',teamId:q.teamId,cardId:q.cardId});
  return issues;
}
/** 不自动腾位置/腾薪资，不从旧名单扣人。有合法余量才签，一次移动产权。 */
export function decideUnsignedRookie(run,teamId,cardId,action){
  const l=readableLedger(run), q=l?.pending[cardId], t=l?.teams[teamId];
  if(!l||!t||!q||q.teamId!==teamId||run.phase!=='offseason'||!run.offseason)return fail('无本队待签权利');
  if(action==='release'){
    l.released[cardId]={...clone(q.player),fa:true,contract:0};delete l.pending[cardId];return {ok:true};
  }
  if(action!=='sign'||q.draftYear!==run.seasonNo+1||q.expiresBeforeSeason!==q.draftYear||
    t.rows.length>=8||listed(l,cardId)||t.rows.some(p=>p.personId===q.personId))return fail('不能签约：期限、位置或人数不符');
  const salary10=q.player.walkOn?0:cash10(Math.round(q.player.salary*0.65*2)/2);
  if(salary10==null||salary10>officialPayroll(run,teamId).room10)return fail('不能签约：工资不明或超帽');
  const player={...clone(q.player),price:salary10/10,contract:3};
  const rows=t.rows.map(x=>({...x,seat:null}));
  rows.push({teamId,cardId,personId:q.personId,player,salary10,term:3,start:q.draftYear,end:q.draftYear+2,source:'draft',seat:null});
  seatExisting(rows);
  // No ninth, fictitious bench seat: even eight signed cards can be missing a starting guard.
  // Keep the right pending rather than committing a lineup which no public round can ever complete.
  if(rows.some(row=>row.seat<0||row.seat>=8))return fail('签下后没有合法轮换席位');
  t.rows=rows.sort((a,b)=>a.seat-b.seat);delete l.pending[cardId];return {ok:true};
}
