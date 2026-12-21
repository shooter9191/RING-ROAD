// 战绩分享图：把这一局做成一张能直接发出去的竖版图（1080×1440）。
// 不依赖任何外部图片，全部用 canvas 画，所以离线也能用。

import { SYSTEM_BY_ID } from '../data/systems.js';
import { ROLE_CN } from '../state.js';
import { portraitSource, renderPortrait } from './photo.js';
import { playerSprite } from './court-pixel.js';
import { kitThumbnail } from './kit-preview.js';
import { retiredUniform } from '../data/uniforms.js';
import { capLimit } from '../sim/social.js';
import { paletteOf, loadChain, activeTitle } from '../data/chain-rewards.js';
import { loadNick } from './player.js';
import { posLabel } from '../sim/ratings.js';

const W = 1080;
const H = 1440;
const FONT = '"Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif';
const NUM = '"Barlow Condensed","Oswald","Arial Narrow",sans-serif';
const SERIF = '"Noto Serif SC","SimSun",serif';
// A 夜场金旗：竖版战报与赛季分享图共用。保留队色，其余只用深青、象牙白、金。
const NIGHT = { ink: '#03151b', teal: '#082a32', edge: '#04161d', ivory: '#f4e8cf', gold: '#f7ba46', pale: '#ffe19a', mute: '#a8bbb6', line: 'rgba(247,186,70,.30)' };

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function photosFor(list) {
  const entries = await Promise.all((list || []).map(async (p) => {
    const img = await loadImage(portraitSource(p));
    return [p.id, img ? renderPortrait(p, img) : playerSprite(p, { box: 96, mode: 'head' })];
  }));
  return new Map(entries);
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export async function buildShareCard(run, champion) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const photos = await photosFor(run.roster || []);

  // 夜场底色：深青球馆、右上暖光、极淡的木地板线。
  const bg = g.createLinearGradient(0, 0, W * 0.28, H);
  bg.addColorStop(0, NIGHT.edge);
  bg.addColorStop(0.46, NIGHT.teal);
  bg.addColorStop(1, NIGHT.ink);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.82, H * 0.07, 20, W * 0.82, H * 0.07, 760);
  glow.addColorStop(0, 'rgba(247,186,70,.28)');
  glow.addColorStop(0.45, 'rgba(212,137,49,.11)');
  glow.addColorStop(1, 'rgba(7,42,50,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);
  g.save();
  g.strokeStyle = NIGHT.gold;
  g.globalAlpha = 0.09;
  g.lineWidth = 3;
  g.beginPath(); g.arc(W / 2, 1080, 620, Math.PI * 1.03, Math.PI * 1.97); g.stroke();
  g.beginPath(); g.arc(W / 2, 1080, 500, Math.PI * 1.03, Math.PI * 1.97); g.stroke();
  g.globalAlpha = 0.055;
  for (let x = 0; x < W; x += 46) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  g.restore();

  // 报头：所有竖版分享图使用同一套金线 + 刊名。
  g.fillStyle = NIGHT.gold;
  g.fillRect(80, 56, W - 160, 2);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = NIGHT.gold;
  g.font = `700 23px ${SERIF}`;
  g.fillText('冠军之路', 80, 86);
  g.fillStyle = NIGHT.mute;
  g.font = `600 20px ${NUM}`;
  g.letterSpacing = '4px';
  g.fillText('ROAD TO THE RING', 212, 86);
  g.textAlign = 'right';
  g.fillText('SEASON REPORT · 01', W - 80, 86);
  g.letterSpacing = '0px';

  // 顶部：队徽色块 + 队名（队色只出现在队徽与球衣）。
  const pal = paletteOf(run);
  g.fillStyle = pal.primary;
  roundRect(g, 80, 124, 92, 92, 5);
  g.fill();
  g.strokeStyle = NIGHT.pale; g.lineWidth = 2; g.stroke();
  g.fillStyle = NIGHT.ink;
  g.font = `800 34px ${NUM}`;
  g.textAlign = 'center';
  g.fillText(run.team.abbr, 126, 172);

  g.textAlign = 'left';
  g.fillStyle = NIGHT.ivory;
  g.font = `900 50px ${SERIF}`;
  g.fillText(`${run.team.city}${run.team.name}`, 200, 156);

  const sys = SYSTEM_BY_ID[run.system];
  g.fillStyle = NIGHT.mute;
  g.font = `400 24px ${FONT}`;
  g.fillText(`${sys ? sys.name : '学院派'}　·　${run.mode === 'free' ? '自选' : '盲选'}${run.challenge ? `　·　${run.challenge.name}` : ''}`, 200, 197);
  const managerLine = [loadNick(), activeTitle(loadChain())?.name].filter(Boolean).join('　·　');
  if (managerLine) {
    g.fillStyle = NIGHT.pale;
    g.font = `400 22px ${FONT}`;
    g.fillText(managerLine, 80, 242);
  }

  // 主标题
  g.fillStyle = NIGHT.gold;
  g.font = `600 26px ${NUM}`;
  g.letterSpacing = '6px';
  g.fillText(champion ? 'CHAMPIONS' : 'SEASON OVER', 80, 294);
  g.letterSpacing = '0px';

  const titleGrad = g.createLinearGradient(0, 366, 0, 458);
  titleGrad.addColorStop(0, '#fff1cb');
  titleGrad.addColorStop(1, champion ? '#f7ba46' : '#f4e8cf');
  g.fillStyle = titleGrad;
  g.font = `900 94px ${SERIF}`;
  g.fillText(champion ? '总冠军' : '赛季结束', 80, 405);
  g.fillStyle = NIGHT.gold;
  g.fillRect(80, 462, 110, 4);

  // 战绩
  g.fillStyle = NIGHT.ivory;
  g.font = `700 68px ${NUM}`;
  g.fillText(`${run.season.record.w} – ${run.season.record.l}`, 80, 526);
  g.fillStyle = NIGHT.mute;
  g.font = `400 24px ${FONT}`;
  g.fillText('常规赛战绩', 80, 567);

  const spent = Math.round((capLimit(run) - run.cap) * 10) / 10;
  g.textAlign = 'right';
  g.fillStyle = NIGHT.ivory;
  g.font = `700 54px ${NUM}`;
  g.fillText(`$${spent}M`, W - 80, 522);
  g.fillStyle = NIGHT.mute;
  g.font = `400 24px ${FONT}`;
  g.fillText('阵容成本', W - 80, 565);
  g.textAlign = 'left';

  // 名单：金线分隔 + 小刊头
  g.fillStyle = NIGHT.line;
  g.fillRect(80, 606, W - 160, 2);
  g.fillStyle = NIGHT.gold;
  g.font = `600 21px ${NUM}`;
  g.letterSpacing = '5px';
  g.fillText('THE EIGHT · 八人名单', 80, 637);
  g.letterSpacing = '0px';

  const roster = run.roster || [];
  const colW = (W - 160 - 28) / 2;
  roster.slice(0, 8).forEach((p, i) => {
    const col = i % 2;
    const rowIdx = Math.floor(i / 2);
    const x = 80 + col * (colW + 28);
    const y = 666 + rowIdx * 82;
    // 头像 / 位置
    const img = photos.get(p.id);
    if (img) {
      g.save();
      roundRect(g, x, y, 54, 54, 3);
      g.clip();
      const sw = Math.min(img.width, img.height);
      const sx = (img.width - sw) / 2;
      g.drawImage(img, sx, 0, sw, sw, x, y, 54, 54);
      g.restore();
      g.fillStyle = 'rgba(3,21,27,.82)';
      g.fillRect(x, y + 36, 54, 18);
      g.fillStyle = NIGHT.pale;
      g.font = `600 11px ${NUM}`;
      g.textAlign = 'center';
      g.fillText(posLabel(p), x + 27, y + 49);
      g.textAlign = 'left';
    } else {
      g.fillStyle = 'rgba(247,186,70,.16)';
      roundRect(g, x, y, 54, 54, 3);
      g.fill();
      g.fillStyle = NIGHT.gold;
      g.font = `600 20px ${NUM}`;
      g.textAlign = 'center';
      const label = posLabel(p);
      g.font = `600 ${label.length > 2 ? 15 : 20}px ${NUM}`;
      g.fillText(label, x + 27, y + 30);
      g.textAlign = 'left';
    }
    // 名字
    g.fillStyle = NIGHT.ivory;
    g.font = `600 30px ${FONT}`;
    g.fillText(p.cn, x + 72, y + 22);
    // 角色 + 身价
    g.fillStyle = NIGHT.mute;
    g.font = `400 20px ${FONT}`;
    g.fillText(`${ROLE_CN[p.role] || p.pos}　$${p.price}M`, x + 72, y + 51);
    if (rowIdx < 3) {
      g.fillStyle = 'rgba(244,232,207,.09)';
      g.fillRect(x, y + 70, colW, 1);
    }
  });

  // 季后赛之路 + 得分王：把中段的空白填上
  const rounds = (run.bracket?.rounds || []).map((r, i) => {
    const s = (r.series || []).find((x) => x.a === 'me' || x.b === 'me');
    if (!s || !s.done) return null;
    const mine = s.a === 'me' ? s.w.a : s.w.b;
    const theirs = s.a === 'me' ? s.w.b : s.w.a;
    return { label: ['首轮', '半决赛', '总决赛'][i] || `第 ${i + 1} 轮`, mine, theirs };
  }).filter(Boolean);

  let y2 = 1026;
  if (rounds.length) {
    g.fillStyle = NIGHT.gold;
    g.font = `600 22px ${NUM}`;
    g.letterSpacing = '4px';
    g.fillText('PLAYOFF RUN', 80, y2);
    g.letterSpacing = '0px';
    y2 += 44;
    g.fillStyle = NIGHT.ivory;
    g.font = `600 32px ${FONT}`;
    g.fillText(rounds.map((r) => `${r.label} ${r.mine}-${r.theirs}`).join('　·　'), 80, y2);
    y2 += 56;
  }

  const players = run.stats?.players || {};
  let best = null;
  for (const p of run.roster || []) {
    const s = players[p.id];
    if (!s || !s.gp) continue;
    const ppg = s.pts / s.gp;
    if (!best || ppg > best.ppg) best = { p, ppg, rpg: s.reb / s.gp };
  }
  if (best) {
    g.fillStyle = NIGHT.mute;
    g.font = `400 25px ${FONT}`;
    g.fillText(`队内得分王　${best.p.cn}　${best.ppg.toFixed(1)} 分 / ${best.rpg.toFixed(1)} 篮板`, 80, y2);
  }
  // 没有季后赛数据时，留白处用一句赛季判词收束，避免竖版下半张空掉。
  if (!rounds.length && !best) {
    g.fillStyle = NIGHT.gold;
    g.fillRect(80, 1118, 4, 92);
    g.fillStyle = NIGHT.pale;
    g.font = `700 34px ${SERIF}`;
    g.fillText(champion ? '旗帜升起的地方，王朝开始。' : '这一季到这里，下一季从这里开始。', 108, 1140);
    g.fillStyle = NIGHT.mute;
    g.font = `400 23px ${FONT}`;
    g.fillText(champion ? 'THE BANNER WILL RISE.' : 'THE NEXT SEASON STARTS HERE.', 108, 1188);
  }

  // 底部署名：朱线报尾 + 金环号。
  g.fillStyle = NIGHT.gold;
  g.fillRect(80, H - 164, W - 160, 2);
  g.fillStyle = NIGHT.gold;
  g.font = `800 36px ${SERIF}`;
  g.fillText('冠军之路', 80, H - 116);
  g.fillStyle = NIGHT.mute;
  g.font = `400 22px ${FONT}`;
  g.fillText('ROAD TO THE RING · 盲选八位历史传奇，打一季季后赛', 80, H - 75);
  g.textAlign = 'right';
  g.fillStyle = NIGHT.mute;
  g.font = `600 21px ${NUM}`;
  g.letterSpacing = '2px';
  g.fillText('ONE TEAM · ONE CROWN', W - 80, H - 75);
  g.letterSpacing = '0px';
  g.textAlign = 'left';

  return c;
}

