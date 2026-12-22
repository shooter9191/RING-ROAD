// 首攻发起时从真实的十个人确定夹击者、被放空的队友和出手归属。
// 弱侧站位与出球概率是战术设计值，并非历史包夹追踪数据。不会增加一次出手。
import { baseThreeTendency } from './shot-tendency.js';
import { POS_ORDER } from './ratings.js';

const order = (a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos);
export function trapCore(game, side, offense) {
  // 明确主防对位（或明确主攻指令）优先；换下后包夹在场最强进攻点。
  const designated = side === 'them' ? game.matchup?.oppId : game.clutch?.shooterId || game.focus;
  return offense.find(p => p.id === designated) || [...offense].sort((a, b) =>
    b.r.off - a.r.off || (b.stats?.ppg || 0) - (a.stats?.ppg || 0) || b.r.play - a.r.play ||
    String(a.id).localeCompare(String(b.id)))[0];
}
export function readTrap(game, side, off, def, first, rng) {
  const other = side === 'us' ? 'them' : 'us';
  // 部署夹击只针对核心首攻，不覆盖全队的常规防守，也不和手动「包夹」触发两次。
  // 电脑的隐藏计划已由 opponentTacticsFor 翻译为当节防守；它主动换防后不要把旧计划再强行套回。
  const lockCore = other === 'us' && game.plan?.id === 'lock-star';
  if ((game.tactics[other].def !== 'double' && !lockCore) || off.length < 2 || def.length < 2 || trapCore(game, side, off)?.id !== first.id) return null;
  const offense = [...off].sort(order), defense = [...def].sort(order);
  // 与球场按位置对位一致；点名主防则和原防守人交换任务，协防不能来自核心自己的防守人。
  const slot = offense.indexOf(first);
  const assigned = side === 'them' && game.matchup?.oppId === first.id ? defense.findIndex(p => p.id === game.matchup.usId) : -1;
  if (assigned >= 0) [defense[slot], defense[assigned]] = [defense[assigned], defense[slot]];
  const mates = offense.map((p, i) => ({ p, guard: defense[i] })).filter(m => m.p !== first && m.guard);
  if (!mates.length || !defense[slot]) return null;
  // 一人在弱侧拉开，另一人准备空切。谁的防守人离开，球就只能分给那个真实队友。
  const spacer = mates.slice().sort((a, b) => baseThreeTendency(b.p) - baseThreeTendency(a.p) || b.p.r.off - a.p.r.off)[0];
  const cutter = mates.filter(m => m !== spacer).sort((a, b) =>
    Number(['PF', 'C'].includes(b.p.pos)) - Number(['PF', 'C'].includes(a.p.pos)) || b.p.r.off - a.p.r.off)[0];
  // 外线扫荡和从底线补防都有机会，最擅长防守的协防者略更积极。
  const lane = !cutter || rng() < Math.max(0.40, Math.min(0.73, 0.57 + (spacer.guard.r.def - cutter.guard.r.def) * 0.006)) ? 'space' : 'cut';
  const { p, guard } = lane === 'space' ? spacer : cutter;
  const passChance = Math.max(0.23, Math.min(0.72, 0.42 + (first.r.play - 76) * 0.004 +
    ((first.stats?.apg || 3) - 3) * 0.012 - (game.tactics[side].off === 'iso' ? 0.13 : 0)));
  return { coreId: first.id, primaryId: defense[slot].id, helperId: guard.id, outletId: p.id, lane,
    decision: rng() < passChance ? 'pass' : 'hold' };
}
export function trapPrefix(trap, players) {
  const core = players.find(p => p.id === trap.coreId)?.cn || '持球人';
  const outlet = players.find(p => p.id === trap.outletId)?.cn || '队友';
  return trap.decision === 'pass' ? `${core} 遇包夹，分给弱侧${trap.lane === 'cut' ? '空切的' : '接应的'}${outlet}；` : `${core} 被包夹，选择自己打；`;
}
