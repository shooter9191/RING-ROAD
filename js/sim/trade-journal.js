// 成交凭证只写实际玩家交易，不从会在换季时清空的额度流水倒推。
import { playerTradeValue, pickTradeValue } from './market.js';
import { publicPickMarket } from './public-pick-market.js';
const cents = n => Math.round(n * 100) / 100;

/** 净交换与 AI 门槛是两件事，accepted 以未四舍五入的正式评估结果为准。 */
export function tradeBalance(evaluation) {
  const e = evaluation || {};
  const number = k => Number.isFinite(e[k]) ? e[k] : null;
  const outValue = number('outValue'), inValue = number('inValue'), ask = number('ask');
  const raw=[e.rawValue?.outValue,e.rawValue?.inValue,e.rawValue?.ask].every(Number.isFinite)?e.rawValue:e;
  return { outValue, inValue, ask, gap: number('gap'),
    netDifference: outValue != null && inValue != null ? cents(raw.outValue - raw.inValue) : null,
    askDifference: outValue != null && ask != null ? cents(raw.outValue - raw.ask) : null,
    accepted: e.accepted === true };
}
// Only committed bilateral receipts, unchanged across later valuation, cap, or roster changes.
function validReceipt(e,year,i){
 if(e?.kind!=='trade'||e.season!==year||e.sequence!==i+1||e.from!=='me'||typeof e.teamId!=='string'||e.teamId==='me'||e.to!==e.teamId)return false;
 const assets=(xs,from,to)=>Array.isArray(xs)&&xs.length>0&&xs.every(a=>a&&typeof a.id==='string'&&a.from===from&&a.to===to&&
  (a.kind==='pick'?Number.isInteger(a.year)&&[1,2].includes(a.round):a.kind==='player'&&typeof a.cn==='string'&&
  Number.isSafeInteger(a.salary10)&&a.salary10>=0&&Number.isInteger(a.remaining)&&a.remaining>0));
 return assets(e.out,'me',e.teamId)&&assets(e.in,e.teamId,'me');
}
export function officialDeskHistory(run){
 return Object.entries(run.league?.officialTransactions||{}).sort(([a],[b])=>Number(b)-Number(a)).flatMap(([key,entries])=>
  Array.isArray(entries)?entries.filter((e,i)=>validReceipt(e,Number(key),i))
   .slice().reverse().map(e=>({...e,balance:tradeBalance(e.balance),seasonNo:e.seasonNo??null})):[]);
}
export function captureTradeReceipt(run, e) {
  const valueMarket = e.inPicks.length || e.outPicks.length ? publicPickMarket(run) : null;
  const snapshot = (players,picks,owner) => [
    ...players.map(p=>({ kind:'player', owner, id:p.id, cn:p.cn, pos:p.pos,
      overall:p.overall ?? null, value:cents(playerTradeValue(p)) })),
    ...picks.map(p=>({ kind:'pick', owner, id:p.id, orig:p.orig, year:p.year, round:p.round,
      value:cents(pickTradeValue(p,valueMarket)) })),
  ];
  return { schema:1, seasonNo:run.seasonNo || 1, phase:run.phase, gameIndex:run.season?.idx ?? null,
    teamId:e.teamId, teamName:e.team?.cn ?? e.team?.name ?? e.teamId,
    myTeamName:([run.team?.city,run.team?.name].filter(Boolean).join('') || '本队'),
    out:snapshot(e.outPlayers,e.outPicks,'me'), in:snapshot(e.inPlayers,e.inPicks,e.teamId),
    cuts:e.cutPlayers.map(p=>({id:p.id,cn:p.cn})), balance:tradeBalance(e) };
}
export function recordTradeReceipt(run, receipt) {
  if (!Array.isArray(run.tradeJournal)) run.tradeJournal=[];
  run.tradeJournal.push(receipt);
}
// Official roster transfers also keep a compact internal journal (schema:1) for
// migration/integrity, but their display source is league.officialTransactions.
// Only full legacy receipts may be rendered here; never alter the saved array.
function validLegacyTradeReceipt(e) {
  if(e?.schema!==1 || !Number.isInteger(e.seasonNo) || e.seasonNo<1
    || !['season','offseason'].includes(e.phase) || typeof e.teamId!=='string' || e.teamId==='me'
    || typeof e.teamName!=='string' || typeof e.myTeamName!=='string')return false;
  const assets=(xs,owner)=>Array.isArray(xs)&&xs.length>0&&xs.every(a=>a&&typeof a.id==='string'
    && a.owner===owner && Number.isFinite(a.value) && (a.kind==='player'?typeof a.cn==='string'
      :a.kind==='pick'&&typeof a.orig==='string'&&Number.isInteger(a.year)&&[1,2].includes(a.round)));
  return assets(e.out,'me')&&assets(e.in,e.teamId)
    && Array.isArray(e.cuts)&&e.cuts.every(c=>c&&typeof c.id==='string'&&typeof c.cn==='string')
    && e.balance?.accepted===true&&['outValue','inValue','ask','netDifference','askDifference'].every(k=>Number.isFinite(e.balance[k]));
}
export function tradeJournal(run) {
  return Array.isArray(run?.tradeJournal) ? structuredClone(run.tradeJournal.filter(validLegacyTradeReceipt)).reverse() : [];
}