/** 王朝结算分享图：王朝生涯、冠军、穹顶球衣 */
export async function buildDynastyCard(run, full = false) {
  const L = run.legacy || {};
  const all = [...(run.retiredJerseys || L.rafters || [])].sort((a, b) => b.score - a.score);
  const jerseys = full ? all : all.slice(0, 6);
  const [arena, photos] = await Promise.all([
    loadImage('assets/virtual/arena.webp'), photosFor(jerseys), document.fonts?.ready,
  ]);
  const c = document.createElement('canvas');
  const rows = Math.ceil(jerseys.length / 3);
  const rowH = Math.min(420, Math.floor(7400 / Math.max(1, rows)));
  c.width = W;
  c.height = Math.max(H, 600 + rows * rowH);
  const g = c.getContext('2d');
  const gold = NIGHT.gold;
  const text = (s, x, y, size, color = NIGHT.ivory, max = 980, font = FONT) => {
    g.font = `900 ${size}px ${font}`;
    g.fillStyle = color;
    g.fillText(String(s), x, y, max);
  };
  g.fillStyle = NIGHT.edge;
  g.fillRect(0, 0, W, c.height);
  if (arena) {
    g.drawImage(arena, 0, 0, W, 720);
    g.drawImage(arena, 0, 410, 1200, 390, 0, c.height - 600, W, 600);
    const fade = g.createLinearGradient(0, 0, 0, c.height);
    fade.addColorStop(0, 'rgba(3,21,27,.68)');
    fade.addColorStop(670 / c.height, NIGHT.edge);
    fade.addColorStop(1 - 580 / c.height, NIGHT.edge);
    fade.addColorStop(1, 'rgba(3,21,27,.78)');
    g.fillStyle = fade;
    g.fillRect(0, 0, W, c.height);
  }
  const warm = g.createLinearGradient(0, 0, 0, 720);
  warm.addColorStop(0, 'rgba(3,21,27,.36)');
  warm.addColorStop(.52, 'rgba(8,42,50,.34)');
  warm.addColorStop(1, 'rgba(3,21,27,.94)');
  g.fillStyle = warm;
  g.fillRect(0, 0, W, 720);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = '#020d12';
  g.shadowBlur = 12;
  g.fillStyle = NIGHT.gold;
  g.fillRect(420, 38, 240, 2);
  g.font = `600 22px ${NUM}`;
  g.letterSpacing = '6px';
  g.fillText('DYNASTY ARCHIVE · 王朝档案', 540, 70);
  g.letterSpacing = '0px';
  text(run.legacyName || run.team.city + run.team.name, 540, 152, 52, NIGHT.ivory, 760, SERIF);
  const titles = L.titles || 0;
  text(titles ? titles + ' 座总冠军' : '王朝落幕', 540, 284, 116, gold, 960, SERIF);
  text(`${L.seasons ?? 0} 赛季　/　${L.wins ?? 0} 胜 ${L.losses ?? 0} 负　/　穹顶总分 ${L.score ?? 0}`, 540, 388, 35, NIGHT.ivory);
  g.fillStyle = NIGHT.line;
  g.fillRect(150, 426, W - 300, 2);
  g.shadowBlur = 0;
  if (!rows) {
    text('这一程，没有球衣退役', 540, 828, 53, gold);
  }
  jerseys.forEach((j, i) => {
    const col = i % 3;
    const n = Math.min(3, jerseys.length - i + col);
    const x = 540 + (col - (n - 1) / 2) * 333;
    const y = 448 + Math.floor(i / 3) * rowH + (rows === 1 ? 160 : 0);
    g.save();
    g.translate(x, y);
    const scale = Math.min(rowH / 420, rows === 1 ? 1.18 : 1);
    g.scale(scale, scale);
    // 旗帜裁切区内，球衣、号码和名字随队色与真实退役记录绘制。
    g.beginPath();
    g.moveTo(-150, 0); g.lineTo(150, 0); g.lineTo(150, 346);
    g.lineTo(0, 398); g.lineTo(-150, 346); g.closePath();
    g.fillStyle = '#062029'; g.fill();
    g.strokeStyle = gold; g.lineWidth = 5; g.stroke(); g.clip();
    const img = photos.get(j.id);
    const sw = Math.min(img.width, img.height);
    const kit = retiredUniform(j,run);
    g.drawImage(img, (img.width - sw) / 2, 0, sw, sw, -154, 46, 182, 182);
    const cloth = g.createLinearGradient(0, 148, 0, 357);
    cloth.addColorStop(0, 'transparent');
    cloth.addColorStop(.32, kit.base);
    cloth.addColorStop(.52, NIGHT.edge);
    cloth.addColorStop(1, '#04161d');
    g.fillStyle = cloth;
    g.fillRect(-148, 148, 296, 252);
    g.shadowColor = '#020d12'; g.shadowBlur = 8;
    g.drawImage(kitThumbnail(kit,j.num),-25,40,183,183);
    text('#' + j.num, 0, 258, 70, gold, 240, NUM);
    text(j.cn, 0, 315, 26, NIGHT.ivory, 268, SERIF);
    text(`${j.seasons} 季 · ${j.titles} 冠`, 0, 353, 20, NIGHT.pale, 192);
    g.restore();
  });
  const caption = jerseys.length < all.length ? ' · 功勋前六' : '';
  g.fillStyle = NIGHT.line;
  g.fillRect(150, c.height - 142, W - 300, 2);
  text(`${all.length} 件退役球衣${caption}`, 540, c.height - 104, 30, NIGHT.pale);
  text('冠军之路 · ROAD TO THE RING', 540, c.height - 52, 30, gold, 880, SERIF);
  return c;
}

/** 触发下载；手机上有分享接口就走分享 */
export async function shareCard(canvas, filename = 'ring-road.png') {
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return false;
  const file = new File([blob], filename, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: '冠军之路', text: '我的这一季' });
      return true;
    } catch (e) {
      /* 用户取消就走下载 */
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}
