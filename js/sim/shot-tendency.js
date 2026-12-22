// 普通回合先选两分或三分。这里不掷骰、不改准度、不参与五外门槛；点名挡拆仍服从实际指令。
import { EDITION_THREE_SHARE } from '../data/shot-mix-editions.js';

// 没有可靠样本时的游戏推演，不是伪造的历史统计。
// 列依次为无特征 / 明确射手 / 中投手 / 冲击篮筐。无球或防守标签本身不等于射手。
const BY_POSITION = {
  PG: [0.30, 0.50, 0.23, 0.18], SG: [0.32, 0.50, 0.25, 0.18],
  SF: [0.28, 0.44, 0.22, 0.16], PF: [0.16, 0.39, 0.14, 0.07],
  C:  [0.08, 0.34, 0.08, 0.04],
};

export function roleThreeTendency(p) {
  const style = (p.traits || []).join(' ');
  const [neutral, shooter, mid, rim] = BY_POSITION[p.pos] || BY_POSITION.SF;
  if (/三分|射手|超远射程|神射|空间内线|空间四号/.test(style)) return shooter + (/无球跑动|跑位接球/.test(style) ? 0.05 : 0);
  if (/中距离|中投|打板投篮|面框跳投|金鸡独立/.test(style)) return mid;
  if (/突破|指尖挑篮|空中作业|快下终结|低位|篮下|内线霸主|禁区|挡拆顺下|补篮|天勾/.test(style)) return rim;
  return neutral;
}

export function baseThreeTendency(p) {
  const role = roleThreeTendency(p);
  // 对手的 o0/o1 是临时席位；只用实际时期的 ID，不按名字或 personId 借用其他卡。
  const pct = EDITION_THREE_SHARE[p.sourceId || p.id];
  if (typeof pct !== 'number') return role;
  // 先取同季出手分布，再朝本卡打法轻推；校正最多 2 个百分点（不是联盟命中率校准）。
  const history = pct / 100;
  return history + Math.max(-0.02, Math.min(0.02, (role - history) * 0.10));
}

export function tacticalThreeTendency(base, bias) {
  // 同一句“多投三分”不是让奥尼尔和库里加同样多的远投。球队方向不变，低出手者反应更小。
  const response = Math.min(1, Math.max(0.05, base / 0.20));
  return Math.max(0.005, Math.min(0.82, base + bias * response));
}
