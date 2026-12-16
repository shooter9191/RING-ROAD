// 音效：优先播放 assets/sfx 下的现场录音（许可见 docs/SFX_CREDITS.md），
// 采样没载入 / 离线打不开时退回 WebAudio 现场合成。
// 浏览器要求先有用户手势才能出声，所以 AudioContext 懒创建。

let ctx = null;
let master = null;
let enabled = true;
let sharedNoise = null;
// 浏览器规定：没有用户手势之前不能出声。没有手势就一个音都不建，
// 免得控制台刷「AudioContext was not allowed to start」。
let gesture = false;

try {
  const saved = localStorage.getItem('r2r.sfx');
  if (saved === '0') enabled = false;
} catch (e) { /* ignore */ }

function ensure() {
  if (!enabled || !gesture) return null;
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
  loadSamples(ctx);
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

/* ---------- 真实采样，读不到就继续用下面的合成音 ---------- */
const SAMPLE_NAMES = ['swish', 'dunk', 'rim', 'backboard', 'dribble1', 'dribble2', 'dribble3', 'dribble4', 'crowd', 'cheer1', 'cheer2'];
const samples = {};
let samplesLoading = null;

function loadSamples(c) {
  if (samplesLoading) return samplesLoading;
  samplesLoading = (async () => {
    let base;
    try { base = new URL('../../assets/sfx/', import.meta.url); } catch (e) { return; }
    await Promise.all(SAMPLE_NAMES.map(async (name) => {
      try {
        const res = await fetch(new URL(name === 'dunk' ? 'dunk.wav' : `${name}.mp3`, base));
        if (!res.ok) return;
        samples[name] = await c.decodeAudioData(await res.arrayBuffer());
      } catch (e) { /* 单个失败不影响其它，继续用合成音 */ }
    }));
    if (wantBed && bed && !bed.sampled && samples.crowd) swapBed();
  })();
  return samplesLoading;
}

/** 播一条采样；还没载入或解码失败返回 false，由调用方退回合成音 */
function playSample(name, gain = 1) {
  const c = ensure(); if (!c) return false;
  if (!samples[name]) { loadSamples(c); return false; }
  const src = c.createBufferSource();
  src.buffer = samples[name];
  src.playbackRate.value = 0.96 + Math.random() * 0.08;
  const g = c.createGain();
  g.gain.value = Math.max(0, gain);
  src.connect(g).connect(master);
  src.start();
  return true;
}

/** 空心入网：一段带通噪声 + 快速衰减 */
export function swish(gain = 0.5) {
  if (playSample('swish', gain)) return;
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

/** 扣篮有篮圈冲击和篮架震动，离线也保留低频撞击。 */
export function dunk(gain = 0.8) {
  if (playSample('dunk', gain)) return;
  backboard(gain * 0.85);
  heartbeat(gain * 0.65);
}

/** 打铁：低频闷响 */
export function clank(gain = 0.4) {
  if (playSample('rim', gain * 1.2)) return;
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

/** 打板 / 封盖 */
export function backboard(gain = 0.5) {
  if (playSample('backboard', gain)) return;
  clank(gain);
}

/** 运球拍地：四段不同的拍球采样轮着放，避免每一下都一模一样 */
export function dribble(gain = 0.5) {
  if (playSample(`dribble${1 + Math.floor(Math.random() * 4)}`, gain)) return;
  const c = ensure(); if (!c) return;
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(120, c.currentTime);
  o.frequency.exponentialRampToValueAtTime(55, c.currentTime + 0.07);
  const g = c.createGain();
  g.gain.setValueAtTime(0.16 * gain, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.1);
  o.connect(g).connect(master);
  o.start();
  o.stop(c.currentTime + 0.12);
}

/** 观众声浪：一段低频噪声缓缓涨起来 */
export function crowd(gain = 0.6, seconds = 1.1) {
  if (playSample(Math.random() < 0.5 ? 'cheer1' : 'cheer2', Math.min(1, gain * 0.9))) return;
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

/** 球鞋急停摩擦：短促的扫频噪声 */
export function squeak(gain = 0.3) {
  const c = ensure(); if (!c) return;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1300, t);
  bp.frequency.exponentialRampToValueAtTime(2500, t + 0.07);
  bp.Q.value = 5;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.12 * gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
  src.connect(bp).connect(g).connect(master);
  src.start(t, Math.random() * 0.8, 0.14);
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

/* ---------- 现场底噪 ----------
   比赛进行时一直铺着的观众席：一条循环的带通噪声 + 缓慢起伏，
   音量跟着场面冷热走（0 安静 ～ 1 沸腾）。 */
let bed = null;
let wantBed = false;
let bedLevel = 0.3;

/** 采样底噪到了以后，把先前的噪声底噪换成观众席录音 */
function swapBed() {
  if (!bed || bed.sampled || !samples.crowd || !ctx) return;
  const old = bed;
  bed = null;
  try { old.g.gain.cancelScheduledValues(ctx.currentTime); old.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.15); } catch (e) { /* ignore */ }
  setTimeout(() => { try { old.src.stop(); old.lfo.stop(); } catch (e) { /* 已经停了 */ } }, 700);
  startAmbience();
}

export function startAmbience() {
  wantBed = true;
  const c = ensure();
  if (!c || bed) return;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.05, c.currentTime + 1.5);
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.11;
  const depth = c.createGain();
  depth.gain.value = samples.crowd ? 0.03 : 0.012;
  lfo.connect(depth).connect(g.gain);
  const src = c.createBufferSource();
  src.loop = true;
  let sampled = false;
  if (samples.crowd) {
    src.buffer = samples.crowd;
    src.connect(g).connect(master);
    sampled = true;
  } else {
    src.buffer = noiseBuffer(c);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 640;
    bp.Q.value = 0.55;
    src.connect(bp).connect(g).connect(master);
  }
  src.start();
  lfo.start();
  bed = { src, g, lfo, sampled };
  setAmbience(bedLevel);
}

export function setAmbience(level) {
  bedLevel = Math.max(0, Math.min(1, Number(level) || 0));
  if (!bed || !ctx) return;
  const v = bed.sampled ? 0.10 + 0.55 * bedLevel : 0.02 + 0.085 * bedLevel;
  bed.g.gain.cancelScheduledValues(ctx.currentTime);
  bed.g.gain.setTargetAtTime(v, ctx.currentTime, 0.7);
}

export function stopAmbience() {
  wantBed = false;
  if (!bed) return;
  const { src, g, lfo } = bed;
  bed = null;
  const t = ctx.currentTime;
  g.gain.cancelScheduledValues(t);
  g.gain.setTargetAtTime(0.0001, t, 0.3);
  setTimeout(() => {
    try { src.stop(); lfo.stop(); } catch (e) { /* 已经停了 */ }
  }, 1200);
}

export function isEnabled() { return enabled; }
// 跳过时切断已经排程的采样、振荡器和底噪。下一次播放使用新的输出节点。
export function stopAll() {
  wantBed = false;
  if (bed) {
    bed.src.stop();
    bed.lfo.stop();
    bed = null;
  }
  if (!ctx) return;
  master.disconnect();
  master = ctx.createGain();
  master.gain.value = enabled ? 0.5 : 0;
  master.connect(ctx.destination);
}
export function setEnabled(v) {
  enabled = !!v;
  try { localStorage.setItem('r2r.sfx', enabled ? '1' : '0'); } catch (e) { /* ignore */ }
  if (enabled) ensure();
  else if (master) master.gain.value = 0;
  if (enabled && master) master.gain.value = 0.5;
}

/** 第一次用户手势时调用，解锁音频 */
export function unlock() {
  gesture = true;
  const c = ensure();
  if (c && c.state === 'suspended') c.resume().catch(() => {});
}

// 任何一次点按 / 按键都算「用户已经动过手」，之后才允许建 AudioContext
if (typeof window !== 'undefined' && window.addEventListener) {
  const onGesture = () => {
    gesture = true;
    // 比赛早就开了、底噪却因为还没手势没铺上：现在补上
    if (wantBed && !bed) startAmbience();
  };
  for (const ev of ['pointerdown', 'keydown', 'touchend']) {
    window.addEventListener(ev, onGesture, { capture: true, passive: true });
  }
}

export const Sfx = {
  swish, dunk, clank, backboard, dribble, crowd, buzzer, horn, whistle, tick, heartbeat, squeak,
  startAmbience, setAmbience, stopAmbience, stopAll,
  unlock, isEnabled, setEnabled,
};
