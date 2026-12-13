// 像素关键镜头：绝杀/制胜球时切进一个 320×180 的复古回放。
// 只负责演出，不改比赛数据；播完或跳过返回 Promise。
import { el } from './dom.js';
import { Sfx } from './audio.js';

const W = 320;
const H = 180;
const PIXEL_KEY = 'r2r.pixelCutin';

export function pixelEnabled() {
  try { return localStorage.getItem(PIXEL_KEY) !== '0'; } catch (e) { return true; }
}

export function setPixelEnabled(on) {
  try { localStorage.setItem(PIXEL_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
}

function drawCrowd(g, t) {
  g.fillStyle = '#07090c';
  g.fillRect(0, 0, W, 104);
  // 暗色观众席：一行行小方块，偶尔闪一下
  for (let y = 4; y < 96; y += 4) {
    for (let x = 0; x < W; x += 4) {
      const n = (x * 13 + y * 7 + ((x * y) % 11)) % 19;
      if (n < 3) g.fillStyle = '#151a21';
      else if (n < 7) g.fillStyle = '#0e1218';
      else if (n < 10) g.fillStyle = '#1a2028';
      else if (n < 12) g.fillStyle = '#241a16';
      else continue;
      g.fillRect(x, y, 3, 2);
    }
  }
  // 看台横栏
  g.fillStyle = 'rgba(255,255,255,.05)';
  for (let y = 28; y < 100; y += 34) g.fillRect(0, y, W, 1);
  // 顶灯
  g.fillStyle = 'rgba(255,240,190,.12)';
  g.fillRect(24, 0, 3, 14);
  g.fillRect(292, 0, 3, 14);
  // 闪光灯
  const flash = Math.sin(t * 40) > 0.86 || t > 0.82;
  if (flash) {
    for (let i = 0; i < 20; i++) {
      const x = (i * 47 + 23) % W;
      const y = 8 + ((i * 29) % 78);
      g.fillStyle = i % 3 ? '#d9e6ff' : '#fff3c4';
      g.fillRect(x, y, 2, 2);
    }
  }
}

function drawCourt(g, t) {
  // 地板
  g.fillStyle = '#5c3f28';
  g.fillRect(0, 100, W, H - 100);
  for (let i = 0; i < 10; i++) {
    g.fillStyle = i % 2 ? '#63452b' : '#573b25';
    g.fillRect(i * 34, 100, 34, H - 100);
  }
  // 地板线
  g.strokeStyle = 'rgba(255,225,185,.38)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, 138);
  g.lineTo(W, 138);
  g.stroke();
  // 禁区
  g.strokeStyle = 'rgba(255,225,185,.45)';
  g.beginPath();
  g.arc(258, 112, 42, Math.PI * 0.5, Math.PI * 1.5);
  g.stroke();
  g.beginPath();
  g.moveTo(216, 70);
  g.lineTo(216, 154);
  g.stroke();
  // 篮架
  g.fillStyle = '#2b3038';
  g.fillRect(286, 38, 3, 84);
  g.fillRect(268, 62, 18, 2);
  g.fillStyle = '#d7dde6';
  g.fillRect(258, 56, 24, 26);
  g.fillStyle = '#0b0d10';
  g.fillRect(261, 59, 18, 20);
  g.fillStyle = '#ff5a44';
  g.fillRect(252, 84, 14, 2);
  // 网
  g.strokeStyle = 'rgba(235,240,250,.75)';
  g.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const wave = Math.sin(t * 26 + i) * (t > 0.8 ? 2.2 : 0.5);
    g.beginPath();
    g.moveTo(252 + i * 3, 86);
    g.lineTo(255 + i * 3 + wave, 98);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(252, 94);
  g.lineTo(266, 94);
  g.stroke();
}

function drawPlayer(g, { x, ground, color, dark, num, jump = 0, armsUp = 0, lean = 0, facing = 1 }) {
  const y = ground - jump;
  const skin = '#a86b45';
  // 影子
  g.fillStyle = 'rgba(0,0,0,.42)';
  g.beginPath();
  g.ellipse(x + 5, ground + 1, 12, 3.2, 0, 0, Math.PI * 2);
  g.fill();
  // 腿
  g.fillStyle = skin;
  g.fillRect(x + 2, y - 16, 4, 12);
  g.fillRect(x + 8, y - 16 + (lean ? 1 : 0), 4, 12);
  // 短裤
  g.fillStyle = dark;
  g.fillRect(x + 1, y - 20, 12, 6);
  // 球衣
  g.fillStyle = color;
  g.fillRect(x, y - 33, 14, 14);
  g.fillStyle = 'rgba(255,255,255,.18)';
  g.fillRect(x + 2, y - 31, 3, 9);
  // 号码
  g.fillStyle = '#fff';
  g.font = '6px "Barlow Condensed", monospace';
  g.textAlign = 'center';
  g.fillText(String(num ?? '').slice(0, 2), x + 7, y - 23);
  g.textAlign = 'left';
  // 头
  g.fillStyle = skin;
  g.fillRect(x + 4, y - 42, 7, 8);
  g.fillStyle = '#1a1410';
  g.fillRect(x + 4, y - 43, 7, 3);
  // 手臂
  g.fillStyle = skin;
  if (armsUp) {
    g.fillRect(x - 3, y - 38, 3, 10);
    g.fillRect(x + 14, y - 38, 3, 10);
  } else {
    g.fillRect(x - 3, y - 30, 3, 9);
    g.fillRect(x + 14, y - 30, 3, 9);
  }
  // 球衣侧影
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.fillRect(x + (facing > 0 ? 12 : 0), y - 33, 2, 14);
}

function drawBall(g, x, y, size = 4) {
  g.fillStyle = '#1b0f07';
  g.fillRect(x - 1, y - 1, size + 2, size + 2);
  g.fillStyle = '#e8893a';
  g.fillRect(x, y, size, size);
  g.fillStyle = '#ffd08a';
  g.fillRect(x + 1, y + 1, 1, 1);
}

function drawScene(g, t, o) {
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, W, H);
  drawCrowd(g, t);
  drawCourt(g, t);

  // 记分牌
  g.fillStyle = 'rgba(3,5,7,.88)';
  g.fillRect(6, 5, 190, 22);
  g.strokeStyle = 'rgba(255,255,255,.16)';
  g.strokeRect(6.5, 5.5, 190, 22);
  g.fillStyle = '#f2b23c';
  g.font = '7px "Barlow Condensed", monospace';
  g.fillText('PIXEL REPLAY', 12, 13);
  g.fillStyle = '#e9e7e1';
  g.font = '10px "Barlow Condensed", monospace';
  g.fillText(`${o.usAbbr} ${o.usScore}  :  ${o.themScore} ${o.themAbbr}`, 12, 24);
  g.fillStyle = '#ff6a52';
  g.fillRect(174, 10, 4, 4);

  // 球员：投篮者 + 防守者，2–3 人足够
  const p = t;
  const jumping = p > 0.42 && p < 0.78;
  const jumper = jumping ? Math.sin(((p - 0.42) / 0.36) * Math.PI) * 15 : 0;
  const arms = p > 0.38;
  drawPlayer(g, {
    x: 108, ground: 152, color: o.color, dark: o.dark, num: o.num,
    jump: jumper, armsUp: arms ? 1 : 0, facing: 1,
  });
  drawPlayer(g, {
    x: 146, ground: 154, color: o.oppColor, dark: o.oppDark, num: 'D',
    jump: p > 0.4 && p < 0.76 ? 7 : 0, armsUp: p > 0.36 ? 1 : 0, facing: -1,
  });

  // 球：运球 → 起跳 → 弧线
  if (p < 0.42) {
    const bounce = Math.abs(Math.sin(p * 26)) * 18;
    drawBall(g, 126, 150 - bounce, 4);
  } else if (p < 0.62) {
    drawBall(g, 121, 116 - jumper, 4);
  } else {
    const k = Math.min(1, (p - 0.62) / 0.3);
    const x = 124 + (258 - 124) * k;
    const startY = 112 - jumper;
    const endY = 86;
    const y = startY + (endY - startY) * k - Math.sin(k * Math.PI) * 55;
    drawBall(g, x, y, 4);
    // 尾迹
    g.fillStyle = 'rgba(255,180,90,.25)';
    g.fillRect(x - 4, y + 2, 2, 2);
  }

  // 进球闪光 / 网
  if (p > 0.88) {
    g.fillStyle = 'rgba(255,225,170,.22)';
    g.fillRect(240, 60, 34, 44);
  }
}

export function playPixelMoment(opts) {
  return new Promise((resolve) => {
    if (!pixelEnabled()) {
      resolve();
      return;
    }
    if (typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      resolve();
      return;
    }

    const ov = el('div.px-cut');
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    const card = el('div.px-card');
    const head = el('div.px-head');
    head.append(el('span.px-kicker', { text: opts.kicker || 'KEY MOMENT · 关键镜头' }));
    head.append(el('span.px-live', { text: '● REPLAY' }));
    card.append(head);

    const canvas = el('canvas.px-canvas', { width: W, height: H });
    card.append(canvas);

    const foot = el('div.px-foot');
    const name = el('div.px-name');
    name.append(el('b', { text: opts.playerName || '关键一投' }));
    name.append(el('span', { text: `${opts.label} · ${opts.points} 分` }));
    foot.append(name);
    const skip = el('button.btn.btn-outline.btn-sm', { text: '跳过' });
    foot.append(skip);
    card.append(foot);
    ov.append(card);
    document.body.append(ov);

    const g = canvas.getContext('2d');
    const started = performance.now();
    const duration = opts.duration || 2400;
    let raf = 0;
    let done = false;
    const sfxTimers = [];

    const close = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      sfxTimers.forEach(clearTimeout);
      ov.remove();
      document.removeEventListener('keydown', onKey);
      resolve();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    skip.onclick = close;
    ov.onclick = (e) => { if (e.target === ov) close(); };

    const tick = (now) => {
      if (done) return;
      const t = Math.min(1, (now - started) / duration);
      drawScene(g, t, {
        ...opts,
        color: opts.color || '#f2b23c',
        dark: opts.dark || '#8c5a1f',
        oppColor: opts.oppColor || '#3d6fb5',
        oppDark: opts.oppDark || '#1f3d69',
      });
      if (t < 1) raf = requestAnimationFrame(tick);
      else setTimeout(close, 350);
    };
    raf = requestAnimationFrame(tick);

    // 音效跟着时长走
    sfxTimers.push(setTimeout(() => Sfx.swish?.(0.55), duration * 0.6));
    sfxTimers.push(setTimeout(() => Sfx.crowd?.(0.75), duration * 0.73));
  });
}
