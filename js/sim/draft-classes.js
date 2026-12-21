// 标准王朝始终提前锁两届；已有候选、能力、头像及姓名不按之后的状态重掷。
import { isRankedRun } from '../data/challenges.js';
import { makeRookieClass } from '../data/rookies.js';
import { personIdOf } from '../data/player-editions.js';
import { addRealRookies } from './real-rookie-draft.js';

export function ensureDraftClasses(run, lastSeason) {
  if (!run || !isRankedRun(run) || run.phase === 'legacy' || run.dynastyEnded) return false;
  const current = run.seasonNo || 1;
  const classes = run.draftClasses || (run.draftClasses = {});
  let changed = false;
  for (const year of Object.keys(classes)) {
    if (Number(year) > current && Number(year) <= lastSeason) continue;
    delete classes[year];
    changed = true;
  }
  // 正在选秀的旧档只有剩余候选，没有完整原池，不能凭空重造一届。
  const oldPending = run.offseason && !Array.isArray(classes[current + 1]);
  const first = current + (oldPending ? 2 : 1);
  for (let year = first; year <= Math.min(first + 1, lastSeason); year++) {
    if (Array.isArray(classes[year])) continue;
    const names = run.virtualNameMap || (run.virtualNameMap = {});
    const draftRun = { seed: run.seed, seasonNo: year - 1, virtualNameMap: names, roster: run.roster, retiredJerseys: run.retiredJerseys };
    // 真人在锁档生成这一刻就进名单，社媒情报与实际选秀池从此是同一份数据；
    // 已锁届别在上面 continue 跳过，旧存档的名单不改、不重抽。
    const reserved = new Set();
    for (const pool of Object.values(classes)) {
      for (const p of pool || []) if (p.realRookie) reserved.add(personIdOf(p));
    }
    classes[year] = addRealRookies(run, makeRookieClass(draftRun, 40), year, lastSeason, reserved).rookies;
    changed = true;
  }
  return changed;
}
