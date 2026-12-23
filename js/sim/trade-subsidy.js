// Player-team cap relief belongs to a completed transfer, not the player's contract.
// Read the season's real receipts: no second ledger to drift on reload or clone.
const enabled = new WeakSet();
export const markSubsidyMode = run => enabled.add(run);
export const subsidyMode = run => enabled.has(run);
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
function receipts(run) {
  const used = new Set(), active = new Map();
  const log = run.league?.officialTransactions?.[run.seasonNo];
  if (allowed(run) && Array.isArray(log)) for (const e of log) {
    if (e.kind === 'trade') {
      for (const a of e.out || []) if (a.kind === 'player' && a.from === 'me') active.delete(a.id);
      for (const a of e.in || []) {
        if (a.kind !== 'player' || a.to !== 'me' || !Number.isSafeInteger(a.subsidy10) ||
            a.subsidy10 <= 0 || a.subsidy10 > a.salary10 || used.has(a.id)) continue;
        used.add(a.id); active.set(a.id, a.subsidy10);
      }
      for (const id of e.cuts || []) active.delete(id);
    } else if (e.from === 'me' && e.to !== 'me') active.delete(e.cardId);
  }
  return {used, active};
}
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
    const amount10 = salary10 - Math.round(salary10 * (100 - Math.round(rate * 100)) / 100);
    if (amount10 > 0) { grants.push({id:p.id,amount10}); used.add(p.id); }
  }
  let retained10=0, lost10=0;
  for (const p of r.roster) if (active.has(p.id)) {
    if (leaving.has(p.id)) lost10 += active.get(p.id); else retained10 += active.get(p.id);
  }
  const grant10 = grants.reduce((n,g)=>n+g.amount10,0);
  return {grants, grant10, lost10, subsidy10:retained10 + grant10};
}
