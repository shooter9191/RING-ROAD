import {usesOfficialMarket,officialTeamNeeds,officialMarketSigning,availableToSign,aiSigningPrice,withinRevealedBid} from './official-market.js';
// 标准王朝可选的两轮竞价。每队每轮一份报价，球员只接受最高有效报价。
// 轮次开始即封盘 AI 报价；没有择人动作/读档能重投。只有揭晓才写合同和名单。
import { seasonTeams } from '../data/teams.js';
import { ALL_BY_ID, personIdOf } from '../data/player-editions.js';
import { DYNASTY_MAX_SEASONS } from '../data/challenges.js';
import { activePool, recomputeCap, signPlayer, signingPrice, signingQuote } from '../dynasty.js';
import { makeOpponent } from './engine.js';
import { salaryOf, positionsOf, overallOf } from './ratings.js';
import { rotationFits } from './opponent-rotation.js';
import { ensureLeagueRosters } from './trade-market.js';
import { hashStr } from '../ui/hash.js';
import { openBidding, summerMode } from './summer-contracts.js';
const fail = msg => ({ok:false,msg});
const round1 = n => Math.round(n*10)/10;
const teamName = (run,id) => seasonTeams(run).find(t=>t.id===id)?.name || id;

export function canJoinBids(run) {
  return summerMode(run) && run.phase==='offseason' && run.seasonNo < DYNASTY_MAX_SEASONS && !!run.offseason
    && !run.offseason.summerBids && !run.offseason.signed?.some(p=>!p.rookie);
}
// 真人卡及历史版本只走原有入队、选秀权属；AI 首版只竞争有独立身份的生成自由人与落选新人。
export const contestable = p => !!p && !p.realRookie && !p.walkOn && !ALL_BY_ID[p.id] && (p.undrafted || /^fa\d+-\d+$/.test(p.id));
const eligibleAI = (run,p) => usesOfficialMarket(run) ? availableToSign(run,p) : contestable(p) && !run.roster.some(x=>personIdOf(x)===personIdOf(p)) &&
  !Object.values(run.league.aiRosters || {}).some(list=>list.some(x=>personIdOf(x)===personIdOf(p)));

