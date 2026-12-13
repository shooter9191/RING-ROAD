// 球员头像元素：有官方头像用照片（透明 cutout），没有就用球衣艺术兜底。
// 用法：playerFace(p, { cls: 'rc-face', num: true })
import { el } from './dom.js';
import { PLAYER_PHOTOS } from '../data/player-photos.js';
import { jerseySvg } from './cards.js';

export function hasPhoto(p) {
  return Boolean(p && PLAYER_PHOTOS[p.id]);
}

/**
 * 一个「脸」元素：
 * - 有照片：<img> 透明 cutout，底部对齐
 * - 没照片：球衣 SVG 艺术图（和以前一样）
 * - 角标：球衣号（可选，默认开）
 */
export function playerFace(p, { cls = '', num = true, lazy = true } = {}) {
  const box = el('div.face' + (cls ? '.' + cls : ''));
  const src = p && PLAYER_PHOTOS[p.id];
  if (src) {
    box.classList.add('has-photo');
    const img = el('img', { src, alt: `${p.cn} 头像` });
    if (lazy) img.loading = 'lazy';
    img.decoding = 'async';
    box.append(img);
  } else {
    box.classList.add('is-art');
    box.innerHTML = jerseySvg(p?.num ?? 0);
  }
  if (num && p && p.num != null) box.append(el('span.face-num', { text: String(p.num) }));
  return box;
}
