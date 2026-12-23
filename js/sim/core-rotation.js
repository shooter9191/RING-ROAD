// 明确布置才改变轮换；旧档没有方案，仍按原有体能换人。轮换只换人，不改数值、伤病或随机流。
import { positionsOf } from './ratings.js';

export const CORE_MODES = ['together', 'stagger'];
const usable = p => p && !p.injury && !p.injured && !p.resting;
const attack = p => (p.r?.off || 0) + 0.45 * (p.stats?.ppg || 0) + 0.18 * (p.r?.play || 0);
export function coreOptions(starters = []) {
  return starters.filter(usable).slice().sort((a, b) => attack(b) - attack(a) || String(a.id).localeCompare(String(b.id)));
}
export function hasCoreBench(mode, bench) {
  return bench.filter(usable).length >= (mode === 'together' ? 2 : 1);
}
export function validCorePlan(plan, starters) {
  if (!plan || !CORE_MODES.includes(plan.mode) || !Array.isArray(plan.ids) || plan.ids.length !== 2) return null;
  const [a, b] = plan.ids;
  if (a === b || ![a, b].every(id => starters.some(p => p.id === id && usable(p)))) return null;
  return { mode: plan.mode, ids: [a, b] };
}

export function setCorePlan(game, plan) {
  const starters = game.rosters.us.filter(p => game.rotationStarters.includes(p.id));
  const bench = game.rosters.us.filter(p => !game.rotationStarters.includes(p.id));
  const next = hasCoreBench(plan?.mode, bench) ? validCorePlan(plan, starters) : null;
  if (JSON.stringify(next) === JSON.stringify(game.coreRotation?.plan || null)) return;
  game.coreRotation = next ? { plan: next, phase: null, total: 0, both: 0, solo: 0, none: 0 } : null;
}

// 一节两人各约 9 分钟；一起打则同休 3 分钟，错峰则各休不同的 3 分钟。
// 开局和收官都允许同场。第二、四节调换先后；加时不照搬常规节的休息表。
function desiredCore(game, plan) {
  const [first, second] = game.q % 2 ? plan.ids : [...plan.ids].reverse();
  if (game.q > 4 || game.clock > 480 || game.clock <= 120) return [first, second];
  if (game.clock > 300) return plan.mode === 'stagger' ? [first] : [first, second];
  return plan.mode === 'stagger' ? [second] : [];
}

const fits = (a, b) => positionsOf(a).some(pos => positionsOf(b).includes(pos));
export function applyCoreWindow(game, swap) {
  const schedule = game.coreRotation;
  if (!schedule) return;
  const all = game.rosters.us, ids = game.onCourt.us;
  const by = id => all.find(p => p.id === id);
  const plan = schedule.plan;
  if (plan.ids.some(id => game.box?.[id]?.pf >= 6)) return; // 六犯的大核不能再按双核计划回场。
  // 伤员、交易失效 ID 不拿其他球员偷偷顶替，也不硬派上场。
  if (!plan.ids.every(id => usable(by(id)))) { game.coreRotation = null; return; }
  const want = desiredCore(game, plan);
  const phase = game.q + ':' + want.join(',');
  if (phase === schedule.phase) return; // 手动换人不会在同一时段下一球又被换回去
  schedule.phase = phase;
  const core = new Set(plan.ids);
  const rankFit = (a, b, p) => Number(fits(b, p)) - Number(fits(a, p));
  // 先让该带队的人回来。优先回自己的场上席位；同位置交接也可以直接对换。
  for (const id of want) {
    if (ids.includes(id)) continue;
    const incoming = by(id);
    const slot = game.rotationStarters.indexOf(id);
    const choices = ids.map(by).filter(p => p && !want.includes(p.id));
    choices.sort((a, b) => Number(ids.indexOf(b.id) === slot) - Number(ids.indexOf(a.id) === slot) ||
      Number(core.has(b.id)) - Number(core.has(a.id)) ||
      rankFit(a, b, incoming) || game.state[a.id].stamina - game.state[b.id].stamina);
    if (choices.length) swap(game, 'us', choices[0].id, id);
  }
  for (const id of plan.ids) {
    if (want.includes(id) || !ids.includes(id)) continue;
    const out = by(id);
    const choices = all.filter(p => usable(p) && !core.has(p.id) && !ids.includes(p.id) && !(game.box?.[p.id]?.pf >= 6));
    choices.sort((a, b) => rankFit(a, b, out) || game.state[b.id].stamina - game.state[a.id].stamina || attack(b) - attack(a));
    if (choices.length) swap(game, 'us', id, choices[0].id);
  }
}

export function countCorePossession(game, side) {
  const rot = game.coreRotation;
  if (!rot || side !== 'us') return;
  const n = rot.plan.ids.filter(id => game.onCourt.us.includes(id)).length;
  rot.total++;
  rot[n === 2 ? 'both' : n === 1 ? 'solo' : 'none']++;
}
