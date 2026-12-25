import {durableOfficial} from './official-mode.js';
// Player-team cap relief belongs to a completed transfer, not the player's contract.
// Read the season's real receipts: no second ledger to drift on reload or clone.
const enabled = new WeakSet();
export const markSubsidyMode = run => enabled.add(run);
export const subsidyMode = run => durableOfficial(run)||enabled.has(run);
const allowed = r => !r.offseason && r.phase !== 'offseason';
export const subsidyRate = r => {
  const b = r.social?.buffs?.trade;
  return allowed(r) && b?.season === r.seasonNo && b.discount === 0.08 ? b.discount : 0;
};
export function subsidyBuffText(run, legacy, percent = 8) {
  if (!subsidyMode(run)) return legacy;
  return allowed(run) ? `流言回应：当季换入合同可获 ${percent}% 工资帽补贴，合同工资不变。离队或进入休赛期失效。`
    : '流言回应可以涨粉；上季交易补贴不带入休赛期。';
}
const reliefForSalary10 = n => n - Math.round(n * 92 / 100);
const malformed = '本季交易回执异常，暂不计补贴或办理交易。请返回标题，恢复最近一份正常备份。';
const amountOK = n => Number.isSafeInteger(n) && n>=0 && n<=Number.MAX_SAFE_INTEGER/100;
const record = x => !!x && typeof x==='object' && !Array.isArray(x);
function receipts(run) {
  const used = new Set(), active = new Map(), original = new Map();
  const invalid = () => ({used:new Set(),active:new Map(),issue:malformed});
  const year = (run.seasonNo||1) + (allowed(run)?0:1);
  const logs=run.league?.officialTransactions;
  if(logs!=null && !record(logs))return invalid();
  if(!logs || !Object.hasOwn(logs,year))return {used,active};
  const log=logs[year];if(!Array.isArray(log))return invalid();
  for (const [i,e] of log.entries()) {
    if(!record(e)||typeof e.kind!=='string'||e.sequence!==i+1||e.season!==year)return invalid();
    if (e.kind === 'trade') {
      if(!Array.isArray(e.out)||!Array.isArray(e.in)||!Array.isArray(e.cuts)||
          e.out.concat(e.in).some(a=>!record(a)||typeof a.id!=='string'||!['player','pick'].includes(a.kind))||
          e.cuts.some(id=>typeof id!=='string'))return invalid();
      const rule=e.subsidyRule;
      if(rule!==undefined && (!record(rule)||rule.source!=='social-rumor'||rule.ratePct!==8||
          rule.beneficiary!=='me'||rule.season!==year||!allowed(run)))return invalid();
      if(e.out.some(a=>Object.hasOwn(a,'subsidy10')))return invalid();
      for (const a of e.out) if (a.kind === 'player' && a.from === 'me') active.delete(a.id);
      for (const a of e.in) {
        const hasCredit=Object.hasOwn(a,'subsidy10');
        if(!rule && !hasCredit)continue;
        if(!rule || e.from!=='me'||e.to!==e.teamId||typeof e.teamId!=='string'||e.teamId==='me'||
           a.from!==e.teamId||a.to!=='me')return invalid();
        if(a.kind==='pick'){if(hasCredit)return invalid();continue;}
        if(!amountOK(a.salary10))return invalid();
        const expected=(used.has(a.id)||e.cuts.includes(a.id))?0:reliefForSalary10(a.salary10);
        if(hasCredit ? !expected||a.subsidy10!==expected : expected>0)return invalid();
        if(hasCredit){used.add(a.id);active.set(a.id,expected);original.set(a.id,a);}
      }
      for (const id of e.cuts) active.delete(id);
    } else if (e.from === 'me' && e.to !== 'me') {
      if(typeof e.cardId!=='string')return invalid();
      active.delete(e.cardId);
    }
  }
  // A self-consistent but mispriced receipt must not outrank the transferred contract itself.
  for(const p of run.roster||[]) if(active.has(p.id)){
    const a=original.get(p.id),c=p.officialContract;
    if(!c||a.salary10!==c.salary10||a.salary10!==Math.round(p.price*10)||a.start!==c.start||a.end!==c.end||a.term!==c.term)return invalid();
  }
  return {used,active};
}
export const tradeReceiptIssue = r => receipts(r).issue || null;
export function activeTradeSubsidy10(r, players = r.roster || []) {
  const {active} = receipts(r);
  return [...new Set(players.map(p => p.id))].reduce((n,id) => n + (active.get(id) || 0), 0);
}
export function quoteTradeSubsidy(r, incoming, outgoing, cuts) {
  const {used,active} = receipts(r), rate = subsidyRate(r), grants = [];
  const leaving = new Set([...outgoing,...cuts].map(p=>p.id));
  for (const p of incoming) {
    if (!rate || leaving.has(p.id) || used.has(p.id)) continue;
    const salary10 = p.officialContract?.salary10;
    if (!Number.isSafeInteger(salary10) || salary10 <= 0) continue;
    const amount10 = reliefForSalary10(salary10);
    if (amount10 > 0) { grants.push({id:p.id,amount10}); used.add(p.id); }
  }
  let retained10=0, lost10=0;
  for (const p of r.roster) if (active.has(p.id)) {
    if (leaving.has(p.id)) lost10 += active.get(p.id); else retained10 += active.get(p.id);
  }
  const grant10 = grants.reduce((n,g)=>n+g.amount10,0);
  return {grants, grant10, lost10, subsidy10:retained10 + grant10};
}
