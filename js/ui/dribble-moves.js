// 运球花式动作：纯演出层，不改比分、命中率、比赛随机数。
// 每套动作按「拍球周期」推进，起点和终点都落在拍地球的同一拍上，避免切动作时球瞬移。
import { hashStr } from './hash.js';

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
const wave = (u) => Math.sin(Math.PI * clamp01(u));
// 整数拍是球在手上的最高点，半拍落地；起点/终点都对齐到持球高点。
const arcY = (u, amp, bounces = 1) => -46 + amp * Math.abs(Math.sin(Math.PI * clamp01(u) * bounces));
// 连续换手动作的手侧路径：每一段都从一只手出发，经过中间，落到另一只手。
const handPath = (u, hand, switches) => {
  const uu = clamp01(u);
  if (!switches.length) return hand * 21;
  let cur = hand;
  let prev = 0;
  for (const t of switches) {
    if (uu <= t) {
      const phase = Math.PI * (uu - prev) / (t - prev);
      // 首段从手边出发。两次换手之间从中线到另一只手，再回到中线。
      return cur * 21 * (prev === 0 ? Math.cos(phase / 2) : Math.sin(phase));
    }
    cur = -cur;
    prev = t;
  }
  return cur * 21 * Math.sin(Math.PI * 0.5 * clamp01((uu - prev) / Math.max(1e-6, 1 - prev)));
};

