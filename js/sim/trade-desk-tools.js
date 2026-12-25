import { evaluateTrade, ownedPicks, tradeLimitReached } from './trade-market.js';
import { tradeBalance } from './trade-journal.js';
import { isPickExpired } from './draft-assets.js';
import { regularTradeWindow } from './market.js';
import {officialAssets,usesOfficialTrade,trialOfficialTrade} from './official-trade.js';
import {officialPayroll,officialRoster,publicFreeAgents} from './ai-contract-ledger.js';
import {seasonTeams} from '../data/teams.js';
import { ALL_PLAYERS, personIdOf } from '../data/player-editions.js';
import { overallOf } from './ratings.js';
export { tradeBalance };
const keys = ['outIds','inIds','outPickIds','inPickIds','cutIds'];
const signature = (run,p) => JSON.stringify([run.runId,run.seed,run.seasonNo,run.phase,run.season?.idx,p.teamId,...keys.map(k=>[...(p[k] || [])].sort())]);
const pickKey = (side,kind) => side + (kind==='pick' ? 'PickIds' : 'Ids');
const withAsset = (p,side,kind,id) => {
  const key=pickKey(side,kind);
  return {...p,[key]:[...(p[key] || []),id]};
};
const atDesk = (run) => !tradeLimitReached(run) && (run.phase==='offseason' || regularTradeWindow(run).open);
const priceOnly = q => q.teamId && q.reasons.every(s=>s==='对方认为筹码还不够');
const improvement = (before,after) => Math.abs(before.askDifference)-Math.abs(after.askDifference);
// 只可建议真实轮换的替补席或合法签，不从库存凭空造筹码。
function reserves(run,p,side,options) {
  if(side==='out') return run.lineup?.bench || [];
  return usesOfficialTrade(run)?officialRoster(run,p.teamId).filter(q=>q.seat>=5).map(q=>q.cardId):(options?.opponentBenchIds||[]);
}
function items(run,p,side,options){
  const teamId=side==='out'?'me':p.teamId, roster=side==='out'?run.roster:usesOfficialTrade(run)?officialAssets(run,p.teamId):run.league.aiRosters[p.teamId]||[];
  const bench=new Set(reserves(run,p,side,options));
  return [...ownedPicks(run,teamId).map(p=>({kind:'pick',id:p.id})),
    ...roster.filter(p=>bench.has(p.id)&&!p.locked).map(p=>({kind:'player',id:p.id}))];
}
function checkedCandidate(run,p,side,kind,id,before){
  if((p[pickKey(side,kind)]||[]).includes(id))return null;
  const proposal=withAsset(p,side,kind,id), q=evaluateTrade(run,proposal), after=tradeBalance(q);
  return q.ok && q.accepted && improvement(before,after)>0.005 ? {proposal,after} : null;
}
/** 小额补平，至多添加一项。估值、产权、人数、帽额、裁员与 AI 的最终判定均走原评估器。 */
export function suggestTradeSweetener(run,proposal,options={}) {
  if (!run || !proposal?.teamId) return null;
  // 市场会懒建名单、修复旧档；询价不可把这些副作用写回玩家的存档。
  const work=usesOfficialTrade(run)?trialOfficialTrade(run):structuredClone(run); if(!work||!atDesk(work))return null;
  const q=evaluateTrade(work,proposal), before=tradeBalance(q);
  if(!priceOnly(q) || !before.ask || !before.outValue || !before.inValue || !before.askDifference
    || Math.abs(before.askDifference)>Math.min(1.5,before.ask*.25)) return null;
  const side=q.accepted?'in':'out';
  let best=null;
  for(const {kind,id} of items(work,proposal,side,options)) {
    const choice=checkedCandidate(work,proposal,side,kind,id,before);
    if(choice && (!best || Math.abs(choice.after.askDifference)<Math.abs(best.after.askDifference))){
      best={teamId:proposal.teamId,side,kind,id,before,after:choice.after,stamp:signature(run,proposal)};
    }
  }
  return best;
}
export function applyTradeSweetener(run,proposal,s,options={}) {
  if(!s || !run || !proposal || s.teamId!==proposal.teamId || s.stamp!==signature(run,proposal))return null;
  if (s.kind==='pick' && Array.isArray(run.league?.picks)) {
    const asset=run.league.picks.find(p=>p.id===s.id);
    if(!asset || asset.owner!==(s.side==='out'?'me':s.teamId) || isPickExpired(run,asset))return null;
  }
  const current=suggestTradeSweetener(run,proposal,options);
  if(!current || current.id!==s.id || current.kind!==s.kind || current.side!==s.side)return null;
  return withAsset(proposal,s.side,s.kind,s.id);
}

