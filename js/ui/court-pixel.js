// 全场像素比赛画面：640×360，10 个球员同屏，Canvas 程序化绘制。
// 和 court.js 保持同一套 API，game.js / highlight.js 可以直接换渲染器。
import { el } from './dom.js';
import { lookOf } from '../data/player-looks.js';
import { playerFace } from './photo.js';

const W = 640;
const H = 360;
const FLOOR = { x: 24, y: 64, w: 592, h: 272 };
const HOOPS = { left: { x: 56, y: 190 }, right: { x: 584, y: 190 } };
const OFF = {
  PG: { x: 360, y: 196 },
  SG: { x: 442, y: 126 },
  SF: { x: 540, y: 108 },
  PF: { x: 442, y: 272 },
  C: { x: 506, y: 216 },
};
const DEF = {
  PG: { x: 410, y: 196 },
  SG: { x: 472, y: 154 },
  SF: { x: 552, y: 124 },
  PF: { x: 472, y: 252 },
  C: { x: 522, y: 212 },
};
const SKIN = ['#f2cdb0', '#e0aa82', '#c88d64', '#a66a45', '#7d4b30', '#563522'];
const POS_ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
const BODY_SCALE = 0.72;

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s).length; i++) {
    h ^= String(s).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function px(v) { return Math.round(v); }

function drawCrowd(g, t) {
  g.fillStyle = '#070a0d';
  g.fillRect(0, 0, W, 64);
  for (let y = 3; y < 60; y += 4) {
    for (let x = 0; x < W; x += 4) {
      const n = (x * 17 + y * 11 + ((x * y) % 13)) % 23;
      if (n < 3) g.fillStyle = '#171d25';
      else if (n < 7) g.fillStyle = '#0e1319';
      else if (n < 10) g.fillStyle = '#20242c';
      else if (n < 12) g.fillStyle = '#2a1d17';
      else continue;
      g.fillRect(x, y, 3, 2);
    }
  }
  g.fillStyle = 'rgba(255,255,255,.045)';
  for (let y = 16; y < 64; y += 16) g.fillRect(0, y, W, 1);
  const flash = Math.sin(t / 180) > 0.93;
  if (flash) {
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 3 ? '#dce8ff' : '#fff1bd';
      g.fillRect((i * 53 + 17) % W, 4 + ((i * 19) % 52), 2, 2);
    }
  }
}

function drawCourt(g) {
  // 观众席到地板之间的暗带
  g.fillStyle = '#0b0f14';
  g.fillRect(0, 60, W, 8);
  // 地板
  g.fillStyle = '#6b4a2c';
  g.fillRect(FLOOR.x, FLOOR.y, FLOOR.w, FLOOR.h);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = i % 2 ? '#75502f' : '#634428';
    g.fillRect(FLOOR.x + i * 37, FLOOR.y, 37, FLOOR.h);
  }
  // 地板高光
  const gl = g.createLinearGradient(0, FLOOR.y, 0, FLOOR.y + FLOOR.h);
  gl.addColorStop(0, 'rgba(255,235,190,.08)');
  gl.addColorStop(0.5, 'rgba(255,235,190,0)');
  gl.addColorStop(1, 'rgba(0,0,0,.18)');
  g.fillStyle = gl;
  g.fillRect(FLOOR.x, FLOOR.y, FLOOR.w, FLOOR.h);

  g.strokeStyle = 'rgba(255,235,200,.48)';
  g.lineWidth = 2;
  // 边线
  g.strokeRect(FLOOR.x + 8, FLOOR.y + 8, FLOOR.w - 16, FLOOR.h - 16);
  // 中线 + 中圈
  g.beginPath();
  g.moveTo(W / 2, FLOOR.y + 8);
  g.lineTo(W / 2, FLOOR.y + FLOOR.h - 8);
  g.stroke();
  g.beginPath();
  g.arc(W / 2, FLOOR.y + FLOOR.h / 2, 34, 0, Math.PI * 2);
  g.stroke();
  // 禁区 + 三分
  for (const [side, hoop] of Object.entries(HOOPS)) {
    const dir = side === 'right' ? 1 : -1;
    const paintX = side === 'right' ? W - 24 - 150 : 24;
    g.strokeRect(paintX + 8, FLOOR.y + 88, 142, 96);
    g.beginPath();
    g.arc(hoop.x, hoop.y, 142, side === 'right' ? Math.PI * 0.62 : Math.PI * 0.38, side === 'right' ? Math.PI * 1.38 : Math.PI * 1.62);
    g.stroke();
    // 篮架
    g.fillStyle = '#d7dde6';
    g.fillRect(side === 'right' ? W - 32 : 24, hoop.y - 34, 10, 52);
    g.fillStyle = 'rgba(255,255,255,.16)';
    g.fillRect(side === 'right' ? W - 32 : 24, hoop.y - 34, 10, 2);
    g.fillStyle = '#ff5a44';
    g.fillRect(hoop.x - 8, hoop.y - 4, 16, 3);
    // 网
    g.strokeStyle = 'rgba(235,240,250,.62)';
    g.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.moveTo(hoop.x - 8 + i * 3, hoop.y);
      g.lineTo(hoop.x - 6 + i * 3 + (i % 2 ? 1 : -1), hoop.y + 18);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(hoop.x - 8, hoop.y + 8);
    g.lineTo(hoop.x + 8, hoop.y + 8);
    g.stroke();
    g.strokeStyle = 'rgba(255,235,200,.48)';
    g.lineWidth = 2;
  }
  // 球场地板边缘
  g.strokeStyle = 'rgba(0,0,0,.45)';
  g.lineWidth = 2;
  g.strokeRect(FLOOR.x, FLOOR.y, FLOOR.w, FLOOR.h);
}