const MOVES = {
  crossover: {
    label: '变向', bounces: 1, switches: [0.5], big: false,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * 21 * Math.cos(Math.PI * u), arcY(u, 42)],
        hipX: hand * 2.4 * Math.cos(Math.PI * u), hipY: 2.2 * w, lean: 0.05 * w,
        headDx: hand * 2 * Math.cos(Math.PI * u), headDy: 0,
        footL: [-2 * w, 0], footR: [2 * w, 0],
      };
    },
  },
  double_cross: {
    label: '双变向', bounces: 2, switches: [0.25, 0.75], big: true,
    sample(u, hand) {
      const w = Math.abs(Math.sin(2 * Math.PI * u));
      return {
        ball: [hand * 21 * Math.cos(2 * Math.PI * u), arcY(u, 42, 2)],
        hipX: hand * 2.2 * Math.cos(2 * Math.PI * u), hipY: 2.8 * w, lean: 0.06 * w,
        headDx: hand * 2 * Math.cos(2 * Math.PI * u), headDy: 0,
        footL: [-2.5 * w, 0], footR: [2.5 * w, 0],
      };
    },
  },
  between_legs: {
    label: '胯下', bounces: 1, switches: [0.5], big: false,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * 21 * Math.cos(Math.PI * u), -46 + 28 * w],
        hipX: hand * 1.6 * Math.cos(Math.PI * u), hipY: 5 * w, lean: 0.07 * w,
        headDx: hand * 1.5 * Math.cos(Math.PI * u), headDy: 0,
        footL: [-3 * w, 0], footR: [3 * w, 0],
        ballBehind: u > 0.22 && u < 0.78,
      };
    },
  },
  behind_back: {
    label: '背后运球', bounces: 1, switches: [0.5], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * 21 * Math.cos(Math.PI * u) - 24 * w, arcY(u, 42)],
        hipX: hand * 2.2 * Math.cos(Math.PI * u), hipY: 2.5 * w, lean: 0.08 * w,
        headDx: -hand * 2 * w, headDy: 0,
        footL: [-2 * w, 0], footR: [2 * w, 0],
        ballBehind: u > 0.22 && u < 0.78,
      };
    },
  },
  spin: {
    label: '转身', bounces: 2, switches: [0.5], big: true, slow: 1.5,
    sample(u, hand) {
      const w = wave(u);
      const step = Math.sin(Math.PI * u * 2);
      return {
        ball: [hand * 21 * Math.cos(Math.PI * u), arcY(u, 42, 2)],
        hipX: hand * 3.2 * Math.sin(Math.PI * u), hipY: 3.4 * w, lean: 0.1 * w,
        headDx: hand * 3.4 * step, headDy: -0.8 * w,
        footL: [7 * w - 8 * step, 0], footR: [-7 * w + 8 * step, 0],
        ballBehind: u > 0.30 && u < 0.70,
        turn: 1,
      };
    },
  },
  hesitation: {
    label: '犹豫步', bounces: 1, switches: [], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * (21 - 3 * w), arcY(u, 42)],
        hipX: hand * 1.4 * Math.sin(Math.PI * u * 2) * 0.4, hipY: 2.6 * w, lean: -0.05 * w,
        headDx: -hand * 2 * w, headDy: -1.2 * w,
        footL: [-2 * w, 0], footR: [2 * w, 0],
      };
    },
  },
  in_out: {
    label: '内外变向', bounces: 1, switches: [], big: false,
    sample(u, hand) {
      const w = Math.pow(wave(u), 0.9);
      return {
        ball: [hand * (21 - 44 * w), arcY(u, 42)],
        hipX: hand * (2 - 4.5 * w), hipY: 2.4 * wave(u), lean: 0.06 * wave(u),
        headDx: hand * 2 * (1 - 2 * w), headDy: 0,
        footL: [-2 * wave(u), 0], footR: [2 * wave(u), 0],
      };
    },
  },
  fake_shot: {
    label: '拜佛', bounces: 1, switches: [], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * (21 - 6 * w), -46 - 20 * w],
        hipX: 0, hipY: -2.5 * w, lean: -0.06 * w,
        headDx: -hand * 1.5 * w, headDy: -1.2 * w,
        footL: [-1.5 * w, 0], footR: [1.5 * w, 0],
      };
    },
  },
  pull_back: {
    label: '急停拉回', bounces: 1, switches: [], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * (21 - 4 * w), arcY(u, 42)],
        hipX: -hand * 3 * w, hipY: 4.5 * w, lean: -0.04 * w,
        headDx: hand * 1.5 * w, headDy: 0,
        footL: [-4 * w, 0], footR: [4 * w, 0],
      };
    },
  },
  shamgod: {
    label: '山姆高德', bounces: 2, switches: [0.5], big: true, slow: 1.35,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * 21 * Math.cos(Math.PI * u) - 26 * w, arcY(u, 42, 2)],
        hipX: hand * 2.6 * Math.sin(Math.PI * u), hipY: 2.8 * w, lean: 0.07 * w,
        headDx: -hand * 3 * w, headDy: 0,
        footL: [-4 * w, 0], footR: [4 * w, 0],
        ballBehind: u > 0.25 && u < 0.75,
        turn: 1,
      };
    },
  },
  snatch: {
    label: '快速拉回', bounces: 1, switches: [], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * (21 - 8 * w), arcY(u, 38)],
        hipX: -hand * 4 * w, hipY: 3 * w, lean: -0.05 * w,
        headDx: hand * 1.5 * w, headDy: 0,
        footL: [-4 * w, 0], footR: [4 * w, 0],
      };
    },
  },
  step_back: {
    label: '后撤步', bounces: 1, switches: [], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * (21 - 4 * w), arcY(u, 42)],
        hipX: -hand * 5 * w, hipY: 2.6 * w, lean: -0.08 * w,
        headDx: -hand * 2 * w, headDy: 0,
        footL: [-5 * w, 0], footR: [5 * w, 0],
      };
    },
  },
  hesi_cross: {
    label: '犹豫变向', bounces: 2, switches: [0.55], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [handPath(u, hand, [0.55]), arcY(u, 42, 2)],
        hipX: hand * 3.2 * Math.sin(Math.PI * u * 2), hipY: 2.8 * w, lean: -0.02 * w,
        headDx: hand * 2 * Math.sin(Math.PI * u * 2), headDy: 0,
        footL: [-3 * w, 0], footR: [3 * w, 0],
      };
    },
  },
  inout_cross: {
    label: '内外变向接交叉', bounces: 2, switches: [0.55], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [handPath(u, hand, [0.55]) + hand * 8 * Math.sin(Math.PI * u), arcY(u, 42, 2)],
        hipX: hand * 3 * Math.sin(Math.PI * u), hipY: 3 * w, lean: 0.05 * w,
        headDx: hand * 2 * Math.sin(Math.PI * u), headDy: 0,
        footL: [-3 * w, 0], footR: [3 * w, 0],
      };
    },
  },
  double_behind: {
    label: '连续背后', bounces: 2, switches: [0.35, 0.65], big: true, slow: 1.25,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [handPath(u, hand, [0.35, 0.65]) - hand * 14 * w, arcY(u, 42, 2)],
        hipX: hand * 2.4 * Math.sin(Math.PI * u * 2), hipY: 2.8 * w, lean: 0.05 * w,
        headDx: -hand * 2 * w, headDy: 0,
        footL: [-3 * w, 0], footR: [3 * w, 0],
        ballBehind: u > 0.2 && u < 0.8,
      };
    },
  },
  underhand: {
    label: '低手快运', bounces: 1, switches: [], big: false,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * (21 - 3 * w), -46 + 24 * w],
        hipX: hand * 1.2 * Math.sin(Math.PI * u), hipY: 2.2 * w, lean: 0.04 * w,
        headDx: hand * 1.2 * Math.cos(Math.PI * u), headDy: 0,
        footL: [-2 * w, 0], footR: [2 * w, 0],
      };
    },
  },
  high_dribble: {
    label: '高拍运球', bounces: 1, switches: [], big: false,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * (21 + 2 * w), arcY(u, 36)],
        hipX: hand * 1.4 * w, hipY: 2.2 * w, lean: 0.03 * w,
        headDx: hand * 1.5 * w, headDy: -0.8 * w,
        footL: [-1.5 * w, 0], footR: [1.5 * w, 0],
      };
    },
  },
  jab_step: {
    label: '试探步', bounces: 1, switches: [], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * (21 - 4 * w), arcY(u, 40)],
        hipX: -hand * 2.4 * w, hipY: 2.2 * w, lean: 0.04 * w,
        headDx: -hand * 2 * w, headDy: -0.5 * w,
        footL: [4 * w, 0], footR: [-3 * w, 0],
      };
    },
  },
  euro_dribble: {
    label: '欧洲步运球', bounces: 2, switches: [], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [hand * (21 - 5 * w), arcY(u, 42, 2)],
        hipX: hand * 4 * Math.sin(Math.PI * u), hipY: 3.2 * w, lean: 0.06 * w,
        headDx: hand * 2.5 * Math.sin(Math.PI * u), headDy: 0,
        footL: [8 * w, 0], footR: [-8 * w, 0],
      };
    },
  },
  spin_back: {
    label: '转身回拉', bounces: 2, switches: [0.5], big: true, slow: 1.4,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [handPath(u, hand, [0.5]) - hand * 10 * w, arcY(u, 42, 2)],
        hipX: hand * 3.2 * Math.sin(Math.PI * u), hipY: 3.2 * w, lean: -0.03 * w,
        headDx: hand * 3.4 * Math.sin(Math.PI * u * 2), headDy: -0.6 * w,
        footL: [7 * w, 0], footR: [-7 * w, 0],
        ballBehind: u > 0.28 && u < 0.72,
        turn: 1,
      };
    },
  },
  behind_cross: {
    label: '背后变向', bounces: 2, switches: [0.45], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [handPath(u, hand, [0.45]) - hand * 16 * w, arcY(u, 42, 2)],
        hipX: hand * 2.8 * Math.sin(Math.PI * u), hipY: 2.6 * w, lean: 0.05 * w,
        headDx: -hand * 2.4 * w, headDy: 0,
        footL: [-3 * w, 0], footR: [3 * w, 0],
        ballBehind: u > 0.2 && u < 0.72,
      };
    },
  },
  fake_cross: {
    label: '拜佛变向', bounces: 2, switches: [0.6], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [handPath(u, hand, [0.6]), -46 - 16 * w * (1 - u) + 34 * w * u],
        hipX: hand * 2.8 * Math.sin(Math.PI * u), hipY: -1.5 * w, lean: -0.04 * w,
        headDx: -hand * 2 * w, headDy: -1 * w,
        footL: [-2 * w, 0], footR: [2 * w, 0],
      };
    },
  },
  wrap: {
    label: '绕腰运球', bounces: 2, switches: [0.5], big: true,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [handPath(u, hand, [0.5]) - hand * 18 * w, arcY(u, 42, 2)],
        hipX: hand * 2.4 * Math.sin(Math.PI * u), hipY: 3 * w, lean: 0.04 * w,
        headDx: hand * 2.4 * Math.cos(Math.PI * u), headDy: 0,
        footL: [-3 * w, 0], footR: [4 * w, 0],
        ballBehind: u > 0.26 && u < 0.74,
      };
    },
  },
  salsa: {
    label: '连续拉球', bounces: 2, switches: [0.3, 0.7], big: false,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [handPath(u, hand, [0.3, 0.7]), arcY(u, 40, 2)],
        hipX: hand * 3 * Math.cos(Math.PI * u * 2), hipY: 2.8 * w, lean: 0.04 * w,
        headDx: hand * 2 * Math.cos(Math.PI * u * 2), headDy: 0,
        footL: [-3 * w, 0], footR: [3 * w, 0],
      };
    },
  },
  snake: {
    label: '蛇形推进', bounces: 2, switches: [0.35, 0.65], big: false,
    sample(u, hand) {
      const w = wave(u);
      return {
        ball: [handPath(u, hand, [0.35, 0.65]) + hand * 4 * Math.sin(2 * Math.PI * u), arcY(u, 42, 2)],
        hipX: hand * 3.6 * Math.sin(Math.PI * u * 2), hipY: 2.6 * w, lean: 0.06 * w,
        headDx: hand * 2.4 * Math.sin(Math.PI * u * 2), headDy: 0,
        footL: [-3 * w, 0], footR: [3 * w, 0],
      };
    },
  },
};