const cards = new Map(ALL_PLAYERS.map(p=>[p.id,p]));
function legacyAsset(run,id) {
  const mine=run.roster?.find(p=>p.id===id);
  // 新秀归属以 person 权利为准，但只能指向该条权利实际的 card id。
  const rights=Object.values(run.league?.rookieRights || {});
  const right=rights.find(r=>r.player?.id===id);
  if(right && right.owner!=='draft')return {p:right.player,loc:right.owner};
  const base=cards.get(id);
  if((run.retiredIds || []).includes(id))return {p:base,loc:'retired'};
  if(mine)return {p:mine,loc:'me'};
  if(right || (base && run.league?.rookieRights?.[personIdOf(base)]))return {p:base,loc:null};
  for(const [owner,list] of Object.entries(run.league?.aiRosters || {})){
    const p=Array.isArray(list) && list.find(p=>p.id===id);if(p)return {p,loc:owner};
  }
  const fa=run.offseason?.fa?.find(p=>p.id===id);
  return {p:fa||base,loc:fa?'fa':null};
}
function exactAsset(run,id) {
  if(!usesOfficialTrade(run))return legacyAsset(run,id);
  if(!officialPayroll(run,seasonTeams(run)[0]?.id))return {p:null,loc:null};
  const mine=run.roster.find(p=>p.id===id);if(mine)return {p:mine,loc:'me'};
  for(const t of Object.values(run.league.contractLedger.teams)){
    const row=t.rows.find(q=>q.cardId===id);if(row)return {p:row.player,loc:t.id};
  }
  if(run.retiredIds?.includes(id))return {p:null,loc:'retired'};
  const fa=publicFreeAgents(run).find(p=>p.id===id);return {p:fa,loc:fa?'fa':null};
}
export function setTradeWatch(run,id,enabled){
  if(typeof id!=='string' || !id)return false;
  const old=Array.isArray(run?.tradeWatch)?run.tradeWatch:[];
  if(!enabled){if(run&&old.some(x=>x.id===id))run.tradeWatch=old.filter(x=>x.id!==id);return true;}
  if(!run)return false;
  if(old.some(x=>x.id===id))return true;
  const {p,loc}=exactAsset(run,id);
  if(!p || !loc || ['fa','retired','me','draft'].includes(loc))return false;
  run.tradeWatch=[...old,{id,cn:p.cn,pos:p.pos,overall:p.overall??overallOf(p.r),initialTeamId:loc}];return true;
}
export function tradeWatchlist(run){
  return (Array.isArray(run?.tradeWatch)?run.tradeWatch:[]).map(w=>{
    const {p,loc}=exactAsset(run,w.id);
    const status=loc==='me'?'own':loc==='retired'?'retired':loc==='fa'?'freeAgent':loc?'available':'unavailable';
    return {...w,cn:p?.cn??w.cn,pos:p?.pos??w.pos,overall:p?.overall??(p?.r?overallOf(p.r):w.overall),
      teamId:status==='available'?loc:null,status,moved:!!loc && loc!==w.initialTeamId};
  });
}
