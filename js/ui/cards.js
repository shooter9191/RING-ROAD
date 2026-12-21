// 球员暗牌：球衣 + 身价 + 位置 + 球探区间 + 身份线索。

import { el, escapeHtml } from './dom.js';
import { kitThumbnail } from './kit-preview.js';

export function lighten(hex, amt = 0.42) {
  const h = String(hex || '#666').replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  const r = parseInt(n.slice(0, 2), 16), g = parseInt(n.slice(2, 4), 16), b = parseInt(n.slice(4, 6), 16);
  const mix = (c) => Math.round(c + (255 - c) * amt);
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}
export function darken(hex, amt = 0.45) {
  const h = String(hex || '#666').replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  const r = parseInt(n.slice(0, 2), 16), g = parseInt(n.slice(2, 4), 16), b = parseInt(n.slice(4, 6), 16);
  const mix = (c) => Math.round(c * (1 - amt));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

/**
 * @param {object} o
 * @param {number} o.price      身价（M）
 * @param {string} o.pos        PG/SG/SF/PF/C
 * @param {number} o.num        球衣号
 * @param {string} o.team       球队主色
 * @param {string} [o.name]     已揭晓的名字
 * @param {string} [o.scout]    球探报告，如 `得分 <b>92–97</b>`
 * @param {string} [o.clue]     身份线索
 * @param {boolean} [o.hidden]  是否遮住姓名
 * @param {object} o.uniform    本队球衣，暗牌只按球探项目分色
 * @param {string} [o.photo]    身份公开时的球员照片
 * @param {string} [o.size]     sm/md/lg
 */
export function blindCard(o) {
  const card = el('article.bcard' + (o.size ? '.is-' + o.size : ''));
  card.style.setProperty('--team', o.team || '#7d4a2a');
  card.style.setProperty('--team-lt', o.teamLt || lighten(o.team || '#7d4a2a'));
  card.style.setProperty('--team-dk', o.teamDk || darken(o.team || '#7d4a2a'));
  card.style.setProperty('--team2', o.team2 || lighten(o.team || '#7d4a2a', 0.72));

  card.append(el('div.price', {
    html: `<i>$</i>${o.price}<span>M</span>`,
  }));  if (o.team) card.append(el('span.teamchip'));
  else card.querySelector('.teamchip')?.remove();

  const art = el('div.art');
  art.append(el('div.spot'));
  const showName = Boolean(o.name && !o.hidden);
  art.append(kitThumbnail(o.uniform,showName ? o.num : '?',320));
  if (showName && o.photo) {
    card.classList.add('has-photo');
    const img = el('img.bcard-photo', { src: o.photo, alt: o.name || '' });
    img.onerror = () => { img.remove(); card.classList.remove('has-photo'); };
    art.append(img);
  }
  card.append(art);

  const body = el('div.body');
  body.append(el('div.pos', { text: o.pos || '' }));
  // 注意：别用 class 属性覆盖 .name，否则字号与字距会丢
  const nm = el('div.name', { text: showName ? o.name : '未 知' });
  if (!showName) nm.classList.add('is-hidden');
  body.append(nm);
  if (o.clueVerified) {
    const kind = o.clueResult === 'fake' ? 'fake' : o.clueResult === 'true' ? 'true' : 'ok';
    card.classList.add('clue-' + kind);
    const stamp = el('div.clue-stamp.is-' + kind, { role: 'status' });
    stamp.append(el('b', {
      text: kind === 'fake' ? '⚠ 识破烟雾弹' : kind === 'true' ? '✓ 线索属实' : '✓ 已核实线索',
    }));
    if (kind === 'fake') stamp.append(el('span', { text: '原线索是假的，已换成真线索' }));
    body.append(stamp);
  }
  const scout = el('div.scout');
  scout.innerHTML = `${o.scout || ''}${o.clue ? `<em>${escapeHtml(o.clue)}</em>` : ''}`;
  if (o.clueSource) {
    const trustCls = o.clueTrust === '低' ? '.is-low' : o.clueTrust === '中' ? '.is-mid' : '.is-high';
    scout.append(el('span.clue-src' + trustCls, { text: o.clueSource }));
  }
  body.append(scout);
  card.append(body);

  return card;
}

/** 主色里挑一个对比色，避免红底红字 */
export function readableOn(hex) {
  const h = String(hex || '#000').replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  const r = parseInt(n.slice(0, 2), 16), g = parseInt(n.slice(2, 4), 16), b = parseInt(n.slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq > 150 ? '#101010' : '#f6f2e8';
}
