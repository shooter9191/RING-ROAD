import { lookOf } from '../data/player-looks.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// 仅供普通动作取样。所有倍率以原骨架为 1，不参与模拟、移动速度或招牌技判定。
export function actionProfile(p, look = lookOf(p)) {
  const { off = 80, clutch = 80, phys = 80, play = 80, def = 80, reb = 80 } = p.r || {};
  const { signature: style, heightScale, build } = look;
  const big = p.pos === 'C' || p.pos === 'PF';
  const quick = style === 'quick';
  const high = style === 'highRelease';
  const weight = build - 0.95;
  return {
    style,
    // 出手速度 0.80–1.32、出手点 0.86–1.22、弧高 0.80–1.23。
    releaseSpeed: clamp(0.97 + (off - 80) * 0.004 + (clutch - 80) * 0.002
      + (quick ? 0.21 : 0) - (big ? 0.13 : 0), 0.8, 1.32),
    releaseHeight: clamp(heightScale + (high ? 0.09 : 0), 0.86, 1.22),
    arc: clamp(0.98 + (off - 80) * 0.005 + (quick || high ? 0.12 : style === 'power' ? -0.2 : 0), 0.8, 1.23),
    // 弹跳 0.65–1.38，落地屈膝 2–14 骨骼单位，冲刺首步 0.80–1.25。
    jumpK: clamp(1 + (phys - 88) * 0.033 - weight * 1.1, 0.65, 1.38),
    landSquat: clamp(5 + weight * 30, 2, 14),
    firstStep: clamp(1 + (phys - 85) * 0.012 + (play - 80) * 0.005, 0.8, 1.25),
    // 传球提前量和连续起跳能力 0–1，封盖伸展 0.80–1.30。
    passLead: clamp((play - 65) / 32, 0, 1),
    blockReach: clamp(heightScale + (def - 80) * 0.009, 0.8, 1.3),
    rebSecondJump: clamp((reb - 82) * 0.03 + (phys - 89) * 0.05 - weight, 0, 1),
  };
}
