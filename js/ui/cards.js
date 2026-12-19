// 球员暗牌：球衣 + 身价 + 位置 + 球探区间 + 身份线索。
// 没有真人肖像，所以用「挂在更衣室里的球衣」当视觉主体——
// 深色卡片 + 顶灯光斑 + 球队色球衣，盲选和揭晓都能复用同一张卡。

import { el, escapeHtml } from './dom.js';

let jerseySeq = 0;

/** 球衣 SVG。每个实例的渐变 id 必须唯一，否则同页多张卡会共用第一张的配色。
 *  num 传 null 时画「？」，正好对应盲选时还没揭晓身份的状态。 */
export function jerseySvg(num) {
  const id = 'j' + (++jerseySeq);
  const label = num === null || num === undefined || num === '' ? '?' : String(num);
  const fs = label.length >= 3 ? 21 : label.length === 2 ? 38 : 50;
  const body = 'M48 4 C53 26 67 26 72 4 L98 14 C100 36 94 56 90 64 C89 68 88 70 88 72 L90 124 C76 132 44 132 30 124 L32 72 C32 70 31 68 30 64 C26 56 20 36 22 14 Z';
  return `
<svg class="jersey" viewBox="10 0 100 132" aria-hidden="true">
  <defs>
    <linearGradient id="${id}f" x1=".15" y1="0" x2=".85" y2="1">
      <stop offset="0" stop-color="var(--team-lt)"/>
      <stop offset=".58" stop-color="var(--team)"/>
      <stop offset="1" stop-color="var(--team-dk)"/>
    </linearGradient>
    <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2=".25">
      <stop offset="0" stop-color="#000" stop-opacity=".38"/>
      <stop offset=".28" stop-color="#fff" stop-opacity=".16"/>
      <stop offset=".68" stop-color="#fff" stop-opacity=".02"/>
      <stop offset="1" stop-color="#000" stop-opacity=".34"/>
    </linearGradient>
  </defs>
  <path d="${body}" fill="url(#${id}f)"/>
  <path d="${body}" fill="url(#${id}s)"/>
  <path d="${body}" fill="none" stroke="rgba(0,0,0,.45)" stroke-width="1.6"/>
  <path d="M48 4 C53 26 67 26 72 4" fill="none" stroke="var(--team2,rgba(255,255,255,.6))" stroke-width="3.4" stroke-linejoin="round"/>
  <path d="M98 14 C100 36 94 56 90 64 M22 14 C20 36 26 56 30 64" fill="none" stroke="var(--team2,rgba(255,255,255,.45))" stroke-width="2.4"/>
  <path d="M88 72 L90 124 M32 72 L30 124" stroke="var(--team2,rgba(255,255,255,.35))" stroke-width="1.6"/>
  <path d="M35 78 L33 118 M85 78 L87 118" stroke="rgba(255,255,255,.22)" stroke-width=".9"/>
  <rect x="46" y="5" width="28" height="5.5" rx="1.8" fill="rgba(0,0,0,.32)"/>
  <text class="num" x="60" y="${label.length >= 3 ? 94 : 98}" text-anchor="middle"${label.length >= 3 ? ' textLength="48" lengthAdjust="spacingAndGlyphs"' : ''}
        style="font-size:${fs}px" fill="#f7f3e9" opacity=".95"
        stroke="rgba(0,0,0,.28)" stroke-width=".8" paint-order="stroke">${label}</text>
</svg>`;
}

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
 * @param {string} [o.photo]    真实球员照片；有则替代球衣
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
  const wrap = el('div', { html: jerseySvg(o.num) });
  art.append(wrap.firstElementChild);
  if (o.photo) {
    card.classList.add('has-photo');
    const img = el('img.bcard-photo', { src: o.photo, alt: o.name || '' });
    img.onerror = () => { img.remove(); card.classList.remove('has-photo'); };
    art.append(img);
  }
  card.append(art);

  const body = el('div.body');
  body.append(el('div.pos', { text: o.pos || '' }));
  const showName = Boolean(o.name && !o.hidden);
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
