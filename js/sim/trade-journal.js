// 成交凭证只写实际玩家交易，不从会在换季时清空的额度流水倒推。
import { playerTradeValue, pickTradeValue } from './market.js';
import { publicPickMarket } from './public-pick-market.js';
const cents = n => Math.round(n * 100) / 100;

/** 净交换与 AI 门槛是两件事，accepted 以未四舍五入的正式评估结果为准。 */
export function tradeBalance(evaluation) {
  const e = evaluation || {};
  const number = k => Number.isFinite(e[k]) ? e[k] : null;
  const outValue = number('outValue'), inValue = number('inValue'), ask = number('ask');
  return { outValue, inValue, ask, gap: number('gap'),
    netDifference: outValue != null && inValue != null ? cents(outValue - inValue) : null,
    askDifference: outValue != null && ask != null ? cents(outValue - ask) : null,
    accepted: e.accepted === true };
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
export function tradeJournal(run) { return Array.isArray(run?.tradeJournal) ? structuredClone(run.tradeJournal).reverse() : []; }
