// 战绩分享图：把这一局做成一张能直接发出去的竖版图（1080×1440）。
// 不依赖任何外部图片，全部用 canvas 画，所以离线也能用。

import { SYSTEM_BY_ID } from '../data/systems.js';
import { ROLE_CN } from '../state.js';
import { PLAYER_PHOTOS } from '../data/player-photos.js';
import { capLimit } from '../sim/social.js';

const W = 1080;
const H = 1440;
const FONT = '"Noto Sans SC","Microsoft YaHei","PingFang SC",sans-serif';
const NUM = '"Barlow Condensed","Oswald","Arial Narrow",sans-serif';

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
  const entries = await Promise.all((list || []).map(async (p) => [p.id, await loadImage(PLAYER_PHOTOS[p.id])]));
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

  // 背景
  const bg = g.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, '#0a0c0f');
  bg.addColorStop(0.55, '#11151b');
  bg.addColorStop(1, '#0a0c0f');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // 球场地板弧线（很淡）
  const pal = run.team.palette || { primary: '#f2b23c' };
  g.save();
  g.globalAlpha = 0.07;
  g.strokeStyle = pal.primary;
  g.lineWidth = 3;
  g.beginPath();
  g.arc(W / 2, 980, 420, Math.PI * 0.05, Math.PI * 0.95);
  g.stroke();
  g.beginPath();
  g.arc(W / 2, 980, 250, Math.PI * 0.05, Math.PI * 0.95);
  g.stroke();
  g.restore();

  // 顶部：队徽色块 + 队名
  g.fillStyle = pal.primary;
  roundRect(g, 80, 86, 92, 92, 16);
  g.fill();
  g.fillStyle = '#0b0d10';
  g.font = `700 34px ${NUM}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(run.team.abbr, 126, 134);

  g.textAlign = 'left';
  g.fillStyle = '#e9e7e1';
  g.font = `600 46px ${FONT}`;
  g.fillText(`${run.team.city}${run.team.name}`, 200, 118);

  const sys = SYSTEM_BY_ID[run.system];
  g.fillStyle = '#8d949c';
  g.font = `400 24px ${FONT}`;
  g.fillText(`${sys ? sys.name : '学院派'}　·　${run.mode === 'free' ? '自选' : '盲选'}${run.challenge ? `　·　${run.challenge.name}` : ''}`, 200, 160);

  // 主标题
  g.fillStyle = '#f2b23c';
  g.font = `500 26px ${NUM}`;
  g.letterSpacing = '6px';
  g.fillText(champion ? 'CHAMPIONS' : 'SEASON OVER', 80, 262);
  g.letterSpacing = '0px';

  g.fillStyle = '#f5f2ec';
  g.font = `700 86px ${FONT}`;
  g.fillText(champion ? '总冠军' : '赛季结束', 80, 356);

  // 战绩
  g.fillStyle = '#e9e7e1';
  g.font = `600 64px ${NUM}`;
  g.fillText(`${run.season.record.w} – ${run.season.record.l}`, 80, 470);
  g.fillStyle = '#8d949c';
  g.font = `400 24px ${FONT}`;
  g.fillText('常规赛战绩', 80, 508);

  const spent = Math.round((capLimit(run) - run.cap) * 10) / 10;
  g.textAlign = 'right';
  g.fillStyle = '#e9e7e1';
  g.font = `600 44px ${NUM}`;
  g.fillText(`$${spent}M`, W - 80, 462);
  g.fillStyle = '#8d949c';
  g.font = `400 24px ${FONT}`;
  g.fillText('阵容成本', W - 80, 500);
  g.textAlign = 'left';

  // 名单
  g.fillStyle = 'rgba(255,255,255,.08)';
  g.fillRect(80, 556, W - 160, 1);

  const roster = run.roster || [];
  const colW = (W - 160 - 28) / 2;
  roster.slice(0, 8).forEach((p, i) => {
    const col = i % 2;
    const rowIdx = Math.floor(i / 2);
    const x = 80 + col * (colW + 28);
    const y = 596 + rowIdx * 92;
    // 头像 / 位置
    const img = photos.get(p.id);
    if (img) {
      g.save();
      roundRect(g, x, y, 54, 54, 8);
      g.clip();
      const sw = Math.min(img.width, img.height);
      const sx = (img.width - sw) / 2;
      g.drawImage(img, sx, 0, sw, sw, x, y, 54, 54);
      g.restore();
      g.fillStyle = 'rgba(0,0,0,.62)';
      g.fillRect(x, y + 36, 54, 18);
      g.fillStyle = '#ffd27a';
      g.font = `600 11px ${NUM}`;
      g.textAlign = 'center';
      g.fillText(p.pos, x + 27, y + 49);
      g.textAlign = 'left';
    } else {
      g.fillStyle = 'rgba(242,178,60,.16)';
      roundRect(g, x, y, 54, 54, 8);
      g.fill();
      g.fillStyle = '#f2b23c';
      g.font = `600 20px ${NUM}`;
      g.textAlign = 'center';
      g.fillText(p.pos, x + 27, y + 30);
      g.textAlign = 'left';
    }
    // 名字
    g.fillStyle = '#e9e7e1';
    g.font = `500 30px ${FONT}`;
    g.fillText(p.cn, x + 70, y + 24);
    // 角色 + 身价
    g.fillStyle = '#8d949c';
    g.font = `400 20px ${FONT}`;
    g.fillText(`${ROLE_CN[p.role] || p.pos}　$${p.price}M`, x + 70, y + 52);
  });

  // 季后赛之路 + 得分王：把中段的空白填上
  const rounds = (run.bracket?.rounds || []).map((r, i) => {
    const s = (r.series || []).find((x) => x.a === 'me' || x.b === 'me');
    if (!s || !s.done) return null;
    const mine = s.a === 'me' ? s.w.a : s.w.b;
    const theirs = s.a === 'me' ? s.w.b : s.w.a;
    return { label: ['首轮', '半决赛', '总决赛'][i] || `第 ${i + 1} 轮`, mine, theirs };
  }).filter(Boolean);

  let y2 = 1020;
  if (rounds.length) {
    g.fillStyle = '#6f767d';
    g.font = `500 22px ${NUM}`;
    g.letterSpacing = '4px';
    g.fillText('PLAYOFF RUN', 80, y2);
    g.letterSpacing = '0px';
    y2 += 44;
    g.fillStyle = '#e9e7e1';
    g.font = `500 32px ${FONT}`;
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
    g.fillStyle = '#8d949c';
    g.font = `400 26px ${FONT}`;
    g.fillText(`队内得分王　${best.p.cn}　${best.ppg.toFixed(1)} 分 / ${best.rpg.toFixed(1)} 篮板`, 80, y2);
  }

  // 底部署名
  g.fillStyle = 'rgba(255,255,255,.08)';
  g.fillRect(80, H - 150, W - 160, 1);
  g.fillStyle = '#f2b23c';
  g.font = `500 26px ${NUM}`;
  g.fillText('冠军之路', 80, H - 100);
  g.fillStyle = '#6f767d';
  g.font = `400 22px ${FONT}`;
  g.fillText('ROAD TO THE RING · 盲选八位历史传奇，打一季季后赛', 80, H - 68);
  g.textAlign = 'right';
  g.fillStyle = '#8d949c';
  g.font = `400 20px ${FONT}`;
  g.fillText('ring-road-13k.pages.dev', W - 80, H - 68);
  g.textAlign = 'left';

  return c;
}

/** 王朝结算分享图：50 季生涯、冠军、穹顶球衣 */
export async function buildDynastyCard(run) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const L = run.legacy || {};
  const pal = (run.team && run.team.palette) || { primary: '#f2b23c' };
  const primary = pal.primary || pal[0] || '#f2b23c';

  const bg = g.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, '#0a0c0f');
  bg.addColorStop(0.55, '#11151b');
  bg.addColorStop(1, '#0a0c0f');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.save();
  g.globalAlpha = 0.06;
  g.strokeStyle = primary;
  g.lineWidth = 3;
  g.beginPath();
  g.arc(W / 2, 980, 460, Math.PI * 0.05, Math.PI * 0.95);
  g.stroke();
  g.restore();

  // 队徽 + 队名
  g.fillStyle = primary;
  roundRect(g, 80, 86, 92, 92, 16);
  g.fill();
  g.fillStyle = '#0b0d10';
  g.font = `700 34px ${NUM}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(run.team.abbr || 'RTR', 126, 134);
  g.textAlign = 'left';
  g.fillStyle = '#e9e7e1';
  g.font = `600 46px ${FONT}`;
  g.fillText(run.legacyName || `${run.team.city}${run.team.name}`, 200, 118);
  g.fillStyle = '#8d949c';
  g.font = `400 24px ${FONT}`;
  g.fillText(`王朝落幕 · ${L.seasons || 0} 季 · ${L.jerseys || 0} 件球衣上穹顶`, 200, 160);

  g.fillStyle = primary;
  g.font = `500 26px ${NUM}`;
  g.letterSpacing = '6px';
  g.fillText('DYNASTY', 80, 262);
  g.letterSpacing = '0px';
  g.fillStyle = '#f5f2ec';
  g.font = `700 86px ${FONT}`;
  g.fillText('王朝落幕', 80, 356);

  // 四个大数字
  const stats = [
    ['赛季', String(L.seasons || 0)],
    ['战绩', `${L.wins || 0}-${L.losses || 0}`],
    ['总冠军', String(L.titles || 0)],
    ['穹顶总分', String(L.score || 0)],
  ];
  const cellW = (W - 160 - 3 * 16) / 4;
  stats.forEach(([label, value], i) => {
    const x = 80 + i * (cellW + 16);
    g.fillStyle = 'rgba(255,255,255,.03)';
    roundRect(g, x, 420, cellW, 132, 10);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,.08)';
    g.lineWidth = 1;
    g.stroke();
    g.fillStyle = '#f5f2ec';
    g.font = `700 48px ${NUM}`;
    g.fillText(value, x + 20, 478);
    g.fillStyle = '#8d949c';
    g.font = `400 21px ${FONT}`;
    g.fillText(label, x + 20, 516);
  });

  // 穹顶球衣
  g.fillStyle = '#6f767d';
  g.font = `500 22px ${NUM}`;
  g.letterSpacing = '4px';
  g.fillText('RETIRED JERSEYS', 80, 626);
  g.letterSpacing = '0px';

  const jerseys = (run.retiredJerseys || []).slice(0, 6);
  const photos = await photosFor(jerseys);
  const cols = 3;
  const gridW = (W - 160 - 2 * 20) / cols;
  jerseys.forEach((j, i) => {
    const x = 80 + (i % cols) * (gridW + 20);
    const y = 660 + Math.floor(i / cols) * 300;
    g.fillStyle = 'rgba(255,255,255,.03)';
    roundRect(g, x, y, gridW, 276, 10);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,.08)';
    g.lineWidth = 1;
    g.stroke();

    const img = photos.get(j.id);
    if (img) {
      g.save();
      g.beginPath();
      g.arc(x + gridW / 2, y + 92, 66, 0, Math.PI * 2);
      g.clip();
      const sw = Math.min(img.width, img.height);
      const sx = (img.width - sw) / 2;
      g.drawImage(img, sx, 0, sw, sw, x + gridW / 2 - 66, y + 26, 132, 132);
      g.restore();
    } else {
      g.fillStyle = 'rgba(242,178,60,.16)';
      g.beginPath();
      g.arc(x + gridW / 2, y + 92, 66, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#f2b23c';
      g.font = `700 54px ${NUM}`;
      g.textAlign = 'center';
      g.fillText(`#${j.num}`, x + gridW / 2, y + 110);
      g.textAlign = 'left';
    }

    g.fillStyle = '#ffd27a';
    g.font = `600 24px ${NUM}`;
    g.textAlign = 'center';
    g.fillText(`#${j.num}`, x + gridW / 2, y + 196);
    g.fillStyle = '#f5f2ec';
    g.font = `600 24px ${FONT}`;
    g.fillText(j.cn, x + gridW / 2, y + 228);
    g.fillStyle = '#8d949c';
    g.font = `400 18px ${FONT}`;
    g.fillText(`${j.seasons} 季 · ${j.titles} 冠 · 队史 ${j.score} 分`, x + gridW / 2, y + 256);
    g.textAlign = 'left';
  });

  // 底部署名
  g.fillStyle = 'rgba(255,255,255,.08)';
  g.fillRect(80, H - 150, W - 160, 1);
  g.fillStyle = '#f2b23c';
  g.font = `500 26px ${NUM}`;
  g.fillText('冠军之路', 80, H - 100);
  g.fillStyle = '#6f767d';
  g.font = `400 22px ${FONT}`;
  g.fillText('ROAD TO THE RING · 盲选八位历史传奇，带一段王朝', 80, H - 68);
  g.textAlign = 'right';
  g.fillStyle = '#8d949c';
  g.font = `400 20px ${FONT}`;
  g.fillText('ring-road-13k.pages.dev', W - 80, H - 68);
  g.textAlign = 'left';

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
