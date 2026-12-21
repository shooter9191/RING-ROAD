// 只读回合的招牌名。起步点以篮筐为原点，纵深沿进攻方向镜像。
import { SIGNATURES, signatureOf } from '../data/signatures.js';

const keys = new Map(Object.values(SIGNATURES).map(s => [s.name, s.key]));
export const motionKey = name => keys.get(name);

const finishes = {
  skyhook:     { depth: 55 },
  oneleg:      { depth: 98, drift: -14, ms: 1280 },
  dreamshake:  { depth: 65, drift: 31, ms: 1710 },
  deepthree:   { depth: 240, rise: 86, ms: 840 },
  logo_shot:   { depth: 258, rise: 94, ms: 940 },
  stepback:    { depth: 160, drift: -45, ms: 1440 },
  kd_pullup:   { ms: 940, rise: 55 },
  ray_three:   { depth: 192, ms: 590 },
  tmac_streak: { ms: 650 },
  fadeaway:    { drift: -31, ms: 1580 },
  millertime:  { depth: 201, ms: 1250 },
  bankshot:    { depth: 108, lane: 54 },
  yao_spin:    { depth: 76, drift: 26, ms: 1480 },
  crossover:   { drift: 19, ms: 1540 },
  eurostep:    { depth: 102, drift: 78, kind: 'layup', ms: 1480 },
  kyrie_layup: { depth: 76, drift: 54, kind: 'layup', ms: 1390 },
  wade_step:   { depth: 116, drift: 94, kind: 'layup', ms: 1240 },
  carter_dunk: { depth: 102, drift: 87, kind: 'dunk', ms: 1260 },
  powerdunk:   { depth: 42, drift: 27, kind: 'dunk', ms: 1150 },
  kg_roar:     { depth: 92 },
  fingerwag:   { depth: 56 },
  bigben:      { depth: 58 },
  chase_block: { depth: 75, drift: 52, kind: 'layup', ms: 1170 },
  kawhi_lock:  { drift: -10 },
  russell_wall: { depth: 62 },
  wilt_hundred: { depth: 48, drift: 24, kind: 'layup', ms: 1000, rise: 6 },
  bird_talk: { depth: 192, lane: 43, ms: 1840, rise: 60 },
  drj_glide: { depth: 92, lane: 0, drift: 78, kind: 'dunk', ms: 2100 },
  west_logo: { ms: 730, rise: 83 },
  mailman_roll: { depth: 110, drift: 94, kind: 'dunk', ms: 1530 },
  moses_putback: { depth: 38, drift: 18, kind: 'layup', ms: 1870, rise: 12 },
  barkley_coast: { depth: 338, drift: 308, kind: 'layup', ms: 2640 },
  admiral_block: { depth: 56, ms: 1060 },
  giannis_euro: { depth: 266, drift: 246, kind: 'layup', ms: 2260 },
  nash_wind: { depth: 145, drift: 90, kind: 'layup', ms: 1550, rise: 44 },
  isiah_smile: { depth: 122, drift: 97, kind: 'layup', ms: 1670 },
  mchale_fridge: { depth: 61, drift: 33, ms: 1950, rise: 29 },
  ewing_mid: { depth: 114, lane: 36, ms: 1170, rise: 42 },
  cp3_mismatch: { depth: 175, drift: 80, ms: 1780, rise: 38 },
  gervin_roll: { depth: 104, drift: 21, ms: 1800, rise: 34 },
  nique_dunk: { depth: 116, drift: 100, kind: 'dunk', ms: 2020 },
  drexler_glide: { depth: 130, drift: 108, kind: 'layup', ms: 2070 },
  pierce_truth: { drift: -45, ms: 1480, rise: 52 },
  westbrook_rush: { depth: 226, drift: 200, kind: 'layup', ms: 1570 },
  tatum_pullup: { ms: 1320, rise: 47 },
  sga_snake: { depth: 188, drift: 100, ms: 2110, rise: 35 },
  embiid_post: { depth: 87, drift: 34, ms: 2210, rise: 32 },
  howard_beast: { depth: 58, ms: 1140 },
  wemby_block: { ms: 1260 },
  butler_hard: { drift: 22, lane: 72, ms: 2520, rise: 39 },
  ad_lob: { depth: 97, drift: 81, kind: 'dunk', ms: 1960 },
};