export const DRIBBLE_MOVE_IDS = Object.freeze(Object.keys(MOVES));
export const DRIBBLE_MOVES = Object.freeze(MOVES);

// 连招：上一个动作结束后，下一拍更倾向接这些动作，形成两拍组合。
export const COMBO_NEXT = Object.freeze({
  crossover: ['between_legs', 'behind_back', 'hesi_cross', 'snake'],
  double_cross: ['inout_cross', 'spin', 'step_back'],
  between_legs: ['crossover', 'behind_cross', 'snake'],
  behind_back: ['crossover', 'behind_cross', 'spin'],
  spin: ['step_back', 'snatch', 'crossover'],
  hesitation: ['crossover', 'hesi_cross', 'spin_back'],
  in_out: ['crossover', 'inout_cross', 'behind_back'],
  fake_shot: ['crossover', 'hesi_cross', 'spin'],
  pull_back: ['crossover', 'spin', 'step_back'],
  shamgod: ['step_back', 'crossover', 'behind_cross'],
  snatch: ['crossover', 'spin', 'jab_step'],
  step_back: ['crossover', 'hesi_cross', 'snatch'],
  hesi_cross: ['spin', 'behind_cross', 'snake'],
  inout_cross: ['crossover', 'behind_back', 'spin'],
  double_behind: ['crossover', 'behind_cross', 'snake'],
  underhand: ['crossover', 'salsa', 'snake'],
  high_dribble: ['crossover', 'in_out', 'salsa'],
  jab_step: ['crossover', 'hesi_cross', 'step_back'],
  euro_dribble: ['spin', 'step_back', 'wrap'],
  spin_back: ['step_back', 'crossover', 'behind_cross'],
  behind_cross: ['crossover', 'spin', 'hesi_cross'],
  fake_cross: ['crossover', 'spin', 'snatch'],
  wrap: ['crossover', 'behind_cross', 'spin'],
  salsa: ['crossover', 'snake', 'hesi_cross'],
  snake: ['crossover', 'hesi_cross', 'behind_cross'],
});