function drawPlayer(g, p, now) {
  const look = p.look || { skin: 0, hair: 'short', accessory: 'none', heightScale: 1, widthScale: 1, signature: 'normal' };
  const x = px(p.x);
  const ground = px(p.y);
  const moving = Math.abs(p.x - p.tx) > 1.5 || Math.abs(p.y - p.ty) > 1.5;
  const phase = now / (moving ? 100 : 280) + (p.phase || 0);
  const legSwing = moving ? Math.sin(phase) * 4 : 0;
  const armSwing = moving ? -Math.sin(phase) * 3 : 0;
  const bob = moving ? Math.abs(Math.sin(phase)) * 1.2 : Math.sin(now / 420 + (p.phase || 0)) * 0.6;
  const shooting = p.state === 'shoot';
  const defending = p.state === 'defend';
  const jumpDur = p.jumpDur || 300;
  const jump = shooting ? -Math.sin(Math.min(1, Math.max(0, (now - p.shootStart) / jumpDur)) * Math.PI) * 18 : 0;
  const skin = SKIN[look.skin % SKIN.length];
  const hs = look.heightScale || 1;
  const ws = look.widthScale || 1;
  const sig = look.signature || 'normal';

  // 影子
  g.fillStyle = 'rgba(0,0,0,.48)';
  g.beginPath();
  g.ellipse(x, ground + 1, 10 * ws, 2.6, 0, 0, Math.PI * 2);
  g.fill();

  g.save();
  g.translate(x, ground);
  g.scale(ws * BODY_SCALE, hs * BODY_SCALE);

  const y = -2 + jump - bob;
  // 鞋
  g.fillStyle = '#151519';
  g.fillRect(-12, y - 4, 10, 5);
  g.fillRect(2, y - 4, 10, 5);
  g.fillStyle = '#e8e4da';
  g.fillRect(-12, y - 2, 10, 2);
  g.fillRect(2, y - 2, 10, 2);

  // 小腿 / 大腿（两段，膝盖在 -18）
  g.fillStyle = 'rgba(0,0,0,.55)';
  g.fillRect(-11, y - 22 - legSwing, 8, 20);
  g.fillRect(3, y - 22 + legSwing, 8, 20);
  g.fillStyle = skin;
  g.fillRect(-10, y - 22 - legSwing, 6, 19);
  g.fillRect(4, y - 22 + legSwing, 6, 19);
  g.fillRect(-10, y - 36 - legSwing * 0.5, 6, 15);
  g.fillRect(4, y - 36 + legSwing * 0.5, 6, 15);
  // 短裤
  g.fillStyle = p.dark;
  g.fillRect(-12, y - 46, 24, 12);
  g.fillStyle = p.color;
  g.fillRect(-12, y - 46, 3, 12);
  g.fillRect(9, y - 46, 3, 12);

  // 球衣轮廓 + 本体
  g.fillStyle = 'rgba(0,0,0,.55)';
  g.fillRect(-13, y - 68, 26, 24);
  g.fillStyle = p.color;
  g.fillRect(-12, y - 67, 24, 22);
  g.fillStyle = 'rgba(255,255,255,.16)';
  g.fillRect(-10, y - 65, 4, 16);
  g.fillStyle = p.dark;
  g.fillRect(-12, y - 67, 24, 2);
  g.fillRect(-12, y - 47, 24, 2);
  // 球衣号码
  g.fillStyle = '#fff';
  g.font = '10px "Barlow Condensed", monospace';
  g.textAlign = 'center';
  g.fillText(String(p.num ?? '').slice(0, 2), 0, y - 54);
  g.textAlign = 'left';

  // 手臂：肩 -64，肘 -52，手 -40（投篮举高）
  const armLift = shooting ? 18 : (defending ? 8 : armSwing);
  const armY = y - 64;
  g.fillStyle = 'rgba(0,0,0,.55)';
  g.fillRect(-19, armY + 1 - armLift * 0.4, 8, 16);
  g.fillRect(11, armY + 1 - armLift * 0.4, 8, 16);
  g.fillStyle = skin;
  g.fillRect(-18, armY + 2 - armLift * 0.4, 6, 14);
  g.fillRect(12, armY + 2 - armLift * 0.4, 6, 14);
  g.fillRect(-18, armY + 14 - armLift * 0.4 + (shooting ? -8 : 0), 6, 13);
  g.fillRect(12, armY + 14 - armLift * 0.4 + (shooting ? -8 : 0), 6, 13);
  // 护臂
  if (look.accessory === 'sleeve') {
    g.fillStyle = p.dark;
    g.fillRect(12, armY + 3, 6, 12);
  }
  // 手
  g.fillStyle = skin;
  g.fillRect(-18, armY + 25 - armLift * 0.4 + (shooting ? -8 : 0), 6, 4);
  g.fillRect(12, armY + 25 - armLift * 0.4 + (shooting ? -8 : 0), 6, 4);

  // 脖子 + 头
  g.fillStyle = skin;
  g.fillRect(-4, y - 72, 8, 5);
  g.fillStyle = 'rgba(0,0,0,.5)';
  g.fillRect(-8, y - 86, 16, 15);
  g.fillStyle = skin;
  g.fillRect(-7, y - 85, 14, 13);
  // 耳朵
  g.fillRect(-9, y - 80, 2, 4);
  g.fillRect(7, y - 80, 2, 4);
  // 脸
  g.fillStyle = '#1b1410';
  g.fillRect(-5, y - 80, 2, 2);
  g.fillRect(3, y - 80, 2, 2);
  g.fillStyle = 'rgba(80,35,25,.65)';
  g.fillRect(-1, y - 77, 2, 1);
  g.fillRect(-2, y - 74, 4, 1);
  g.fillStyle = 'rgba(0,0,0,.22)';
  g.fillRect(-7, y - 78, 14, 1);

  // 发型
  if (look.hair === 'bald') {
    g.fillStyle = 'rgba(0,0,0,.16)';
    g.fillRect(-5, y - 86, 10, 2);
  } else if (look.hair === 'afro') {
    g.fillStyle = '#17110d';
    g.fillRect(-10, y - 93, 20, 8);
    g.fillRect(-9, y - 85, 3, 4);
    g.fillRect(6, y - 85, 3, 4);
  } else if (look.hair === 'braids') {
    g.fillStyle = '#17110d';
    g.fillRect(-7, y - 88, 14, 3);
    for (let i = -6; i <= 6; i += 3) g.fillRect(i, y - 85, 1, 7);
  } else if (look.hair === 'long') {
    g.fillStyle = '#24170f';
    g.fillRect(-8, y - 90, 16, 5);
    g.fillRect(-10, y - 84, 3, 12);
    g.fillRect(7, y - 84, 3, 12);
  } else if (look.hair === 'dyed') {
    g.fillStyle = '#c96b8e';
    g.fillRect(-7, y - 90, 14, 5);
  } else {
    g.fillStyle = '#17110d';
    g.fillRect(-7, y - 89, 14, 4);
  }

  // 配件
  if (look.accessory === 'headband') {
    g.fillStyle = p.color;
    g.fillRect(-8, y - 78, 16, 3);
  } else if (look.accessory === 'goggles') {
    g.fillStyle = '#d7dde6';
    g.fillRect(-8, y - 79, 16, 2);
    g.fillStyle = '#15181d';
    g.fillRect(-6, y - 80, 4, 3);
    g.fillRect(2, y - 80, 4, 3);
  }

  // 投篮者：球衣号码下方加一条队长/主色带，避免所有人一样
  g.fillStyle = 'rgba(255,255,255,.12)';
  g.fillRect(-8, y - 69, 16, 1);
  g.restore();
}