// 引擎的助攻人和施招人可能不同。按场上身份找发起人，保留事件指定的终结人。
export function signaturePass(key, team, shot) {
  if (!['oscar_engine','stockton_pnr','kidd_outlet','barkley_coast','nash_wind','mailman_roll'].includes(key)) return;
  const owner = team.find(p => signatureOf(p)?.key === key);
  if (!owner) return;
  const mate = team.find(p => p.id === shot.passerId && p !== owner) || team.find(p => p !== owner);
  if (key === 'mailman_roll') return mate && { from: mate.id, to: owner.id };
  if (owner.id !== shot.by) return { from: owner.id, to: shot.by };
  // 基德或奥斯卡自己终结时，长传或分球后再接回传。
  if (mate && (key === 'kidd_outlet' || key === 'oscar_engine')) return { from: owner.id, to: mate.id };
}

export function stageFinish(o, hoop, shooter) {
  const key = motionKey(o.sig);
  let f = finishes[key];
  o.motion = key;
  if (key === 'butler_hard' && o.sigDefender) {
    f = { ms: 1320 };
  } else if (o.teamFinish) {
    // 快攻分球后，三分回合仍在外线接投。
    f = o.pts === 3 ? { depth: 188, lane: 55, ms: 770 }
      : { depth: 58, drift: 35, kind: 'layup', ms: 980 };
  } else if (o.pts === 3 && (key === 'barkley_coast' || key === 'nash_wind')) {
    f = { ...f, kind: 'jump', depth: key === 'barkley_coast' ? 338 : 241,
      drift: key === 'barkley_coast' ? 146 : 49, rise: 58 };
  }
  if (!f) return;
  o.finishMotion = f;
  const depth = f.depth ?? (o.pts === 3 ? 212 : 119);
  const lane = f.lane ?? (depth >= 230 ? 0 : f.kind ? 6 : 24);
  // 救球时身体横躺，留出靠镜头一侧的空地。
  const near = (key === 'butler_hard' && !o.sigDefender) || key === 'embiid_post' || key === 'sga_snake';
  o.spot = [hoop.x - o.att * depth, hoop.y + (near || shooter.y >= hoop.y ? lane : -lane)];
  o.kind = f.kind || 'jump';
  o.quick = false;
}

const ramp = (t, a, b) => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

// t 从收球到离手。离手后保持落点，避免人物滑回起跳处。
export function moveFinisher(shot, r, t) {
  const { att, origin, drift } = shot;
  const key = shot.teamFinish ? null : shot.motion;
  const cut = key === 'stepback' || key === 'crossover' || key === 'pierce_truth';
  let u = cut ? ramp(t, 0.08, 0.64) : ramp(t, 0.13, 1);
  let lane = 0;
  if (key === 'eurostep') lane = 25 * Math.sin(2 * Math.PI * u);
  if (key === 'wade_step') lane = 32 * Math.sin(Math.PI * u) - 12 * u;
  if (key === 'crossover') lane = 16 * Math.sin(Math.PI * u) - 28 * u;
  if (key === 'dreamshake' || key === 'yao_spin') lane = 16 * Math.sin(Math.PI * u);
  if (key === 'drj_glide') u = ramp(t, 0.18, 1);
  if (key === 'drexler_glide') lane = 37 * Math.sin(Math.PI * u);
  if (key === 'gervin_roll') u = ramp(t, 0, 0.56);
  if (key === 'butler_hard') {
    u = ramp(t, 0, 0.38);
    r.dive = ramp(t, 0.04, 0.28) * (1 - ramp(t, 0.38, 0.61));
  }
  if (key === 'westbrook_rush') { u = t; lane = -15 * ramp(t, 0.52, 0.84); }
  if (key === 'sga_snake') {
    u = ramp(t, 0, 0.72);
    lane = 31 * Math.sin(2 * Math.PI * u);
  }
  if (key === 'embiid_post') {
    u = 0.55 * ramp(t, 0, 0.36) + 0.45 * ramp(t, 0.43, 0.78);
    lane = -24 * ramp(t, 0.43, 0.78);
  }
  if (key === 'mailman_roll') lane = -29 * Math.sin(Math.PI * u);
  if (key === 'nash_wind' || key === 'cp3_mismatch') {
    u = key === 'nash_wind' ? t : ramp(t, 0, 0.68);
    lane = 36 * Math.sin(Math.PI * u);
  }
  if (key === 'mchale_fridge') { u = ramp(t, 0.38, 0.9); lane = -23 * u; }
  if (key === 'giannis_euro') { u = t; lane = 34 * Math.sin(Math.PI * 2 * t); }
  if (key === 'isiah_smile') lane = -20 * Math.sin(Math.PI * 2 * u);
  if (key === 'barkley_coast') { u = t; lane = 23 * Math.sin(Math.PI * t); }
  r.tx = r.x = origin[0] + att * drift * u;
  r.ty = r.y = origin[1] + lane;
}

