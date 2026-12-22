// 交易市场名单是持久资产；历史对手模板与不同球队的不同版本不受影响。
import { personIdOf } from '../data/player-editions.js';

export function removeFromTradeRosters(run, ids) {
  const removed = new Set(ids);
  for (const [teamId, roster] of Object.entries(run.league?.aiRosters || {})) {
    if (Array.isArray(roster) && roster.some((p) => removed.has(p.id))) {
      run.league.aiRosters[teamId] = roster.filter((p) => !removed.has(p.id));
    }
  }
}

/** 旧档里同卡重复归属时，玩家已签合同优先；否则优先实际成交记录，再按稳定名单顺序。 */
export function repairTradeRosterOwnership(run) {
  const rosters = run.league?.aiRosters || {};
  removeFromTradeRosters(run, [...(run.roster || []).map((p) => p.id), ...(run.retiredIds || [])]);
  const preferred = new Map();
  for (const tx of run.trades?.history || []) {
    if (!tx.teamId) continue;
    for (const id of tx.outIds || []) preferred.set(id, tx.teamId);
    for (const id of tx.inIds || []) preferred.delete(id);
  }
  const owner = new Map();
  for (const [teamId, list] of Object.entries(rosters)) {
    if (!Array.isArray(list)) continue;
    for (const p of list) if (!owner.has(p.id) || preferred.get(p.id) === teamId) owner.set(p.id, teamId);
  }
  for (const [teamId, list] of Object.entries(rosters)) {
    if (!Array.isArray(list)) continue;
    const persons = new Set();
    const kept = list.filter((p) => {
      const person = personIdOf(p);
      if (owner.get(p.id) !== teamId || persons.has(person)) return false;
      persons.add(person);
      return true;
    });
    if (kept.length !== list.length) rosters[teamId] = kept;
  }
}
