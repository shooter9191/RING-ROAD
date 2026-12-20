// 只读回合的招牌名。起步点以篮筐为原点，纵深沿进攻方向镜像。
import { SIGNATURES } from '../data/signatures.js';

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
};

export function stageFinish(o, hoop, shooter) {
  const key = motionKey(o.sig);
  const f = finishes[key];
  o.motion = key;
  if (!f) return;
  o.finishMotion = f;
  const depth = f.depth ?? (o.pts === 3 ? 212 : 119);
  const lane = f.lane ?? (depth >= 230 ? 0 : f.kind ? 6 : 24);
  o.spot = [hoop.x - o.att * depth, hoop.y + (shooter.y < hoop.y ? -lane : lane)];
  o.kind = f.kind || 'jump';
  o.quick = false;
}

const ramp = (t, a, b) => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

// t 从收球到离手。离手后保持落点，避免人物滑回起跳处。
export function moveFinisher(shot, r, t) {
  const { motion: key, att, origin, drift } = shot;
  const cut = key === 'stepback' || key === 'crossover';
  const u = cut ? ramp(t, 0.08, 0.64) : ramp(t, 0.13, 1);
  let lane = 0;
  if (key === 'eurostep') lane = 25 * Math.sin(2 * Math.PI * u);
  if (key === 'wade_step') lane = 32 * Math.sin(Math.PI * u) - 12 * u;
  if (key === 'crossover') lane = 16 * Math.sin(Math.PI * u) - 28 * u;
  if (key === 'dreamshake' || key === 'yao_spin') lane = 16 * Math.sin(Math.PI * u);
  r.tx = r.x = origin[0] + att * drift * u;
  r.ty = r.y = origin[1] + lane;
}

// 在原有投篮、上篮、扣篮骨架上叠加招牌动作。k 是起跳至落地的动画进度。
export function styleFinish(p, key, k) {
  const air = ramp(k, 0.18, 0.44) * (1 - ramp(k, 0.64, 0.92));
  const fake = Math.sin(2 * Math.PI * ramp(k, 0, 0.38));
  switch (key) {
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
