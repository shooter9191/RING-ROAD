// 运球花式动作：纯演出层，不改比分、命中率、比赛随机数。
// 每套动作按「拍球周期」推进，起点和终点都落在拍地球的同一拍上，避免切动作时球瞬移。
import { hashStr } from './hash.js';

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
const wave = (u) => Math.sin(Math.PI * clamp01(u));
// 0→1→保持→0 的窗口，让中段侧身能停住一小会儿，不是一帧闪过去。
const plateau = (u, a, b, c, d) => clamp01((u - a) / (b - a)) * (1 - clamp01((u - c) / (d - c)));
// 整数拍是球在手上的最高点，半拍落地；起点/终点都对齐到持球高点。
const arcY = (u, amp, bounces = 1) => -46 + amp * Math.abs(Math.sin(Math.PI * clamp01(u) * bounces));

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
      const side = plateau(u, 0.28, 0.40, 0.60, 0.72);
      return {
        ball: [hand * 21 * Math.cos(Math.PI * u), arcY(u, 42, 2)],
        hipX: hand * 3.2 * Math.sin(Math.PI * u), hipY: 3.4 * w, lean: 0.1 * w,
        headDx: hand * 3.4 * step, headDy: -0.8 * w,
        footL: [7 * w - 8 * step, 0], footR: [-7 * w + 8 * step, 0],
        sideTurn: side,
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
      const side = plateau(u, 0.32, 0.42, 0.58, 0.68);
      return {
        ball: [hand * 21 * Math.cos(Math.PI * u) - 26 * w, arcY(u, 42, 2)],
        hipX: hand * 2.6 * Math.sin(Math.PI * u), hipY: 2.8 * w, lean: 0.07 * w,
        headDx: -hand * 3 * w, headDy: 0,
        footL: [-4 * w, 0], footR: [4 * w, 0],
        sideTurn: side,
        ballBehind: u > 0.25 && u < 0.75,
        turn: 1,
      };
    },
  },
};

export const DRIBBLE_MOVE_IDS = Object.freeze(Object.keys(MOVES));
export const DRIBBLE_MOVES = Object.freeze(MOVES);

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
  };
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
