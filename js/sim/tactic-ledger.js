// 攻防账本：每节、每场按“我方当前进攻/防守战术”累计球权结果。
// 只做记账，不抽随机数，不改比赛结果；临场和快进共用。

function emptyRow() {
  return { poss: 0, fga: 0, tpa: 0, tpm: 0, pts: 0, to: 0, starPts: 0, oppStarPts: 0 };
}

export function resetTacticLedger(game) {
  game.tacticLedger = { off: {}, def: {}, starName: '' };
  game.quarterTacticLedger = { off: {}, def: {}, starName: '' };
  return game.tacticLedger;
}

export function resetQuarterLedger(game) {
  game.quarterTacticLedger = { off: {}, def: {}, starName: '' };
  return game.quarterTacticLedger;
}

function ensureBucket(ledger, kind, id) {
  ledger[kind] = ledger[kind] || {};
  ledger[kind][id] = ledger[kind][id] || emptyRow();
  return ledger[kind][id];
}

function ensureLedger(game, kind, id) {
  if (!game.tacticLedger) resetTacticLedger(game);
  if (!game.quarterTacticLedger) game.quarterTacticLedger = { off: {}, def: {}, starName: '' };
  return ensureBucket(game.tacticLedger, kind, id);
}

function starNameOf(game) {
  const them = game.rosters?.them || [];
  const star = them.length ? them.reduce((a, b) => ((b.r?.off || 0) > (a.r?.off || 0) ? b : a)) : null;
  return star?.cn || '';
}

function sideTotals(game, side) {
  const ps = game.rosters?.[side] || [];
  const box = game.box || {};
  const sum = (key) => ps.reduce((s, p) => s + (box[p.id]?.[key] || 0), 0);
  const star = ps.length ? ps.reduce((a, b) => ((b.r?.off || 0) > (a.r?.off || 0) ? b : a)) : null;
  return {
    pts: sum('pts'), fga: sum('fga'), tpa: sum('tpa'), tpm: sum('tpm'), to: sum('to'),
    starPts: star ? (box[star.id]?.pts || 0) : 0,
  };
}

function ensureStarNames(ledger, game) {
  if (ledger.starName === '') ledger.starName = starNameOf(game);
}

// 每个球权前拍一次我方进攻/防守战术与对手核心的分数，结束后用差值记入对应战术。
export function tacticSnapshot(game, side) {
  if (!game?.tactics?.us || !game?.box || !game?.rosters) return null;
  const us = sideTotals(game, 'us');
  const them = sideTotals(game, 'them');
  return {
    off: game.tactics.us.off,
    def: game.tactics.us.def,
    pts: us.pts,
    fga: us.fga,
    tpa: us.tpa,
    tpm: us.tpm,
    to: us.to,
    starPts: us.starPts,
    oppPts: them.pts,
    oppFga: them.fga,
    oppTpa: them.tpa,
    oppTpm: them.tpm,
    oppTo: them.to,
    oppStarPts: them.starPts,
  };
}

function addDelta(row, before, after, key, field) {
  const v = (after[field] || 0) - (before[field] || 0);
  if (v) row[key] += v;
}

export function recordTacticPossession(game, side, before) {
  if (!before || !game?.tactics?.us) return;
  const after = tacticSnapshot(game);
  if (!after) return;
  const off = side === 'us';
  const kind = off ? 'off' : 'def';
  const tacticId = off ? before.off : before.def;
  const ledger = ensureLedger(game, kind, tacticId);
  ensureStarNames(ledger, game);
  const quarter = ensureBucket(game.quarterTacticLedger, kind, tacticId);
  ensureStarNames(game.quarterTacticLedger, game);
  const pre = off
    ? { fga: before.fga, tpa: before.tpa, tpm: before.tpm, pts: before.pts, to: before.to, starPts: before.starPts }
    : { fga: before.oppFga, tpa: before.oppTpa, tpm: before.oppTpm, pts: before.oppPts, to: before.oppTo, oppStarPts: before.oppStarPts };
  const post = off
    ? { fga: after.fga, tpa: after.tpa, tpm: after.tpm, pts: after.pts, to: after.to, starPts: after.starPts }
    : { fga: after.oppFga, tpa: after.oppTpa, tpm: after.oppTpm, pts: after.oppPts, to: after.oppTo, oppStarPts: after.oppStarPts };
  for (const row of [ledger, quarter]) {
    row.poss++;
    for (const key of Object.keys(pre)) {
      const v = (post[key] || 0) - (pre[key] || 0);
      if (v) row[key] += v;
    }
  }
}

export function tacticLedgerOf(game) {
  return game?.tacticLedger ? JSON.parse(JSON.stringify(game.tacticLedger)) : null;
}

// 生成可读的攻防账文本行；lists 为 { off: OFF_TACTICS, def: DEF_TACTICS }。
export function tacticLedgerLines(ledger, lists, { limit = 2, minPoss = 1 } = {}) {
  if (!ledger) return [];
  const lines = [];
  const nameOf = (arr, id) => (arr || []).find((t) => t.id === id)?.short || (arr || []).find((t) => t.id === id)?.name || id;
  for (const kind of ['off', 'def']) {
    const rows = Object.entries(ledger[kind] || {})
      .filter(([, r]) => r.poss >= minPoss)
      .sort((a, b) => b[1].poss - a[1].poss)
      .slice(0, limit);
    for (const [id, r] of rows) {
      const tag = kind === 'off' ? '攻' : '守';
      const name = nameOf(lists?.[kind], id);
      const extra = kind === 'off'
        ? (r.starPts ? ` · 主攻 ${r.starPts} 分` : '')
        : (r.oppStarPts ? ` · 对手主攻 ${r.oppStarPts} 分` : '');
      lines.push(`${tag === '攻' ? '进攻' : '防守'} ${name}：${r.poss} 回合，${kind === 'off' ? '得' : '丢'} ${r.pts} 分，出手 ${r.fga}（三分 ${r.tpa} 中 ${r.tpm}），失误 ${r.to}${extra}`);
    }
  }
  return lines;
}
