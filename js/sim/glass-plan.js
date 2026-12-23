// 仅改这一场。球员职责跟人走；不在场就不生效。没有布置时保留旧版的篮板与节奏。
import { clamp, rng } from '../ui/dom.js';
import { hashStr } from '../ui/hash.js';
import { PAIR_INTERVAL } from './pair-play.js';

export function setGlassRole(game, side, id, role) {
  if (!['us', 'them'].includes(side) || !game.onCourt[side].includes(id) || !['auto', 'crash', 'back'].includes(role)) return false;
  if (role === 'auto') {
    if (game.glassRoles?.[side]) delete game.glassRoles[side][id];
  } else {
    const roles = game.glassRoles ||= {};
    (roles[side] ||= {})[id] = role;
  }
  return true;
}

export function glassPlan(game, side, off) {
  const roles = game.glassRoles?.[side];
  if (!roles) return null;
  let crash = 0, back = 0, chance = 0, risk = 0;
  const weights = {};
  for (const p of off) {
    const role = roles[p.id];
    if (role === 'crash') {
      crash++; chance += clamp((p.r.reb - 35) / 1000, .02, .065);
      // 深入篮下就少一个退防人，有力量的锋线也不能既抢前板又免费守住转换。
      risk += .105; weights[p.id] = 2.2;
    } else if (role === 'back') {
      back++; chance -= clamp((p.r.reb - 30) / 900, .025, .075);
      risk -= clamp((p.r.def + p.r.phys - 55) / 950, .075, .15); weights[p.id] = 0;
    }
  }
  return crash || back ? { chance, risk, weights, allBack: back === off.length } : null;
}

export function glassReboundChance(base, plan) {
  return !plan ? base : plan.allBack ? 0 : clamp(base + plan.chance, .035, .55);
}

// 只由真实防守篮板发动；记下下一次球权，换节、暂停都丢弃。独立采样不消耗比赛随机流。
export function afterDefensiveBoard(game, attack, plan, rebounder, attempt) {
  if (!plan) return;
  const side = attack === 'us' ? 'them' : 'us';
  const fast = game.tactics[side].off === 'fast';
  const roll = rng(hashStr('glass:' + [game.seed, game.q, game.posCount, side, rebounder.id, attempt].join('|')))();
  const chance = clamp((fast ? .55 : .13) + plan.risk, 0, .95);
  const mode = roll < chance ? 'run' : fast ? 'set' : null;
  if (mode) game.glassOutlet = { side, q: game.q, pos: game.posCount + 1, mode, from: rebounder.id };
}

export function takeGlassOutlet(game, side) {
  const o = game.glassOutlet;
  if (!o) return null;
  delete game.glassOutlet;
  // 关键时刻点名战术优先，不能让上一次篮板推翻玩家刚选的打法。
  const pair = game.pairCall;
  const called = side === 'us' && pair?.quarter === game.q && pair.eligible % PAIR_INTERVAL === 0 &&
    [pair.handlerId,pair.partnerId].every(id=>game.onCourt.us.includes(id));
  return o.q === game.q && o.pos === game.posCount && o.side === side &&
    !(side === 'us' && game.clutch?.play) && !called ? o : null;
}

// 只记四个事实数，不存策略曲线；没有布置或旧战报没有观测时不补造零值。
export function glassSummary(game) {
  const us=game?.glassStats?.us, them=game?.glassStats?.them;
  if(!game?.glassUsed?.us || !us || !them) return null;
  const s={boards:us.boards,second:us.second,allowed:them.breaks,points:them.breakPoints};
  return Object.values(s).every(n=>Number.isInteger(n)&&n>=0)?s:null;
}

export const glassSummaryText = s => '本场前板 '+s.boards+' 个，二次进攻 '+s.second+
  ' 分；篮板布置下，对手打出转换 '+s.allowed+' 次、首攻得 '+s.points+' 分。';

export function recordGlass(game, side, boards, delta, outlet) {
  const all = game.glassStats ||= {};
  const row = all[side] ||= { boards: 0, second: 0, breaks: 0, breakPoints: 0 };
  row.boards += boards;
  if (boards) row.second += delta;
  if (outlet?.mode === 'run') {
    row.breaks++;
    // 转换的第一投投失，后续前板补投不冒记快攻分。
    if (!boards) row.breakPoints += delta;
  }
}
