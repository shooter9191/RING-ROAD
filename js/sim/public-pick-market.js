// 市场和签位卡只共享玩家在当下能看到的信息。不读取候选人、隐藏成长或尚未公开的签位。
import { simulateStandings } from '../state.js';

export function tradePickStandings(run) {
  const season = run.season;
  const rows = season?.standings?.length ? season.standings
    : season?.idx > 0 ? simulateStandings(run) : [];
  return new Map(rows.filter(({ w, l }) => Number.isInteger(w) && Number.isInteger(l) && w + l > 0)
    .map(({ id, w, l, seed }) => [id, {
      w, l, rank: Number.isInteger(seed) && seed > 0 ? seed : null, total: rows.length,
    }]));
}

export function publicPickMarket(run, standings = tradePickStandings(run)) {
  const off = run.offseason;
  const d = off?.draft;
  const night = d?.lotteryNight;
  const revealed = Math.max(0, Math.min(4, Number(night?.revealed) || 0));
  const numbers = new Map();
  // 仪式按 4→3→2→1 揭晓；严格只取已翻牌的下标，完成后才打开其余首轮/次轮。
  if (night && revealed) {
    const end = revealed === 4 ? night.firsts.length : 4;
    for (let i = 4 - revealed; i < end; i++) {
      const row = night.firsts[i];
      if (row?.number > 0) numbers.set(`1:${row.orig}`, row.number);
    }
  }
  if (d && (night ? revealed === 4 : d.complete || ['draft', 'fill', 'ready'].includes(off.step))) {
    const counts = { 1: 0, 2: 0 };
    for (const row of d.slots || []) {
      if (night && row.round === 1) continue;
      numbers.set(`${row.round}:${row.orig}`, ++counts[row.round]);
    }
  }
  return { season: run.seasonNo || 1, standings, draftYear: d?.year, numbers, revealed };
}
