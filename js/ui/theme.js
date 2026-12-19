// 队伍配色接管主题：进局后把「琥珀金」这套强调色换成球队主色，回标题恢复金色。
// 所有界面都读 --amber / --amber2 / --amber-dim，所以只要改这三个变量，按钮、数据条、
// 选中态、进度条、比分牌会一起跟着变——这就是「这是我的球队」那层视觉。
// 计算链始终用十六进制。球衣绘图的 lighten/darken 输出 rgb()，不能再当 hex 读取。
import { paletteOf } from '../data/chain-rewards.js';

function mix(hex, target, amount) {
  const rgb = hexToRgb(hex);
  return '#' + Object.values(rgb).map((c) =>
    Math.round(c + (target - c) * amount).toString(16).padStart(2, '0')
  ).join('');
}

const GOLD = { main: '#f2b23c', light: '#ffd27a', dim: 'rgba(242,178,60,.16)' };

function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

function lum(hex) {
  const c = hexToRgb(hex);
  if (!c) return 0.5;
  const f = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

/** 把队色校正成「能在深色底上做强调色」的亮度范围 */
function normalize(hex) {
  let c = hexToRgb(hex);
  if (!c) return GOLD.main;
  let out = hex;
  for (let i = 0; i < 8; i++) {
    const L = lum(out);
    if (L < 0.32) out = mix(out, 255, 0.14);        // 太暗（藏青、深红）提亮
    else if (L > 0.72) out = mix(out, 0, 0.16);    // 太亮（白、浅黄）压暗
    else break;
  }
  return out;
}

function rgba(hex, a) {
  const c = hexToRgb(hex);
  if (!c) return `rgba(242,178,60,${a})`;
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}

function setVars(main, light, dim) {
  const root = document.documentElement;
  root.style.setProperty('--amber', main);
  root.style.setProperty('--amber2', light);
  root.style.setProperty('--amber-dim', dim);
  // 主色上的文字：亮色底用深字，暗色底用白字
  root.style.setProperty('--accent-ink', lum(main) > 0.42 ? '#14100a' : '#0d0f12');
  root.style.setProperty('--accent-glow', rgba(main, 0.5));
  // 夜场主题的主按钮/标题斜杠读 --rb-gold 系列，一并接管，否则按钮仍是金色。
  root.style.setProperty('--rb-gold', main);
  root.style.setProperty('--rb-gold-hi', light);
  root.style.setProperty('--rb-gold-deep', mix(main, 0, 0.25));
  root.style.setProperty('--rb-on-gold', lum(main) > 0.42 ? '#14100a' : '#ffffff');
  root.dataset.teamTheme = main === GOLD.main ? 'gold' : 'team';
}

/** 进局：用球队主色 */
export function applyTeamTheme(run) {
  try {
    const primary = paletteOf(run).primary;
    const root = document.documentElement;
    if (!primary) {
      root.style.removeProperty('--rb-team');
      root.style.removeProperty('--rb-team-soft');
      applyGoldTheme();
      return;
    }
    const main = normalize(primary);
    root.style.setProperty('--rb-team', main);
    root.style.setProperty('--rb-team-soft', rgba(main, 0.16));
    // 队色接管：按钮、数据条、选中态、进度条等强调色随主队颜色走。
    setVars(main, mix(main, 255, 0.35), rgba(main, 0.16));
    root.dataset.teamAccent = main === GOLD.main ? 'gold' : 'team';
  } catch (e) {
    document.documentElement.style.removeProperty('--rb-team');
    document.documentElement.style.removeProperty('--rb-team-soft');
    applyGoldTheme();
  }
}

/** 标题页 / 没有局时：恢复品牌金 */
export function applyGoldTheme() {
  setVars(GOLD.main, GOLD.light, GOLD.dim);
}
