// 音效：全部用 WebAudio 现场合成，不加载任何音频文件。
// 浏览器要求先有用户手势才能出声，所以 AudioContext 懒创建。

let ctx = null;
let master = null;
let enabled = true;
let sharedNoise = null;

try {
  const saved = localStorage.getItem('r2r.sfx');
  if (saved === '0') enabled = false;
} catch (e) { /* ignore */ }

function ensure() {
  if (!enabled) return null;
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  return ctx;
}

/** 所有音效共用一条两秒白噪声，省得每次入网都重新分配 */
function noiseBuffer(c) {
  if (sharedNoise) return sharedNoise;
  const len = Math.floor(c.sampleRate * 2);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  sharedNoise = buf;
  return buf;
}

/** 空心入网：一段带通噪声 + 快速衰减 */
export function swish(gain = 0.5) {
  const c = ensure(); if (!c) return;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2600;
  bp.Q.value = 0.9;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5 * gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  src.connect(bp).connect(g).connect(master);
  src.start(t, Math.random() * 1.5, 0.24);
}

/** 打铁：低频闷响 */
export function clank(gain = 0.4) {
  const c = ensure(); if (!c) return;
  const o = c.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(240, c.currentTime);
  o.frequency.exponentialRampToValueAtTime(110, c.currentTime + 0.12);
  const g = c.createGain();
  g.gain.setValueAtTime(0.35 * gain, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.16);
  o.connect(g).connect(master);
  o.start();
  o.stop(c.currentTime + 0.18);
}

/** 观众声浪：一段低频噪声缓缓涨起来 */
export function crowd(gain = 0.6, seconds = 1.1) {
  const c = ensure(); if (!c) return;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.28 * gain, t + seconds * 0.25);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  src.connect(lp).connect(g).connect(master);
  src.start(t, Math.random() * 0.8, seconds + 0.05);
}

/** 节末蜂鸣 */
export function buzzer(gain = 0.5) {
  const c = ensure(); if (!c) return;
  const o = c.createOscillator();
  o.type = 'square';
  o.frequency.value = 165;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.22 * gain, c.currentTime + 0.01);
  g.gain.setValueAtTime(0.22 * gain, c.currentTime + 0.5);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.62);
  o.connect(g).connect(master);
  o.start();
  o.stop(c.currentTime + 0.64);
}

/** 终场长哨 */
export function horn(gain = 0.7) {
  const c = ensure(); if (!c) return;
  [110, 165].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.16 * gain, c.currentTime + 0.03);
    g.gain.setValueAtTime(0.16 * gain, c.currentTime + 0.9);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 1.2 + i * 0.1);
    o.connect(g).connect(master);
    o.start();
    o.stop(c.currentTime + 1.4);
  });
}

/** 暂停哨 */
export function whistle(gain = 0.5) {
  const c = ensure(); if (!c) return;
  const o = c.createOscillator();
  o.type = 'sine';
  const t = c.currentTime;
  o.frequency.setValueAtTime(1900, t);
  o.frequency.linearRampToValueAtTime(2300, t + 0.08);
  o.frequency.linearRampToValueAtTime(1850, t + 0.2);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16 * gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
  o.connect(g).connect(master);
  o.start();
  o.stop(t + 0.28);
}

/** UI 轻点 */
export function tick(gain = 0.25) {
  const c = ensure(); if (!c) return;
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.value = 880;
  const g = c.createGain();
  g.gain.setValueAtTime(0.06 * gain, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.06);
  o.connect(g).connect(master);
  o.start();
  o.stop(c.currentTime + 0.07);
}

/** 心跳：紧张段落 */
export function heartbeat(gain = 0.6) {
  const c = ensure(); if (!c) return;
  [0, 0.16].forEach((offset, i) => {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, c.currentTime + offset);
    o.frequency.exponentialRampToValueAtTime(45, c.currentTime + offset + 0.12);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime + offset);
    g.gain.exponentialRampToValueAtTime((i ? 0.12 : 0.2) * gain, c.currentTime + offset + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + offset + 0.14);
    o.connect(g).connect(master);
    o.start(c.currentTime + offset);
    o.stop(c.currentTime + offset + 0.16);
  });
}

export function isEnabled() { return enabled; }
export function setEnabled(v) {
  enabled = !!v;
  try { localStorage.setItem('r2r.sfx', enabled ? '1' : '0'); } catch (e) { /* ignore */ }
  if (enabled) ensure();
  else if (master) master.gain.value = 0;
  if (enabled && master) master.gain.value = 0.5;
}

/** 第一次用户手势时调用，解锁音频 */
export function unlock() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume().catch(() => {});
}

export const Sfx = { swish, clank, crowd, buzzer, horn, whistle, tick, heartbeat, unlock, isEnabled, setEnabled };