// 每个位置有一组招牌动作，按球员 id 稳定分配，让老球员有固定个人风格。
const SIGNATURE_POOL = {
  PG: ['shamgod', 'hesi_cross', 'behind_cross', 'snake'],
  SG: ['crossover', 'step_back', 'salsa', 'fake_cross'],
  SF: ['inout_cross', 'jab_step', 'spin', 'snatch'],
  PF: ['euro_dribble', 'wrap', 'behind_cross', 'step_back'],
  C: ['underhand', 'jab_step', 'snatch', 'high_dribble'],
};

export function signatureMoveFor(playerId, pos = 'SF') {
  const pool = SIGNATURE_POOL[pos] || SIGNATURE_POOL.SF;
  return pool[hashStr(String(playerId || 'player')) % pool.length];
}

export function moveSwitchCount(id) {
  return MOVES[id] ? MOVES[id].switches.length : 0;
}

export function moveFinalHand(id, hand = 1) {
  const m = MOVES[id];
  return hand * (m && m.switches.length % 2 ? -1 : 1);
}

export function moveHandAt(id, u, hand = 1) {
  const m = MOVES[id];
  if (!m) return hand;
  let h = hand;
  for (const t of m.switches) if (u >= t) h = -h;
  return h;
}

export function sampleDribbleMove(id, u, hand = 1) {
  const m = MOVES[id];
  if (!m) return null;
  const uu = clamp01(u);
  return { id, u: uu, hand: moveHandAt(id, uu, hand), ...m.sample(uu, hand) };
}