// 前置动作占用收球阶段，离手和落地仍对齐原骨架的时间点。
const gatherDelay = { bird_talk: 0.25, moses_putback: 0.31, mchale_fridge: 0.23,
  barkley_coast: 0.36, giannis_euro: 0.33, isiah_smile: 0.27, cp3_mismatch: 0.24,
  westbrook_rush: 0.3, sga_snake: 0.32, embiid_post: 0.29, butler_hard: 0.32 };

export function finishProgress(key, k, release) {
  if (key === 'gervin_roll' && k < release) return 0.44 * ramp(k, 0, 0.28) + 0.06 * ramp(k, 0.42, release);
  if (key === 'drexler_glide' && k < release) return 0.46 * ramp(k, 0, 0.31) + 0.12 * ramp(k, 0.31, release);
  if (key === 'drj_glide' && k < release) return 0.55 * ramp(k, 0, 0.27) + 0.09 * ramp(k, 0.49, release);
  const wait = gatherDelay[key];
  return wait && k < release ? release * ramp(k, wait, release) : k;
}

// 在原有投篮、上篮、扣篮骨架上叠加招牌动作。k 是起跳至落地的动画进度。
export function styleFinish(p, key, k) {
  const air = ramp(k, 0.18, 0.44) * (1 - ramp(k, 0.64, 0.92));
  const fake = Math.sin(2 * Math.PI * ramp(k, 0, 0.38));
  switch (key) {
    case 'gervin_roll': {
      const lift = ramp(k, 0.09, 0.3) * (1 - ramp(k, 0.61, 0.86));
      p.handR = [30 - 11 * lift, -45 - 58 * lift];
      p.handL = [-36, -52];
      p.jump += 17 * lift;
      if (k > 0.28 && k < 0.62) p.finger = -0.4 + 1.6 * ramp(k, 0.44, 0.53);
      break;
    }
    case 'nique_dunk': {
      // 手从身前向下绕过髋部，再从背后抡到筐上。
      const angle = 1.57 * Math.PI * ramp(k, 0.22, 0.6);
      const turn = Math.sin(Math.PI * ramp(k, 0.25, 0.61));
      if (k < 0.67) p.handR = [12 + 38 * Math.cos(angle), -68 + 38 * Math.sin(angle)];
      p.turnScale = 1 - 0.38 * turn;
      p.lookAway = turn > 0.72;
      p.motionBlur = turn;
      p.handL = [-40, -63 + 24 * turn];
      p.footL[0] -= 28 * air;
      break;
    }
    case 'drexler_glide': {
      const pull = ramp(k, 0.32, 0.51);
      p.jump += 26 * air;
      p.lean -= 0.44 * air;
      p.handR = [32, -87 + 48 * pull];
      p.handL = [-28 + 43 * pull, -52 - 54 * ramp(k, 0.42, 0.56)];
      p.leftHand = pull;
      p.footL[0] -= 27 * air;
      p.footR[1] -= 20 * air;
      break;
    }
    case 'pierce_truth':
      p.lean -= 0.28 * air;
      p.footR[0] += 20 * air;
      p.footL[0] -= 22 * Math.max(0, fake);
      break;
    case 'butler_hard':
      p.hipY += 15 * (1 - ramp(k, 0.29, 0.38));
      p.footL[0] -= 13 * (1 - ramp(k, 0.3, 0.49));
      break;
    case 'ad_lob': {
      const catchBall = ramp(k, 0.26, 0.47) * (1 - ramp(k, 0.54, 0.7));
      p.jump += 17 * catchBall;
      p.handR = [17, -52 - 55 * air];
      p.handL = [-20 + 29 * catchBall, -54 - 53 * catchBall];
      p.footR[0] -= 22 * air;
      break;
    }
    case 'tatum_pullup':
      p.jump += 31 * air;
      p.handR[1] -= 14 * air;
      p.lean -= 0.35 * ramp(k, 0.5, 0.83);
      p.footR[0] += 12 * air;
      break;
    case 'embiid_post': {
      const spin = ramp(k, 0.19, 0.36);
      const pump = Math.sin(Math.PI * ramp(k, 0.07, 0.23));
      p.lookAway = k < 0.245;
      p.turnScale = 1 - 0.38 * Math.sin(Math.PI * spin);
      p.hipX = 10 * (1 - spin);
      p.lean -= 0.34 * (1 - spin);
      p.footR[0] += 19 * Math.sin(Math.PI * spin);
      if (k < 0.3) {
        p.handR = [-27 + spin * 45, -44 - pump * 45];
        p.handL = [20, -66 - pump * 23];
      }
      break;
    }
    case 'sga_snake':
    case 'westbrook_rush': {
      const rush = key === 'westbrook_rush';
      const step = ramp(k, 0, 0.36);
      const stride = Math.sin(step * Math.PI * (rush ? 5 : 4));
      p.footL[0] -= stride * 25;
      p.footR[0] += stride * 25;
      p.footR[1] -= Math.max(0, stride) * 15;
      p.footL[1] += Math.min(0, stride) * 15;
      if (k < 0.36) {
        const side = rush ? 1 : Math.cos(step * 2 * Math.PI);
        p.lean = rush ? 0.5 : 0.38 * side;
        p.hipY += rush ? 4 : 10;
        p.motionBlur = rush ? 0.85 : 0;
        p.handL = [-26, -48];
        p.handR = [29, -48];
        p.ballHand = false;
        p.ball = [28 * side, -44 + 38 * Math.abs(Math.sin(step * 2 * Math.PI))];
      }
      break;
    }
    case 'wilt_hundred':
      p.jump += 21 * air;
      p.handR = [13 + 9 * air, -60 - 48 * air];
      p.handL = [-37, -66];
      break;
    case 'bird_talk':
      if (k < 0.25) {
        p.headDx = 5;
        p.handL = [29, -72];
        p.lean = 0.12;
      }
      break;
    case 'west_logo':
      p.jump += 11 * air;
      p.lean += 0.32 * air;
      p.handR[1] -= 9 * air;
      p.footL[0] -= 19 * air;
      break;
    case 'drj_glide':
      p.footL[0] -= 31 * air;
      p.footR[0] += 20 * air;
      p.handL = [-43, -70];
      p.handR[0] += 15 * air;
      break;
    case 'mailman_roll':
      p.lean += 0.28 * fake;
      p.handL = [28 - 59 * air, -69];
      p.footL[0] -= 17 * air;
      break;
    case 'moses_putback':
    case 'mchale_fridge': {
      const board = key === 'moses_putback';
      const first = Math.sin(Math.PI * ramp(k, 0, board ? 0.31 : 0.23));
      p.jump += first * (board ? 57 : 21);
      p.handL[1] -= 52 * first;
      p.handR[1] -= 52 * first;
      p.lean -= board ? 0 : 0.38 * fake;
      p.footR[0] += board ? 0 : 15 * air;
      break;
    }
    case 'barkley_coast':
    case 'giannis_euro':
    case 'isiah_smile': {
      const coast = key === 'barkley_coast';
      const low = key === 'isiah_smile';
      const step = ramp(k, 0, coast ? 0.37 : low ? 0.29 : 0.43);
      const stride = Math.sin(step * Math.PI * (coast ? 6 : 3));
      p.footL[0] -= 26 * stride;
      p.footR[0] += 26 * stride;
      p.footL[1] -= Math.max(0, stride) * 17;
      p.footR[1] += Math.min(0, stride) * 17;
      if (step < 1) {
        p.lean = coast ? -0.33 : low ? 0.45 : 0.25;
        p.hipX = coast ? 12 : 0;
        p.hipY += low ? 14 : 5;
        p.handL = [-29, -41];
        p.handR = [27, -45];
        p.ballHand = false;
        p.ball = [coast ? 24 : 27 * Math.cos(2 * Math.PI * step),
          -43 + 36 * Math.abs(Math.sin(Math.PI * step * (coast ? 3 : 2)))];
      }
      break;
    }
    case 'nash_wind':
      p.footL = [-13 - 19 * air, -4 - 22 * air];
      p.handR = [21, -57 - 50 * air];
      p.lean += 0.14 * air;
      break;
    case 'ewing_mid':
      p.jump += 14 * air;
      p.handL[1] -= 9 * air;
      p.footR[0] += 6 * air;
      break;
    case 'cp3_mismatch':
      p.lean += 0.39 * fake;
      p.footR[0] += 16 * Math.max(0, -fake);
      p.jump += 7 * air;
      break;
    case 'oneleg':
      p.lean -= 0.36 * air;
      p.footR = [10 + 19 * air, -4 - 26 * air];
      p.footL[0] -= 6 * air;
      break;
    case 'dreamshake':
    case 'yao_spin':
      p.lean += fake * (key === 'dreamshake' ? 0.52 : 0.24);
      p.turnScale = 1 - Math.abs(fake) * 0.45;
      p.headDx = fake * 6;
      p.motionBlur = Math.abs(fake);
      p.handR[0] += fake * 21;
      p.handL[1] -= 18 * Math.max(0, fake);
      break;
    case 'deepthree':
    case 'logo_shot':
      p.lean += 0.22 * air;
      p.handR[0] += 12 * air;
      p.footL[0] -= 10 * air;
      break;
    case 'stepback':
      p.lean -= 0.28 * Math.max(0, fake);
      p.footR[0] += 13 * air;
      break;
    case 'kd_pullup':
      p.jump += 22 * air;
      p.handR[1] -= 8 * air;
      break;
    case 'tmac_streak':
      p.jump += 13 * air;
      p.lean -= 0.18 * air;
      break;
    case 'millertime':
      if (k > 0.5) p.handR = [21, -103];
      break;
    case 'crossover':
      p.lean += fake * 0.46;
      if (k < 0.32) {
        const bounce = Math.abs(Math.sin(2 * Math.PI * k / 0.32));
        p.ballHand = false;
        p.ball = [25 * Math.cos(2 * Math.PI * k / 0.32), -54 + 47 * bounce];
        p.handL = [-25, -45];
        p.handR = [25, -44];
      }
      break;
    case 'eurostep':
    case 'wade_step':
      p.lean += 0.38 * fake;
      p.footR[1] -= Math.max(0, fake) * 18;
      p.footL[1] += Math.min(0, fake) * 20;
      p.handR[0] += fake * 16;
      break;
    case 'kyrie_layup': {
      const change = ramp(k, 0.36, 0.56);
      p.jump += 24 * air;
      p.lean -= 0.42 * air;
      p.handL = [-24, -52 - 51 * change];
      p.handR[1] += 45 * change;
      p.leftHand = change;
      break;
    }
    case 'carter_dunk':
      p.footL[0] -= 28 * air;
      p.handL = [-43, -69];
      p.jump += 10 * air;
      break;
    case 'powerdunk':
      p.handL = [4, p.handR[1]];
      p.lean += 0.23 * air;
      p.footR[0] += 18 * air;
      break;
    case 'kawhi_lock':
      p.lean -= 0.48 * air;
      p.handR[0] -= 19 * air;
      p.jump *= 0.55;
      break;
  }
  return p;
}
