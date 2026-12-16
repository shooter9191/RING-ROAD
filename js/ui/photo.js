// 球员头像元素：有官方头像用照片（透明 cutout），没有就用比赛里那个像素小人。
// 用法：playerFace(p, { cls: 'rc-face', num: true, color: '#f2b23c' })
import { el } from './dom.js';
import { PLAYER_PHOTOS } from '../data/player-photos.js';
import { virtualFace } from '../data/virtual-face.js';
import { appearanceId } from '../data/player-looks.js';
import { jerseySvg } from './cards.js';
import { playerSprite } from './court-pixel.js';

// 同一套素材用于名单、社媒和导出。按球员种子调整额头、面中、下颌比例及明暗。
export function portraitSource(p) {
  return p && (PLAYER_PHOTOS[appearanceId(p)] || virtualFace(p)?.src);
}

export function renderPortrait(p, img) {
  const face = virtualFace(p);
  if (!face) return img;
  const canvas = el('canvas.virtual-portrait', { width: 288, height: 288, role: 'img', 'aria-label': p.cn + ' 头像' });
  const ctx = canvas.getContext('2d');
  const seed = face.seed;
  if (seed & 1) { ctx.translate(288, 0); ctx.scale(-1, 1); }
  const eye = 106 + ((seed >>> 4) % 13);
  const lip = 163 + ((seed >>> 8) % 15);
  const width = 288 + ((seed >>> 16) % 26);
  const x = (288 - width) / 2;
  ctx.drawImage(img, 0, 0, 288, 112, x, 0, width, eye);
  ctx.drawImage(img, 0, 112, 288, 58, x, eye, width, lip - eye);
  ctx.drawImage(img, 0, 170, 288, 118, x, lip, width, 288 - lip);
  const light = ctx.createLinearGradient(0, 0, 288, 0);
  light.addColorStop(0, 'rgba(255,190,130,.10)');
  light.addColorStop(1, 'rgba(0,12,35,.15)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 288, 288);
  return canvas;
}

export function hasPhoto(p) {
  return Boolean(portraitSource(p));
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
  const virtual = virtualFace(p);
  const pixel = virtual && /chip/.test(cls);
  const src = pixel ? null : portraitSource(p);
  const c = color || teamColor;
  const sprite = () => {
    const hit = BOXES.find(([re]) => re.test(cls));
    box.classList.add('is-sprite');
    box.style.setProperty('--team', c);
    try {
      box.append(playerSprite(p, { color: c, box: hit?.[1] || 64, mode: hit?.[2] || 'bust' }));
    } catch {
      box.classList.add('is-art');
      box.innerHTML = jerseySvg(p?.num ?? 0);
    }
  };
  if (src) {
    box.classList.add('has-photo');
    const img = el('img', { src, alt: `${p.cn} 头像` });
    if (virtual) img.onload = () => img.replaceWith(renderPortrait(p, img));
    img.onerror = () => { img.remove(); sprite(); };
    if (lazy) img.loading = 'lazy';
    img.decoding = 'async';
    box.append(img);
  } else {
    sprite();
  }
  if (virtual && cls === 'pd-face') {
    const badge = playerSprite(p, { color: c, box: 32, mode: 'head' });
    badge.classList.add('pixel-badge');
    badge.setAttribute('aria-label', p.cn + ' 比赛头像');
    box.append(badge);
  }
  if (num && p && p.num != null) box.append(el('span.face-num', { text: String(p.num) }));
  return box;
}