/** 按球员控球/位置/移动状态挑一个花式动作；返回 null 表示这拍不花。 */
export function pickDribbleMove(seed, ctx = {}) {
  const handle = clamp01((Number(ctx.handle) || 0.83 - 0.78) / 0.14) * 0.14 + 0.78;
  const moving = !!ctx.moving;
  const speed = Math.max(0, Number(ctx.speed) || 0);
  const pos = ctx.pos || 'SF';
  const guard = pos === 'PG' || pos === 'SG';
  const big = pos === 'PF' || pos === 'C';
  const h = hashStr(String(seed ?? ''));
  const chance = (moving ? 62 : 32) + Math.round((handle - 0.78) / 0.14 * 18) + (guard ? 8 : 0);
  if (h % 100 >= chance) return null;
  const w = {
    crossover: 3,
    double_cross: (guard ? 2.4 : 0.7) + handle * 1.6,
    between_legs: big ? 2.4 : 1.5,
    behind_back: moving ? 2.2 : 1.6,
    spin: (moving && speed > 12 ? 2.4 : 0.5) + (guard ? 1.2 : 0),
    hesitation: moving ? 1.7 : 2.0,
    in_out: moving ? 2.0 : 1.4,
    fake_shot: moving ? 0.5 : 1.9,
    pull_back: moving && speed > 14 ? 1.4 : 0.3,
    shamgod: handle > 0.84 ? (moving ? 1.3 : 1.9) : 0.2,
    snatch: (big ? 1.8 : 0.6) + (moving ? 0.8 : 0.2),
    step_back: moving && speed > 12 ? 1.6 : 0.5,
    hesi_cross: guard ? 1.8 : 1.0,
    inout_cross: moving ? 1.8 : 1.2,
    double_behind: guard ? 1.6 : 0.6,
    underhand: big ? 2.0 : 1.2,
    high_dribble: 1.3,
    jab_step: moving ? 1.3 : 2.0,
    euro_dribble: big ? 2.0 : 0.8,
    spin_back: guard ? 1.4 : 0.4,
    behind_cross: moving ? 1.8 : 1.2,
    fake_cross: moving ? 0.7 : 1.6,
    wrap: big ? 1.4 : 0.9,
    salsa: 1.4,
    snake: moving ? 1.8 : 0.8,
  };
  if (ctx.signature && w[ctx.signature] != null) w[ctx.signature] *= 3.4;
  if (ctx.last && COMBO_NEXT[ctx.last]) {
    for (const id of COMBO_NEXT[ctx.last]) if (w[id] != null) w[id] *= 2.2;
  }
  if (ctx.last && w[ctx.last] != null) w[ctx.last] *= 0.12;
  let total = 0;
  for (const id of DRIBBLE_MOVE_IDS) total += w[id] || 0;
  if (total <= 0) return null;
  let pick = ((h >>> 8) % 100000) / 100000 * total;
  for (const id of DRIBBLE_MOVE_IDS) {
    pick -= w[id] || 0;
    if (pick <= 0) return id;
  }
  return DRIBBLE_MOVE_IDS[DRIBBLE_MOVE_IDS.length - 1];
}
