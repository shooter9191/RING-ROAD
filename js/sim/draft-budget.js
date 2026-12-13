// 只使用公开价格与签位，不读取球员真值，也不模拟下一手牌。
import { BANDS, MIN_PRICE, ROSTER_SIZE, slotRole } from '../state.js';

export function draftBudget(run, price = 0) {
  const next = run.roster.length + 1;
  const remaining = ROSTER_SIZE - next;
  const reserve = remaining * MIN_PRICE;
  // 底薪是签约硬限制。各档起价之和只是规划参考，真实报价会浮动。
  let target = 0;
  for (let i = next; i < ROSTER_SIZE; i++) {
    target += BANDS[slotRole(run, i)][0];
  }
  const after = run.cap - price;
  return {
    remaining, after, reserve, target,
    maxPrice: run.cap - reserve,
    average: remaining ? after / remaining : null,
    shortfall: Math.max(0, reserve - after),
  };
}
