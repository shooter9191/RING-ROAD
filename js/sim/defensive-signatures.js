// 真实在场者竞争一次防守招牌，不用名单下标决定谁被跳过，也不抽新的随机数。
import { signatureOf } from '../data/signatures.js';

export const STEAL_KEYS = new Set(['glove', 'draymond_cmd', 'pippen_lock']);

export function pressureBonus(defense, pressing) {
  // 既有的团队逼失误倾向；多人同场只取其中最高的一项，不叠加。
  let bonus = 0;
  for (const p of defense) {
    const key = signatureOf(p)?.key;
    if (key === 'draymond_cmd' || (key === 'glove' && pressing)) return 0.025;
    if (key === 'pippen_lock') bonus = 0.02;
  }
  return bonus;
}

const CONTEST = {
  kawhi_lock:   { cut: 0.05, cap: 2 },
  russell_wall: { cut: 0.05, cap: 2 },
  howard_beast: { cut: 0.04, cap: 2 },
  wemby_block:  { cut: 0.02, cap: 2 },
  butler_hard:  { cut: 0.04, cap: 1 }, // 和巴特勒进攻端共用
};

export function pickShotContest(game, attackSide, defense, shooter, isThree, inside) {
  const star = shooter.r.off > 88;
  // 轮到防守方的第几次防守，而非双方合计球权；合计奇偶总会偏向同一队。
  const even = (game.possession[attackSide] % 2) === 0;
  const assigned = attackSide === 'them' && game.matchup?.oppId === shooter.id ? game.matchup.usId : null;
  let best = null;
  let high = -1;
  for (const player of defense) {
    const sig = signatureOf(player);
    const rule = CONTEST[sig?.key];
    if (!rule || (game.sigCount?.[player.id] || 0) >= rule.cap) continue;
    let rank;
    switch (sig.key) {
      case 'kawhi_lock':
        if (!star) continue;
        rank = inside ? 2 : 6;
        break;
      case 'russell_wall':
        if (!star || game.q < 4 || isThree) continue;
        rank = inside ? 6 : 2;
        break;
      case 'howard_beast':
        if (!even || !inside) continue;
        rank = 5;
        break;
      case 'wemby_block':
        if (!even) continue;
        rank = isThree ? 5 : 3;
        break;
      case 'butler_hard':
        if (!even || game.q < 4) continue;
        rank = inside ? 1 : 4;
        break;
    }
    if (player.id === assigned) rank += 10;
    // 平分时用稳定卡标识，不是名单中第一个人。
    const key = player.sourceId || player.personId || player.id;
    if (rank > high || (rank === high && (key < best.key || (key === best.key && player.id < best.player.id)))) {
      best = { player, sig, cut: rule.cut, cap: rule.cap, key };
      high = rank;
    }
  }
  return best;
}
