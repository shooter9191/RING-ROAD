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
