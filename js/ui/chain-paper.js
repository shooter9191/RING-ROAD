// 挑战链的两件纸面纪念品：冠军特刊（1080×1440 竖版）与链上宗师证书（1440×1020 横版）。
// 只用 canvas 2D 现画，不加载外部图片或网络字体；缺字段的存档也要能印出版面。
import { CHAIN_ORDER, CHAIN_REWARDS, CHAIN_TITLES } from '../data/chain-rewards.js';
import { loreFor } from '../data/chain-lore.js';
import { el, modal, toast } from './dom.js';
import { loadNick } from './player.js';
import { shareCard } from './share-card.js';

const SANS = '"Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif';
const COND = '"Barlow Condensed","Oswald","Arial Narrow",sans-serif';
const INK = '#211c15';
const MUTED = '#5f5442';
const GOLD = '#b58a3e';
const GOLD_DEEP = '#7c5a22';
const STAGE_CN = ['链一', '链二', '链三', '链四'];
const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];

const PAPER_W = 1080;
const PAPER_H = 1440;
const CERT_W = 1440;
const CERT_H = 1020;

/* ---------------- 小工具 ---------------- */

const s = (v) => String(v ?? '').trim();
const pad2 = (n) => String(n).padStart(2, '0');

function intOf(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

const fontOf = (size, weight, family = SANS) => `${weight} ${size}px ${family}`;

function hexOf(color) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mix(a, b, t) {
  const x = hexOf(a);
  const y = hexOf(b);
  if (!x || !y) return b;
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function luminance(color) {
  const c = hexOf(color);
  return c ? (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000 : 0;
}

function accentTones(color) {
  const base = hexOf(color) ? color : GOLD;
  return { base, deep: mix(base, INK, 0.34), soft: mix(base, '#f4ecd9', 0.45) };
}

function dateOf(value) {
  // 带时间的 ISO 串按本机时区转日期；只有日期段的旧数据直接取那段。
  const d = value ? new Date(value) : null;
  if (d && !Number.isNaN(d.getTime()) && !/^\d{4}-\d{2}-\d{2}$/.test(String(value).trim())) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  if (typeof value === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return '';
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function fontsReady() {
  try {
    await document.fonts?.ready;
  } catch (e) {
    /* 字体迟到就用回退字体，不耽误出报 */
  }
}

function roundRect(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

/** 按宽度缩字号，仍放不下就截断加省略号；返回实际画出的字与字号。 */
function fitLine(g, text, x, y, maxW, { size = 32, min = 16, weight = 700, family = SANS, color = INK, align = 'left' } = {}) {
  const t = String(text ?? '');
  g.letterSpacing = '0px';
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.fillStyle = color;
  let px = size;
  g.font = fontOf(px, weight, family);
  while (px > min && g.measureText(t).width > maxW) {
    px = Math.max(min, px - 2);
    g.font = fontOf(px, weight, family);
  }
  let out = t;
  if (g.measureText(out).width > maxW) {
    while (out.length > 1 && g.measureText(out + '…').width > maxW) out = out.slice(0, -1);
    out += '…';
  }
  g.fillText(out, x, y);
  return { text: out, size: px };
}

/** 按当前 g.font 折行；中文逐字断，英文也逐字断，够用了。 */
function wrapLines(g, text, maxW) {
  g.letterSpacing = '0px';
  const out = [];
  for (const para of String(text ?? '').split(/\r?\n/)) {
    let line = '';
    for (const ch of para) {
      if (line && g.measureText(line + ch).width > maxW) {
        out.push(line);
        line = ch;
      } else {
        line += ch;
      }
    }
    out.push(line);
  }
  return out;
}

function clampLines(g, lines, maxLines, maxW) {
  const src = lines || [];
  if (src.length <= maxLines) return src.slice();
  const out = src.slice(0, maxLines);
  let last = out[maxLines - 1];
  while (last.length > 1 && g.measureText(last + '…').width > maxW) last = last.slice(0, -1);
  out[maxLines - 1] = last + '…';
  return out;
}

/* ---------------- 纸张与图形 ---------------- */

function paintPaper(g, accent, no) {
  g.fillStyle = '#efe4cf';
  g.fillRect(0, 0, PAPER_W, PAPER_H);

  // 中间提亮、四边压黄，像放了有些年头的新闻纸
  const glow = g.createRadialGradient(PAPER_W * 0.42, PAPER_H * 0.34, 120, PAPER_W * 0.5, PAPER_H * 0.5, PAPER_H * 0.78);
  glow.addColorStop(0, 'rgba(255,251,238,.72)');
  glow.addColorStop(0.55, 'rgba(255,248,232,.12)');
  glow.addColorStop(1, 'rgba(123,93,52,.32)');
  g.fillStyle = glow;
  g.fillRect(0, 0, PAPER_W, PAPER_H);

  const rnd = rng(no * 7919 + 13);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * PAPER_W;
    const y = rnd() * PAPER_H;
    const len = 4 + rnd() * 20;
    g.strokeStyle = rnd() > 0.5 ? 'rgba(90,68,38,.07)' : 'rgba(255,250,236,.12)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + len, y + (rnd() - 0.5) * 2.4);
    g.stroke();
  }
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * PAPER_W;
    const y = rnd() * PAPER_H;
    g.fillStyle = rnd() > 0.45 ? 'rgba(68,50,28,.09)' : 'rgba(255,252,242,.16)';
    g.fillRect(x, y, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
  }

  // 中缝折痕：很淡，只让版面像被对折过
  const foldY = 714;
  const fold = g.createLinearGradient(0, foldY - 14, 0, foldY + 14);
  fold.addColorStop(0, 'rgba(80,60,34,0)');
  fold.addColorStop(0.48, 'rgba(80,60,34,.08)');
  fold.addColorStop(0.52, 'rgba(255,250,238,.16)');
  fold.addColorStop(1, 'rgba(255,250,238,0)');
  g.fillStyle = fold;
  g.fillRect(0, foldY - 14, PAPER_W, 28);

  // 右下角淡环水印
  g.save();
  g.globalAlpha = 0.16;
  g.strokeStyle = accent;
  g.lineWidth = 26;
  g.beginPath();
  g.arc(PAPER_W + 40, PAPER_H - 130, 230, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 3;
  g.beginPath();
  g.arc(PAPER_W + 40, PAPER_H - 130, 262, 0, Math.PI * 2);
  g.stroke();
  g.restore();

  g.fillStyle = mix(accent, INK, 0.25);
  g.fillRect(64, 32, 952, 3);
}

function paintCertificatePaper(g) {
  g.fillStyle = '#f4ecd9';
  g.fillRect(0, 0, CERT_W, CERT_H);

  const glow = g.createRadialGradient(720, 430, 90, 720, 510, 840);
  glow.addColorStop(0, 'rgba(255,252,242,.75)');
  glow.addColorStop(0.55, 'rgba(255,250,238,.12)');
  glow.addColorStop(1, 'rgba(122,92,48,.3)');
  g.fillStyle = glow;
  g.fillRect(0, 0, CERT_W, CERT_H);

  // 防伪底纹：以链环印为圆心的细同心环
  g.save();
  g.strokeStyle = GOLD;
  g.globalAlpha = 0.085;
  g.lineWidth = 1;
  for (let r = 168; r <= 360; r += 18) {
    g.beginPath();
    g.arc(720, 500, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();

  const rnd = rng(20261218);
  for (let i = 0; i < 700; i++) {
    const x = rnd() * CERT_W;
    const y = rnd() * CERT_H;
    const len = 6 + rnd() * 26;
    g.strokeStyle = rnd() > 0.5 ? 'rgba(90,68,38,.06)' : 'rgba(255,252,240,.14)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + len, y + (rnd() - 0.5) * 2);
    g.stroke();
  }
  for (let i = 0; i < 1100; i++) {
    const x = rnd() * CERT_W;
    const y = rnd() * CERT_H;
    g.fillStyle = rnd() > 0.45 ? 'rgba(68,50,28,.075)' : 'rgba(255,252,242,.14)';
    g.fillRect(x, y, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
  }
}

/** 特刊右上角的链环章：主色粗环 + 罗马数字 + 关字符。 */
function drawRingSeal(g, cx, cy, r, numeral, word, accent, deep) {
  g.save();
  g.translate(cx, cy);
  g.rotate(-0.07);

  g.strokeStyle = accent;
  g.lineWidth = Math.max(7, r * 0.1);
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.stroke();

  // 浅色主色也要有墨边，不然印在米纸上会散
  g.strokeStyle = 'rgba(33,28,21,.55)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(0, 0, r - r * 0.13, 0, Math.PI * 2);
  g.stroke();

  g.strokeStyle = deep;
  g.lineWidth = 1.6;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r1 = r - r * 0.22;
    const r2 = r - r * 0.14;
    g.beginPath();
    g.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
    g.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
    g.stroke();
  }

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = INK;
  g.font = fontOf(Math.round(r * 0.46), 700);
  g.fillText(numeral || '', 0, -r * 0.16);

  g.fillStyle = deep;
  g.font = fontOf(Math.round(r * 0.3), 800);
  g.fillText(word || '', 0, r * 0.36);

  g.restore();
}

/** 证书中段的四枚互扣链环，每枚用对应关卡主色。 */
function drawLinkedRings(g, cx, cy, accents) {
  const r = 50;
  const gap = 84;
  const lw = 11;
  const xs = [0, 1, 2, 3].map((i) => cx + (i - 1.5) * gap);

  g.save();
  g.lineCap = 'round';
  const arc = (i, from, to) => {
    const ac = accents[i] || accentTones(GOLD);
    g.strokeStyle = ac.base;
    g.lineWidth = lw;
    g.beginPath();
    g.arc(xs[i], cy, r, from, to);
    g.stroke();
    g.strokeStyle = 'rgba(33,28,21,.45)';
    g.lineWidth = 1.1;
    g.beginPath();
    g.arc(xs[i], cy, r + lw / 2, from, to);
    g.stroke();
    g.beginPath();
    g.arc(xs[i], cy, r - lw / 2, from, to);
    g.stroke();
  };
  // 每画完右邻一环，就把左环的右弧重描一次，做出扣住的效果
  for (let i = 0; i < 4; i++) {
    arc(i, 0, Math.PI * 2);
    if (i > 0) arc(i - 1, -0.72, 0.72);
  }

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    const reward = CHAIN_REWARDS[CHAIN_ORDER[i]] || {};
    g.fillStyle = MUTED;
    g.font = fontOf(14, 600);
    g.fillText(s(reward.numeral) || ROMAN[i], xs[i], cy - 14);
    g.fillStyle = INK;
    g.font = fontOf(26, 800);
    g.fillText(s(reward.ringWord) || '环', xs[i], cy + 12);
  }
  g.restore();
}

/** 挂在四环下方的金色链环印。 */
function drawGoldSeal(g, cx, cy, r) {
  g.save();
  g.translate(cx, cy);
  g.rotate(-0.06);
  const fill = g.createRadialGradient(-r * 0.32, -r * 0.36, r * 0.1, 0, 0, r);
  fill.addColorStop(0, '#e0bd72');
  fill.addColorStop(0.58, '#b98c40');
  fill.addColorStop(1, '#8c6728');
  g.fillStyle = fill;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(33,28,21,.72)';
  g.lineWidth = 2;
  g.stroke();
  g.strokeStyle = 'rgba(255,247,224,.75)';
  g.lineWidth = 1.4;
  g.beginPath();
  g.arc(0, 0, r - 8, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(33,28,21,.5)';
  g.lineWidth = 1;
  g.beginPath();
  g.arc(0, 0, r - 13, 0, Math.PI * 2);
  g.stroke();

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#241a0d';
  g.font = fontOf(10.5, 700);
  g.letterSpacing = '1px';
  g.fillText('四环合印', 0, -27);
  g.letterSpacing = '0px';
  g.font = fontOf(Math.round(r * 0.4), 900);
  g.fillText('链环印', 0, 1);
  g.font = fontOf(9, 700, COND);
  g.letterSpacing = '3px';
  g.fillText('SEAL', 0, 30);
  g.letterSpacing = '0px';
  g.restore();
}

/* ---------------- 冠军特刊 ---------------- */

export async function buildChampionPaper(stageId, snapshot) {
  const snap = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const idx = CHAIN_ORDER.indexOf(stageId);
  const no = idx >= 0 ? idx + 1 : 1;
  const reward = CHAIN_REWARDS[stageId] || null;
  const accent = hexOf(reward?.ringColor) ? reward.ringColor : GOLD;
  const deep = mix(accent, INK, 0.34);
  const title = s(CHAIN_TITLES[reward?.title]?.name) || s(snap.title) || '挑战链冠军';
  const stageName = s(reward?.stageName) || (idx >= 0 ? STAGE_CN[idx] : '挑战链');
  const cond = s(snap.condition) || s(reward?.rule);

  const tm = snap.team && typeof snap.team === 'object' ? snap.team : {};
  const teamName = `${s(tm.city)}${s(tm.name)}`.trim() || '无名之师';
  const abbr = s(tm.abbr);
  const pal = tm.palette && typeof tm.palette === 'object' ? tm.palette : {};
  const badge = hexOf(pal.primary) ? pal.primary : accent;
  const badgeInk = luminance(badge) > 125 ? INK : '#f6eedf';
  const manager = s(snap.manager) || '匿名经理';
  const rec = snap.record && typeof snap.record === 'object' ? snap.record : {};
  const record = `${intOf(rec.w)}-${intOf(rec.l)}`;
  const date = dateOf(snap.clearedAt) || todayStr();
  const roster = (Array.isArray(snap.roster) ? snap.roster : [])
    .filter((p) => p && typeof p === 'object')
    .slice(0, 8)
    .map((p) => {
      const ovr = p.ovr === null || p.ovr === undefined || p.ovr === '' ? NaN : Number(p.ovr);
      return { pos: s(p.pos), cn: s(p.cn) || s(p.name), ovr: Number.isFinite(ovr) ? Math.round(ovr) : null };
    });
  const quote = s(snap.quote) || s(reward?.quote);
  const lore = loreFor(stageId);
  const numeral = s(reward?.numeral) || ROMAN[no - 1] || '';
  const ringWord = s(reward?.ringWord) || '';
  const issue = `第 ${pad2(no)} 期`;

  await fontsReady();

  const c = document.createElement('canvas');
  c.width = PAPER_W;
  c.height = PAPER_H;
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', `冠军特刊：${title}`);
  const g = c.getContext('2d');
  if (!g) return c;

  paintPaper(g, accent, no);

  // 页眉：期号、日期、刊名
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.fillStyle = INK;
  g.font = fontOf(24, 800);
  g.fillText(issue, 64, 64);
  const issueW = g.measureText(issue).width;
  g.fillStyle = MUTED;
  g.font = fontOf(21, 500);
  g.fillText(`·　${date}`, 64 + issueW + 12, 63);
  g.textAlign = 'right';
  g.font = fontOf(20, 600, COND);
  g.letterSpacing = '3px';
  g.fillText('CHAIN CHRONICLE · SPECIAL EDITION', 1016, 63);
  g.letterSpacing = '0px';

  // 报头
  g.textAlign = 'center';
  g.fillStyle = INK;
  g.font = fontOf(86, 900);
  g.letterSpacing = '2px';
  g.fillText('冠军之路 · 链上特刊', PAPER_W / 2, 168);
  g.letterSpacing = '0px';

  const mastSub = 'ROAD TO THE RING  ·  CHAIN CHRONICLE';
  g.font = fontOf(19, 600, COND);
  g.fillStyle = MUTED;
  g.letterSpacing = '6px';
  g.fillText(mastSub, PAPER_W / 2, 198);
  const mastSubW = g.measureText(mastSub).width;
  g.letterSpacing = '0px';
  g.strokeStyle = 'rgba(33,28,21,.45)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(64, 191);
  g.lineTo(PAPER_W / 2 - mastSubW / 2 - 22, 191);
  g.moveTo(PAPER_W / 2 + mastSubW / 2 + 22, 191);
  g.lineTo(1016, 191);
  g.stroke();

  g.fillStyle = INK;
  g.fillRect(64, 212, 952, 3.5);
  g.fillRect(64, 220, 952, 1.2);

  // 头版：引题、主标题、副标题 + 链环章
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = accent;
  g.fillRect(64, 248, 14, 14);
  g.strokeStyle = 'rgba(33,28,21,.55)';
  g.lineWidth = 1;
  g.strokeRect(64.5, 248.5, 13, 13);
  g.fillStyle = INK;
  g.font = fontOf(24, 700);
  g.letterSpacing = '2px';
  g.fillText('本期头版　/　链上冠军特写', 92, 262);
  g.letterSpacing = '0px';

  fitLine(g, title, 64, 386, 728, { size: 116, min: 46, weight: 900 });

  const subline = [stageName, cond].filter(Boolean).join('　·　');
  g.font = fontOf(29, 500);
  g.fillStyle = MUTED;
  g.textAlign = 'left';
  const subLines = clampLines(g, wrapLines(g, subline, 944), 2, 944);
  subLines.forEach((ln, i) => g.fillText(ln, 64, 440 + i * 42));

  drawRingSeal(g, 922, 322, 90, numeral, ringWord, accent, deep);

  // 球队、经理、常规赛战绩
  g.fillStyle = 'rgba(33,28,21,.55)';
  g.fillRect(64, 518, 952, 1.5);

  roundRect(g, 64, 536, 78, 78, 5);
  g.fillStyle = badge;
  g.fill();
  g.strokeStyle = 'rgba(33,28,21,.55)';
  g.lineWidth = 1.5;
  g.stroke();
  const badgeText = abbr || (teamName === '无名之师' ? '冠' : teamName.slice(0, 2));
  fitLine(g, badgeText, 103, 587, 62, { size: badgeText.length > 2 ? 26 : 34, min: 14, weight: 800, family: COND, color: badgeInk, align: 'center' });

  fitLine(g, teamName, 160, 578, 600, { size: 50, min: 28, weight: 900 });
  fitLine(g, `经理　${manager}`, 160, 612, 560, { size: 25, min: 17, weight: 500, color: MUTED });

  g.textAlign = 'right';
  g.textBaseline = 'alphabetic';
  g.fillStyle = INK;
  g.font = fontOf(82, 700, COND);
  g.fillText(record, 1016, 584);
  g.font = fontOf(20, 500);
  g.fillStyle = MUTED;
  g.letterSpacing = '3px';
  g.fillText('常规赛战绩', 1016, 616);
  g.letterSpacing = '0px';

  g.fillStyle = 'rgba(33,28,21,.55)';
  g.fillRect(64, 632, 952, 1.5);

  // 八人名单
  g.textAlign = 'left';
  g.fillStyle = deep;
  g.fillRect(64, 652, 10, 24);
  g.fillStyle = INK;
  g.font = fontOf(27, 800);
  g.fillText('冠军八人', 86, 675);
  g.textAlign = 'right';
  g.fillStyle = MUTED;
  g.font = fontOf(20, 500, COND);
  g.letterSpacing = '3px';
  g.fillText('ROSTER · THE CHAMPIONS', 1016, 674);
  g.letterSpacing = '0px';

  const rowTop = 694;
  const rowH = 66;
  g.fillStyle = 'rgba(33,28,21,.2)';
  g.fillRect(540, 692, 1, 266);
  if (!roster.length) {
    g.textAlign = 'center';
    g.fillStyle = MUTED;
    g.font = fontOf(28, 500);
    g.fillText('本期名单暂缺', 540, 840);
  } else {
    const colW = 458;
    roster.forEach((p, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 64 + col * (colW + 36);
      const top = rowTop + row * rowH;
      if (row < 3) {
        g.fillStyle = 'rgba(33,28,21,.16)';
        g.fillRect(x, top + rowH - 1, colW, 1);
      }
      g.fillStyle = deep;
      g.fillRect(x, top + 33, 7, 7);
      const parts = [p.pos, p.cn, p.ovr == null ? '' : String(p.ovr)].filter(Boolean);
      fitLine(g, parts.join(' · ') || '——', x + 20, top + 44, colW - 20, { size: 29, min: 19, weight: 600 });
    });
  }
  g.fillStyle = 'rgba(33,28,21,.55)';
  g.fillRect(64, 976, 952, 1.5);

  // 引语
  let loreTop = 1128;
  if (quote) {
    const qText = /^[“"「『]/.test(quote) ? quote : `“${quote}”`;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.font = fontOf(30, 600);
    const qLines = clampLines(g, wrapLines(g, qText, 880), 2, 880);
    const firstBase = qLines.length > 1 ? 1030 : 1038;
    const attrBase = firstBase + (qLines.length - 1) * 38 + 42;
    g.fillStyle = deep;
    g.fillRect(64, firstBase - 26, 5, (qLines.length - 1) * 38 + 34);
    g.fillStyle = INK;
    g.font = fontOf(30, 600);
    qLines.forEach((ln, i) => g.fillText(ln, 92, firstBase + i * 38));
    g.textAlign = 'right';
    g.fillStyle = MUTED;
    g.font = fontOf(21, 500);
    g.fillText(`—— ${manager}`, 1016, attrBase);
    loreTop = Math.max(1128, attrBase + 24);
  }

  // 底部「链上纪事」栏目
  if (lore) {
    g.fillStyle = 'rgba(33,28,21,.5)';
    g.fillRect(64, loreTop, 952, 1.4);

    g.fillStyle = deep;
    g.fillRect(64, loreTop + 14, 9, 20);
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillStyle = INK;
    g.font = fontOf(20, 800);
    g.letterSpacing = '2px';
    g.fillText(s(lore.kicker) || '链上纪事', 84, loreTop + 32);
    g.letterSpacing = '0px';
    g.textAlign = 'right';
    g.fillStyle = MUTED;
    g.font = fontOf(18, 500);
    g.fillText('平行宇宙纪事 · 节选', 1016, loreTop + 31);

    fitLine(g, s(lore.title), 64, loreTop + 74, 952, { size: 33, min: 24, weight: 800 });

    const body = Array.isArray(lore.body) ? lore.body.map(s) : [];
    const colW = 458;
    g.font = fontOf(18, 400);
    g.textAlign = 'left';
    g.fillStyle = '#3c352b';
    for (let ci = 0; ci < 2; ci++) {
      const para = body[ci];
      if (!para) continue;
      const lines = clampLines(g, wrapLines(g, para, colW), 4, colW);
      lines.forEach((ln, i) => g.fillText(ln, 64 + ci * (colW + 36), loreTop + 108 + i * 25));
    }
  }

  // 页脚
  g.fillStyle = 'rgba(33,28,21,.5)';
  g.fillRect(64, 1344, 952, 1.4);

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = INK;
  g.font = fontOf(28, 900);
  g.fillText('冠军之路', 64, 1382);
  g.fillStyle = deep;
  g.fillRect(64, 1392, 76, 3);

  g.fillStyle = MUTED;
  g.font = fontOf(18, 500);
  g.fillText(`链上纪事 · 第 ${pad2(no)} 期　·　${no} / 4`, 64, 1414);

  g.textAlign = 'right';
  g.fillStyle = MUTED;
  g.font = fontOf(20, 600, COND);
  g.letterSpacing = '3px';
  g.fillText('ROAD TO THE RING', 1016, 1381);
  g.letterSpacing = '0px';
  g.font = fontOf(18, 500);
  g.fillText('ring-road-13k.pages.dev', 1016, 1414);

  return c;
}

/* ---------------- 链上宗师证书 ---------------- */

function certificateManager(stages) {
  let pick = null;
  let best = -Infinity;
  CHAIN_ORDER.forEach((id, i) => {
    const st = stages[id];
    if (!st || typeof st !== 'object') return;
    const at = Date.parse(st.lastClearAt || st.clearedAt || '');
    const score = Number.isFinite(at) ? at : i;
    if (!pick || score >= best) {
      pick = st;
      best = score;
    }
  });
  return s(pick?.manager) || s(loadNick()) || '匿名经理';
}

export async function buildChainCertificate(chain) {
  const data = chain && typeof chain === 'object' ? chain : {};
  const stages = data.stages && typeof data.stages === 'object' ? data.stages : {};
  const manager = certificateManager(stages);
  const wins = intOf(data.gauntlet?.wins);
  const issued = todayStr();

  await fontsReady();

  const c = document.createElement('canvas');
  c.width = CERT_W;
  c.height = CERT_H;
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', '链上宗师 · 四环合印 证书');
  const g = c.getContext('2d');
  if (!g) return c;

  paintCertificatePaper(g);

  // 双线镜框 + 四角折线
  g.strokeStyle = 'rgba(33,28,21,.82)';
  g.lineWidth = 2.5;
  g.strokeRect(34, 34, CERT_W - 68, CERT_H - 68);
  g.strokeStyle = GOLD;
  g.lineWidth = 1.2;
  g.strokeRect(46, 46, CERT_W - 92, CERT_H - 92);
  g.lineWidth = 1.4;
  for (const [x, y, sx, sy] of [[64, 64, 1, 1], [CERT_W - 64, 64, -1, 1], [64, CERT_H - 64, 1, -1], [CERT_W - 64, CERT_H - 64, -1, -1]]) {
    g.beginPath();
    g.moveTo(x + sx * 26, y);
    g.lineTo(x, y);
    g.lineTo(x, y + sy * 26);
    g.stroke();
  }

  g.textBaseline = 'alphabetic';
  g.textAlign = 'center';
  g.fillStyle = GOLD_DEEP;
  g.font = fontOf(21, 600, COND);
  g.letterSpacing = '7px';
  g.fillText('CHAIN MASTER · FOUR RINGS UNITED', CERT_W / 2, 104);
  g.letterSpacing = '0px';

  fitLine(g, '链上宗师 · 四环合印', CERT_W / 2, 186, 1120, { size: 86, min: 54, weight: 900, align: 'center', color: INK });

  g.strokeStyle = GOLD;
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(CERT_W / 2 - 190, 218);
  g.lineTo(CERT_W / 2 - 24, 218);
  g.moveTo(CERT_W / 2 + 24, 218);
  g.lineTo(CERT_W / 2 + 190, 218);
  g.stroke();
  g.beginPath();
  g.arc(CERT_W / 2, 218, 8, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = GOLD;
  g.beginPath();
  g.arc(CERT_W / 2, 218, 2.8, 0, Math.PI * 2);
  g.fill();

  g.textAlign = 'center';
  g.fillStyle = MUTED;
  g.font = fontOf(22, 500);
  g.letterSpacing = '8px';
  g.fillText('兹　授　予', CERT_W / 2, 262);
  g.letterSpacing = '0px';

  const name = fitLine(g, manager, CERT_W / 2, 322, 760, { size: 52, min: 30, weight: 800, align: 'center', color: INK });
  g.font = fontOf(name.size, 800);
  const nameW = g.measureText(name.text).width;
  g.strokeStyle = 'rgba(124,90,34,.7)';
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(CERT_W / 2 - nameW / 2 - 30, 342);
  g.lineTo(CERT_W / 2 + nameW / 2 + 30, 342);
  g.stroke();

  g.textAlign = 'center';
  g.fillStyle = MUTED;
  g.font = fontOf(22, 400);
  g.letterSpacing = '2px';
  g.fillText('四关俱通　·　四环合印　·　此证为凭', CERT_W / 2, 368);
  g.letterSpacing = '0px';

  const accents = CHAIN_ORDER.map((id) => accentTones(CHAIN_REWARDS[id]?.ringColor));
  drawLinkedRings(g, CERT_W / 2, 440, accents);
  drawGoldSeal(g, CERT_W / 2, 536, 52);

  // 四关列表
  g.textBaseline = 'alphabetic';
  for (let i = 0; i < CHAIN_ORDER.length; i++) {
    const id = CHAIN_ORDER[i];
    const reward = CHAIN_REWARDS[id] || {};
    const ac = accents[i];
    const st = stages[id] && typeof stages[id] === 'object' ? stages[id] : null;
    const cx = CERT_W / 2 + (i - 1.5) * 318;
    const colW = 276;

    if (i > 0) {
      g.fillStyle = 'rgba(33,28,21,.18)';
      g.fillRect(CERT_W / 2 + (i - 2) * 318, 634, 1, 170);
    }

    g.fillStyle = ac.deep;
    g.fillRect(cx - colW / 2, 622, colW, 4);
    g.textAlign = 'center';
    g.fillStyle = ac.deep;
    g.font = fontOf(22, 700);
    g.letterSpacing = '2px';
    g.fillText(`${STAGE_CN[i]} · ${s(reward.short) || '挑战链'}`, cx, 658);
    g.letterSpacing = '0px';

    fitLine(g, s(CHAIN_TITLES[reward.title]?.name) || '—', cx, 700, colW, { size: 31, min: 20, weight: 800, align: 'center', color: INK });

    const tm = st?.team && typeof st.team === 'object' ? st.team : {};
    const teamName = `${s(tm.city)}${s(tm.name)}`.trim() || (st ? '无名之师' : '—');
    fitLine(g, teamName, cx, 736, colW, { size: 22, min: 15, weight: 500, align: 'center', color: '#3a3126' });

    g.textAlign = 'center';
    g.fillStyle = MUTED;
    g.font = fontOf(19, 500);
    g.fillText(st ? (dateOf(st.clearedAt) || '—') : '—', cx, 770);

    const rc = st?.record && typeof st.record === 'object' ? st.record : {};
    g.fillStyle = INK;
    g.font = fontOf(21, 700);
    g.fillText(st ? `常规赛 ${intOf(rc.w)}-${intOf(rc.l)}` : '未通关', cx, 800);
  }

  // 铁链四连：达成过才落这一行
  if (wins > 0) {
    g.textAlign = 'center';
    g.fillStyle = GOLD_DEEP;
    g.font = fontOf(24, 800);
    g.letterSpacing = '2px';
    g.fillText(`铁链四连 · 已达成 ${wins} 次`, CERT_W / 2, 852);
    g.letterSpacing = '0px';
    g.strokeStyle = GOLD;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(CERT_W / 2 - 260, 845);
    g.lineTo(CERT_W / 2 - 175, 845);
    g.moveTo(CERT_W / 2 + 175, 845);
    g.lineTo(CERT_W / 2 + 260, 845);
    g.stroke();
    g.fillStyle = GOLD;
    for (const dx of [-265, 265]) {
      g.beginPath();
      g.arc(CERT_W / 2 + dx, 845, 3, 0, Math.PI * 2);
      g.fill();
    }
  }

  // 页脚
  g.fillStyle = 'rgba(33,28,21,.4)';
  g.fillRect(110, 882, 1220, 1.2);

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = GOLD;
  g.fillRect(110, 908, 10, 10);
  g.fillStyle = INK;
  g.font = fontOf(24, 800);
  g.letterSpacing = '2px';
  g.fillText('冠军之路 · 链上陈列柜', 132, 931);
  g.letterSpacing = '0px';

  g.textAlign = 'right';
  g.fillStyle = MUTED;
  g.font = fontOf(22, 600);
  g.fillText(`颁发日期　${issued}`, 1330, 930);

  g.textAlign = 'left';
  g.fillStyle = MUTED;
  g.font = fontOf(17, 500, COND);
  g.letterSpacing = '3px';
  g.fillText('ROAD TO THE RING · CHAIN VAULT', 110, 956);
  g.letterSpacing = '0px';

  g.textAlign = 'right';
  g.fillStyle = MUTED;
  g.font = fontOf(17, 500);
  g.fillText('四环合印 · 链上宗师', 1330, 956);

  return c;
}

/* ---------------- 弹窗 ---------------- */

function paperView(canvas) {
  Object.assign(canvas.style, {
    width: '100%',
    height: 'auto',
    display: 'block',
    borderRadius: '2px',
    boxShadow: '0 18px 46px rgba(0,0,0,.5)',
  });
  const wrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' } });
  wrap.append(canvas);
  wrap.append(el('p', {
    text: '手机点「保存图片」会先走系统分享；电脑上直接下载 PNG。',
    style: { margin: '0', fontSize: '12px', lineHeight: '1.6', color: '#8f8a80', textAlign: 'center' },
  }));
  return wrap;
}

/** 保存按钮保持弹窗打开，方便再存一次或继续看。 */
function saveAction(canvas, filename, okMsg) {
  let saving = false;
  return {
    label: '保存图片',
    kind: 'btn-primary',
    keepOpen: true,
    onClick: async () => {
      if (saving) return;
      saving = true;
      try {
        const ok = await shareCard(canvas, filename);
        toast(ok === false ? '图片没存下来，换台设备再试' : okMsg, ok === false ? 'bad' : 'good');
      } catch (e) {
        toast('保存失败，换台设备再试', 'bad');
      } finally {
        saving = false;
      }
    },
  };
}

export async function openChampionPaper(stageId, snapshot) {
  const idx = CHAIN_ORDER.indexOf(stageId);
  let canvas;
  try {
    canvas = await buildChampionPaper(stageId, snapshot);
  } catch (e) {
    toast('冠军特刊没印出来，稍后再试', 'bad');
    return null;
  }
  const view = modal({
    title: `冠军特刊 · ${idx >= 0 ? STAGE_CN[idx] : '挑战链'}`,
    body: paperView(canvas),
    actions: [saveAction(canvas, `ring-chain-${idx >= 0 ? idx + 1 : 1}.png`, '冠军特刊已生成'), { label: '关闭' }],
    wide: true,
  });
  if (view.box) view.box.style.width = 'min(920px, 100%)';
  return view;
}

export async function openCertificate(chain) {
  let canvas;
  try {
    canvas = await buildChainCertificate(chain);
  } catch (e) {
    toast('证书没印出来，稍后再试', 'bad');
    return null;
  }
  const view = modal({
    title: '链上宗师证书',
    body: paperView(canvas),
    actions: [saveAction(canvas, 'ring-chain-master.png', '链上宗师证书已生成'), { label: '关闭' }],
    wide: true,
  });
  if (view.box) view.box.style.width = 'min(980px, 100%)';
  return view;
}
