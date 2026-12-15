/**
 * 立绘骨架：每位球员一张「部件表」，按骨骼切成 7 块（头 / 躯干 / 上臂 / 前臂连手 /
 * 大腿 / 小腿连袜 / 球鞋），运行时跟着 jointsOf() 解出来的关节摆，动作和原来的骨骼小人
 * 完全同一套，所以跑、跳、投篮、扣篮的过渡都是连续的。
 *
 * box = [x, y, w, h]：部件在部件表里的位置。新增球员：tools/rig-slice.py <id> 跑一下，
 * 再把生成的这一段补进来。
 */
export const RIG_ATLAS = 'assets/rigs';
export const PLAYER_RIG = {
  p074: {
    head: [23, 66, 85, 136],
    jersey: [136, 62, 106, 159],
    shorts: [268, 72, 112, 132],
    ua: [387, 52, 91, 191],
    fa: [38, 260, 57, 196],
    thigh: [152, 270, 75, 189],
    shin: [286, 273, 94, 186],
    shoe: [387, 314, 111, 103],
  },
  p099: {
    head: [24, 69, 84, 133],
    jersey: [136, 63, 106, 157],
    shorts: [268, 73, 113, 131],
    ua: [387, 54, 89, 189],
    fa: [38, 260, 57, 195],
    thigh: [152, 270, 75, 188],
    shin: [286, 273, 95, 184],
    shoe: [387, 314, 109, 102],
  },
  p100: {
    head: [24, 67, 84, 133],
    jersey: [136, 62, 105, 157],
    shorts: [268, 72, 113, 131],
    ua: [387, 53, 89, 188],
    fa: [39, 259, 57, 197],
    thigh: [152, 269, 75, 190],
    shin: [286, 272, 95, 185],
    shoe: [387, 330, 107, 83],
  },
  p127: {
    head: [25, 67, 82, 134],
    jersey: [136, 62, 106, 158],
    shorts: [268, 72, 113, 132],
    ua: [387, 53, 89, 189],
    fa: [39, 259, 57, 196],
    thigh: [152, 269, 75, 188],
    shin: [286, 272, 95, 185],
    shoe: [387, 327, 108, 82],
  },
  p075: {
    head: [26, 68, 82, 131],
    jersey: [136, 64, 106, 156],
    shorts: [268, 74, 113, 130],
    ua: [415, 54, 61, 188],
    fa: [39, 260, 57, 195],
    thigh: [152, 269, 75, 187],
    shin: [285, 273, 95, 183],
    shoe: [387, 313, 108, 101],
  },
};

const cache = new Map();

/** 取一名球员的部件表；没登记或还没加载完就返回 null，交给矢量小人兜底 */
export function rigImage(id) {
  if (!PLAYER_RIG[id] || typeof Image === 'undefined') return null;
  let img = cache.get(id);
  if (!img) {
    img = new Image();
    img.src = `${RIG_ATLAS}/${id}.png`;
    cache.set(id, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** 开赛前热一遍，免得第一次上场闪白 */
export function preloadRigs() {
  if (typeof Image === 'undefined') return;
  for (const id of Object.keys(PLAYER_RIG)) rigImage(id);
}
