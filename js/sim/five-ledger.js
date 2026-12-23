// 我方实际五人组。每组卡片只存一次；只在节次或五人变化时另起一段。
// 记录完整球权（前板续攻、罚球均包含其中），不改 RNG、战术、比分或轮换。
const validIds = ids => Array.isArray(ids) && ids.length === 5 && ids.every(id => typeof id === 'string' && id)
  && new Set(ids).size === 5;
const sameFive = (a, b) => a?.length === 5 && a.every(id => b.includes(id));

export function recordFivePossession(game, ids, side, scored) {
  if (!validIds(ids) || !['us','them'].includes(side) || !Number.isInteger(scored) || scored < 0) return;
  const ledger = game.fiveLedger ||= { units: [], stints: [] };
  let stint = ledger.stints.at(-1);
  if (!stint || stint.q !== game.q || !sameFive(ledger.units[stint.unit], ids)) {
    let unit = ledger.units.findIndex(row => sameFive(row, ids));
    if (unit < 0) unit = ledger.units.push([...ids]) - 1;
    stint = { q: game.q, unit, off: 0, def: 0, us: 0, them: 0 };
    ledger.stints.push(stint);
  }
  stint[side === 'us' ? 'off' : 'def']++;
  stint[side] += scored;
}

export function fiveLedgerRows(ledger, score) {
  if (!Array.isArray(ledger?.units) || !ledger.units.length || !ledger.units.every(validIds)
      || !Array.isArray(ledger.stints) || !ledger.stints.length) return null;
  const units = ledger.units.map((ids, i) => ({ ids, number:i + 1, off:0, def:0, us:0, them:0 }));
  const total = { us:0, them:0, off:0, def:0 };
  for (const stint of ledger.stints) {
    if (!Number.isInteger(stint?.unit) || !units[stint.unit] || !Number.isInteger(stint.q) || stint.q < 1) return null;
    for (const key of ['us','them','off','def']) {
      if (!Number.isInteger(stint[key]) || stint[key] < 0) return null;
      units[stint.unit][key] += stint[key]; total[key] += stint[key];
    }
  }
  // 旧档没有球权事实，不从总比分、首发或出场时间反推。不把不完整记录称为全场。
  if (score?.us !== total.us || score?.them !== total.them) return null;
  return { units, stints:ledger.stints, total };
}
