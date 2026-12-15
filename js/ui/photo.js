// 球员头像元素：有官方头像用照片（透明 cutout），没有就用比赛里那个像素小人。
// 用法：playerFace(p, { cls: 'rc-face', num: true, color: '#f2b23c' })
import { el } from './dom.js';
import { PLAYER_PHOTOS } from '../data/player-photos.js';
import { appearanceId } from '../data/player-looks.js';
import { jerseySvg } from './cards.js';
import { playerSprite } from './court-pixel.js';

export function hasPhoto(p) {
  return Boolean(p && PLAYER_PHOTOS[appearanceId(p)]);
}

let teamColor = '#f2b23c';
/** 没显式传 color 的地方（挑战、结果页之类）统一用球队主色 */
export function setSpriteColor(c) {
  if (c) teamColor = c;
}

// 各种头像框的像素边长：和 css/photos.css 里的尺寸一一对应，1:1 显示像素才干净
const BOXES = [
  [/chip/, 24, 'head'],
  [/pc-/, 48, 'head'],
  [/pd-/, 72, 'bust'],
  [/rc-/, 92, 'bust'],
  [/sc-/, 96, 'bust'],
];

/**
 * 一个「脸」元素：
 * - 有照片：<img> 透明 cutout，底部对齐
 * - 没照片：比赛里的像素小人（发型、胡子、护具、号码都对得上）
 * - 角标：球衣号（可选，默认开）
 */
export function playerFace(p, { cls = '', num = true, lazy = true, color } = {}) {
  const box = el('div.face' + (cls ? '.' + cls : ''));
  const src = p && PLAYER_PHOTOS[appearanceId(p)];
  if (src) {
    box.classList.add('has-photo');
    const img = el('img', { src, alt: `${p.cn} 头像` });
    if (lazy) img.loading = 'lazy';
    img.decoding = 'async';
    box.append(img);
  } else {
    const hit = BOXES.find(([re]) => re.test(cls));
    const c = color || teamColor;
    box.classList.add('is-sprite');
    box.style.setProperty('--team', c);
    try {
      box.append(playerSprite(p, { color: c, box: hit ? hit[1] : 64, mode: hit ? hit[2] : 'bust' }));
    } catch (err) {
      box.classList.remove('is-sprite');
      box.classList.add('is-art');
      box.innerHTML = jerseySvg(p?.num ?? 0);       // 极端情况下退回球衣图
    }
  }
  if (num && p && p.num != null) box.append(el('span.face-num', { text: String(p.num) }));
  return box;
}
