// 链上外观落到 DOM：当前篮球皮肤 + 当前球队皮肤的球场滤镜标记。
// 只影响画面；不参与任何比赛/经营数值。
import { loadChain, activeSkin, ballColorsOf } from '../data/chain-rewards.js';
import { setBallSkin } from './court-pixel.js';

export function applyChainLook(enabled = true) {
  try { setBallSkin(ballColorsOf(loadChain())); } catch (e) { /* 画布不可用也不影响页面 */ }
  if (typeof document === 'undefined') return;
  const skin = enabled ? activeSkin(loadChain()) : null;
  if (skin) {
    document.body.dataset.chainSkin = skin.overlay;
    document.documentElement.style.setProperty('--chain-ring', skin.palette.primary);
  } else {
    delete document.body.dataset.chainSkin;
    document.documentElement.style.removeProperty('--chain-ring');
  }
}