function drawBall(g, x, y, size = 7) {
  const sx = px(x), sy = px(y);
  g.fillStyle = 'rgba(0,0,0,.45)';
  g.beginPath();
  g.ellipse(sx, 322, size * 0.8, 2, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1b0f07';
  g.fillRect(sx - 1, sy - 1, size + 2, size + 2);
  g.fillStyle = '#e8893a';
  g.fillRect(sx, sy, size, size);
  g.fillStyle = '#ffd08a';
  g.fillRect(sx + 1, sy + 1, 2, 2);
}

function drawNameTags(g, players) {
  // 旧版 Canvas 名字标签保留作兜底，实际使用 DOM 标签（见 updateNameTags）
  const placed = [];
  g.font = '700 7px "Barlow Condensed", "Noto Sans SC", sans-serif';
  g.textAlign = 'center';
  for (const p of players) {
    const cn = p.p && p.p.cn ? String(p.p.cn).split('·').pop() : '';
    if (!cn) continue;
    const label = cn.length > 3 ? cn.slice(-3) : cn;
    const tw = g.measureText(label).width;
    const w = tw + 8;
    const h = 10;
    let x = Math.max(4, Math.min(W - w - 4, p.x - w / 2));
    let y = p.y - 62 * ((p.look && p.look.heightScale) || 1) - 12;
    let ok = false;
    for (let tries = 0; tries < 4 && !ok; tries++) {
      ok = !placed.some((r) => x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y);
      if (!ok) y -= 11;
    }
    if (!ok) continue;
    placed.push({ x, y, w, h });
    g.fillStyle = 'rgba(2,4,7,.88)';
    g.fillRect(x, y, w, h);
    g.fillStyle = p.color;
    g.fillRect(x, y, 2, h);
    g.strokeStyle = 'rgba(255,255,255,.18)';
    g.lineWidth = 1;
    g.strokeRect(x + .5, y + .5, w - 1, h - 1);
    g.fillStyle = '#fff8e8';
    g.fillText(label, x + w / 2 + 1, y + 7.6);
  }
  g.textAlign = 'left';
}

/* 高清最后一球：960×540 直接画，不再用 640 球场的 62px 小人 */
function drawCinBall(g, x, y, r = 24) {
  g.fillStyle = 'rgba(0,0,0,.38)';
  g.beginPath();
  g.ellipse(x, 482, r * 1.15, 6, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#160c06';
  g.beginPath(); g.arc(x, y, r + 2, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#e8893a';
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#7a3e18';
  g.lineWidth = 2;
  g.beginPath(); g.arc(x, y, r * 0.96, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.stroke();
  g.beginPath(); g.moveTo(x, y - r); g.lineTo(x, y + r); g.stroke();
  g.strokeStyle = 'rgba(255,220,160,.55)';
  g.lineWidth = 2;
  g.beginPath(); g.arc(x - r * .22, y - r * .22, r * .52, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#ffd08a';
  g.beginPath(); g.arc(x - r * .28, y - r * .3, r * .16, 0, Math.PI * 2); g.fill();
}

function drawCinematicCourt(g, now) {
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, 960, 540);
  // 看台
  for (let y = 0; y < 86; y += 4) {
    for (let x = 0; x < 960; x += 5) {
      const n = (x * 13 + y * 7 + ((x * y) % 17)) % 19;
      g.fillStyle = n < 3 ? '#161b22' : n < 7 ? '#0c1117' : n < 10 ? '#20232b' : null;
      if (g.fillStyle) g.fillRect(x, y, 4, 3);
    }
  }
  g.fillStyle = '#0b1016';
  g.fillRect(0, 80, 960, 12);
  // 木地板
  g.fillStyle = '#6d4a2c';
  g.fillRect(0, 92, 960, 448);
  for (let i = 0; i < 24; i++) {
    g.fillStyle = i % 2 ? '#755130' : '#634226';
    g.fillRect(i * 40, 92, 40, 448);
  }
  const lg = g.createLinearGradient(0, 92, 0, 540);
  lg.addColorStop(0, 'rgba(255,236,190,.10)');
  lg.addColorStop(.55, 'rgba(255,236,190,0)');
  lg.addColorStop(1, 'rgba(0,0,0,.3)');
  g.fillStyle = lg;
  g.fillRect(0, 92, 960, 448);

  g.strokeStyle = 'rgba(255,235,200,.5)';
  g.lineWidth = 3;
  g.strokeRect(16, 100, 928, 424);
  // 中线
  g.beginPath(); g.moveTo(480, 100); g.lineTo(480, 524); g.stroke();
  // 禁区 + 罚球圈 + 三分
  g.strokeRect(650, 190, 250, 230);
  g.beginPath(); g.arc(650, 305, 46, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(775, 92, 310, Math.PI * 0.58, Math.PI * 1.42); g.stroke();

  // 篮架：篮板/篮筐按球员比例放大，别再像玩具
  g.fillStyle = '#d7dde6';
  g.fillRect(874, 8, 24, 184);
  g.fillStyle = 'rgba(255,255,255,.28)';
  g.fillRect(874, 8, 24, 6);
  g.fillStyle = '#9aa6b2';
  g.fillRect(886, 180, 12, 250);
  g.fillStyle = '#6d7884';
  g.fillRect(882, 180, 4, 250);
  // 篮筐
  g.fillStyle = '#ff5a44';
  g.fillRect(744, 90, 92, 8);
  g.fillStyle = '#ffb4a8';
  g.fillRect(744, 90, 92, 2);
  // 网
  g.strokeStyle = 'rgba(235,240,250,.78)';
  g.lineWidth = 2;
  for (let i = 0; i < 10; i++) {
    g.beginPath();
    g.moveTo(748 + i * 9, 98);
    g.lineTo(754 + i * 9 + (i % 2 ? 4 : -4), 162);
    g.stroke();
  }
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.moveTo(752 + i * 2, 118 + i * 18);
    g.lineTo(832 - i * 2, 118 + i * 18);
    g.stroke();
  }
  // 侧光
  const spot = g.createRadialGradient(420, 280, 20, 420, 280, 620);
  spot.addColorStop(0, 'rgba(255,242,205,.12)');
  spot.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = spot;
  g.fillRect(0, 0, 960, 540);
}

function drawLimb(g, x1, y1, x2, y2, w, color, outline = 'rgba(4,5,7,.8)') {
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = outline;
  g.lineWidth = w + 5;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
  g.restore();
}

function drawHero(g, p, now) {
  const look = p.look || { skin: 0, hair: 'short', accessory: 'none', heightScale: 1, widthScale: 1 };
  const skin = SKIN[look.skin % SKIN.length];
  const shooting = p.pose === 'shoot';
  const defending = p.pose === 'defend';
  const jump = p.jump || 0;
  const t = p.anim || 0;
  const bob = p.pose === 'dribble' ? Math.abs(Math.sin(now / 180)) * 5 : 0;
  const hs = (look.heightScale || 1) * 1.02;
  const ws = (look.widthScale || 1) * 1.02;
  const y = -jump - bob;

  g.save();
  g.translate(p.x, p.y);
  g.scale(ws, hs);

  // 影子
  g.fillStyle = 'rgba(0,0,0,.52)';
  g.beginPath();
  g.ellipse(0, 2, 46, 9, 0, 0, Math.PI * 2);
  g.fill();

  // 鞋
  g.fillStyle = '#0d0e12';
  g.fillRect(-36, y - 20, 34, 20);
  g.fillRect(4, y - 20, 34, 20);
  g.fillStyle = '#f0ece2';
  g.fillRect(-36, y - 6, 34, 5);
  g.fillRect(4, y - 6, 34, 5);
  g.fillStyle = p.dark;
  g.fillRect(-34, y - 18, 8, 10);
  g.fillRect(26, y - 18, 8, 10);

  // 腿（大腿/小腿/膝盖）
  const legSpread = shooting ? 16 : (defending ? 20 : 6);
  g.fillStyle = skin;
  g.fillRect(-27 - legSpread * .2, y - 88, 22, 52);
  g.fillRect(6 + legSpread * .2, y - 88, 22, 52);
  g.fillRect(-24 - legSpread * .4, y - 150, 22, 66);
  g.fillRect(4 + legSpread * .4, y - 150, 22, 66);
  // 袜子
  g.fillStyle = p.color;
  g.fillRect(-27 - legSpread * .2, y - 54, 22, 18);
  g.fillRect(6 + legSpread * .2, y - 54, 22, 18);
  // 膝
  g.fillStyle = 'rgba(0,0,0,.18)';
  g.fillRect(-26 - legSpread * .3, y - 94, 20, 4);
  g.fillRect(6 + legSpread * .3, y - 94, 20, 4);

  // 短裤
  g.fillStyle = p.dark;
  g.fillRect(-40, y - 178, 80, 46);
  g.fillStyle = p.color;
  g.fillRect(-40, y - 178, 80, 8);
  g.fillRect(-40, y - 146, 80, 14);
  g.fillStyle = 'rgba(255,255,255,.16)';
  g.fillRect(-38, y - 174, 6, 28);

  // 球衣轮廓
  g.fillStyle = 'rgba(0,0,0,.65)';
  g.fillRect(-43, y - 286, 86, 116);
  // 球衣
  g.fillStyle = p.color;
  g.fillRect(-40, y - 283, 80, 112);
  g.fillStyle = 'rgba(255,255,255,.14)';
  g.fillRect(-36, y - 278, 12, 92);
  g.fillStyle = p.dark;
  g.fillRect(-40, y - 283, 80, 6);
  g.fillRect(-40, y - 179, 80, 8);
  // 肩线
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.fillRect(-40, y - 266, 12, 5);
  g.fillRect(28, y - 266, 12, 5);
  // 号码
  g.fillStyle = '#fff';
  g.font = '700 30px "Barlow Condensed", monospace';
  g.textAlign = 'center';
  g.fillText(String(p.num ?? '').slice(0, 2), 0, y - 222);
  g.textAlign = 'left';

  // 手臂：肩 → 肘 → 手，分开画，投篮时能看到抬肘和跟随
  const sleeve = look.accessory === 'sleeve';
  const armPose = (side) => {
    const sx = side * 42;
    const sy = y - 260;
    if (shooting) {
      return side > 0
        ? [[sx, sy], [sx + 30, sy - 55], [sx + 52, sy - 115]]
        : [[sx, sy], [sx - 30, sy - 40], [sx + 6, sy - 72]];
    }
    if (defending) {
      return [[sx, sy], [sx + side * 42, sy - 55], [sx + side * 60, sy - 110]];
    }
    return [[sx, sy], [sx + 18, sy - 54], [sx + 10, sy - 96]];
  };
  for (const side of [-1, 1]) {
    const [a, b, c] = armPose(side);
    drawLimb(g, a[0], a[1], b[0], b[1], 18, skin);
    drawLimb(g, b[0], b[1], c[0], c[1], 15, skin);
    // 球衣肩袖：盖住上臂根部，不要画成肩头圆球
    drawLimb(g, a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 20, p.color);
    if (sleeve && side > 0) {
      drawLimb(g, a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 20, p.dark);
    }
    // 手
    g.fillStyle = 'rgba(0,0,0,.7)';
    g.beginPath(); g.arc(c[0], c[1], 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = skin;
    g.beginPath(); g.arc(c[0], c[1], 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(0,0,0,.28)';
    g.fillRect(c[0] - 7, c[1] - 2, 2, 7);
    g.fillRect(c[0] - 2, c[1] - 3, 2, 8);
    g.fillRect(c[0] + 3, c[1] - 2, 2, 7);
  }

  // 脖子 + 头
  g.fillStyle = skin;
  g.fillRect(-11, y - 302, 22, 20);
  g.fillStyle = 'rgba(0,0,0,.65)';
  g.fillRect(-27, y - 358, 54, 60);
  g.fillStyle = skin;
  g.fillRect(-23, y - 354, 46, 54);
  // 耳
  g.fillStyle = skin;
  g.fillRect(-28, y - 338, 7, 14);
  g.fillRect(21, y - 338, 7, 14);
  // 脸
  g.fillStyle = '#18110c';
  g.fillRect(-14, y - 338, 6, 5);
  g.fillRect(8, y - 338, 6, 5);
  g.fillStyle = 'rgba(255,255,255,.7)';
  g.fillRect(-13, y - 337, 3, 2);
  g.fillRect(9, y - 337, 3, 2);
  g.fillStyle = 'rgba(90,45,30,.7)';
  g.fillRect(-2, y - 326, 4, 3);
  g.fillRect(-7, y - 316, 14, 3);
  g.fillStyle = 'rgba(0,0,0,.18)';
  g.fillRect(-22, y - 329, 44, 2);

  // 发型
  if (look.hair === 'bald') {
    g.fillStyle = 'rgba(0,0,0,.2)';
    g.fillRect(-18, y - 358, 36, 4);
  } else if (look.hair === 'afro') {
    g.fillStyle = '#120d0a';
    g.fillRect(-32, y - 384, 64, 30);
    g.fillRect(-30, y - 358, 8, 14);
    g.fillRect(22, y - 358, 8, 14);
  } else if (look.hair === 'braids') {
    g.fillStyle = '#120d0a';
    g.fillRect(-23, y - 366, 46, 12);
    for (let i = -18; i <= 18; i += 8) g.fillRect(i, y - 356, 3, 18);
  } else if (look.hair === 'long') {
    g.fillStyle = '#22150e';
    g.fillRect(-25, y - 372, 50, 14);
    g.fillRect(-31, y - 358, 8, 38);
    g.fillRect(23, y - 358, 8, 38);
  } else if (look.hair === 'dyed') {
    g.fillStyle = '#c96b8e';
    g.fillRect(-23, y - 372, 46, 16);
  } else {
    g.fillStyle = '#17110d';
    g.fillRect(-23, y - 370, 46, 13);
  }

  // 护具
  if (look.accessory === 'headband') {
    g.fillStyle = p.color;
    g.fillRect(-26, y - 350, 52, 7);
  } else if (look.accessory === 'goggles') {
    g.fillStyle = '#d7dde6';
    g.fillRect(-25, y - 344, 50, 6);
    g.fillStyle = '#101318';
    g.fillRect(-18, y - 346, 14, 8);
    g.fillRect(6, y - 346, 14, 8);
  }
  g.restore();
}

export function createPixelCourt(host) {
  const canvas = el('canvas.court-pixel', { width: W, height: H });
  const wrap = el('div.court-pixel-wrap');
  const tagLayer = el('div.court-pixel-tags');
  wrap.append(canvas, tagLayer);
  host.append(wrap);
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;

  const state = {
    attackRight: true,
    us: [],
    them: [],
    stamina: {},
    colors: { us: '#f2b23c', them: '#3d6fb5' },
    players: new Map(),
    ballHolder: null,
    shot: null,
    netFlash: 0,
    score: null,
    camX: 430,
    camY: 150,
    camZoom: 1.3,
    tagEls: new Map(),
  };

  const keyOf = (side, p) => `${side}:${p.id}`;

  function sync(list, side) {
    const seen = new Set();
    for (const p of list.slice(0, 5)) {
      const key = keyOf(side, p);
      seen.add(key);
      let rec = state.players.get(key);
      if (!rec) {
        rec = {
          id: p.id, side, num: p.num, pos: p.pos,
          x: side === 'us' ? 280 : 360, y: 240,
          tx: 320, ty: 240, dir: 1,
          color: side === 'us' ? state.colors.us : state.colors.them,
          dark: side === 'us' ? '#8c5a1f' : '#1f3d69',
          state: 'idle', shootStart: 0, phase: (hashStr(p.id) % 100) / 20,
        };
        state.players.set(key, rec);
      }
      rec.p = p;
      rec.look = lookOf(p);
      rec.color = side === 'us' ? state.colors.us : state.colors.them;
      rec.dark = side === 'us' ? '#8c5a1f' : '#1f3d69';
    }
    for (const [key, rec] of state.players) {
      if (rec.side === side && !seen.has(key)) state.players.delete(key);
    }
  }

  function retarget() {
    const offense = state.attackRight ? state.us : state.them;
    const defense = state.attackRight ? state.them : state.us;
    for (const [list, defending] of [[offense, false], [defense, true]]) {
      const table = defending ? DEF : OFF;
      const side = defending
        ? (state.attackRight ? 'them' : 'us')
        : (state.attackRight ? 'us' : 'them');
      const used = new Set();
      for (const p of list.slice(0, 5)) {
        const rec = state.players.get(`${side}:${p.id}`);
        if (!rec) continue;
        let key = p.pos;
        if (used.has(key)) key = POS_ORDER.find((k) => !used.has(k)) || key;
        used.add(key);
        const spot = table[key] || table.SF;
        rec.tx = state.attackRight ? spot.x : W - spot.x;
        rec.ty = spot.y;
        rec.defending = defending;
      }
    }
    for (const rec of state.players.values()) {
      if (rec.state !== 'shoot') rec.state = rec.defending ? 'defend' : 'idle';
    }
  }

  function snapAll() {
    for (const rec of state.players.values()) {
      rec.x = rec.tx;
      rec.y = rec.ty;
    }
  }

  function update({ us, them, stamina = {} }) {
    state.us = us || [];
    state.them = them || [];
    state.stamina = stamina || {};
    sync(state.us, 'us');
    sync(state.them, 'them');
    retarget();
    // 球权换了以后，持球人必须属于当前进攻方
    const attackSide = state.attackRight ? 'us' : 'them';
    const list = state.attackRight ? state.us : state.them;
    const holder = state.ballHolder
      ? state.players.get(`${attackSide}:${state.ballHolder}`)
      : null;
    if (!holder && list[0]) state.ballHolder = list[0].id;
  }

  function setPossession(side) {
    const wasRight = state.attackRight;
    state.attackRight = side === 'us';
    state.shot = null;
    state.netFlash = 0;
    const list = side === 'us' ? state.us : state.them;
    state.ballHolder = list[0] ? list[0].id : null;
    retarget();
    // 换边时直接把球员放到新半场，避免球从对面中场飞过来
    if (wasRight !== state.attackRight) snapAll();
  }

  function shoot({ side, by, made, pts = 2 }) {
    const wasRight = state.attackRight;
    state.attackRight = side === 'us';
    if (wasRight !== state.attackRight) {
      retarget();
      snapAll();
    }
    const key = `${side}:${by}`;
    let shooter = state.players.get(key);
    if (!shooter) {
      const first = (side === 'us' ? state.us : state.them)[0];
      shooter = first && state.players.get(`${side}:${first.id}`);
    }
    if (!shooter) return;
    const hoop = state.attackRight ? HOOPS.right : HOOPS.left;
    shooter.state = 'shoot';
    shooter.shootStart = performance.now();
    state.ballHolder = null;
    state.shot = {
      side,
      fromX: shooter.x,
      fromY: shooter.y - 36,
      toX: hoop.x,
      toY: hoop.y,
      start: performance.now(),
      dur: 900,
      made: !!made,
      pts,
    };
    shooter.dir = state.attackRight ? 1 : -1;
    retarget();
  }

  function setColors(us, them, label, themAlt) {
    const rgb = (hex) => {
      const s = String(hex || '').replace('#', '');
      if (s.length !== 6) return [0, 0, 0];
      return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
    };
    const dist = (a, b) => {
      const [r1, g1, b1] = rgb(a);
      const [r2, g2, b2] = rgb(b);
      return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
    };
    let opp = them || '#3d6fb5';
    if (dist(us, opp) < 70 && themAlt && dist(us, themAlt) > dist(us, opp) + 20) opp = themAlt;
    if (dist(us, opp) < 35) opp = '#e9e6dc';
    state.colors.us = us || '#f2b23c';
    state.colors.them = opp;
    for (const rec of state.players.values()) {
      rec.color = rec.side === 'us' ? state.colors.us : state.colors.them;
    }
  }

  function setScore(score) {
    state.score = score || null;
  }

  // 名字用 DOM 画，保证缩放后仍然清晰；位置每帧跟着镜头走
  function updateNameTags() {
    const cw = canvas.clientWidth || W;
    const ch = canvas.clientHeight || (W * H / W);
    const sx = cw / W;
    const sy = ch / H;
    const placed = [];
    const list = [...state.players.values()].sort((a, b) => a.y - b.y);
    const alive = new Set();
    for (const rec of list) {
      const key = `${rec.side}:${rec.id}`;
      alive.add(key);
      let tag = state.tagEls.get(key);
      if (!tag) {
        tag = el('div.cpx-tag');
        tag.append(el('i.cpx-bar'));
        tag.append(el('span.cpx-name'));
        tagLayer.append(tag);
        state.tagEls.set(key, tag);
      }
      const cn = rec.p && rec.p.cn ? String(rec.p.cn).split('·').pop() : '';
      if (!cn) { tag.style.display = 'none'; continue; }
      const label = cn.length > 3 ? cn.slice(-3) : cn;
      tag.querySelector('.cpx-name').textContent = label;
      tag.querySelector('.cpx-bar').style.background = rec.color;
      const wx = (rec.x - state.camX) * state.camZoom + W / 2;
      const wy = (rec.y - 62 * ((rec.look && rec.look.heightScale) || 1) - 14 - state.camY) * state.camZoom + H / 2;
      if (wx < -30 || wx > W + 30 || wy < -10 || wy > H + 20) {
        tag.style.display = 'none';
        continue;
      }
      const wpx = label.length * 12 + 16;
      const hpx = 17;
      let left = wx * sx - wpx / 2;
      let top = wy * sy - hpx;
      let ok = false;
      for (let tries = 0; tries < 4 && !ok; tries++) {
        ok = !placed.some((r) => left < r.x + r.w && left + wpx > r.x && top < r.y + r.h && top + hpx > r.y);
        if (!ok) top -= hpx + 2;
      }
      if (!ok) { tag.style.display = 'none'; continue; }
      placed.push({ x: left, y: top, w: wpx, h: hpx });
      tag.style.display = 'flex';
      tag.style.left = `${(left / cw) * 100}%`;
      tag.style.top = `${(top / ch) * 100}%`;
    }
    for (const [key, tag] of state.tagEls) {
      if (!alive.has(key)) { tag.remove(); state.tagEls.delete(key); }
    }
  }

  function tick(now) {
    if (!canvas.isConnected) return;
    const dt = 1 / 60;
    // 球员移动
    for (const rec of state.players.values()) {
      const k = Math.min(1, dt * 8);
      rec.x += (rec.tx - rec.x) * k;
      rec.y += (rec.ty - rec.y) * k;
      if (Math.abs(rec.tx - rec.x) > 0.5) rec.dir = rec.tx > rec.x ? 1 : -1;
      if (rec.state === 'shoot' && now - rec.shootStart > 1100) rec.state = rec.defending ? 'defend' : 'idle';
    }

    // 镜头：跟着进攻半场缓慢横移，不硬切
    const targetX = state.attackRight ? 430 : 210;
    state.camX += (targetX - state.camX) * 0.06;
    state.camY += (150 - state.camY) * 0.06;

    g.fillStyle = '#07090c';
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W / 2 - state.camX * state.camZoom, H / 2 - state.camY * state.camZoom);
    g.scale(state.camZoom, state.camZoom);

    drawCrowd(g, now);
    drawCourt(g);

    // 球员按 y 排序，靠前的后画
    const list = [...state.players.values()].sort((a, b) => a.y - b.y);
    for (const rec of list) drawPlayer(g, rec, now);
    updateNameTags();

    // 球
    const shot = state.shot;
    if (shot) {
      const t = Math.min(1, (now - shot.start) / shot.dur);
      const x = shot.fromX + (shot.toX - shot.fromX) * t;
      const y = shot.fromY + (shot.toY - shot.fromY) * t - Math.sin(t * Math.PI) * 110;
      drawBall(g, x, y, 7);
      if (t >= 1) {
        if (shot.made) {
          state.netFlash = 1;
          g.fillStyle = 'rgba(255,225,170,.28)';
          g.fillRect(shot.toX - 16, shot.toY - 8, 32, 34);
        }
        state.shot = null;
        const list2 = shot.side === 'us' ? state.us : state.them;
        state.ballHolder = list2[0] ? list2[0].id : null;
        if (shot.made) state.netFlash = 1;
      }
    } else {
      const holder = state.ballHolder
        ? state.players.get(`${state.attackRight ? 'us' : 'them'}:${state.ballHolder}`)
        : null;
      if (holder) {
        const dribble = Math.abs(Math.sin(now / 120 + holder.phase)) * 8;
        drawBall(g, holder.x + 12, holder.y - 34 + dribble, 7);
      }
    }
    if (state.netFlash > 0) state.netFlash -= dt * 2;
    g.restore();
  }

  // 持球人默认球权
  state.ballHolder = null;

  function loop(now) {
    tick(now);
    if (canvas.isConnected) requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  return {
    state,
    node: canvas,
    update,
    shoot,
    setPossession,
    setColors,
    setScore,
    attack: () => state.attackRight,
  };
}

/** 最后一分钟的最后一球：镜头拉近的高清像素绝杀回放 */
export function playClutchShot({
  player, defender, side, made, points = 2, label = '绝杀',
  usAbbr = 'MAM', themAbbr = 'OPP', usScore = 0, themScore = 0,
  color = '#f2b23c', dark = '#8c5a1f', oppColor = '#3d6fb5', oppDark = '#1f3d69',
  duration = 2800,
} = {}) {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      resolve();
      return;
    }
    // 两队同色时，防守方用白色/客场色，别让画面糊成一片
    const rgb = (hex) => {
      const s = String(hex || '').replace('#', '');
      if (s.length !== 6) return [0, 0, 0];
      return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
    };
    const dist = (a, b) => {
      const [r1, g1, b1] = rgb(a);
      const [r2, g2, b2] = rgb(b);
      return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
    };
    let shooterColor = color;
    let defenderColor = oppColor;
    if (dist(shooterColor, defenderColor) < 40) defenderColor = '#e9e6dc';

    const ov = el('div.pc');
    const card = el('div.pc-card');
    const head = el('div.pc-head');
    head.append(el('span.pc-kicker', { text: 'CLUTCH SHOT · 最后两分钟' }));
    head.append(el('span.pc-score', { text: `${usAbbr} ${usScore} : ${themScore} ${themAbbr}` }));
    head.append(el('span.pc-live', { text: '● REPLAY' }));
    card.append(head);

    const canvas = el('canvas.pc-canvas', { width: 960, height: 540 });
    card.append(canvas);

    const foot = el('div.pc-foot');
    const idBox = el('div.pc-id');
    if (player) idBox.append(playerFace(player, { cls: 'pc-portrait', num: false }));
    const meta = el('div.pc-meta');
    meta.append(el('b', { text: player ? player.cn : '关键一投' }));
    meta.append(el('span', {
      text: player
        ? `${side === 'us' ? usAbbr : themAbbr} · ${player.pos || '球员'} · #${player.num ?? ''}`
        : `${side === 'us' ? usAbbr : themAbbr} · 最后一球`,
    }));
    idBox.append(meta);
    foot.append(idBox);
    const tag = el('div.pc-tag');
    tag.append(el('b', { text: label }));
    tag.append(el('span', { text: `${points} 分 · ${made ? '命中' : '不中'}` }));
    foot.append(tag);
    const skip = el('button.btn.btn-outline.btn-sm', { text: '跳过' });
    foot.append(skip);
    card.append(foot);
    ov.append(card);
    document.body.append(ov);

    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    const start = performance.now();
    let done = false;
    let raf = 0;
    const close = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      ov.remove();
      document.removeEventListener('keydown', onKey);
      resolve();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    skip.onclick = close;
    ov.onclick = (e) => { if (e.target === ov) close(); };

    const shooterLook = lookOf(player || { id: 'shooter', en: '', pos: 'SG', era: '1990s' });
    const defLook = defender
      ? lookOf(defender)
      : { ...shooterLook, heightScale: 1.03, widthScale: 1.02, hair: 'short', accessory: 'none' };
    const shooter = {
      id: player ? player.id : 'shooter', num: player ? player.num : 0,
      color: shooterColor, dark, look: shooterLook, x: 320, y: 470,
      pose: 'dribble', jump: 0, anim: 0,
    };
    const def = {
      id: 'defender', num: 0, color: defenderColor, dark: oppDark, look: defLook,
      x: 470, y: 474, pose: 'defend', jump: 0, anim: 0,
    };
    const hoop = { x: 790, y: 94 };

    const draw = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const push = 1.01 + Math.sin(Math.min(1, t) * Math.PI) * 0.045;
      g.save();
      g.translate(480, 270);
      g.scale(push, push);
      g.translate(-480, -270);
      drawCinematicCourt(g, now);

      const air = t > 0.34 ? Math.sin(Math.min(1, (t - 0.34) / 0.34) * Math.PI) * 44 : 0;
      shooter.pose = t > 0.34 ? 'shoot' : 'dribble';
      shooter.jump = air;
      shooter.anim = t;
      def.pose = 'defend';
      def.jump = 0;
      def.anim = t;
      drawHero(g, def, now);
      drawHero(g, shooter, now);

      if (t < 0.34) {
        const bounce = Math.abs(Math.sin(now / 130)) * 46;
        drawCinBall(g, shooter.x + 38, 446 - bounce, 24);
      } else if (t < 0.47) {
        // 球举到出手点
        drawCinBall(g, shooter.x + 130, shooter.y - 375, 24);
      } else {
        const k = Math.min(1, (t - 0.47) / 0.36);
        const sx = shooter.x + 130;
        const sy = shooter.y - 375;
        const x = sx + (hoop.x - sx) * k;
        const y = sy + (hoop.y - sy) * k - Math.sin(k * Math.PI) * 90;
        drawCinBall(g, x, y, 24);
        if (k >= 1) {
          if (made) {
            g.fillStyle = 'rgba(255,230,175,.4)';
            g.fillRect(hoop.x - 62, hoop.y - 20, 124, 96);
          } else {
            g.fillStyle = 'rgba(255,90,70,.3)';
            g.fillRect(hoop.x - 40, hoop.y - 12, 80, 28);
          }
        }
      }
      g.restore();

      const vg = g.createRadialGradient(480, 270, 220, 480, 270, 640);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,.58)');
      g.fillStyle = vg;
      g.fillRect(0, 0, 960, 540);
    };

    const tick = (now) => {
      if (done) return;
      draw(now);
      if ((now - start) / duration < 1) raf = requestAnimationFrame(tick);
      else setTimeout(close, 350);
    };
    raf = requestAnimationFrame(tick);
  });
}