// 非具名替补原先由位置池临时填充。先保留新秀（包括伤停与未当场上阵的已签者）
// 和已有自由合同；从实际可用的席位与工资余额，给每个对手发一份报价的资格。
function teamNeeds(run,team) {
  if(usesOfficialMarket(run))return officialTeamNeeds(run,team);
  const year=run.seasonNo+1, future={...run,seasonNo:year}, cards=activePool(future,team.id);
  const slots=makeOpponent(team,cards,hashStr(team.id+':'+year)).players;
  const open=[],fixed=[];
  for (const [i,p] of slots.entries()) {
    if (i>=5 && !team.five?.[i] && !p.realRookie && p.rosterOrigin!=='contract') open.push(i);
    else fixed.push(p);
  }
  const ids=new Set(fixed.map(p=>p.sourceId).filter(Boolean));
  let pay=fixed.reduce((n,seat)=>{const c=cards.find(p=>p.id===seat.sourceId);
    return n+(c?.price??c?.salary??salaryOf(c||seat));},0);
  for (const p of cards.filter(p=>p.realRookie || p.summerTeam===team.id)) {
    if (ids.has(p.id)) continue;
    ids.add(p.id); pay+=p.price??p.salary??salaryOf(p);
    const at=open.findIndex(i=>rotationFits(p,i,positionsOf));
    if(open.length) open.splice(at<0?open.length-1:at,1);
  }
  return {open,fixed,room:round1(Math.min(158,140+1.8*(year-1))-pay)};
}
function interestBoard(run) {
  const pool = run.offseason.fa.filter(p=>eligibleAI(run,p));
  const offers = [];
  for (const team of seasonTeams(run)) {
    const {open,fixed,room}=teamNeeds(run,team);
    const choices = [];
    for (const seat of open) for (const p of pool) {
      if (!rotationFits(p,seat,positionsOf) || fixed.some(q=>q.personId===personIdOf(p))) continue;
      const ask=usesOfficialMarket(run)?aiSigningPrice(run,p):signingPrice(run,p);
      const fit = team.style==='投' ? p.r.off : team.style==='传' ? p.r.play : team.style==='快' ? p.r.phys : p.r.def;
      const depth = fixed.filter(q=>q.pos===p.pos).length;
      const desirability = overallOf(p.r)*0.45+fit*0.32+(2-depth)*1.8;
      const premium = fit>=78 && depth<2?2:1;
      const bid = Math.min(ask+premium, Math.floor(room*2)/2);
      if (bid < ask || bid <= 0) continue;
      choices.push({teamId:team.id,teamName:team.name,pid:p.id,seat,price:bid,room,need:p.pos,desirability});
    }
    choices.sort((a,b)=>b.desirability-a.desirability || a.price-b.price || a.pid.localeCompare(b.pid) || a.seat-b.seat);
    if (choices.length) offers.push(choices[0]);
  }
  return offers;
}
export function startBids(run) {
  if (!canJoinBids(run)) return fail('这份存档不能开启新的竞争市场');
  if (run.offseason.draft && !run.offseason.draft.complete) return fail('先完成本届选秀，确定哪些落选新秀进入自由市场。');
  run.offseason.summerBids={year:run.seasonNo+1,round:1,offers:interestBoard(run),pending:null,log:[]};
  return {ok:true};
}
export function bidQuote(run,pid,premium=0,cutId=null) {
  const m=openBidding(run), p=run.offseason?.fa.find(q=>q.id===pid);
  if (!m || m.pending || !p || ![0,1.5,3].includes(premium)) return fail('报价已锁定，或球员不在本轮市场');
  const q=signingQuote(run,p,{market:true,roundSettlement:true,summerPremium:premium,cutId});
  if (!q.ok) return q;
  return {...q,hold:Math.max(0,round1(q.price-(q.cut?.price||0)))};
}
export function placeBid(run,pid,premium=0,cutId=null) {
  const q=bidQuote(run,pid,premium,cutId);
  if (!q.ok) return q;
  openBidding(run).pending={pid,cn:run.offseason.fa.find(p=>p.id===pid).cn,premium,price:q.price,hold:q.hold,cutId};
  recomputeCap(run);
  return {ok:true};
}
export function bidInterest(run,pid) {
  return (openBidding(run)?.offers || []).filter(o=>o.pid===pid);
}
// 对手的角色与当季工资空间由开盘时的真实八人名单固定；若随后交易/人员变化，
// 失去空位、工资或待签球员的旧报价作废，不重抽新报价。
function rivalStillValid(run,o,p) {
  if (!eligibleAI(run,p)) return false;
  const team=seasonTeams(run).find(t=>t.id===o.teamId);
  if (!team) return false;
  const {open,room}=teamNeeds(run,team);
  return open.includes(o.seat) && rotationFits(p,o.seat,positionsOf) && o.price<=room;
}
export function settleBids(run,round) {
  const m=openBidding(run);
  if (!m || round!==m.round) return fail('这轮已经揭晓');
  const user=m.pending;
  // 将托管空间仅为本次结算释放。此同步事务内没有界面重入。
  m.pending=null; recomputeCap(run);
  const winners=[], targets=new Set(m.offers.map(o=>o.pid));
  if (user) targets.add(user.pid);
  for (const pid of targets) {
    const p=run.offseason.fa.find(q=>q.id===pid);
    if (!p) continue;
    const rivals=m.offers.filter(o=>o.pid===pid && rivalStillValid(run,o,p)).sort((a,b)=>b.price-a.price || a.teamId.localeCompare(b.teamId));
    const top=rivals[0];
    if (user?.pid===pid && (!top || user.price>=top.price)) {
      const q=bidQuote(run,pid,user.premium,user.cutId);
      if (q.ok && q.price===user.price && withinRevealedBid(run,pid,()=>signPlayer(run,p,{market:true,roundSettlement:true,cutId:user.cutId,summerPremium:user.premium})).ok) {
        winners.push({pid,cn:p.cn,teamId:'me',teamName:run.team?.name||'本队',price:q.price,cut:q.cut?.cn||null});
        continue;
      }
    }
    if (top) {
      if(usesOfficialMarket(run)){
        if(officialMarketSigning(run,top.teamId,p,{seat:top.seat,price:top.price,season:m.year}).ok)
          winners.push({pid,cn:p.cn,teamId:top.teamId,teamName:teamName(run,top.teamId),price:top.price});
        continue;
      }
      const entry={...p,r:{...p.r},salary:top.price,price:top.price,contract:2,market:true,summerTeam:top.teamId,
        summerSeat:top.seat,summerStart:m.year,summerEnd:m.year+1};
      // 浏览和冻结报价不生成全联盟资产库；第一次实际签约才开既有权属账。
      const rosters=run.league.aiRosters?.[top.teamId] ? run.league.aiRosters : ensureLeagueRosters(run);
      rosters[top.teamId].push(entry);
      run.offseason.fa=run.offseason.fa.filter(q=>q.id!==pid);
      winners.push({pid,cn:p.cn,teamId:top.teamId,teamName:teamName(run,top.teamId),price:top.price});
    }
  }
  const got = user && winners.find(w=>w.pid===user.pid);
  m.log.push({round,choice:user && {pid:user.pid,price:user.price,cn:user.cn},
    outcome:!user?'skip':got?.teamId==='me'?'signed':got?'outbid':'unavailable',winners});
  m.round++; m.offers=m.round===2?interestBoard(run):[];
  recomputeCap(run);
  return {ok:true,log:m.log.at(-1)};
}
