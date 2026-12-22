// 全场像素比赛画面：世界坐标 640×360，画布按 2 倍分辨率渲染（宽屏 1280×720）。
// 和 court.js 保持同一套 API，game.js / highlight.js 可以直接换渲染器。
//
// 人物不是一块块矩形拼的，而是一套「关节骨骼」：
//   姿势 = 骨盆高度 + 躯干倾斜 + 两只脚、两只手的目标点；
//   膝盖和手肘用两段 IK 解出来，姿势之间线性混合。
// 所以站立 → 跑动 → 运球 → 起跳投篮 → 扣篮 → 落地是连续过渡的，不会一帧一个造型硬切。
// 最后一球回放用同一个渲染器画近景，和全场是同一套小人。
import { hashStr } from './hash.js';
import { createReplayClock } from './replay-clock.js';
import { realSurface, surface, freezeSurface, partTile, frameBody, replayBody, bodyBounds } from './court-render-cache.js';
import { uniformPainter } from './uniform-paint.js';
import { el } from './dom.js';
import { appearanceId, lookOf } from '../data/player-looks.js';
import { VIRTUAL_ATLAS } from '../data/virtual-face.js';
import { FACE_ATLAS } from '../data/face-atlas.js';
import { skinArt } from './skin-art.js';
import { Sfx } from './audio.js';
import { actionProfile } from './action-profile.js';
import { motionKey, signaturePass, stageFinish, moveFinisher, finishProgress, styleFinish } from './signature-motion.js';
import { createPlay, spacing, spreadTargets, separatePlayers, startBreak } from './court-play.js';
import { DRIBBLE_MOVES, moveFinalHand, moveHandAt, sampleDribbleMove, pickDribbleMove, signatureMoveFor } from './dribble-moves.js';

const W = 640;
const H = 360;
const RS = 2;                              // 画布按世界坐标的 2 倍渲染：发型、胡子、号码这些细节才看得清
const FLOOR = { x: 24, y: 64, w: 592, h: 272 };
const HOOPS = { left: { x: 56, y: 190 }, right: { x: 584, y: 190 } };
const RIM_H = 116;                         // 篮筐离地高度（小人大约 70~78px 高，筐要明显高过头顶）
const OFF = {
  PG: { x: 384, y: 196 },
  SG: { x: 426, y: 132 },
  SF: { x: 444, y: 266 },
  PF: { x: 510, y: 124 },
  C: { x: 512, y: 250 },
};
const DEF = {
  PG: { x: 418, y: 202 },
  SG: { x: 462, y: 150 },
  SF: { x: 478, y: 250 },
  PF: { x: 540, y: 136 },
  C: { x: 542, y: 232 },
};
// 出手点（右半场，左半场镜像）：两分站在弧内、三分站在弧外，按位置各给三处轮着来。
// 出手人先持球跑到点位再起跳——不会有人站在篮下投三分，也不会有人在三分线外「上篮」。
// 远侧（屏幕上方）的点位压在 y≥134：再往上，小人的手就比篮筐还高，球路会变成从筐上方掉进去。
const SPOT2 = {
  PG: [[462, 206], [470, 226], [460, 180]],
  SG: [[474, 168], [486, 196], [462, 150]],
  SF: [[506, 152], [520, 172], [494, 140]],
  PF: [[474, 244], [492, 236], [462, 222]],
  C: [[512, 214], [522, 168], [528, 232]],
};
const SPOT3 = {
  PG: [[372, 196], [384, 232], [384, 162]],
  SG: [[436, 158], [424, 184], [440, 134]],
  SF: [[444, 256], [430, 248], [452, 262]],
  PF: [[440, 252], [418, 236], [430, 260]],
  C: [[408, 200], [420, 240], [404, 170]],
};
const SKIN = ['#f6d2b3', '#e9b68d', '#d3976a', '#b0764d', '#8a5737', '#5f3b25'];
const POS_ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
const SPRITE = 0.62;                       // 5v5 留出掩护和运球的可见空间，头像和特写单独缩放
const OUTLINE = '#0a0b0f';
const SHOT_ANIM = 1100;                    // 一次投篮动作（蓄力→出手→落地）的总时长
const SHOT_RELEASE = 0.5;                  // 动作走到这个比例时球出手
const DUNK_ANIM = 1000;                    // 扣篮动作总时长（运一步 → 收球 → 腾空 → 砸筐 → 落地）
const DUNK_RELEASE = 0.64;                 // 动作走到这个比例时球离手砸进筐
const LAYUP_ANIM = 860;                    // 上篮：运一步 → 起跳 → 挑篮 → 落地

/** 球员跑动速度（像素/秒）：大约半场 4 秒，慢/中/快只轻微变化，别让无球跑位跑成赶路。 */
export function playerRunSpeed(pace = 1) {
  const p = Number.isFinite(Number(pace)) ? Number(pace) : 1;
  return 46 * Math.max(0.94, Math.min(1.1, 0.98 + (p - 1) * 0.06));
}

const POS_SPEED = { PG: 1.14, SG: 1.09, SF: 1.0, PF: 0.92, C: 0.84 };

/** 球员速度档案：位置、身体、控球、防守属性决定最高速、加速、持球速度和横移速度。 */
export function athleteProfile(p) {
  const r = p && p.r ? p.r : {};
  const num = (v, fallback = 60) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  const pos = p && POS_SPEED[p.pos] ? p.pos : 'SF';
  const phys = num(r.phys); const play = num(r.play); const defense = num(r.def);
  return {
    top: Math.max(0.78, Math.min(1.24, POS_SPEED[pos] + (phys - 60) * 0.002)),
    accel: Math.max(4.4, Math.min(12, 7.2 + (phys - 60) * 0.035 + (pos === 'PG' || pos === 'SG' ? 0.8 : 0))),
    handle: Math.max(0.68, Math.min(0.98, 0.82 + (play - 60) * 0.0022)),
    shuffle: Math.max(0.70, Math.min(1.02, 0.86 + (defense - 60) * 0.0018)),
  };
}

/** 运球节奏（次/秒）：转身试探慢，推进越快拍球越快，持球好的人节奏更稳。 */
export function dribbleCadence(speed, handle = 0.83, driving = false) {
  if (driving) return 2.7;
  const sp = Math.max(0, Number(speed) || 0);
  const skill = clamp01(((Number(handle) || 0.83) - 0.78) / 0.14);
  return Math.max(0.8, 1.05 + Math.min(1.25, sp / 45) + skill * 0.25);
}

/** 空位接球直接起：防守人离得够远，且当前脚下就在正常射程内，不再慢跑去固定出手点。 */
export function quickShotFor(pts, dist, defenderDist) {
  const d = Number(dist) || 0;
  const dd = Number(defenderDist) || 0;
  if (dd < 38) return false;
  if ((pts || 2) >= 3) return d >= 145 && d <= 345;
  return d >= 72 && d <= 335;
}
const RUN_STRIDE = 15;                 // 跑动时脚在身体前后摆动的幅度（骨骼单位）
const DEF_STRIDE = 10;                 // 防守碎步更短，频率更快；仍按实际位移推进

// 到位判断：至少演 minMs，到位才提前；没到位最多等到 maxMs
export function beatGate(elapsed, ready, minMs, maxMs) {
  return elapsed >= maxMs || (ready && elapsed >= minMs);
}

/** 远距离移动跨大步，到了目标附近自动收回碎步；贴身防守永远保持碎步。 */
export function runStrideScale(dist, speed, onBall = false) {
  if (onBall) return 1;
  const far = smooth(16, 58, Number(dist) || 0);
  const fast = smooth(20, 42, Number(speed) || 0);
  return 1 + 0.5 * clamp01(far * fast);
}

/** 跑动相位按实际走过的距离累加：脚落地那一下往后蹬，身体才往前，不靠人在冰上滑。 */
export function gaitForDistance(dist, ws = 1, strideScale = 1) {
  const w = Math.max(0, Number(dist) || 0);
  const scale = Math.max(1, Number(strideScale) || 1);
  return w * Math.PI / (2 * RUN_STRIDE * SPRITE * (ws || 1) * scale);
}

// 脚掌角度（弧度）：落地脚跟着地时脚尖翘起，蹬地时脚尖下压，摆腿时先拖后翘。
// c > 0 是摆动期、c < 0 是支撑期；s 表示这只脚在身前（1）还是身后（-1）。
function toeAngle(s, c, amt = 1) {
  const a = c > 0
    ? -0.14 - 0.29 * s + 0.17 * s * s
    : 0.06 - 0.26 * s;
  return a * amt;
}

/** 跑姿的腿和上下起伏；抽出来做纯函数，方便回归检查左右脚交替和抬脚。 */
export function runCycle(gait, amt = 1, strideScale = 1) {
  const g = Number(gait) || 0;
  const s = Math.sin(g);
  const c = Math.cos(g);
  const scale = Math.max(1, Number(strideScale) || 1);
  const extra = (scale - 1) / 0.5;
  // 支撑期脚相对躯干匀速往后，抵消身体前移。摆腿期抬膝、落脚前减速。
  const stride = RUN_STRIDE * amt * scale;
  const step = 2 * Math.asin(s) / Math.PI;
  const swing = step * (1.5 - 0.5 * step * step);
  const lift = (8.5 + 3.0 * extra) * amt;
  // 抬脚时膝盖往前提一点，脚不只是在水平方向前后划
  const knee = (1.2 + 0.4 * extra) * amt;
  return {
    footL: [-3 + (c > 0 ? swing : step) * stride + Math.max(0, c) * knee, -U.ankle - Math.max(0, c) * lift],
    footR: [3 - (c < 0 ? swing : step) * stride + Math.max(0, -c) * knee, -U.ankle - Math.max(0, -c) * lift],
    toeL: toeAngle(s, c, amt),
    toeR: toeAngle(-s, -c, amt),
    bob: Math.abs(c) * (2.2 + 0.9 * extra) * amt,
  };
}

/** 跑动摆臂用 FK：直接给上臂/前臂角度，不让 IK 在胸口附近把肘翻到外侧。 */
export function runArmFk(phase, amt = 1, swingScale = 1) {
  const s = Math.sin(Number(phase) || 0);
  const scale = Math.max(1, Number(swingScale) || 1);
  // 向前摆的幅度随大步幅放大；向后摆保持同一幅度，后摆手留在本侧。
  const mag = Math.abs(s);
  const fwd = (0.62 + 0.55 * (scale - 1)) * mag * amt;
  const back = (0.62 + 0.10 * (scale - 1)) * mag * amt;
  const upL = s > 0 ? -back : fwd;
  const upR = s > 0 ? fwd : -back;
  // 后摆时肘打开、手臂向后拉长；前摆时屈肘抬手，摆臂更有弹性。
  const fwdBend = 0.4 + amt;
  const backBend = 0.25 + 0.3 * amt;
  const bendL = backBend + (fwdBend - backBend) * (0.5 - 0.5 * s);
  const bendR = backBend + (fwdBend - backBend) * (0.5 + 0.5 * s);
  return {
    armFkL: 1, armFkR: 1,
    armUpL: upL, armForeL: upL + bendL,
    armUpR: upR, armForeR: upR + bendR,
  };
}

/**
 * 本地坐标固定朝右，左/右朝向靠画布整体镜像。
 * 因此层次只按本地手定：本地外侧手永远是最上层，不能跟着镜像翻边。
 */
export function armLayers() {
  return { inner: 'R', outer: 'L' };
}

/** 是否处于跑动/慢跑/运球推进姿态（姿态标记随混合平滑过渡，不因零散状态开关闪烁）。 */
export function runArmLayersActive(pose) {
  return !!(pose && Number(pose.runPose) > 0.5);
}

/** 由肩关节和两段角度算肘、手位置（本地坐标，朝向为右）。 */
export function fkArmJoint(sh, upper, fore, l1 = U.upper, l2 = U.fore) {
  const elbow = [sh[0] + Math.sin(upper) * l1, sh[1] + Math.cos(upper) * l1];
  return { elbow, hand: [elbow[0] + Math.sin(fore) * l2, elbow[1] + Math.cos(fore) * l2] };
}

/** 防守移动的短步循环：用 rec.gait 乘 RUN_STRIDE/DEF_STRIDE，保证步幅变短后脚仍与移动同步。 */
export function defenseStepCycle(gait, amt = 1) {
  const phase = (Number(gait) || 0) * (RUN_STRIDE / DEF_STRIDE);
  const s = Math.sin(phase); const c = Math.cos(phase);
  const stride = DEF_STRIDE * amt;
  const step = 2 * Math.asin(s) / Math.PI;
  const swing = step * (1.5 - 0.5 * step * step);
  const lift = 4.5 * amt;
  const spread = 14;
  return {
    phase,
    footL: [-spread + (c > 0 ? swing : step) * stride, -U.ankle - Math.max(0, c) * lift],
    footR: [spread - (c < 0 ? swing : step) * stride, -U.ankle - Math.max(0, -c) * lift],
    toeL: toeAngle(s, c, 0.65 * amt),
    toeR: toeAngle(-s, -c, 0.65 * amt),
    bob: Math.abs(c) * 1.4 * amt,
  };
}
const LAYUP_RELEASE = 0.58;
const GRAVITY = 900;
const IDENTITY_VIEW = { z: 1, ox: 0, oy: 0 };
const POP_FONT = '"Barlow Condensed","Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif';

// 真实木地板贴图（ambientCG WoodFloor051，CC0）。加载失败 / 离线打开时退回純色地板。
const floorTex = typeof Image !== 'undefined' ? new Image() : null;
if (floorTex) {
  try { floorTex.src = new URL('../../assets/court/floor.webp', import.meta.url).href; } catch (e) { /* data: URL 内联演示没有相对路径 */ }
}


function px(v) { return Math.round(v); }
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function smooth(a, b, v) {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function hexRgb(hex) {
  const s = String(hex || '').replace('#', '');
  if (s.length === 3) return [parseInt(s[0] + s[0], 16), parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16)];
  if (s.length !== 6) return [0, 0, 0];
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
/** k<0 变暗、k>0 变亮 */
function shade(hex, k) {
  const [r, g, b] = hexRgb(hex);
  const f = (v) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
function lum(hex) {
  const [r, g, b] = hexRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
function colorDist(a, b) {
  const [r1, g1, b1] = hexRgb(a);
  const [r2, g2, b2] = hexRgb(b);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

/**
 * 球路：起点 sy、终点 ey（屏幕 y，越小越高），要让球的最高点比「起点和终点里更高的那个」再高出 rise。
 * 抛物线 y(t) = sy + (ey-sy)t − 4At(1−t)，解出 A。
 * 这样近筐的球也一定先升后落，不会贴着一条直线钻进筐里。
 */
function arcFor(sy, ey, rise) {
  const d = ey - sy;
  const apex = Math.min(sy, ey) - rise;
  const R = (sy + ey) / 2 - apex;
  const disc = Math.max(0, R * R - (d * d) / 4);
  return (R + Math.sqrt(disc)) / 2;
}

/* ---------- 画笔：圆头线条 + 实心形状，带一圈深色描边 ---------- */

function strokePoly(g, pts, w, col) {
  g.lineWidth = w; g.strokeStyle = col;
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.stroke();
}
function fillPoly(g, pts, fill, outline, ow) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
  if (outline) { g.lineWidth = ow * 2; g.strokeStyle = outline; g.stroke(); }
  if (fill) { g.fillStyle = fill; g.fill(); }
}
function oval(g, x, y, rx, ry, fill, outline, ow) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
  if (outline) { g.lineWidth = ow * 2; g.strokeStyle = outline; g.stroke(); }
  if (fill) { g.fillStyle = fill; g.fill(); }
}
function rrect(g, x, y, w, h, r, fill, outline, ow) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
  if (outline) { g.lineWidth = ow * 2; g.strokeStyle = outline; g.stroke(); }
  if (fill) { g.fillStyle = fill; g.fill(); }
}

/** 3×5 点阵数字：球衣号和飘字都用它，缩放后也不会糊 */
const DIGITS = {
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'],
  7: ['111', '001', '001', '010', '010'],
  8: ['111', '101', '111', '101', '111'],
  9: ['111', '101', '111', '001', '111'],
  '+': ['000', '010', '111', '010', '000'],
  '?': ['111', '001', '011', '000', '010'],
};
function drawDigits(g, text, cx, cy, color, cell = 1) {
  const str = String(text ?? '').slice(0, 2);
  if (!str) return;
  const w = str.length * 3 * cell + (str.length - 1) * cell;
  const x0 = Math.round(cx - w / 2);
  const y0 = Math.round(cy - 2.5 * cell);
  g.fillStyle = color;
  for (let i = 0; i < str.length; i++) {
    const rows = DIGITS[str[i]] || DIGITS[0];
    for (let ry = 0; ry < 5; ry++) {
      for (let rx = 0; rx < 3; rx++) {
        if (rows[ry][rx] === '1') g.fillRect(x0 + i * 4 * cell + rx * cell, y0 + ry * cell, cell, cell);
      }
    }
  }
}

/* ---------- 骨骼 ---------- */

// 身体尺寸，单位 u：整身高约 100u。hs / ws 来自 look（身高、体型）。
const U = { thigh: 23, shin: 23, torso: 30, neck: 3.7, upper: 16.5, fore: 15.5, headR: 8, ankle: 3 };

function bodyOf(look) {
  const { bulk = 0, muscle = 0, height, reach = 0 } = look?.frame ?? {};
  const hs = height ?? (look?.heightScale || 1);
  const length = clamp01(.4 + (hs - 1) * 2.2 - bulk * .23);
  const arm = 2 * length + reach;
  const leg = 1.5 + 2.4 * length;
  return {
    hs,
    ws: look?.widthScale || 1,
    upper: U.upper + arm * .52,
    fore: U.fore + arm * .48,
    thigh: U.thigh + leg * .6,
    shin: U.shin + leg * .4,
    torso: U.torso - leg,
    headScale: .9 + .4 * (hs - 1) + .03 * bulk,
    shoulderW: 12.8 + bulk * 2 + muscle * 2.1,
    hipW: 5.6 + bulk * 1.15,
    armW: 5.45 + bulk * 1.17 + muscle * 1.4,
    legW: 6.55 + bulk * 1.32 + muscle * .45,
    neckW: 7.6 + bulk * 1.2 + muscle * .8,
  };
}

/**
 * 两段 IK：给根关节、目标点、两段长度，解出中间关节。
 * prefX / prefY 决定关节往哪边弯（膝盖朝前、手肘朝外）。
 */
export function ik2(rx, ry, tx, ty, l1, l2, prefX, prefY = 0) {
  let dx = tx - rx; let dy = ty - ry;
  let d = Math.hypot(dx, dy);
  if (d < 0.001) { dx = 0; dy = 0.001; d = 0.001; }
  const max = l1 + l2 - 0.05;
  const min = Math.abs(l1 - l2) + 0.05;
  const k = d > max ? max / d : (d < min ? min / d : 1);
  dx *= k; dy *= k; d *= k;
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const mx = rx + (dx * a) / d; const my = ry + (dy * a) / d;
  const ox = (-dy / d) * h; const oy = (dx / d) * h;
  const s1 = ox * prefX + oy * prefY;
  // 手腕过肩时平滑翻肘。膝盖保留弯曲量，站立到迈步时逐渐转向前方。
  const sgn = prefY ? s1 / Math.hypot(s1, h * 0.32) * smooth(0, 6, d) : Math.sign(ox) * prefX;
  return { jx: mx + ox * sgn, jy: my + oy * sgn, ex: rx + dx, ey: ry + dy };
}

/**
 * 姿势描述：所有姿势都长这样，混合时逐项插值。
 * 手的位置相对肩膀给（dx、dy），这样改了骨盆高度，手臂不用跟着重算。
 */
function spec(o) {
  const hipY = o.hipY != null ? o.hipY : -47;
  const lean = o.lean || 0;
  const shX = Math.sin(lean) * (U.torso - 2);
  const shY = hipY - U.torso + 2;
  const hl = o.handL || [-13, 27];
  const hr = o.handR || [13, 27];
  return {
    hipX: 0, hipY, lean, jump: 0, rot: 0, headDx: 0, headDy: 0,
    runPose: 0, turnScale: 1, ballBehind: false, motionBlur: 0,
    footL: [-11, -U.ankle], footR: [11, -U.ankle],
    toeL: 0, toeR: 0,
    kneeL: 1, kneeR: 1, elbowL: -0.2, elbowR: 0.2,
    armFkL: 0, armFkR: 0, armUpL: 0, armUpR: 0, armForeL: 0, armForeR: 0,
    ball: null,
    ...o,
    handL: [shX + hl[0], shY + hl[1]],
    handR: [shX + hr[0], shY + hr[1]],
  };
}

function lerpPose(a, b, t) {
  const out = {};
  for (const key of Object.keys(b)) {
    const va = a[key]; const vb = b[key];
    if (Array.isArray(vb) && Array.isArray(va)) out[key] = [va[0] + (vb[0] - va[0]) * t, va[1] + (vb[1] - va[1]) * t];
    else if (typeof vb === 'number' && typeof va === 'number') out[key] = va + (vb - va) * t;
    else out[key] = vb;
  }
  // 收臂时只淡出摆臂权重，避免向站姿的占位零角度多摆一次。
  if (a.armFkL === b.armFkL && a.armFkR === b.armFkR) return out;
  for (const side of ['L', 'R']) {
    const fk = 'armFk' + side;
    if (!out[fk] || a[fk] === b[fk]) continue;
    const w = t * b[fk] / out[fk];
    for (const part of ['armUp', 'armFore']) {
      const key = part + side;
      out[key] = a[key] + (b[key] - a[key]) * w;
    }
  }
  return out;
}

// 换向后画布已镜像，把上一帧的手脚换算到新朝向，保留场上的落点。
function turnPose(p) {
  const q = { ...p, hipX: -p.hipX, lean: -p.lean, headDx: -p.headDx };
  for (const side of ['L', 'R']) {
    const from = side === 'L' ? 'R' : 'L';
    for (const part of ['hand', 'foot']) {
      const [x, y] = p[part + from];
      q[part + side] = [-x, y];
    }
    for (const part of ['armUp', 'armFore', 'elbow', 'knee', 'toe']) q[part + side] = -p[part + from];
    q['armFk' + side] = p['armFk' + from];
  }
  return q;
}

export function poseIdle(now, ph, body) {
  const br = Math.sin(now / 430 + ph);
  const sway = Math.sin(now / 900 + ph * 2);
  const sw = body.shoulderW;
  const drop = body.upper + body.fore - 1.4;
  // 后腿承重，前腿放松。只移动重心，呼吸时双脚不挪位。
  const stance = body.hipW + 7;
  const lean = .065 + .012*sway;
  return spec({
    hipY: -46.2 + br*.5, hipX: -1.6 + sway*.65,
    lean, headDx: -.7,
    footL: [-stance,-U.ankle], footR: [stance+1,-U.ankle],
    kneeL: -.3, kneeR: .78,
    elbowL: -.42, elbowR: .19,
    handL: [-sw-1.7 + .35*sway, drop-1.2-.25*br],
    handR: [sw+2.6 + .55*sway, drop-2.5+.4*br],
  });
}

export function poseRun(gait, ph, amt = 1, sw = 12.5, strideScale = 1, effort = amt) {
  const f = (gait || 0) + ph * 6.283;
  const s = Math.sin(f);
  const scale = Math.max(1, Number(strideScale) || 1);
  const cyc = runCycle(f, amt, scale);
  return spec({
    hipY: -44.6 - cyc.bob,
    runPose: 1,
    hipX: s * 1.8 * amt * scale,
    lean: (0.19 - 0.022 * s) * effort + 0.04 * (scale - 1),
    footL: cyc.footL,
    footR: cyc.footR,
    toeL: cyc.toeL, toeR: cyc.toeR,
    // IK 手位只作为过渡/持球手的保底；真正摆臂由上面的 FK 角度决定
    handL: [-sw + 5 - s * 8 * amt, 15 + s * 8 * amt],
    handR: [sw + 5 + s * 8 * amt, 15 - s * 8 * amt],
    ...runArmFk(f, effort, scale),
    elbowL: -1, elbowR: 1, headDx: -3 * effort, headDy: cyc.bob * 0.22,
    kneeL: 1, kneeR: 1,
  });
}

export function turnBlurAt(u) {
  const t = Math.max(0, Math.min(1, Number(u) || 0));
  if (t <= 0 || t >= 1) return 0;
  return Math.pow(Math.sin(Math.PI * t), 0.35);
}

// 一拍从掌心出发，半拍落地，再弹回掌心。手只在接触时跟球，不能伸到地板。
export function poseDribble(rec, now, ph, sw) {
  const speed = Math.hypot(rec.vx || 0, rec.vy || 0);
  const drive = rec.burst || rec.gather;
  const run = rec.moving && !rec.feetSet ? poseRun(rec.gait, ph, 0.96, sw, rec.runStride || 1) : null;
  const mv = rec.move && DRIBBLE_MOVES[rec.move.id] ? rec.move : null;
  const mu = mv ? Math.max(0, Math.min(1, (rec.bounce - mv.from) / mv.bounces)) : 0;
  const cycle = rec.bounce ?? (now / 505 + ph);
  const t = cycle % 1;
  // 换手判定仍在指定时刻，双臂和重心用前后各 0.2 拍完成交接。
  let shift = rec.hand || 1;
  if (mv) {
    shift = mv.hand0;
    for (const at of DRIBBLE_MOVES[mv.id].switches) {
      shift *= 1 - 2 * smooth(-0.2, 0.2, (mu - at) * mv.bounces);
    }
  } else if (rec.cross) shift *= 1 - 2 * smooth(0.12, 0.88, t);
  const u = Math.abs(2 * t - 1);
  const height = u * (2 - u);
  const low = drive ? 1 : rec.cross ? 1 - height : 0;
  const apex = 46 - 7 * low;
  const floor = 4 / (SPRITE * (rec.body?.hs || 1));
  let y = -floor - (apex - floor) * height;
  const lead = Math.min(1, speed / 43);
  let x = shift * (21 + 4 * (1 - height)) + 4 * lead;
  let mp = null;
  if (mv) {
    mp = sampleDribbleMove(mv.id, mu, mv.hand0);
    if (mp) {
      x = mp.ball[0] + 4 * lead;
      const hy = (mp.ball[1] + 46) / 42;
      y = -apex + hy * (apex - floor);
    }
  }
  const pose = spec({
    hipY: (run ? run.hipY : -45) + 1 + 4 * low + 2.6 * (1 - height),
    hipX: (run ? run.hipX : 0) + 3.4 * shift,
    lean: 0.09 + 0.1 * lead + 0.07 * low + 0.05 * shift,
    headDx: -2 * shift, headDy: 0.8 * (1 - height),
    footL: run ? run.footL.slice() : [-15, -U.ankle],
    footR: run ? run.footR.slice() : [13, -U.ankle],
    handL: [-sw-4, 16], handR: [sw+8, 12], elbowL: -1, elbowR: 1,
    kneeL: 1, kneeR: 1, ball: [x, y],
  });
  if (run) {
    // 空着的那只手跟着跑步摆臂；持球手再被球拽住。脚掌也跟跑步同相位。
    pose.handL = run.handL.slice(); pose.handR = run.handR.slice();
    pose.toeL = run.toeL; pose.toeR = run.toeR;
    pose.armFkL = run.armFkL; pose.armFkR = run.armFkR;
    pose.armUpL = run.armUpL; pose.armForeL = run.armForeL;
    pose.armUpR = run.armUpR; pose.armForeR = run.armForeR;
    pose.runPose = 1;
  }
  if (mp) {
    const weight = smooth(0, 0.2, Math.min(mu, 1 - mu) * mv.bounces);
    pose.hipX += mp.hipX * weight; pose.hipY += mp.hipY; pose.lean += mp.lean;
    pose.headDx += mp.headDx * weight; pose.headDy += mp.headDy;
    if (mp.footL) { pose.footL[0] += mp.footL[0]; pose.footL[1] += mp.footL[1]; }
    if (mp.footR) { pose.footR[0] += mp.footR[0]; pose.footR[1] += mp.footR[1]; }
    pose.ballBehind = !!mp.ballBehind;
    pose.motionBlur = mp.turn ? turnBlurAt(mu) : 0;
  }
  // 手腕下压、松开、迎球。另一只手护球，变向时两臂交换职责。
  for (const sign of [-1, 1]) {
    const hand = sign > 0 ? pose.handR : pose.handL;
    const active = (1 + sign * shift) / 2;
    hand[0] += (x - hand[0]) * active;
    const wrist = mp ? Math.max(-60, Math.min(-38, y - 6))
      : -apex - 6 + 7 * (1 - height) + 2 * Math.sin(2 * Math.PI * t);
    hand[1] += (wrist - hand[1]) * active;
    // 持球手保留 IK 跟球；另一只手用 FK 跟着步频摆，不跟着胸口附近的手位翻肘。
    if (run) {
      if (sign > 0) pose.armFkR = run.armFkR * (1 - active);
      else pose.armFkL = run.armFkL * (1 - active);
    }
  }
  return pose;
}

function bounceStep(rec, dt, audible, canMove = true) {
  const speed = Math.hypot(rec.vx, rec.vy);
  const prev = rec.bounce || 0;
  const prof = rec.speedProfile || athleteProfile(rec.p);
  const slow = rec.move ? (rec.move.slow || 1) : 1;
  rec.bounce = prev + dt * dribbleCadence(speed, prof.handle, !!(rec.burst || rec.gather)) / slow;
  const curFloor = Math.floor(rec.bounce);
  const crossed = curFloor !== Math.floor(prev);
  if (rec.move) {
    if (rec.gather || rec.shooting || rec.exchange) {
      rec.hand = moveHandAt(rec.move.id, (rec.bounce - rec.move.from) / rec.move.bounces, rec.move.hand0);
      rec.move = null;
      rec.cross = false;
    } else if (rec.bounce - rec.move.from >= rec.move.bounces) {
      rec.hand = moveFinalHand(rec.move.id, rec.move.hand0);
      rec.lastMove = rec.move.id;
      rec.move = null;
      if (crossed && audible) Sfx.dribble?.(rec.burst || rec.gather ? 0.55 : 0.42);
      return null;
    } else {
      if (crossed && audible) Sfx.dribble?.(rec.burst || rec.gather ? 0.55 : 0.42);
      return null;
    }
  }
  if (!crossed) return null;
  if (audible) Sfx.dribble?.(rec.burst || rec.gather ? 0.55 : 0.42);
  if (rec.cross) rec.hand = -(rec.hand || 1);
  let started = null;
  if (canMove && !rec.gather && !rec.shooting && !rec.exchange
      && curFloor >= (rec.nextMoveBounce || 0)) {
    const pos = rec.p?.pos || rec.pos || 'SF';
    const id = pickDribbleMove(`${rec.id}:${curFloor}:${rec.moveCount || 0}:${rec.hand || 1}`, {
      handle: prof.handle, pos, moving: !!rec.moving, speed, last: rec.lastMove,
      signature: signatureMoveFor(rec.id, pos),
    });
    if (id && DRIBBLE_MOVES[id]) {
      const m = DRIBBLE_MOVES[id];
      rec.move = { id, from: curFloor, bounces: m.bounces, hand0: rec.hand || 1, slow: m.slow || 1 };
      rec.moveCount = (rec.moveCount || 0) + 1;
      rec.nextMoveBounce = rec.bounce + (m.big ? 3 : 2);
      rec.cross = false;
      started = id;
    }
  }
  // 急变向优先换手，普通推进隔几拍调整一次，静止时只做护球。
  if (!started) {
    const lane = Math.sign(rec.vy) * rec.dir;
    rec.cross = !rec.cross && speed > 9 && ((Math.abs(rec.vy) > 14 && lane !== (rec.hand || 1))
      || Math.floor(rec.bounce) % (rec.burst ? 2 : 3) === 2);
  }
  return started;
}

export function poseDefendMove(rec, now, ph) {
  const pose = poseDefend(now, ph, rec);
  const cyc = defenseStepCycle(rec.gait || 0);
  const close = !!rec.defCloseout;
  pose.hipY = (close ? -40.5 : -42) + cyc.bob * (close ? 0.7 : 1);
  pose.hipX = Math.sin(cyc.phase) * (close ? 1.1 : 1.7);
  pose.lean = (close ? 0.2 : 0.14) + (rec.defLean || 0) * 0.6;
  pose.headDx = close ? -2.5 : -1.5;
  pose.footL = cyc.footL;
  pose.footR = cyc.footR;
  pose.toeL = cyc.toeL;
  pose.toeR = cyc.toeR;
  if (close) {
    // Closeout：脚步小碎步压上去，一只手举起封投、另一只手张开封路。
    const shX = Math.sin(pose.lean) * (U.torso - 2);
    const shY = pose.hipY - U.torso + 2;
    pose.handL = [shX - 18, shY + 5];
    pose.handR = [shX + 16, shY - 18 * (rec.action?.blockReach ?? 1)];
    pose.elbowL = -0.45;
    pose.elbowR = 0.35;
  }
  return pose;
}

function poseDefend(now, ph, rec = {}) {
  // 站定防守只做轻微重心呼吸；不断大幅摇摆会像原地抽搐。
  const calm = rec.moving ? 1 : 0.42;
  const sh = Math.sin(now / 300 + ph * 6.283) * calm;
  const up = Math.sin(now / 520 + ph * 4) * calm;
  const dl = rec.defLean || 0;
  const dx = rec.defHipX || 0;
  const sw = (rec.body && rec.body.shoulderW) || 12.5;
  const raise = rec.onBall !== false;
  return spec({
    hipY: -40.5 + Math.abs(sh) * 1.4, hipX: sh * 2.2 + dx,
    lean: 0.12 + dl, headDx: -1 - dl * 1.5,
    footL: [-16 - dx * 0.3, -U.ankle],
    footR: [16 - dx * 0.3, -U.ankle],
    // 只有贴持球人的防守人举手封投；无球防守双手放低在腰侧。
    handL: raise ? [-25 - dl * 12, 19 + sh * 3] : [-sw-19, 21 + sh*2],
    handR: raise ? [14, -19 - 10 * up - Math.max(0, -dl) * 18] : [sw+22, 16 - up*2],
    kneeL: 1, kneeR: 1, elbowL: raise ? -0.4 : -.12, elbowR: raise ? 0.3 : .15,
  });
}

// 触地后先屈膝吸收冲击，再起身。不同动作留给落地的时间不同。
function landing(k, contact) {
  const t = (k - contact) / (1 - contact);
  return smooth(0, 0.4, t) * (1 - smooth(0.4, 1, t));
}

// 投篮动作的关键帧：[进度, 骨盆高度, 躯干倾斜, 左手[dx,dy], 右手[dx,dy], 左脚, 右脚]
const SHOOT_KEYS = [
  [0.00, -47, 0.04, [-11, 20], [12, 16], [-8, -U.ankle], [8, -U.ankle]],
  [0.12, -40, 0.14, [-8, 10], [13, 8], [-8, -U.ankle], [8, -U.ankle]],          // 屈膝蓄力
  [0.36, -48.5, 0.00, [6, -14], [17, -20], [-6, -U.ankle], [6, -U.ankle]],       // 起跳举球
  [SHOT_RELEASE, -49, -0.05, [8, -23], [17, -30], [-5, -U.ankle - 1], [6, -U.ankle - 2]],
  [0.68, -48, -0.04, [-12, 3], [21, -25], [-6, -U.ankle - 2], [8, -U.ankle - 3]], // 送腕
  [0.82, -46, 0.02, [-13, 16], [19, -15], [-9, -U.ankle], [10, -U.ankle]],       // 触地
  [1.00, -46, 0.00, [-13, 24], [13, 22], [-9, -U.ankle], [10, -U.ankle]],
];

function poseShoot(k, sig, hero = false, squat = 5) {
  const kc = clamp01(k);
  let i = 0;
  while (i < SHOOT_KEYS.length - 2 && kc > SHOOT_KEYS[i + 1][0]) i++;
  const a = SHOOT_KEYS[i]; const b = SHOOT_KEYS[i + 1];
  const t = smooth(0, 1, (kc - a[0]) / (b[0] - a[0]));
  const mix = (x, y) => x + (y - x) * t;
  const mix2 = (x, y) => [mix(x[0], y[0]), mix(x[1], y[1])];
  const rel = smooth(0.36, SHOT_RELEASE, kc) * (1 - smooth(0.68, 0.82, kc));
  const land = landing(kc, 0.82);
  const air = Math.sin(clamp01((kc - 0.2) / 0.62) * Math.PI);
  let lean = mix(a[2], b[2]);
  let jumpK = 1;
  const hL = mix2(a[3], b[3]);
  const hR = mix2(a[4], b[4]);
  const fL = mix2(a[5], b[5]);
  const fR = mix2(a[6], b[6]);
  if (sig === 'fadeaway') {
    lean -= (hero ? 0.36 : 0.2) * rel;
    fL[0] += (hero ? 10 : 5) * rel; fR[0] += (hero ? 14 : 7) * rel;
    jumpK = hero ? 0.96 : 0.85;
  }
  else if (sig === 'highRelease') { hR[1] -= 2 * rel; hL[1] -= 2 * rel; jumpK = 0.75; }
  else if (sig === 'power') { jumpK = 1.3; lean += 0.08 * rel; }
  else if (sig === 'quick') { jumpK = 0.9; }
  else if (sig === 'skyhook') { hR[0] += 12 * rel; hR[1] += 8 * rel; hL[0] = -8; hL[1] = 14; lean -= 0.12 * rel; }
  let jump = air * 15 * jumpK;
  if (hero) {
    jump *= 1.78;
    const tuck = air;
    hR[1] -= 5 * tuck; hL[1] -= 2 * tuck;
    hR[0] += 2 * tuck;
    fL[1] -= 5 * tuck; fR[1] -= 8 * tuck;
    fR[0] += 5 * tuck; fL[0] += 2 * tuck;
  }
  const s = spec({
    hipY: mix(a[1], b[1]) + squat * land, lean: lean + 0.12 * land, jump,
    handL: hL, handR: hR, footL: fL, footR: fR, kneeL: 1, kneeR: 1,
  });
  if (kc < SHOT_RELEASE) { s.ball = true; s.ballHand = true; }   // 球还在手上
  return s;
}

function poseContest(k, block = false, hero = false) {
  const kc = clamp01(k);
  const air = Math.sin(clamp01((kc - 0.1) / 0.7) * Math.PI);
  const up = smooth(0, 0.3, kc) * (1 - smooth(0.75, 1, kc));
  const load = smooth(0, 0.08, kc) * (1 - smooth(0.08, 0.21, kc));
  const land = landing(kc, 0.8);
  const swat = block ? smooth(0.42, 0.6, kc) * (1 - smooth(0.6, 0.84, kc)) : 0;
  return spec({
    hipY: -45 + 5 * load - 2 * air + (block ? 7 : 4) * land,
    lean: (hero ? -0.11 : 0.06) + 0.12 * (load + land) + 0.09 * swat,
    jump: air * (block ? 27 : 13) * (hero ? 1.55 : 1),   // 真盖帽：跳得更高、手伸得更直
    footL: [-9 - 3 * air, -U.ankle - air * (hero ? 5 : 2)],
    footR: [9 + 2 * air, -U.ankle - air * (hero ? 7 : 4)],
    handL: [-20 - (hero ? 6 : 0), 16 - (hero ? 8 : 0) - 13 * air],
    handR: [14 + 11 * swat, 18 - up * (block ? 58 : (hero ? 52 : 46)) + 14 * swat],
    kneeL: 1, kneeR: 1,
  });
}

export function poseSteal(k) {
  const kc = clamp01(k);
  const lunge = Math.sin(Math.PI * kc);
  return spec({
    hipY: -43 - lunge * 3, hipX: lunge * 6,
    lean: 0.18 + lunge * 0.16, headDx: lunge * 3,
    footL: [-16 - lunge * 6, -U.ankle], footR: [15 + lunge * 8, -U.ankle],
    handL: [-22 - lunge * 10, 14 - lunge * 4],
    handR: [18 + lunge * 28, -4 - lunge * 8],
    kneeL: 1, kneeR: 1, elbowL: -0.55, elbowR: 0.35,
  });
}

/**
 * 扣篮：运一步 → 收球屈膝 → 腾空把球拉到脑后 → 单臂砸筐 → 落地。
 * jump 按身高算，保证手真的够得到筐（筐高 116px，站着够不到，得真跳起来）。
 */
function poseDunk(k, jump = 74, squat = 7, jumpK = 1) {
  const kc = clamp01(k);
  const air = kc < 0.56 ? 1 - clamp01((0.56 - kc) / 0.26) ** 2
    : 1 - clamp01((kc - DUNK_RELEASE) / (0.86 - DUNK_RELEASE)) ** 2;
  const land = landing(kc, 0.86);
  const crouch = smooth(0.14, 0.26, kc) * (1 - smooth(0.28, 0.4, kc));
  const raise = smooth(0.28, 0.42, kc) * (1 - smooth(0.74, 0.92, kc));
  const cock = smooth(0.36, 0.5, kc) * (1 - smooth(0.53, DUNK_RELEASE, kc));
  const slam = smooth(0.53, DUNK_RELEASE, kc) * (1 - smooth(0.74, 0.92, kc));
  const s = spec({
    hipY: -44 + crouch * 6 - air * 4 + squat * land,
    lean: 0.18 - cock * 0.3 + slam * 0.04 + 0.12 * land,
    // 弹跳差异只作用在离地段，砸筐时回到按手腕校准的高度。
    jump: air * Math.max(0, jump + 32 * (jumpK - 1) * (1 - smooth(0.5, DUNK_RELEASE, kc))),
    footL: [-9 - 16 * air, -U.ankle - air * 17],
    footR: [8 - 10 * air + 9 * slam * air, -U.ankle - air * 9],
    toeL: 0.65 * air, toeR: 0.34 * air,
    handL: [-14 - cock * 6, 18 - cock * 10 + slam * 8],
    handR: [10 - cock * 23 + slam * 11, 10 - raise * 42 + slam * 3],
    kneeL: 1, kneeR: 1,
  });
  if (kc < DUNK_RELEASE) { s.ball = true; s.ballHand = true; }
  return s;
}

/** 上篮：运一步 → 起跳 → 单手挑出去（球擦板进筐）→ 落地 */
function poseLayup(k, squat = 5) {
  const kc = clamp01(k);
  const air = 1 - clamp01(Math.abs(kc - 0.56) / 0.26) ** 2;
  const load = smooth(0.1, 0.24, kc) * (1 - smooth(0.24, 0.36, kc));
  const land = landing(kc, 0.82);
  const up = smooth(0.24, 0.52, kc) * (1 - smooth(0.7, 0.9, kc));
  const s = spec({
    hipY: -45 + 5 * load - up * 3 + squat * land,
    lean: 0.16 + 0.09 * load - 0.08 * air + 0.11 * land,
    jump: air * 34,
    // 右手挑篮，左脚蹬地，右膝向前上提。
    footL: [-8 - 9 * air, -U.ankle - air * 5],
    footR: [10 + 9 * air, -U.ankle - air * 19],
    toeL: 0.38 * air, toeR: -0.14 * air,
    handL: [-12 - 8 * air, 20 - up * 14],
    handR: [13 + up * 10, 12 - up * 41],
    kneeL: 1, kneeR: 1,
  });
  if (kc < LAYUP_RELEASE) { s.ball = true; s.ballHand = true; }
  return s;
}

// 普通投篮共用原骨架。改变姿态和收球节奏，离手始终服从同一条时间线。
function ordinaryFinish(rec, k) {
  const a = rec.shotAction;
  if (rec.underhand) {
    // 双手从膝前摆起，球始终在两掌中间，离手后继续送腕。
    const swing = smooth(0.18, 0.59, k) * (1 - smooth(0.7, 1, k));
    const x = 6 + 24 * swing, y = 31 - 33 * swing;
    return spec({ hipY: -38 - 10 * swing, lean: 0.23 - 0.31 * swing,
      footL: [-16, -4], footR: [16, -4], handL: [x - 6, y], handR: [x + 6, y],
      ball: k < SHOT_RELEASE, ballHand: true, leftHand: 0.5 });
  }
  const p = rec.dunk ? poseDunk(k, rec.dunkJump, a?.landSquat, a?.jumpK) : rec.layup ? poseLayup(k, a?.landSquat)
    : poseShoot(k, rec.look?.signature, !!rec.heroShot, a?.landSquat);
  if (!a) return p;
  if (!rec.dunk) {
    const lift = smooth(0.23, 0.46, k) * (1 - smooth(0.64, 0.86, k));
    p.jump *= a.jumpK;
    p.handR[1] -= 48 * (a.releaseHeight - 1) * lift;
  }
  if (rec.postUp) {
    const turn = smooth(0.1, 0.34, k);
    const plant = 1 - smooth(0.13, 0.2, k);
    const push = smooth(0, 0.1, k) * plant;
    const step = Math.sin(Math.PI * turn);
    p.lookAway = turn < 0.46;
    p.turnScale = 1 - 0.12 * step;
    p.hipX += 3 * (1 - turn) + 4 * push;
    p.hipY += 3 * push;
    p.lean -= 0.29 * (1 - turn);
    // 双手把球护在远离防守人的一侧，右脚为轴，左脚抬起跨步。
    const protect = 1 - turn;
    p.handL[0] += (-22 - p.handL[0]) * protect;
    p.handR[0] += (-10 - p.handR[0]) * protect;
    p.handL[1] += (-56 - p.handL[1]) * protect;
    p.handR[1] += (-56 - p.handR[1]) * protect;
    p.leftHand = 0.5 * protect;
    p.footR[0] += (12 - p.footR[0]) * plant;
    p.footL[0] -= 6 * protect + 8 * step;
    p.footL[1] -= 6 * step;
  } else if (rec.dunk || rec.layup) {
    const step = Math.sin(Math.PI * smooth(0, 0.34, k));
    p.footR[0] += step * 20 * a.firstStep;
    p.lean += step * 0.24 * a.firstStep;
  }
  return p;
}

/** 抢篮板：蹬地、双手摘球、收至胸前，落地时屈膝护球。 */
function poseRebound(rec, now) {
  const a = rec.action;
  const k = clamp01((now - rec.rebStart) / (rec.rebDur || 640));
  const split = 0.4 - 0.06 * a.rebSecondJump;
  const twice = a.rebSecondJump >= 0.82 && !rec.rebLate;
  const first = twice && k < split;
  const t = !twice ? k : first ? k / split : (k - split) / (1 - split);
  const air = 1 - clamp01(Math.abs(t - 0.5) / 0.38) ** 2;
  const up = smooth(0, 0.35, t) * (1 - smooth(0.62, 0.95, t));
  const load = 1 - smooth(0.08, 0.33, t);
  const land = first ? smooth(0.88, 1, t) : landing(t, 0.88);
  const wide = 13 + a.landSquat * 0.4 - 5 * air;
  const tuck = 12 * Math.sin(Math.PI * up);
  return spec({
    hipY: -45 - 2 * air + a.landSquat * (load + land),
    lean: 0.1 - 0.13 * up + 0.08 * land,
    jump: air * (first ? 10 : 26) * a.jumpK,
    footL: [-wide, -U.ankle - air * 4], footR: [wide, -U.ankle - air * 6],
    handL: [tuck - 4, 18 - up * 48], handR: [tuck + 8, 18 - up * 48],
    ball: rec.hasBall, ballHand: true, leftHand: 0.5,
    kneeL: 1, kneeR: 1,
  });
}

// 传球前收至胸口，蹬地伸臂。接球人提前亮出手掌，接稳后屈肘卸力。
function poseExchange(rec, now, ph, sw) {
  const { reach, side } = rec.exchange;
  const pose = rec.moving ? poseRun(rec.gait, ph, 0.86, sw, rec.runStride || 1) : poseIdle(now, ph, rec.body);
  pose.runPose = 0;
  const x = side * (4 + 11 * reach);
  const y = -57 - 5 * reach;
  pose.lean = 0.06 + 0.12 * reach;
  pose.handL = [x - 6, y + 1];
  pose.handR = [x + 6, y + 1];
  pose.ball = [x, y];
  if (rec.exchange.low) {
    const low = rec.exchange.low;
    pose.hipY += 10 * low;
    pose.lean += 0.36 * low;
    pose.handL = [x - 6 + 12 * low, y + 1 + 31 * low];
    pose.handR = [x + 6 + 12 * low, y + 1 + 31 * low];
    pose.armFkL = pose.armFkR = 0;
    pose.ballHand = true;
    pose.leftHand = 0.5;
  }
  if (rec.exchange.motion === 'magic_pass') {
    pose.headDx = -side * 6;
    pose.lookAway = side > 0;
    pose.handL = [-side * 23, -49];
    pose.handR = pose.ball = [side * (8 + 21 * reach), -55];
  } else if (rec.exchange.motion === 'ad_lob') {
    pose.handR = pose.ball = [18 + 7 * reach, -57 - 42 * reach];
    pose.handL = [10, -60 - 29 * reach];
  } else if (rec.exchange.motion === 'jokic_hub') {
    pose.handL = [-28, -60];
    pose.handR = pose.ball = [side * (10 + 15 * reach), -99 + reach * 9];
  } else if (rec.exchange.motion === 'oscar_engine') {
    pose.lookAway = reach < 0.75;
    pose.lean = -0.38 + reach * 0.56;
    pose.hipX = 12 * (1 - reach);
    pose.handL = [-28, -69];
    pose.handR = pose.ball = [-18 + side * 46 * reach, -56];
  } else if (rec.exchange.motion === 'stockton_pnr') {
    pose.hipY += 9;
    pose.lean += 0.25;
    pose.handR = pose.ball = [side * (14 + 18 * reach), -52 + 10 * reach];
  } else if (rec.exchange.motion === 'kidd_outlet') {
    pose.lean = -0.28 + 0.58 * reach;
    pose.handL = [31, -75];
    pose.handR = pose.ball = [-17 + 46 * reach, -94];
  } else if (rec.exchange.motion === 'barkley_coast' || rec.exchange.motion === 'nash_wind') {
    const coast = rec.exchange.motion === 'barkley_coast';
    pose.lean = coast ? -0.32 : 0.36;
    pose.hipX = coast ? 10 : 0;
    pose.handR = pose.ball = [25, -45 - 28 * reach];
    pose.footL[1] -= coast ? 0 : 18 * reach;
  }
  if (rec.exchange.motion || rec.exchange.signatureCatch) {
    pose.ballHand = true;
    pose.leftHand = rec.exchange.signatureCatch ? 0.5 : 0;
    pose.armFkL = pose.armFkR = 0;
  }
  return pose;
}

function passFrame(pass, now) {
  const { from, to } = pass;
  const elapsed = now - pass.t0;
  const t = pass.windup && elapsed < pass.windup
    ? 0.3 * elapsed / pass.windup
    : clamp01((elapsed - (pass.windup || 0)) / pass.dur + (pass.windup ? 0.3 : 0));
  const side = pass.side;
  if (pass.windup) {
    const u = Math.min(1, t / 0.3);
    const coast = pass.motion === 'barkley_coast';
    const nash = pass.motion === 'nash_wind';
    const dx = coast ? 159 * u : nash ? 73 * u : 36 * smooth(0, 1, u);
    from.x = from.tx = pass.origin[0] + from.dir * dx;
    from.y = from.ty = pass.origin[1] + (coast ? 25 : nash ? 35 : 6) * Math.sin(Math.PI * u);
    if (t < 0.3) {
      from.moving = true;
      from.gait = u * Math.PI * (coast ? 6 : 3);
    }
  }
  from.exchange = { side, motion: pass.motion, reach: smooth(0.11, 0.3, t) * (1 - smooth(0.45, 0.9, t)) };
  to.exchange = { side: -side, signatureCatch: !!pass.motion, reach: smooth(0.15, 0.84, t) };
  pass.t = t;
}

function passBall(pass) {
  const { from, to } = pass;
  const t = pass.t;
  const [x, y] = from.ball || [from.x, from.y - 40];
  if (t < 0.3) {
    if (pass.windup) {
      const bounce = pass.motion === 'barkley_coast' ? 3 : 1;
      return { x, y: y + (from.y - 5 - y) * Math.abs(Math.sin(Math.PI * t / 0.3 * bounce)), groundY: from.y };
    }
    const w = smooth(0, 0.3, t);
    const src = pass.start || { x, y };
    return { x: src.x + (x - src.x) * w, y: src.y + (y - src.y) * w, groundY: from.y };
  }
  // 离手后起点固定，终点跟着跑动中的接球人走。
  if (!pass.release) pass.release = { x, y, groundY: from.y };
  const p = pass.release;
  const [tx, handY] = to.ball || [to.x, to.y - 40];
  const k = (t - 0.3) / 0.7;
  // 空接先瞄准篮筐上方，接球人腾空后再交给实际手腕。
  const ty = pass.motion === 'ad_lob'
    ? handY + (to.y - RIM_H - 8 - handY) * (1 - smooth(0.72, 1, k)) : handY;
  const groundY = p.groundY + (to.y - p.groundY) * k;
  if (pass.motion === 'stockton_pnr') {
    const h = k < 0.62 ? (p.groundY - p.y - 5) * (1 - k / 0.62) : (to.y - ty - 5) * (k - 0.62) / 0.38;
    return { x: p.x + (tx - p.x) * k, y: groundY - 5 - h, groundY, spin: k * 8 };
  }
  const arc = pass.motion === 'ad_lob' ? 43 : pass.motion === 'kidd_outlet' ? 72 : pass.motion === 'magic_pass' ? 2
    : pass.motion === 'jokic_hub' ? 21 : Math.min(16, Math.hypot(tx - p.x, ty - p.y) * 0.08);
  return {
    x: p.x + (tx - p.x) * k,
    y: p.y + (ty - p.y) * k - 4 * arc * k * (1 - k),
    groundY, spin: k * 4,
  };
}

// 只错开画面中的人影。战术坐标、碰撞、跑步距离和接球目标仍取原值。
function spreadSprites(actors, dt, tall, carrier) {
  const limit = tall ? 23 : 20;
  for (const r of actors) {
    // 用实际肩宽和上臂轮廓留空间，不把伸出去的手也算成身体。
    r.drawRadius = (r.body.shoulderW + r.body.armW + 3) * r.body.ws * SPRITE + (tall ? 1 : 0);
    r.drawFixed = !!(r.hasBall || r.shooting || r.contesting || r.gather || r.exchange
      || r.rebStart || r.dive || r.steal || r.screening);
    // 保留部分上一帧的错位，避免两人交叉时反复换边。
    r.drawTarget = r.x + (r.drawFixed ? 0 : (r.drawDx || 0) * 0.45);
  }
  // 脚下已经错开的人，头和躯干仍可能在同一列。沿横向给后排留出视线。
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      for (let j = i + 1; j < actors.length; j++) {
        const b = actors[j];
        if (a.drawFixed && b.drawFixed) continue;
        const dy = Math.abs(b.y - a.y);
        if (dy >= 67) continue;
        const dx = b.drawTarget - a.drawTarget;
        // 最后一轮只分开躯干，避免为了让开手臂又把第三个人挤住。
        const width = (a.drawRadius + b.drawRadius) * (pass === 3 ? 0.7 : 1);
        const gap = width * (1 - smooth(36, 67, dy)) - Math.abs(dx);
        if (gap <= 0) continue;
        const push = (Math.sign(dx) || Math.sign(b.y - a.y) || 1) * gap;
        if (!a.drawFixed) a.drawTarget = Math.max(a.x - limit, Math.min(a.x + limit, a.drawTarget - push * (b.drawFixed ? 1 : 0.5)));
        if (!b.drawFixed) b.drawTarget = Math.max(b.x - limit, Math.min(b.x + limit, b.drawTarget + push * (a.drawFixed ? 1 : 0.5)));
      }
    }
    // 多人围住持球人时，后算的无球碰撞不能把防守人再推到球和脚下标记上。
    if (carrier) for (const r of actors) {
      if (r.drawFixed) continue;
      const dx = r.x - carrier.x;
      const dy = r.y - carrier.y;
      // 前排还要给持球人身侧的运球留出空间。
      const gap = (25 + 6 * smooth(0, 12, dy)) * (1 - smooth(38, 64, Math.abs(dy)));
      if (gap <= Math.abs(r.drawTarget - carrier.x)) continue;
      const dir = Math.sign(dx || r.drawTarget - carrier.x || r.y - carrier.y || 1);
      r.drawTarget = carrier.x + dir * Math.min(limit + Math.abs(dx), gap);
    }
  }
  const step = 1 - Math.exp(-dt * 12);
  for (const r of actors) {
    const offset = r.drawDx || 0;
    const target = r.drawFixed ? 0 : Math.max(0, Math.min(W, r.drawTarget)) - r.x;
    // 接球、掩护时逐渐回到动作原位，避免换位的一帧横跳。
    const maxStep = (r.drawFixed ? 145 : 110) * dt;
    const delta = (target - offset) * (r.drawFixed ? 1 : step);
    r.drawDx = offset + Math.max(-maxStep, Math.min(maxStep, delta));
  }
}

/** 传球、投篮飞行时按景深遮挡，持球时只保留动作本身的背后运球遮挡。 */
export function ballBehind(rec, ball, inHand = false) {
  return !!(!inHand && rec && ball && Number.isFinite(ball.groundY) && rec.y > ball.groundY);
}

/** 球正在穿过篮筐时返回那一侧，用来把网和筐前沿盖在球上。 */
export function ballAtRimEntry(ball) {
  if (!ball || !Number.isFinite(ball.x) || !Number.isFinite(ball.y)) return null;
  for (const side of ['left', 'right']) {
    const h = HOOPS[side];
    const rimY = h.y - RIM_H;
    if (Math.abs(ball.x - h.x) <= 18 && ball.y > rimY - 1 && ball.y < rimY + 26) return side;
  }
  return null;
}

// 在位置分离完成后采样，只影响姿势，不改变跑位、持球权或篮板人。
function updateContact(actors, shot, now, dt) {
  const rim = shot && !shot.blocked && now >= shot.releaseAt ? HOOPS[shot.hoop] : null;
  const decay = Math.exp(-dt * 12);
  for (const r of actors) {
    r.impact = Math.abs(r.impact) > 0.01 ? r.impact * decay : 0;
    r.boxOut = 0;
    r.postGuard = false;
  }
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    for (let j = i + 1; j < actors.length; j++) {
      const b = actors[j];
      if (a.side === b.side) continue;
      const dx = a.x - b.x, dy = a.y - b.y;
      const gap = Math.hypot(dx, dy * 0.8);
      if (gap >= 40) continue;
      if (gap < 26) {
        // 只取沿碰撞方向的接近速度，擦身而过或原地相贴不反复触发。
        const closing = ((b.vx - a.vx) * dx + (b.vy - a.vy) * dy * 0.64) / Math.max(1, gap);
        const hit = smooth(8, 60, closing) * (1 - smooth(23, 26, gap));
        if (hit > Math.abs(a.impact)) a.impact = hit * Math.sign(dx || dy);
        if (hit > Math.abs(b.impact)) b.impact = -hit * Math.sign(dx || dy);
      }
      if (!shot) continue;
      if (a.shooting && a.postUp && b === shot.def) b.postGuard = true;
      if (b.shooting && b.postUp && a === shot.def) a.postGuard = true;
      if (!rim || a.shooting || b.shooting || a.contesting || b.contesting) continue;
      const da = Math.hypot(a.x - rim.x, a.y - rim.y);
      const db = Math.hypot(b.x - rim.x, b.y - rim.y);
      if (Math.max(da, db) > 108) continue;
      // 靠筐一侧沉髋张臂，外侧球员探肩。多人贴靠时只响应最近的一人。
      const strength = 1 - smooth(28, 40, gap);
      if (strength > Math.abs(a.boxOut)) a.boxOut = da <= db ? strength : -strength;
      if (strength > Math.abs(b.boxOut)) b.boxOut = db < da ? strength : -strength;
    }
  }
}

function poseBrace(inside) {
  return spec({
    hipY: inside ? -37 : -40, lean: inside ? 0.12 : 0.23,
    footL: [-18, -U.ankle], footR: [17, -U.ankle],
    handL: inside ? [-30, 9] : [-8, 4], handR: inside ? [30, 9] : [28, 0],
    elbowL: -1, elbowR: 1, kneeL: 1, kneeR: 1,
  });
}

function targetPose(rec, now) {
  const ph = rec.phase || 0;
  const sw = rec.body ? rec.body.shoulderW : 12.5;
  if (rec.customPose) return rec.customPose;
  if (rec.dive && !rec.shooting) return spec({
    rot: rec.dir * rec.dive * Math.PI / 2, hipY: -48,
    handR: [5, -38], handL: [-12, -33], footL: [-10, -4], footR: [7, -6],
  });
  if (rec.reaction && (rec.reaction.key !== 'howard_beast' || !rec.contesting)) {
    const wave = Math.sin((now - rec.reaction.t0) / 60);
    if (rec.reaction.key === 'fingerwag') return spec({ handR: [22 + 7 * wave, -18], finger: wave });
    if (rec.reaction.key === 'bigben') return spec({ handL: [-45, -7], handR: [45, -7], lean: -0.12 });
    if (rec.reaction.key === 'admiral_block') return spec({ handR: [7, -15], elbowR: 1, handL: [-14, 26] });
    if (rec.reaction.key === 'pierce_truth') return spec({ handL: [-43, 2], handR: [43, 2], lean: -0.08, headDy: -3 });
    if (rec.reaction.key === 'ewing_mid' || rec.reaction.key === 'howard_beast') return spec({ hipY: -43, lean: -0.19, headDy: -4,
      handL: [-33, 14], handR: [33, 14], footL: [-19, -3], footR: [19, -3] });
    return spec({ handR: [13 + 14 * wave, 9], handL: [-30, 16], lean: -0.18, headDy: -3 });
  }
  if (rec.clutchDance) return poseClutchDance(rec, now, ph, sw);
  if (rec.shooting) {
    const k = rec.forceShootK != null
      ? rec.forceShootK
      : (now - rec.shootStart) / (rec.shootDur || SHOT_ANIM);
    if (rec.finishKey) {
      const key = rec.finishKey;
      const u = finishProgress(key, k, rec.dunk ? DUNK_RELEASE : rec.layup ? LAYUP_RELEASE : SHOT_RELEASE);
      const p = rec.dunk ? poseDunk(u, rec.dunkJump) : rec.layup ? poseLayup(u)
        : poseShoot(u, key === 'yao_spin' ? 'skyhook' : key, key === 'fadeaway');
      styleFinish(p, key, k);
      if (key === 'butler_hard' && rec.dive) {
        // 扑地时伸手，起身时沿同一条弧线收球，保留投篮的持球标记。
        const reach = spec({ hipY: -48, handR: [5, -26], handL: [-12, -24],
          footL: [-10, -4], footR: [7, -6] });
        reach.rot = rec.dir * Math.PI / 2;
        return lerpPose(reach, p, 1 - rec.dive);
      }
      return p;
    }
    return ordinaryFinish(rec, k);
  }
  if (rec.postGuard && rec.contesting && now < rec.contestStart) return poseBrace(false);
  if (rec.drama) {
    const T = now - rec.drama.t0;
    if (T < rec.drama.dur) {
      const p = defenseReactionPose(rec.drama.reaction, T, {
        tApproach: 0, tMoveEnd: 200, tShoot: 1e9, tContest: 900, arrive: 1e9, reactAt: 0,
      });
      if (p) return p;
    } else rec.drama = null;
  }
  if (rec.steal) {
    const k = (now - rec.steal.t0) / (rec.steal.dur || 520);
    if (rec.steal.motion === 'draymond_cmd' && k < 0.4) return spec({ handL: [-44, -6], handR: [32, -22] });
    if (rec.steal.motion === 'glove' && k < 1) {
      const slide = Math.sin(k * Math.PI * 4);
      const reach = smooth(0.31, 0.58, k) * (1 - smooth(0.66, 0.95, k));
      return spec({ hipY: -34 + 5 * reach, lean: 0.22 + 0.4 * reach,
        footL: [-22 + 8 * slide, -4], footR: [24 + 8 * slide, -4],
        handL: [-31, 2], handR: [16 + 25 * reach, 5 + 17 * reach] });
    }
    if (rec.steal.motion === 'pippen_lock' && k < 1) {
      const p = poseSteal(smooth(0.26, 0.88, k));
      p.lean += 0.28;
      p.handR = [55, -47];
      p.handL = [-38, -77];
      return p;
    }
    if (k < 1) {
      const p = poseSteal(rec.steal.motion ? smooth(0.32, 0.94, k) : k);
      if (!rec.steal.motion) p.handR[0] *= rec.action.blockReach;
      return p;
    }
    rec.steal = null;
  }
  if (rec.contesting) {
    const t = (now - rec.contestStart) / rec.contestDur;
    if (rec.guardKey && t >= 0) {
      if (rec.guardKey === 'westbrook_rush') {
        const hit = smooth(0, 0.21, t) * (1 - smooth(0.55, 1, t));
        return spec({ lean: -0.4 * hit, hipY: -43 + 8 * hit, footR: [25, -4], handL: [-39, 3], handR: [38, -12] });
      }
      const p = poseContest(t, rec.block, true);
      if (rec.guardKey === 'russell_wall') { p.handL = [-31, -101]; p.handR = [31, -101]; }
      if (rec.guardKey === 'kawhi_lock') { p.handL = [-26, -86]; p.handR = [35, -88]; p.lean = 0.24; }
      if (rec.guardKey === 'chase_block') { p.jump *= 1.65; p.lean = 0.3; }
      if (rec.guardKey === 'admiral_block') { p.jump *= 1.25; p.handL = [-17, -106]; p.handR = [20, -108]; }
      if (rec.guardKey === 'howard_beast') {
        const swat = smooth(0.46, 0.68, t);
        p.jump *= 1.22;
        p.handL = [-10 + 24 * swat, -109 + 44 * swat];
        p.handR = [18 + 18 * swat, -109 + 44 * swat];
      }
      if (rec.guardKey === 'wemby_block') {
        p.jump *= rec.block ? 1.84 : 3.1;
        p.handL = [-42, -97];
        p.handR = [35, -115];
        p.lean = 0.23;
      }
      if (rec.guardKey === 'butler_hard') {
        p.lean = 0.39;
        p.handL = [-29, -48];
        p.handR = [20, -95];
        p.footR[0] += 10;
      }
      return p;
    }
    const k = rec.forceContestK != null
      ? rec.forceContestK
      : (now - rec.contestStart) / (rec.contestDur || 820);
    const p = poseContest(k, !!rec.block, !!rec.heroShot);
    if (rec.contestReach) {
      p.jump *= rec.contestReach;
      p.handR[1] -= 49 * (rec.contestReach - 1) * smooth(0, 0.28, k);
    }
    return p;
  }
  if (rec.rebStart) return poseRebound(rec, now);
  if (rec.exchange) return poseExchange(rec, now, ph, sw);
  if (rec.hasBall) return poseDribble(rec, now, ph, sw);
  if (rec.cheerUntil > now) {
    const p = rec.moving ? poseRun(rec.gait, ph, 1, sw) : poseIdle(now, ph, rec.body);
    const pump = Math.sin(Math.PI * (rec.cheerUntil - now) / rec.cheerDur);
    p.handR = [25, -50 - 48 * pump * rec.action.releaseHeight];
    p.lean -= 0.025 * rec.action.landSquat * pump;
    p.armFkR = 0;
    return p;
  }
  if (rec.screening && !rec.moving) {
    return spec({ hipY: -41, lean: 0.04, footL: [-16, -3], footR: [16, -3],
      handL: [4, 17], handR: [-4, 15], kneeL: 1, kneeR: 1 });
  }
  const speed = Math.hypot(rec.animVx || 0, rec.animVy || 0);
  let p;
  if (rec.moving && !rec.feetSet) {
    const run = rec.defending ? (rec.onBall ? 0 : smooth(18, 42, speed)) : 1;
    if (run < 1) p = poseDefendMove(rec, now, ph);
    if (run > 0) {
      const effort = 0.4 + 0.6 * smooth(5, 40, speed);
      const stride = poseRun(rec.gait, ph, 1, sw, rec.runStride, effort);
      p = run === 1 ? stride : lerpPose(p, stride, run);
    }
  } else {
    p = rec.defending ? poseDefend(now, ph, rec) : poseIdle(now, ph, rec.body);
    // 实际位移先停，平滑速度的余量只用来屈膝卸力。
    if (rec.moving) {
      const brake = smooth(2.5, 38, speed);
      p.hipY += 5.5 * brake;
      p.hipX -= 1.6 * brake;
      p.lean += 0.09 * brake;
      p.handL[1] += 4 * brake;
      p.handR[1] += 4 * brake;
    }
  }
  if (rec.boxOut) {
    const brace = poseBrace(rec.boxOut > 0);
    // 移动中只改变上身，保留当前步态和脚掌角度。
    if (rec.moving) {
      brace.footL = p.footL; brace.footR = p.footR;
      brace.toeL = p.toeL; brace.toeR = p.toeR;
      brace.runPose = p.runPose;
    }
    p = lerpPose(p, brace, Math.abs(rec.boxOut));
  }
  if (rec.impact) {
    const recoil = rec.impact * rec.dir;
    p.hipY += Math.abs(recoil) * 3;
    p.hipX += recoil * 2;
    p.lean += recoil * 0.16;
    p.headDx -= recoil * 2;
  }
  p.offBall = true;
  return p;
}

// 最后一球回放：出手后到球到筐，投篮者保持跟随动作；防守者保持举手封盖到球到筐。
// 抽成纯函数，方便回归检查，不和 DOM / 渲染绑死。
const CLUTCH_FOLLOW_K = 0.74;
const CLUTCH_CONTEST_K = 0.45;

export function clutchFollowPose(T, tShoot, releaseAt, arrive) {
  if (T < tShoot) return null;
  if (T < releaseAt) return SHOT_RELEASE * (T - tShoot) / Math.max(1, releaseAt - tShoot);
  if (T < arrive) return SHOT_RELEASE + (CLUTCH_FOLLOW_K - SHOT_RELEASE) * (T - releaseAt) / Math.max(1, arrive - releaseAt);
  return CLUTCH_FOLLOW_K;
}

export function clutchContestPose(T, tContest, arrive) {
  if (T < tContest) return null;
  if (T >= arrive + 260) return 1;
  if (T >= arrive) return CLUTCH_CONTEST_K + (1 - CLUTCH_CONTEST_K) * smooth(arrive, arrive + 260, T);
  return CLUTCH_CONTEST_K * smooth(tContest, Math.min(arrive, tContest + 260), T);
}

// 最后一球防守人的反应：按动作类型确定性选择，只为回放表演，不参与比赛结果。
export function pickDefenseReaction(defender = {}, { move = '', blocked = false } = {}) {
  if (blocked) return 'normal';
  if (move === 'deep') return 'frozen';
  if (move === 'hesitate' || move === 'jab' || move === 'dream') return 'bite';
  if (move === 'crossover' || move === 'spin' || move === 'stepback') return 'stumble';
  if (move === 'euro') return Number(defender.r?.def) < 82 ? 'stumble' : 'normal';
  return 'normal';
}

// 普通 5v5 回合的读防小剧场：只看这一回合的战术脚本，给防守人一个吃晃/被过/看呆的反应，不改结果。
export function pickLiveDrama(seq = {}, blocked = false, kind = '') {
  if (blocked) return null;
  const steps = seq.steps || [];
  if (steps.some(b => b.type === 'drive') || seq.off === 'iso') return { reaction: 'stumble', text: '晃开' };
  if (steps.some(b => b.type === 'screen' || b.type === 'use')) return { reaction: 'bite', text: '吃晃' };
  if (steps.some(b => b.type === 'cut' || b.type === 'backdoor' || b.type === 'slip')) return { reaction: 'bite', text: '空切得手' };
  if (kind !== 'layup' && kind !== 'dunk' && (seq.off === 'three' || seq.off === 'paint')) return { reaction: 'frozen', text: '看呆' };
  return null;
}

function defenseReactionPose(reaction, T, { tApproach, tMoveEnd, tShoot, tContest, arrive, reactAt }) {
  if (reaction === 'bite') {
    const start = tApproach + 180;
    const dur = 820;
    const ft = clamp01((T - start) / dur);
    const air = T >= start && T <= start + dur ? Math.sin(Math.PI * ft) : 0;
    const land = T > start + dur ? smooth(0, 1, clamp01((T - start - dur) / 520)) : 0;
    const late = smooth(tContest - 80, tContest + 280, T);
    return spec({
      hipY: -41 + 5 * land + 1.5 * air,
      hipX: 6 * air + 2 * land * Math.sin(T / 210 + 0.6),
      lean: 0.1 + 0.2 * air - 0.13 * land,
      jump: air * 32,
      headDx: -1 - 2 * land,
      footL: [-16 - 4 * air, -U.ankle - 5 * land],
      footR: [17 + 2 * land, -U.ankle],
      handL: [-34, 8 - 34 * air + 10 * land],
      handR: [31 + 8 * air, 4 - 40 * air + 16 * land - 22 * late],
      kneeL: 1, kneeR: 1, elbowL: -0.35, elbowR: 0.2,
    });
  }
  if (reaction === 'stumble') {
    // 等突破动作快收尾再失去平衡，既像被晃开，也不会在投篮人落脚点上倒地。
    const start = reactAt ?? tMoveEnd - 460;
    const st = clamp01((T - start) / Math.max(1, tContest + 240 - start));
    const wob = Math.sin(Math.PI * 3 * st) * (1 - smooth(0.55, 0.95, st));
    const fall = smooth(0.28, 0.86, st);
    return spec({
      hipY: -41 + 4 * fall + 2 * wob,
      hipX: -6 * fall + 4 * wob,
      lean: -0.32 * wob - 0.18 * fall,
      rot: 0.78 * fall,
      headDx: 1 + 2 * fall, headDy: 1.5 * fall,
      footL: [-17 - 2 * wob, -U.ankle - 5 * Math.max(0, wob)],
      footR: [16 - 3 * wob + 5 * fall, -U.ankle - 4 * Math.max(0, -wob)],
      handL: [-34 - 6 * fall, 8 - 22 * Math.abs(wob) + 8 * fall],
      handR: [30 + 8 * fall, 4 - 24 * Math.abs(wob) + 6 * fall],
      kneeL: 1, kneeR: 1, elbowL: -0.3, elbowR: 0.25,
    });
  }
  if (reaction === 'frozen') {
    const p = poseDefend(T, 0.55, {});
    const drop = smooth(tMoveEnd - 180, tContest + 260, T);
    p.hipY = -44 + 2 * drop;
    p.lean = 0.1 - 0.12 * drop;
    p.headDx -= 3 * drop;
    p.handL = [p.handL[0] - 3 * drop, p.handL[1] + 13 * drop];
    p.handR = [p.handR[0] + 2 * drop, p.handR[1] + 21 * drop];
    return p;
  }
  return null;
}

// 最后一球不是「一步直冲 + 起跳」，先把一对一的那一下做出来，再进入投篮。
// 纯函数：同样的球员/分值/时间总是选到同一套动作，不加随机数也不影响比赛结果。
export const CLUTCH_MOVE_LABELS = {
  crossover: '变向急停',
  hesitate: '拜佛犹豫',
  stepback: '后撤步',
  spin: '转身后仰',
  jab: '试探步',
  euro: '欧洲步',
  dream: '梦幻脚步',
  deep: '超远压哨',
};

// 最后一球直接复用 5v5 的运球动作库，让花式运球、侧身和残影在回放里同样出现。
export const CLUTCH_LIVE_MOVES = {
  crossover: 'crossover',
  hesitate: 'fake_shot',
  stepback: 'pull_back',
  spin: 'spin',
  jab: 'in_out',
  euro: 'between_legs',
  dream: 'shamgod',
  deep: 'hesitation',
};

export function clutchLiveMove(move) {
  return CLUTCH_LIVE_MOVES[move] || null;
}

export function pickClutchMove(player = {}, { points = 2, label = '', clock = 99 } = {}) {
  const look = lookOf(player);
  const sig = look.signature || 'normal';
  const three = points >= 3;
  const traits = Array.isArray(player.traits) ? player.traits : [];
  const hasRange = traits.some((t) => /三分|超远|后撤|远投/.test(t)) || sig === 'quick' || sig === 'normal';
  if (three && clock <= 2.5 && hasRange) return 'deep';
  const pool = [];
  const add = (id) => { if (!pool.includes(id)) pool.push(id); };
  if (three) {
    add('stepback'); add('hesitate'); add('crossover');
    if (sig === 'quick') { add('hesitate'); add('crossover'); }
  } else if (sig === 'fadeaway') {
    add('spin'); add('stepback'); add('jab');
  } else if (sig === 'quick') {
    add('crossover'); add('hesitate'); add('euro'); add('stepback');
  } else if (sig === 'power') {
    add('euro'); add('dream'); add('jab'); add('spin');
  } else if (sig === 'skyhook') {
    add('dream'); add('jab'); add('spin');
  } else if (sig === 'highRelease') {
    add('jab'); add('hesitate'); add('stepback'); add('spin');
  } else {
    add('crossover'); add('hesitate'); add('jab'); add('stepback'); add('euro'); add('spin');
  }
  if (player.pos === 'C' || player.pos === 'PF') { add('dream'); add('euro'); }
  const key = `${player.id || player.en || player.cn || ''}|${sig}|${player.pos || ''}|${points}|${label}|${Math.floor(clock || 0)}`;
  return pool[hashStr(key) % pool.length] || 'jab';
}

export function clutchMovePath(move, k) {
  const t = clamp01(k);
  const wave = Math.sin(Math.PI * t);
  switch (move) {
    case 'crossover': {
      const go = smooth(0, 0.62, t);
      const s = Math.sin(Math.PI * 2 * t);
      return {
        dx: 64 * go + 6 * wave, dy: 8 * wave, moving: t < 0.96,
        defGap: 78 - 14 * wave, burst: true,
        defLean: -0.12 * wave + 0.06 * s, defHipX: -6 * s,
      };
    }
    case 'hesitate': {
      const fake = smooth(0, 0.28, t) * (1 - smooth(0.46, 0.7, t));
      const go = smooth(0.68, 1, t);
      return {
        dx: 32 * fake + 26 * go, dy: 0, moving: t < 0.3 || t > 0.68,
        defGap: 78 + 18 * fake, burst: false,
        defLean: 0.15 * fake, defHipX: 4 * fake,
      };
    }
    case 'stepback': {
      const step = smooth(0, 0.3, t);
      const back = smooth(0.32, 0.95, t);
      return {
        dx: 34 * step - 98 * back, dy: 0, moving: t < 0.96,
        defGap: 78 + 44 * back, burst: true,
        defLean: -0.16 * back + 0.12 * step, defHipX: 7 * back,
      };
    }
    case 'spin': {
      const s = Math.sin(Math.PI * 2 * t);
      return {
        dx: 84 * smooth(0, 0.9, t) + 4 * wave, dy: 10 * wave, moving: t < 0.93,
        defGap: 78 - 4 * wave + 6 * smooth(0, 0.9, t), burst: true,
        defLean: 0.18 * s, defHipX: -6 * s,
      };
    }
    case 'jab': {
      const out = smooth(0, 0.2, t) * (1 - smooth(0.46, 0.7, t));
      return {
        dx: 8 + 30 * out, dy: 0, moving: false,
        defGap: 78 + 14 * out, burst: false,
        defLean: -0.14 * out, defHipX: 5 * out,
      };
    }
    case 'euro':
      return {
        dx: 74 * smooth(0, 0.92, t), dy: 14 * wave, moving: t < 0.94,
        defGap: 82, burst: true,
        defLean: 0.1 * wave, defHipX: 0,
      };
    case 'dream': {
      const s = Math.sin(Math.PI * 2 * t);
      return {
        dx: 8 * smooth(0, 0.5, t) + 18 * Math.sin(Math.PI * t), dy: 9 * wave, moving: false,
        defGap: 78 + 14 * wave, burst: true,
        defLean: -0.12 * s, defHipX: 6 * s,
      };
    }
    case 'deep':
      return {
        dx: 6 * smooth(0, 0.4, t), dy: 0, moving: t < 0.4,
        defGap: 78, burst: true,
        defLean: 0, defHipX: 0,
      };
    default:
      return { dx: 0, dy: 0, moving: false, defGap: 78, burst: false, defLean: 0, defHipX: 0 };
  }
}

// 防守人吃晃后停在原地的时间点和位置；纯函数，方便测试和验证。
export function clutchDefenseAnchor(move, reaction, baseX, fadeDrift) {
  const tApproach = 760;
  const tMoveEnd = 2560;
  const reactAt = reaction === 'bite' ? tApproach + 180
    : reaction === 'stumble' ? tMoveEnd - 460
      : reaction === 'frozen' ? tMoveEnd - 180 : null;
  if (reactAt == null) return null;
  const anchorK = clamp01((reactAt - tApproach) / Math.max(1, tMoveEnd - tApproach));
  const anchorMotion = clutchMovePath(move, anchorK);
  const anchorShX = baseX + anchorMotion.dx;
  const anchorShY = 244 + anchorMotion.dy;
  const endMotion = clutchMovePath(move, 1);
  return {
    reactAt,
    defX: Math.min(392 - 40, anchorShX + anchorMotion.defGap),
    defY: 250 + (anchorShY - 244) * 0.5,
    finalShX: baseX + endMotion.dx + fadeDrift,
  };
}

function poseClutchDance(rec, now, ph, sw) {
  const { id, k } = rec.clutchDance;
  if (id === 'gather') return poseShoot(0.08, rec.look && rec.look.signature, true);
  if (rec.clutchLiveMove) return poseDribble(rec, now, ph, sw);
  const t = clamp01(k);
  const p = poseDribble(rec, now, ph, sw);
  const wave = Math.sin(Math.PI * t);
  const nudgeBall = (dx, dy = 0) => {
    if (!p.ball) return;
    p.ball = [p.ball[0] + dx, p.ball[1] + dy];
    p.handL = [p.handL[0] + dx * 0.4, p.handL[1] + dy * 0.4];
    p.handR = [p.handR[0] + dx * 0.8, p.handR[1] + dy * 0.8];
  };
  switch (id) {
    case 'crossover': {
      const swing = Math.sin(Math.PI * 2 * t);
      p.hipX += 8 * swing; p.hipY -= 4 * wave;
      p.lean += 0.15 * swing; p.headDx += 2.5 * swing;
      p.footL = [-18 - 6 * Math.max(0, -swing), -U.ankle - 3 * Math.max(0, -swing)];
      p.footR = [16 + 6 * Math.max(0, swing), -U.ankle - 3 * Math.max(0, swing)];
      if (p.ball) {
        const nx = 28 * swing;
        const d = nx - p.ball[0];
        p.ball = [nx, p.ball[1] - 4 * wave];
        p.handL = [p.handL[0] + d * 0.35, p.handL[1]];
        p.handR = [p.handR[0] + d * 0.75, p.handR[1]];
      }
      break;
    }
    case 'hesitate': {
      const h = smooth(0.16, 0.32, t) * (1 - smooth(0.58, 0.76, t));
      p.hipY -= 8 * h;
      p.hipX += 3 * h;
      p.lean += 0.12 * h;
      p.headDy += 1.5 * h;
      p.jump = 7 * h * (1 - smooth(0.46, 0.62, t));
      p.handR[1] -= 8 * h;
      p.handL[1] -= 3 * h;
      nudgeBall(4 * h, -7 * h);
      break;
    }
    case 'stepback': {
      const push = smooth(0, 0.28, t);
      const back = smooth(0.32, 0.92, t);
      p.hipX -= 6 * back;
      p.hipY -= 4 * wave + 3 * push;
      p.lean += 0.16 * push - 0.18 * back;
      p.headDx -= 2 * back;
      p.footL = [-15 - 8 * back, -U.ankle - 3 * back - 2 * push];
      p.footR = [13 + 7 * back, -U.ankle - 2 * back];
      p.jump = 4 * Math.sin(Math.PI * clamp01((t - 0.34) / 0.36));
      nudgeBall(-5 * back, -6 * wave);
      p.handL[1] -= 4 * wave;
      p.handR[1] -= 7 * wave;
      break;
    }
    case 'spin': {
      const s = Math.sin(Math.PI * 2 * t);
      p.hipX += 10 * s;
      p.hipY -= 4 * wave;
      p.lean += 0.2 * s;
      p.headDx += 3.5 * s;
      p.footL = [-17 - 6 * s, -U.ankle - 3 * Math.max(0, s)];
      p.footR = [15 + 6 * s, -U.ankle - 3 * Math.max(0, -s)];
      nudgeBall(12 * s, -5 * wave);
      break;
    }
    case 'jab': {
      const out = smooth(0.05, 0.24, t) * (1 - smooth(0.46, 0.72, t));
      p.footR = [13 + 24 * out, -U.ankle];
      p.footL = [-15 - 4 * out, -U.ankle];
      p.hipX += 6 * out; p.hipY -= 3 * out;
      p.lean += 0.1 * out; p.headDx += 3 * out;
      nudgeBall(5 * out, -7 * out);
      p.handR[0] += 4 * out; p.handR[1] -= 4 * out;
      break;
    }
    case 'euro': {
      const s = Math.sin(Math.PI * 2 * t);
      p.jump = 14 * wave * wave;
      p.hipX += 6 * s; p.hipY -= 4 * wave; p.lean += 0.12 * wave;
      p.footL = [-17 - 4 * s, -U.ankle - 6 * wave];
      p.footR = [15 + 5 * s, -U.ankle - 4 * wave];
      nudgeBall(4 * s, -6 * wave);
      p.handL[1] -= 4 * wave; p.handR[1] -= 6 * wave;
      break;
    }
    case 'dream': {
      const s = Math.sin(Math.PI * 2 * t);
      const fake = Math.sin(Math.PI * t);
      p.hipX += 7 * s; p.hipY -= 4 * fake;
      p.lean += 0.1 * s + 0.05 * fake; p.headDx += 2 * s;
      p.footL = [-16 - 5 * s, -U.ankle - 4 * Math.max(0, s)];
      p.footR = [14 + 7 * s, -U.ankle - 4 * Math.max(0, -s)];
      nudgeBall(7 * fake, -6 * fake);
      p.handR[1] -= 6 * fake;
      break;
    }
    case 'deep':
      p.hipY -= 5 * wave; p.lean += 0.08 * wave; p.headDy -= 1 * wave;
      nudgeBall(0, -4 * wave);
      break;
    default: break;
  }
  return p;
}

// 鞋底从后跟 -5 延伸到鞋尖 10。脚掌转动时让最低点贴地，摆动腿仍按原轨迹抬起。
function soleHeight(toe) {
  return U.ankle * Math.cos(toe) + (toe > 0 ? 10 : -5) * Math.sin(toe);
}

function ankleY(foot, toe) {
  return toe ? Math.min(foot[1], -soleHeight(toe)) : foot[1];
}

/** 由姿势解出全部关节（朝向为右的本地坐标，最后整体镜像） */
export function jointsOf(sp, b, signature = false) {
  const up = [Math.sin(sp.lean), -Math.cos(sp.lean)];
  const rt = [Math.cos(sp.lean), Math.sin(sp.lean)];
  const j = {};
  const jy = -sp.jump;
  // 动作给出的是原骨架的腰位。沿躯干抬高髋关节，保持肩、头和球的目标位置。
  j.chest = [sp.hipX + up[0] * U.torso, sp.hipY + jy + up[1] * U.torso];
  j.hip = [j.chest[0] - up[0] * b.torso, j.chest[1] - up[1] * b.torso];
  const leftY = ankleY(sp.footL, sp.toeL) + jy;
  const rightY = ankleY(sp.footR, sp.toeR) + jy;
  const hipDX = rt[0] * b.hipW;
  if (sp.runPose) {
    // 跨大步时降低重心，避免逆运动学把够不到的支撑脚拉离地面。
    const reach2 = (b.thigh + b.shin - .05) ** 2;
    const minHipY = (dx, y) => y - Math.sqrt(Math.max(0, reach2 - dx * dx));
    const dy = Math.min(6, Math.max(0,
      minHipY(sp.footL[0] - j.hip[0] + hipDX, leftY) - j.hip[1],
      minHipY(sp.footR[0] - j.hip[0] - hipDX, rightY) - j.hip[1])) * sp.runPose;
    j.hip[1] += dy;
    j.chest[1] += dy;
  }
  j.neck = [j.chest[0] + up[0] * U.neck, j.chest[1] + up[1] * U.neck];
  j.head = [j.neck[0] + up[0] * U.headR + sp.headDx, j.neck[1] + up[1] * U.headR + sp.headDy];
  j.shL = [j.chest[0] - rt[0] * b.shoulderW, j.chest[1] - rt[1] * b.shoulderW + 2];
  j.shR = [j.chest[0] + rt[0] * b.shoulderW, j.chest[1] + rt[1] * b.shoulderW + 2];
  j.hpL = [j.hip[0] - hipDX, j.hip[1]];
  j.hpR = [j.hip[0] + hipDX, j.hip[1]];
  const kL = ik2(j.hpL[0], j.hpL[1], sp.footL[0], leftY, b.thigh, b.shin, sp.kneeL);
  const kR = ik2(j.hpR[0], j.hpR[1], sp.footR[0], rightY, b.thigh, b.shin, sp.kneeR);
  j.knL = [kL.jx, kL.jy]; j.anL = [kL.ex, kL.ey];
  j.knR = [kR.jx, kR.jy]; j.anR = [kR.ex, kR.ey];
  if (signature) {
    // 在姿势混合之后，按实际肩宽和躯干倾角给肘部留一个单位余量。
    const limit = (shoulder, hand) => {
      const dx = hand[0] - shoulder[0], dy = hand[1] + jy - shoulder[1];
      const ratio = (b.upper + b.fore - 1) / Math.hypot(dx, dy);
      if (ratio < 1) {
        hand[0] = shoulder[0] + dx * ratio;
        hand[1] = shoulder[1] - jy + dy * ratio;
      }
    };
    limit(j.shL, sp.handL);
    limit(j.shR, sp.handR);
    sp.armFkL = sp.armFkR = 0;
  }
  const aL = ik2(j.shL[0], j.shL[1], sp.handL[0], sp.handL[1] + jy, b.upper, b.fore, sp.elbowL, 1);
  const aR = ik2(j.shR[0], j.shR[1], sp.handR[0], sp.handR[1] + jy, b.upper, b.fore, sp.elbowR, 1);
  const arm = (ik, sh, up, fore, weight) => {
    const k = clamp01(Number(weight) || 0);
    if (k <= 0.001) return { elbow: [ik.jx, ik.jy], hand: [ik.ex, ik.ey] };
    const fk = fkArmJoint(sh, up, fore, b.upper, b.fore);
    return {
      elbow: [ik.jx + (fk.elbow[0] - ik.jx) * k, ik.jy + (fk.elbow[1] - ik.jy) * k],
      hand: [ik.ex + (fk.hand[0] - ik.ex) * k, ik.ey + (fk.hand[1] - ik.ey) * k],
    };
  };
  const aLf = arm(aL, j.shL, sp.armUpL, sp.armForeL, sp.armFkL);
  const aRf = arm(aR, j.shR, sp.armUpR, sp.armForeR, sp.armFkR);
  j.elL = aLf.elbow; j.haL = aLf.hand;
  j.elR = aRf.elbow; j.haR = aRf.hand;
  return j;
}

/* ---------- 小人渲染 ---------- */

const DEFAULT_LOOK = { skin: 2, hair: 'short', accessory: 'none', heightScale: 1, widthScale: 1, build: 1, signature: 'normal' };
const DEFAULT_STYLE = {
  hair: 'crop', hairColor: '#17110d', beard: 'none', brow: 0,
  shoe: '#f2f0ea', sock: '#f4f4f0', wrist: false, knee: false, sleeveArm: 'R',
  sockHeight: 9, shoeCut: 'mid', shoulder: 1, jaw: 'round',
};
// 名字牌要钉在头顶上方：发型越高，抬得越多
const HAIR_LIFT = { afro: 6.5, mohawk: 7.5, flat: 5.2, dyed: 5.4, bun: 4.4, curly: 2.6 };

/** 外观细节做一层兜底：数据里缺哪项就用默认项，绝不让画笔拿到 undefined（那会被画成上一步的颜色） */
function styleOf(look) {
  return { ...DEFAULT_STYLE, ...look?.style };
}

/** 画在头后面的头发：爆炸头、披肩发、垂下来的辫子、发髻 */
function hairBack(g, hx, hy, r, sty, dir, ow) {
  const c = sty.hairColor;
  if (sty.hair === 'afro') {
    oval(g, hx - dir * r * 0.08, hy - r * 0.32, r * 1.5, r * 1.42, c, OUTLINE, ow);
  } else if (sty.hair === 'long') {
    rrect(g, hx - r * 1.14, hy - r * 0.95, r * 2.28, r * 2.7, r * 0.6, c, OUTLINE, ow);
  } else if (sty.hair === 'braids') {
    for (let i = 0; i < 3; i++) {
      const bx = hx - dir * r * (0.42 + i * 0.3);
      rrect(g, bx - r * 0.14, hy + r * 0.1, r * 0.28, r * (1.55 - i * 0.14), r * 0.13, c, OUTLINE, ow * 0.6);
    }
  } else if (sty.hair === 'bun') {
    oval(g, hx - dir * r * 0.5, hy - r * 1.12, r * 0.4, r * 0.4, c, OUTLINE, ow);
  }
}

/** 画在头上的头发：每一款轮廓都拉得很开，远看也能分出是谁 */
function hairFront(g, hx, hy, r, sty, dir, ow) {
  const c = sty.hairColor;
  g.lineJoin = 'round';
  // 发帽：沿头顶一圈，再沿发际线绕回来。low 越大发际线越高
  const cap = (low, thick, col, alpha = 1) => {
    const R = r * 0.94 + thick;
    g.globalAlpha = alpha;
    g.beginPath();
    g.arc(hx, hy, R, Math.PI * 1.03, Math.PI * 1.97);
    g.quadraticCurveTo(hx, hy - r * low, hx - R * 0.995, hy - r * 0.09);
    g.closePath();
    g.fillStyle = col; g.fill();
    g.lineWidth = ow * 0.9; g.strokeStyle = OUTLINE; g.stroke();
    // 发丝高光：头发再黑也能看出轮廓和头型
    g.strokeStyle = shade(col, 0.34); g.lineWidth = Math.max(1, r * 0.13);
    g.beginPath(); g.arc(hx, hy, R * 0.72, Math.PI * 1.2, Math.PI * 1.58); g.stroke();
    g.globalAlpha = 1;
  };
  switch (sty.hair) {
    case 'bald':
      g.strokeStyle = 'rgba(255,255,255,.38)'; g.lineWidth = Math.max(1, r * 0.14);
      g.beginPath(); g.arc(hx - dir * r * 0.2, hy - r * 0.08, r * 0.66, Math.PI * 1.12, Math.PI * 1.5); g.stroke();
      break;
    case 'buzz':
      cap(1.22, r * 0.02, shade(c, 0.2), 0.9);
      break;
    case 'fade':
      cap(1.5, r * 0.02, shade(c, 0.3), 0.5);                 // 两鬓推短
      cap(1.18, r * 0.12, c);
      break;
    case 'flat':
      // 平头：发际线照常画，上面再顶一块上宽下窄的方台。
      // 方台只描顶和两侧，底边藏进发际线里不留横线；填色再把发帽那道弧线盖掉
      cap(1.0, r * 0.04, c);
      g.lineWidth = ow * 1.8; g.strokeStyle = OUTLINE;
      g.beginPath();
      g.moveTo(hx - r * 0.8, hy - r * 0.6);
      g.lineTo(hx - r * 0.9, hy - r * 1.36);
      g.lineTo(hx + r * 0.9, hy - r * 1.36);
      g.lineTo(hx + r * 0.8, hy - r * 0.6);
      g.stroke();
      g.beginPath();
      g.moveTo(hx - r * 0.8, hy - r * 0.6);
      g.lineTo(hx - r * 0.9, hy - r * 1.36);
      g.lineTo(hx + r * 0.9, hy - r * 1.36);
      g.lineTo(hx + r * 0.8, hy - r * 0.6);
      g.lineTo(hx, hy - r * 0.72);
      g.closePath();
      g.fillStyle = c; g.fill();
      break;
    case 'curly':
      cap(1.02, r * 0.06, c);
      for (let a = 200; a <= 340; a += 28) {
        const t = (a * Math.PI) / 180;
        oval(g, hx + Math.cos(t) * r * 1.0, hy + Math.sin(t) * r * 1.0, r * 0.25, r * 0.25, c, OUTLINE, ow * 0.6);
      }
      break;
    case 'afro':
      cap(1.0, r * 0.06, c);
      break;
    case 'long':
      cap(0.92, r * 0.1, c);
      for (const sx of [-1, 1]) rrect(g, hx + sx * r * 0.92 - r * 0.16, hy - r * 0.45, r * 0.32, r * 1.7, r * 0.15, c, OUTLINE, ow * 0.6);
      break;
    case 'braids':
      cap(1.06, r * 0.08, c);
      g.strokeStyle = shade(c, 0.3); g.lineWidth = Math.max(1, r * 0.07);
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(hx, hy, r * (0.42 + i * 0.2), Math.PI * 1.12, Math.PI * 1.88);
        g.stroke();
      }
      break;
    case 'dyed':
      cap(1.0, r * 0.06, c);
      for (let i = -2; i <= 2; i++) {
        const bx = hx + i * r * 0.38;
        fillPoly(g, [[bx - r * 0.2, hy - r * 0.9], [bx + i * r * 0.08, hy - r * 1.72 - (i % 2 ? 0 : r * 0.12)], [bx + r * 0.2, hy - r * 0.9]], c, OUTLINE, ow * 0.6);
      }
      break;
    case 'mohawk':
      cap(1.25, r * 0.02, shade(c, 0.3), 0.55);
      fillPoly(g, [
        [hx - r * 0.3, hy - r * 0.72], [hx - r * 0.34, hy - r * 1.92],
        [hx + r * 0.34, hy - r * 1.92], [hx + r * 0.3, hy - r * 0.72],
      ], c, OUTLINE, ow * 0.9);
      break;
    case 'bun':
      cap(0.95, r * 0.1, c);
      break;
    default:                                       // crop 等
      cap(0.95, r * 0.1, c);
  }
}

/** 五官：朝面向方向偏一点，眉毛 / 胡子 / 嘴型都跟着长相走 */
// 上半张脸共用发际线和护具的锚点，轮廓差异留在颧骨以下。
function drawHead(g, x, y, r, jaw, skin, ow) {
  if (jaw === 'round') return oval(g, x, y, r * 0.94, r * 1.02, skin, OUTLINE, ow);
  const wide = jaw === 'square';
  const cheek = r * (wide ? 0.89 : 0.71);
  const chin = r * (wide ? 0.49 : 0.21);
  const bottom = y + r * (wide ? 0.94 : 1.08);
  g.beginPath();
  g.ellipse(x, y, r * 0.94, r * 1.02, 0, Math.PI, 2 * Math.PI);
  g.lineTo(x + cheek, y + r * 0.56);
  g.quadraticCurveTo(x + cheek, y + r * 0.74, x + chin, bottom);
  g.quadraticCurveTo(x, bottom + r * 0.07, x - chin, bottom);
  g.quadraticCurveTo(x - cheek, y + r * 0.74, x - cheek, y + r * 0.56);
  g.closePath();
  g.fillStyle = skin;
  g.fill();
  g.lineWidth = ow;
  g.strokeStyle = OUTLINE;
  g.stroke();
}

function drawFace(g, hx, hy, r, sty, skin, dir, open) {
  const fx = hx + dir * r * 0.18;
  const eyeY = hy - r * 0.08;
  const hairC = sty.hairColor;
  // 胡子先铺在下半张脸上
  if (sty.beard === 'stubble') {
    // 青皮胡：顺着下颌一圈月牙，别在下巴上拉一条横线（那样像戴了口罩）
    g.fillStyle = 'rgba(22,15,10,.26)';
    g.beginPath();
    g.arc(hx, hy, r * 0.93, Math.PI * 0.12, Math.PI * 0.88);
    g.quadraticCurveTo(hx, hy + r * 0.16, hx + Math.cos(Math.PI * 0.12) * r * 0.93, hy + Math.sin(Math.PI * 0.12) * r * 0.93);
    g.closePath();
    g.fill();
  } else if (sty.beard === 'full') {
    g.fillStyle = shade(hairC, 0.06);
    // 留出鼻子和嘴，鬓角沿两颊收成下巴，近景里也能读到表情。
    const tip = hy + r * (sty.jaw === 'square' ? 1.31 : 1.15);
    g.beginPath();
    g.moveTo(hx - r * 0.94, hy);
    g.quadraticCurveTo(fx, hy + r * 1.38, hx + r * 0.94, hy);
    g.quadraticCurveTo(hx + r * 0.92, tip, fx, tip);
    g.quadraticCurveTo(hx - r * 0.92, tip, hx - r * 0.94, hy);
    g.fill();
  }
  // 眼睛：眼白 + 瞳孔 + 上眼睑。眼睛别画太大，不然像玩具
  const ew = r * 0.15; const eh = r * 0.17;
  for (const sx of [-1, 1]) {
    const ex = fx + sx * r * 0.33;
    oval(g, ex, eyeY, ew, eh, '#f4efe6');
    oval(g, ex + dir * ew * 0.3, eyeY + eh * 0.08, ew * 0.6, eh * 0.66, '#16100c');
    g.strokeStyle = shade(skin, -0.62); g.lineWidth = Math.max(1, r * 0.1);
    g.beginPath(); g.arc(ex, eyeY + eh * 0.12, ew * 1.1, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
  }
  // 眉毛：人人都有一道，sty.brow 的人更浓、眉梢往下压
  g.strokeStyle = shade(hairC, -0.1); g.lineWidth = Math.max(1, r * (sty.brow ? 0.17 : 0.1));
  const tilt = sty.brow ? 0.07 : 0.02;
  for (const sx of [-1, 1]) {
    const ex = fx + sx * r * 0.33;
    const by = eyeY - r * 0.28;
    g.beginPath();
    g.moveTo(ex - r * 0.19, by + tilt * r * sx);
    g.lineTo(ex + r * 0.19, by - tilt * r * sx);
    g.stroke();
  }
  // 鼻影
  g.strokeStyle = shade(skin, -0.3); g.lineWidth = Math.max(1, r * 0.1);
  g.beginPath(); g.moveTo(fx + dir * r * 0.05, hy + r * 0.04); g.lineTo(fx + dir * r * 0.17, hy + r * 0.26); g.stroke();
  // 嘴：出手 / 封盖时张开
  if (open) {
    oval(g, fx, hy + r * 0.54, r * 0.17, r * 0.15, '#3a1c16');
  } else {
    g.strokeStyle = shade(skin, -0.42); g.lineWidth = Math.max(1, r * 0.09);
    g.beginPath(); g.moveTo(fx - r * 0.2, hy + r * 0.54); g.lineTo(fx + r * 0.2, hy + r * 0.54); g.stroke();
  }
  if (sty.beard === 'goatee') {
    // 山羊胡：嘴上一道 + 下巴一撮，别把嘴盖住（盖住了像张着嘴）
    g.strokeStyle = shade(hairC, 0.06); g.lineWidth = Math.max(1.2, r * 0.12);
    g.beginPath(); g.moveTo(fx - r * 0.3, hy + r * 0.36); g.lineTo(fx + r * 0.3, hy + r * 0.36); g.stroke();
    rrect(g, fx - r * 0.2, hy + r * 0.66, r * 0.4, r * 0.3, r * 0.12, shade(hairC, 0.06));
  } else if (sty.beard === 'mustache' || sty.beard === 'full') {
    g.strokeStyle = shade(hairC, 0.06); g.lineWidth = Math.max(1.2, r * 0.14);
    g.beginPath(); g.moveTo(fx - r * 0.34, hy + r * 0.36); g.lineTo(fx + r * 0.34, hy + r * 0.36); g.stroke();
  }
}

function drawHeadAcc(g, hx, hy, r, look, color) {
  if (color || look.accessory === 'headband') {
    const band = () => { g.beginPath(); g.moveTo(hx - r * 0.97, hy - r * 0.4); g.quadraticCurveTo(hx, hy - r * 0.56, hx + r * 0.97, hy - r * 0.4); g.stroke(); };
    g.lineCap = 'butt';
    g.strokeStyle = OUTLINE; g.lineWidth = r * 0.34 + 1; band();
    g.strokeStyle = color || '#f4f1ea'; g.lineWidth = r * 0.34; band();
    g.lineCap = 'round';
  }
  if (look.accessory === 'goggles') {
    g.strokeStyle = '#14171c'; g.lineWidth = Math.max(1, r * 0.16);
    g.beginPath(); g.moveTo(hx - r * 0.95, hy - r * 0.1); g.lineTo(hx + r * 0.95, hy - r * 0.1); g.stroke();
    for (const sx of [-1, 1]) {
      const ex = hx + r * 0.18 + sx * r * 0.34;
      rrect(g, ex - r * 0.27, hy - r * 0.31, r * 0.54, r * 0.42, r * 0.1, '#bfe2ff', '#14171c', Math.max(0.6, r * 0.05));
    }
  }
}


/**
 * 画一个小人。view = { z, ox, oy }：设备像素 = 世界坐标 × z + (ox, oy)。
 * 圆头线条 + 实心色块 + 一圈深色描边，镜头怎么推近都是干净的。
 */
// 只取原稿的头部。所有人的四肢和球衣都由同一组关节驱动。
const faces = {
  ...FACE_ATLAS,
  ...VIRTUAL_ATLAS,
  p105: ['iverson', 26, 25, 28, 30, '#b3653c'],
  p074: ['jordan', 28, 16, 25, 28, '#a35232'],
  p132: ['harden', 29, 17, 29, 39, '#a85532', 12],
  p075: ['oneal', 29, 5, 24, 26, '#874329'],
};
if (typeof Image !== 'undefined') {
  const textures = new Map();
  for (const face of Object.values(faces)) {
    const name = face[0];
    if (!textures.has(name)) {
      const image = new Image();
      image.src = new URL('../../assets/stars/' + name + '.png', import.meta.url).href;
      textures.set(name, image);
    }
    face.img = textures.get(name);
  }
}

function faceHeight(face) {
  return face[4] + (face[7]?.length || 0);
}

// 从眼线到头顶的距离，供球场标签和球员画布取景共用。
function headRise(face, sty, body) {
  const top = face ? (face[6] ?? 10) : U.headR + (HAIR_LIFT[sty.hair] || 2.2);
  return top * body.headScale;
}

function drawPortrait(g, face, x, y, w, h) {
  const [,sx,sy,sw,sh,skin,,jaw] = face;
  g.imageSmoothingEnabled = false;
  if (!jaw && face !== faces.p132) return g.drawImage(face.img,sx,sy,sw,sh,x,y,w,h);
  // 在原始分辨率只拼一次，避免左右翻转或缩放时接缝透出背景。
  if (!face.sprite) {
    const cv = document.createElement('canvas');
    cv.width = sw;
    cv.height = faceHeight(face);
    const ctx = cv.getContext('2d');
    ctx.drawImage(face.img,sx,sy,sw,sh,0,0,sw,sh);
    // 坎普原稿左下带了一段平切的后颈，留给骨骼层画。
    if (face === faces.p086) ctx.clearRect(0, 29, 8, 5);
    if (face === faces.p132) {
      // 哈登原稿的红白领口伸到了胡须下方，沿胡须轮廓逐行去掉旧球衣。
      [5,6,7,8,10,12,15,16,29].forEach((n, i) => ctx.clearRect(0, 30+i, n, 1));
      ctx.clearRect(26,36,3,1);
      ctx.clearRect(25,37,4,1);
    }
    const palette = ['#220f0e','#391918','#51251c','#7e3e29',skin,'#c8845e'];
    jaw?.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) {
        if (row[dx] === ' ') continue;
        ctx.fillStyle = palette[row[dx]];
        ctx.fillRect(dx, sh + dy, 1, 1);
      }
    });
    face.sprite = cv;
  }
  g.drawImage(face.sprite,x,y,w,h);
}

// 三档明暗沿肌肉和衣褶分区。队色或肤色相同的球员共享色板。
const swatches = new Map();
function tones(color) {
  if (!swatches.has(color)) swatches.set(color, [shade(color, -0.56), shade(color, -0.27), color, shade(color, 0.32)]);
  return swatches.get(color);
}

export const kitPainter = uniformPainter({ strokePoly, fillPoly, oval, lum, DIGITS, shade });
const { paintLeg, paintTop } = kitPainter;

// 用上臂在躯干方向的投影和髋踝间距判断布料受力，镜像、回放和暂停都只看当前姿势。
export function uniformTension(j, b, side) {
  const shoulder = j['sh'+side], elbow = j['el'+side];
  const hip = j['hp'+side], ankle = j['an'+side];
  const down = (elbow[0]-shoulder[0]) * (j.hip[0]-j.chest[0])
             + (elbow[1]-shoulder[1]) * (j.hip[1]-j.chest[1]);
  const reach2 = (ankle[0]-hip[0])**2 + (ankle[1]-hip[1])**2;
  return {
    lift: clamp01(.5 - down / (2*b.torso*b.upper)),
    bend: clamp01(2 * (1 - reach2 / (b.thigh+b.shin)**2)),
  };
}

function drawUniform(g, rec, j, b, sty, look, dir, scale, bodyWidth, cacheParts = false) {
  const id = rec.p ? appearanceId(rec.p) : rec.id;
  const face = faces[id];
  const art = skinArt(face ? face[5] : SKIN[look.skin || 0]);
  const flesh = art.colors;
  const kit = tones(rec.color || '#f2b23c');
  const edge = lum(kit[2]) > 0.63 ? '#172136' : '#fff8e5';
  const ink = '#100f1b';
  const shortsColor = rec.uniform?.shorts ? tones(rec.uniform.shorts) : kit;
  const sock = tones(rec.uniform?.sock || sty.sock);
  const shoe = tones(rec.uniform?.shoe || sty.shoe);
  const laces = lum(shoe[2]) > .65 ? shoe[1] : '#fff7ec';
  const tight = tones('#252537');
  const foot = rec.pose;
  const left = uniformTension(j,b,'L'), right = uniformTension(j,b,'R');
  const close = scale >= 2;
  const crease = '#0b102939', glint = '#fff9ed32';
  const poly = (points, color, border = 0) => fillPoly(g, points, color, border ? ink : null, border);
  const skinPoly = (points, palette, border) => fillPoly(g, points, palette[1], palette === flesh ? '#22110e' : ink, border);
  // 远景缩小时合并相邻色块，特写保留与头像相同的像素边缘。
  function detail(region, radius, y, h) {
    g.imageSmoothingEnabled = scale < 1.75;
    g.drawImage(art.sheet, ...region, -radius, y, 2*radius, h);
  }
  const line = (points, color, width) => strokePoly(g, points, width, color);
  // 缓存固定在局部骨段上的图案，不缓存动作。衣号、球衣/肤色或细节档变化即换瓦片。
  let tiles;
  if (cacheParts && realSurface(g) && g.globalAlpha === 1) {
    const prev=rec.pieceSet;
    if(!prev || prev.id!==id || prev.num!==rec.num || prev.color!==rec.color || prev.kit!==rec.uniform || prev.look!==look) {
      if(prev)for(const entry of Object.values(prev.tiles))entry?.image?.close?.();
      rec.pieceSet={id,num:rec.num,color:rec.color,kit:rec.uniform,look,tiles:Object.create(null)};
    }
    tiles=rec.pieceSet.tiles;
  }
  function piece(slot, key, box, paint) {
    if (!tiles) {paint();return;}
    const prior=g;
    partTile(tiles,slot,key,box,ctx=>{g=ctx;try{paint();}finally{g=prior;}},prior);
  }

  // 沿骨段的局部纵轴画。两端始终取实际关节，不拉伸一张有透明缺口的图片。
  function along(a,z,paint) {
    const x=z[0]-a[0],y=z[1]-a[1];
    g.save();g.translate(...a);g.rotate(Math.atan2(-x,y));
    paint(Math.hypot(x,y));g.restore();
  }

  function leg(side) {
    const hip = j['hp'+side], knee = j['kn'+side], ankle = j['an'+side];
    const pad = sty.tights || sty.knee === 'both' || sty.knee === side;
    const skin = sty.tights ? tight : flesh;
    const r = b.legW * 0.63;
    along(hip, knee, d => {
      skinPoly([[-r,0],[-r*1.1,d*.65],[-r*.78,d+1],[0,d+r*.78],[r*.8,d+1],[r*1.1,d*.65],[r,0]],skin,1.1);
      if (skin === flesh) detail(art.thigh,r,d*.52,d*.48);
      else poly([[-r,d*.52],[-r*.78,d],[0,d+1],[r*.6,d-4],[r*.45,d*.52]],skin[2]);
    });
    along(knee, ankle, d => {
      const heel = r * .58;
      const height = sty.sockHeight;
      const cuff = r * (.72 + (height-9)*.029), y = d-height;
      // 膝盖随小腿一起转，护膝沿用同一条轮廓。
      const cap = pad ? tight : skin;
      skinPoly([[-r*.8,-1],[-r,5],[-r*.95,8],[-cuff,y],[-heel,d],[heel,d],[cuff,y],[r*.88,6],[r*.8,-1]],skin,1.1);
      if (skin === flesh) detail(art.calf,r,4,d-11);
      else poly([[-r,5],[-cuff,y],[1,y],[r*.55,8],[0,3]],skin[2]);
      poly([[-r*.88,-2.65],[r*.84,-2.65],[r*.9,5],[-r,6]],cap[1]);
      if (pad) {
        poly([[-r*.78,-2.65],[0,-3],[r*.7,-1],[r*.5,2],[0,4],[-r*.75,2]],cap[2]);
        poly([[-r*.7,-1],[0,-2],[1,-1],[-r*.54,1]],cap[3]);
      } else detail(art.knee,r,-3,8);
      poly([[-cuff,y],[cuff,y],[heel,d],[-heel,d]],sock[1]);
      poly([[-cuff,y],[cuff*.4,y],[heel*.4,d],[-heel,d]],sock[2]);
      g.fillStyle = kit[2]; g.fillRect(-cuff,y+.65,cuff*2,1.15);
      if (sty.classic && height >= 12) g.fillRect(-cuff+.2,y+2.7,cuff*2-.4,1.05);
    });
    g.save();
    g.translate(...ankle);
    g.rotate(foot['toe'+side] || 0);
    piece('shoe', 0, [-9,-12,23,19], () => {
    // 保留 ankleY 使用的鞋底两端，鞋头上翘只画在中底以上。
    const high = sty.shoeCut === 'high', low = sty.shoeCut === 'low';
    const collar = high ? -7 : low ? -3 : -5;
    const upper = [[-5,collar+1],[-4,collar],[-1,collar+1],[1,collar-1],[2.5,-3.5],[5,-2],[9,-1]];
    poly([...upper,[10,1],[10,3],[-5,3]],shoe[0],1);
    poly([...upper,[10,0],[4,1],[-5,0]],shoe[2]);
    poly([[-5,collar+1],[-3,collar+1],[0,-1],[4,-2],[1,1],[-5,0]],kit[2]);
    if (high) {
      line([[-4,collar+1],[-1,collar+2],[1,collar+1]],shoe[1],1.2);
      line([[-.5,-4.5],[1.6,-5.5]],laces,.85);
    }
    poly([[-5,0],[4,1],[10,0],[10,1.6],[4,2.5],[-5,2]],'#f7ede0');
    if (!low) line([[.1,-3],[1.7,-4]],laces,.85);
    line([[2,-1.6],[3.4,-2.5]],laces,.85);
    });
    g.restore();
  }

  function shorts(k) {
    const r = b.legW * (rec.uniform?.width ?? .92);
    const {bend} = k === 'L' ? left : right;
    along(j['hp'+k], j['kn'+k], d => {
      // 屈膝时裤脚随大腿上提，同一高度也交给滚边和裤号。
      const h = d * (rec.uniform?.length ?? .72) * (1-.075*bend);
      const sign = k === 'L' ? -1 : 1;
      g.scale(sign,1);
      poly([[-r,-3],[r,-4],[r+1,h-1],[-r,h+1]],shortsColor[1],1.2);
      const fold = h*(.65-.2*bend+.055*sign);
      poly([[-r+1,-3],[r-1,-3],[r,h-2],[-r+1,h],[-r+1.4,fold]],shortsColor[2]);
      poly([[-r,2],[-r*.36,4],[-r*.55,fold],[-r*.25,fold+2],[-r*.7,fold+1],[-r+1,h]],crease);
      poly([[-r*.41,fold],[r*.25,4],[r*.15,fold-1],[0,fold+1]],glint);
      if (close) {
        poly([[-r+1,h-1],[-1,h-2],[r-1,h-2.4],[-r+1,h]],crease);
        line([[-r*.7,fold+.3],[-r*.25,fold+1.8],[r*.2,fold+2.4]],glint,.54);
        poly([[r*.3,h*.36],[r*.54,h*.3],[r*.52,h*.74],[r*.3,fold+.8]],'#10122920');
      }
      if(rec.uniform){paintLeg(g,rec.uniform,r,h,rec.num,sign*dir,scale);return;}
      poly([[r-3,-2],[r-1,-2],[r,h-2],[r-2,h-2]],edge);
      poly([[-r,h-1],[r+1,h-3],[r+1,h-1],[-r,h+1]],edge);
      poly([[1,1],[r-4,0],[r-4,7]],kit[3]);
    });
  }

  function arm(k) {
    const s = j['sh'+k], e = j['el'+k], h = j['ha'+k];
    const r = b.armW * .58;
    const sleeve = rec.uniform?.sleeve || sty.sleeve || (look.accessory === 'sleeve' && '#f6f5fa');
    const fore = sleeve && k === sty.sleeveArm ? tones(sleeve) : flesh;
    // 肩峰和上臂共用外轮廓，靠明暗区分三角肌与肱二头肌。
    along(s,e,d => {
      const muscle = look.frame?.muscle ?? .35;
      const cap = r * sty.shoulder * (.95 + .18*muscle);
      const arm = r * (.94 + .18*muscle) * (.5 + .5*sty.shoulder);
      // 肩峰沿上臂方向收窄，屈肘时保持一条连续的肌肉轮廓。
      g.beginPath();
      g.moveTo(-arm,d*.4);
      g.bezierCurveTo(-cap*1.45,cap*.45,-cap*1.18,-cap*1.15,0,-cap*1.15);
      g.bezierCurveTo(cap*1.06,-cap*1.15,cap*1.25,cap*.26,arm,d*.4);
      g.quadraticCurveTo(arm*1.12,d*.62,r*.72,d+1);
      g.quadraticCurveTo(0,d+r*1.25,-r*.8,d);
      g.quadraticCurveTo(-arm*1.16,d*.6,-arm,d*.4);
      g.closePath();
      g.lineWidth = 2;
      g.strokeStyle = '#22110e';
      g.stroke();
      g.fillStyle = flesh[1];
      g.fill();
      g.clip();
      detail(art.shoulder,arm*1.12,-cap*1.13,d+cap*1.13);
    });
    along(e,h,d => {
      const wrist = 1 + r * .34;
      skinPoly([[-r*.78,0],[r*.75,0],[r,d*.27],[wrist,d],[-wrist,d],[-r,d*.42],[-r*1.06,d*.22]],fore,.95);
      poly([[-r*.8,-1],[0,-r*.55],[r*.77,-1],[r*.87,2],[-r,2]],fore[1]);
      if (fore !== flesh) {
        poly([[-r*.78,-.6],[r*.32,0],[r*.55,4],[0,d],[-wrist,d],[-r,d*.36]],fore[2]);
        poly([[-r*.92,2],[-r*.45,1],[-r*.58,6],[-wrist,d-4]],fore[3]);
      } else detail(art.forearm,r,-1,d+1);
      if (sty.elbow === k && fore === flesh) {
        g.fillStyle = tight[1]; g.fillRect(-r,-2,2*r,5);
      }
      if ((sty.wrist === 'both' || sty.wrist === k) && fore === flesh) {
        const band = (r + wrist) / 2;
        g.fillStyle = edge; g.fillRect(-band,d-6,2*band,3);
      }
      // 沿前臂朝向绘制，手型只改变手腕以外的轮廓，保留掌心控球点。
      g.translate(0,d);
      const size = 1 + (b.armW-4.5)*.065;
      g.scale(k === 'L' ? size : -size,size);
      const open = rec.defending || rec.contesting || rec.rebStart || rec.shooting || rec.exchange || rec.hasBall || foot.ball;
      if (open) {
        skinPoly([[-2,-1],[-3,1],[-3.8,4.9],[-3,5.3],[-2.4,4.3],[-2.1,6.3],
          [-1.1,6.6],[-.5,5],[.1,7],[1,7],[1.4,5.4],[2.3,6.1],[3,5.6],
          [2.3,2.1],[4.2,3],[4.6,1.8],[2,-1]],flesh,.7);
        poly([[-2.7,1],[-3.4,4.7],[-2.3,3],[-1.8,5.8],[-1.1,5.9],[-.7,2.8],
          [.2,6.5],[.8,6.4],[1,2.5],[2.5,5.3],[1.8,1.6],[4,2.4],[1.8,0]],flesh[2]);
      } else if (runningLayers || rec.screening || rec.reaction || foot.finger != null) {
        skinPoly([[-2,-1],[-3.2,1],[-2.6,3.6],[-.6,4.6],[2,4.2],[3.3,2.2],[3,.3],[2,-1]],flesh,.85);
      } else {
        skinPoly([[-2,-1],[-2.9,1],[-2.4,4.5],[-.4,6],[1.6,5.6],[1,3.5],
          [1.9,2.4],[3,3.4],[3.6,2],[2,-1]],flesh,.8);
        poly([[-2.4,2],[-1.9,4.2],[-.6,5.2],[.5,5],[-.4,3],[1,2]],flesh[2]);
      }
      detail(art.palm,2.85,-1.25,4.6);
      if (!open) {
        line([[2.45,.9],[1.8,2.35],[.65,2.75]],flesh[3],.9);
        if (close) line([[-1.4,2.4],[-.9,3.6]],flesh[0],.55);
      }
    });
  }

  leg('R');
  leg('L');
  shorts('R');
  shorts('L');
  // 跑动才分前后层次；防守、传球、投篮等动作双手都留在身体前层，别把手藏到背后。
  const runningLayers = runArmLayersActive(foot);
  const layers = armLayers(dir);
  if (runningLayers) arm(layers.inner);
  const w = b.hipW + b.legW * .9, top = b.shoulderW;
  // 连续的腰封和裆片覆盖两条裤腿的旋转轴。
  g.save();
  g.translate(...j.hip);
  g.rotate(foot.lean);
  poly([[-w,-7],[w,-7],[w+1,4],[0,8],[-w-1,4]],shortsColor[1]);
  poly([[-w,-6],[w-1,-6],[w,3],[4,4],[1,6],[-w,4]],shortsColor[2]);
  poly([[-w,-3],[w,-3],[w,0],[3,.3],[-4,.3],[-w,-.3]],crease);
  poly([[-w,1],[-3,2],[.5,3],[w-2,1-right.bend],[3,4],[.4,6],[-4,3]],crease);
  if (close) {
    line([[-w+1,.4],[-4,1.1],[3,1],[w-2,.3]],glint,.65);
    poly([[-w+1,2],[-6,2.2],[-2,4-left.bend],[-6,3.5]],glint);
  }
  g.restore();
  along(j.head,j.chest,d => {
    // 下颌投影接到领口，颈根向两肩展开。
    const r = b.neckW / 2;
    if (foot.lookAway) g.scale(-1,1);
    skinPoly([[-r,0],[r,0],[r,d-2],[r+4,d+1],[0,d+6],[-r-4,d+1],[-r,d-3]],flesh,1);
    detail(art.neck,r*1.24,d*.43,d*.57+5);
  });
  g.save();
  g.translate(...j.hip);
  g.rotate(foot.lean);
  g.scale(1, b.torso / U.torso);
  const halfTop=Math.ceil(Math.max(w,top))+5;
  piece('jerseyBase',0,[-halfTop,-37,2*halfTop,40],()=>{
  poly([[-w,-3],[-w+1,-11],[-top-1,-24],[-top,-30],[-6,-32],[0,-27],[6,-32],
    [top,-30],[top+1,-24],[w-1,-10],[w,-3],[0,-2]],kit[1],1.25);
  poly([[-w+1,-4],[-w+2,-11],[-top,-27],[-6,-31],[0,-26],[6,-31],[top-1,-29],
    [top-1,-22],[w-3,-10],[w-1,-5],[1,-3]],kit[2]);
  });
  // 将褶皱放在印字和球队侧片下，胸前留出整块平坦的印花区。
  function jerseySide(sign, {lift,bend}) {
    g.save();
    g.scale(sign,1);
    const pit = -19-3*lift, waist = -7-3*lift+1.6*bend+.5*sign;
    poly([[6,-31],[top,-29.8],[top-1,-27],[top-4,-28.3],[7,-28.8]],kit[3]);
    poly([[top-2,-29],[top,-26],[w-1,-17],[w-2,-10],[w-5,pit+4],[top-5,pit]],crease);
    poly([[top-3,pit-3],[w-2,pit],[w-1,waist],[w-5,waist+1],[w-3,pit+4]],kit[1]);
    poly([[w-2,waist-3],[w-1,waist+1],[w-5,waist+1.4],[2,-4.5],[w-5,waist]],crease);
    poly([[w-3,waist-2],[w-4,waist],[2,-5.5],[w-6,waist-.35]],glint);
    if (close) {
      // 肩带的折边和袖窿内衬，举臂时从腋下向腰部拉开。
      line([[7,-30.5],[top-2,-29.2]],'#fff9ed65',.72);
      line([[top-3.7,-28.5],[top-4.35,-23],[w-3.6,-19]],crease,1.25);
      poly([[top-4,pit],[w-4,pit+2],[w-6,-13+lift*2]],glint);
      line([[w-2,-5.3],[w-4,-5],[3,-4.5]],crease,.65);
    }
    g.restore();
  }
  jerseySide(-1,left);
  jerseySide(1,right);
  if (close) {
    poly([[-w+2,-5],[-4,-6.5-left.lift],[2,-6],[5,-6.8],[1,-5.2],[-4,-5.6]],'#10122920');
    line([[-4,-5],[0,-4.7],[3,-5.1]],glint,.6);
  }
  poly([[-6,-29],[0,-26],[6,-29],[3,-25.2],[0,-24.8],[-3,-25.2]],crease);
  if (rec.uniform) {
    const hw=Math.ceil(Math.max(w,top))+5;
    piece('jersey'+dir, Number(close), [-hw,-37,2*hw,40], ()=>paintTop(g, rec.uniform, top, w, rec.num, dir, scale));
  } else {
    line([[-6,-31],[0,-26],[6,-31]],edge,1.65);
    for (const sign of [-1,1]) {
      line([[sign*(top-1),-29],[sign*(top-2),-23],[sign*(w-2),-19]],edge,1.55);
      line([[sign*(w-1),-17],[sign*(w-2),-10],[sign*(w-1),-5]],kit[0],1.75);
    }
    line([[-w+1,-4],[0,-3],[w-1,-4]],kit[0],1.5);
    g.scale(dir,1);
    g.fillStyle = edge;
    g.fillRect(-7,-24,3,1.5);
    g.fillRect(5,-24,2,2);
    drawDigits(g,rec.num,0,-14,kit[0],2);
    drawDigits(g,rec.num,0,-15,edge,2);
  }
  g.restore();

  // 保留头部关节的位置与朝向，抵消身体横向缩放，避免转身时脸和发带被压扁。
  g.save();
  g.translate(...j.head);
  g.scale((foot.lookAway ? -1 : 1) * b.headScale / bodyWidth, b.headScale / b.hs);
  const r = U.headR * 1.06;
  const textured = !!face?.img?.naturalWidth;
  if (textured) {
    const width = id === 'p075' || id === 'p132' ? 20 : 18;
    // 哈登的胡须向前伸出，按额头中心对齐颈部。
    const left = (id === 'p132' ? 1.8 : 0) - width/2;
    drawPortrait(g, face, left, -(face[6] ?? 10), width, width*faceHeight(face)/face[3]);
  } else {
    hairBack(g,0,0,r,sty,1,1);
    drawHead(g,0,0,r,sty.jaw,flesh[2],1);
    oval(g,-r*.86,r*.08,r*.16,r*.24,flesh[1]);
    drawFace(g,0,0,r,sty,flesh[2],1,!!(rec.shooting || rec.contesting));
    hairFront(g,0,0,r,sty,1,1);
  }
  if (!textured || rec.uniform?.band) {
    g.save();
    if (textured && id === 'p105') {
      g.translate(0, 1.7);
      g.rotate(-.22);
    } else if (textured && (id === 'p075' || id === 'p132')) {
      g.translate(0, -1.4);
    }
    drawHeadAcc(g,0,0,textured && id === 'p132' ? 7.4 : r,look,rec.uniform?.band);
    g.restore();
  }
  if (rec.reaction && ['kg_roar', 'ewing_mid', 'howard_beast'].includes(rec.reaction.key)) oval(g, 0, 5, 2.3, 1.8, ink);
  if (rec.shooting && rec.finishKey === 'isiah_smile') line([[-3,4],[0,6],[3,4]], edge, 1.5);
  if (rec.shooting && rec.finishKey === 'bird_talk' && rec.pose.headDx > 3) oval(g, 0, 5, 2, 1.5, ink);
  g.restore();
  if (runningLayers) arm(layers.outer);
  else {
    arm('R');
    arm('L');
    if (foot.finger != null) {
      const tip = [j.haR[0] + 6 * foot.finger, j.haR[1] - 12];
      line([j.haR, tip], ink, 5);
      line([j.haR, tip], flesh[2], 3);
    }
  }
}

function drawFooting(g, rec, j, b, cx, cy, s, width, markBall) {
  const sp = rec.pose;
  const air = smooth(0, 40, sp.jump * b.hs + (rec.dive || 0) * 30);
  const alpha = g.globalAlpha;
  g.globalAlpha = alpha * (1 - 0.55 * air);
  oval(g, cx, cy + s, (21 - 6 * air) * s * b.ws, 4.5 * s, 'rgba(27,14,12,.16)');
  oval(g, cx, cy + s, (15 - 5 * air) * s * b.ws, 3 * s, 'rgba(24,11,9,.15)');
  // 鞋底贴地处最暗，后跟离地后重心移向鞋尖。飞身倒地时脚已不在身下。
  if (!rec.dive && !sp.rot) for (const side of ['L', 'R']) {
    const [x, y] = j['an' + side];
    const toe = sp['toe' + side] || 0;
    const contact = 1 - smooth(0, 9, -(y + soleHeight(toe)) * b.hs);
    if (!contact) continue;
    const tilt = Math.max(-1, Math.min(1, toe * 3));
    const center = x + 2.5 + tilt * 4;
    g.globalAlpha = alpha * contact;
    oval(g, cx + (rec.dir || 1) * center * width * s, cy + 0.45 * s,
      (8 - 3 * Math.abs(tilt)) * width * s, 1.65 * s, 'rgba(16,8,7,.46)');
  }
  g.globalAlpha = alpha;
  if (markBall) {
    oval(g, cx, cy + s, 21 * s, 5.5 * s, null, '#241a0c', 1.8 * s);
    oval(g, cx, cy + s, 21 * s, 5.5 * s, null, '#ffe19a', 1.05 * s);
  }
}

function drawSprite(g, rec, now, view = IDENTITY_VIEW, opt = {}) {
  const look = rec.look || DEFAULT_LOOK;
  const sty = rec.style || styleOf(look);
  const b = rec.body || bodyOf(look);
  const dir = rec.dir || 1;
  const z = view.z || 1;
  const s0 = opt.scale || SPRITE;
  const s = s0 * z;                                // 骨骼单位 → 设备像素
  const drawX = rec.x + (rec.drawDx || 0);
  const cx = drawX * z + view.ox;
  const cy = rec.y * z + view.oy;
  const liftOff = rec.dive ? rec.dive * 19 : 0;

  if (!opt.freeze || !rec.pose) {
    const target = targetPose(rec, now);
    const offBall = rec.pose?.offBall && target.offBall;
    const turning = offBall && rec.poseDir !== dir;
    if (turning) rec.pose = turnPose(rec.pose);
    rec.poseDir = dir;
    rec.pivot = turning ? 1 : offBall ? Math.max(0, (rec.pivot || 0) - (rec.dt ?? 1 / 60) / 0.14) : 0;
    if (rec.pivot) target.hipY += 2.5 * rec.pivot;
    // 跑动和起跳时减少姿势延迟，避免滑步和落地滞后。
    const jumping = rec.contesting || rec.rebStart || (rec.shooting && !rec.underhand);
    const fast = (rec.moving && !(target.offBall && rec.feetSet)) || jumping;
    const normal = fast ? Math.max(opt.blend || 0.3, 0.55) : (opt.blend || 0.3);
    const blend = normal + (0.18 - normal) * rec.pivot;
    const mix = rec.dt == null ? blend : 1 - (1 - blend) ** (rec.dt * 60);
    rec.pose = rec.pose ? lerpPose(rec.pose, target, mix) : target;
    // 身体有惯性，篮球触地的反弹不能被低通滤掉。
    if (rec.hasBall && Array.isArray(target.ball)) rec.pose.ball = target.ball;
  }
  const sp = rec.pose;
  const signature = (rec.shooting && rec.finishKey) || (rec.contesting && rec.guardKey)
    || rec.exchange?.motion || rec.exchange?.signatureCatch || rec.steal?.motion || rec.dive || rec.reaction;
  const j = (opt.freeze && rec.frameJoints) || jointsOf(sp, b, signature);
  const stretch = Math.max(0.88, Math.min(1.16, Number(opt.stretchX) || 1));
  const turn = Math.max(rec.shooting && rec.finishKey ? 0.62 : 0.88, Math.min(1, Number(sp.turnScale) || 1));
  const bodyWidth = b.ws * turn * stretch;
  if (!opt.noShadow) drawFooting(g, rec, j, b, cx, cy, s, bodyWidth, opt.markBall);
  if (opt.groundOnly) {
    rec.frameJoints = j;
    if (!opt.project) return;
  }
  if (rec.contesting && rec.block && (rec.contestReach || rec.guardKey)) {
    rec.blockPalm = [drawX + j.haR[0] * s0 * b.ws * dir, rec.y + (j.haR[1] - 4) * s0 * b.hs];
  }
  if (!opt.groundOnly) {
  const baseAlpha = g.globalAlpha;
  if (opt.alpha != null) g.globalAlpha = baseAlpha * opt.alpha;
  g.save();
  g.translate(cx, cy - liftOff * z);
  if (sp.rot) g.rotate(sp.rot);
  g.scale(dir * s * bodyWidth, s * b.hs);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  drawUniform(g, rec, j, b, sty, look, dir, opt.kitDetail ? Math.max(2,s) : s, bodyWidth, opt.cacheParts);
  g.restore();
  if (opt.alpha != null) g.globalAlpha = baseAlpha;
  }
  if(opt.projected) return;

  // 球的位置（运球 / 出手前）和头顶位置（名字标签用）都交给外面
  if (sp.ball || (rec.rebStart && sp.ballHand)) {
    if (sp.ballHand) {
      // 举在手上：直接取解出来的手关节（已经算进起跳高度），别用姿势里的相对坐标
      const w = sp.leftHand || 0;
      rec.ball = [drawX + (j.haR[0] + w * (j.haL[0] - j.haR[0]) - 1) * s0 * b.ws * dir * turn,
        rec.y + (j.haR[1] + w * (j.haL[1] - j.haR[1]) - 4) * s0 * b.hs];
      if (sp.bounceDown) rec.ball[1] += (rec.y - 5 - rec.ball[1]) * sp.bounceDown;
    } else {
      rec.ball = [drawX + sp.ball[0] * s0 * b.ws * dir, rec.y + sp.ball[1] * s0 * b.hs];
    }
    if (!sp.ball) {
      rec.rebPalm = rec.ball;
      rec.ball = null;
    } else if (rec.control) {
      const k = smooth(rec.control.time, rec.control.time + rec.control.dur, now);
      const [x, y] = rec.control.start;
      rec.ball = [x + (rec.ball[0] - x) * k, y + (rec.ball[1] - y) * k];
      if (k >= 1) rec.control = null;
    }
    if (rec.ball) rec.lastBall = rec.ball;
  } else {
    rec.ball = null;
  }
  const face = faces[rec.p ? appearanceId(rec.p) : rec.id];
  const rise = headRise(face?.img?.naturalWidth ? face : null, sty, b);
  if (rec.dive || sp.rot) {
    const cos = Math.cos(sp.rot), sin = Math.sin(sp.rot);
    const project = ([x, y]) => [
      drawX + s0 * (dir * bodyWidth * x * cos - b.hs * y * sin),
      rec.y - liftOff + s0 * (dir * bodyWidth * x * sin + b.hs * y * cos),
    ];
    if (rec.dive) {
      rec.saveHand = project(j.haR);
      if (rec.shooting) rec.ball = rec.lastBall = rec.saveHand;
    }
    rec.headTop = project(j.head);
    rec.headTop[1] -= s0 * (Math.abs(cos) * rise + Math.abs(sin) * 10 * b.headScale);
    return;
  }
  rec.headTop = [
    drawX + j.head[0] * s0 * bodyWidth * dir,
    rec.y + (j.head[1] * b.hs - rise) * s0,
  ];
}

/** 转身时脚底扫出的一段弧线，给观众一个“人在转”的地面参照。 */
function drawTurnArc(g, rec, view) {
  const blur = Number(rec.pose?.motionBlur) || 0;
  if (!(blur > 0.05)) return;
  const z = view.z || 1;
  const dir = rec.dir || 1;
  const px = (rec.x + (rec.drawDx || 0)) * z + view.ox;
  const py = rec.y * z + view.oy;
  const rx = 22 * z, ry = 7.5 * z;
  const spin = (rec.bounce || 0) * Math.PI * 1.4;
  const start = spin;
  const span = Math.PI * 1.4;
  const end = start + dir * span;
  const color = rec.side === 'us' ? '#ffe0a8' : '#ffc9a8';
  g.save();
  g.globalAlpha = 0.5 * blur;
  g.strokeStyle = color;
  g.lineWidth = Math.max(1, 1.6 * z);
  g.lineCap = 'round';
  g.beginPath();
  if (dir >= 0) g.ellipse(px, py, rx, ry, 0, start, end, false);
  else g.ellipse(px, py, rx, ry, 0, start, start - span, true);
  g.stroke();
  const th = end;
  const ax = px + Math.cos(th) * rx;
  const ay = py + Math.sin(th) * ry;
  g.fillStyle = color;
  g.globalAlpha = 0.7 * blur;
  g.beginPath();
  g.moveTo(ax, ay);
  g.lineTo(ax - dir * 4.5 * z, ay - 2.4 * z);
  g.lineTo(ax - dir * 4.5 * z, ay + 2.4 * z);
  g.closePath();
  g.fill();
  g.restore();
}

/** 全身运动模糊：多层整身残影 + 水平速度线，转身全程都有，不做侧脸翻面。 */
function drawTurnGhosts(g, rec, now, view) {
  const blur = Number(rec.pose?.motionBlur) || 0;
  if (!(blur > 0.05)) return;
  const dir = rec.dir || 1;
  const z = view.z || 1;
  const cx = (rec.x + (rec.drawDx || 0)) * z + view.ox;
  const cy = rec.y * z + view.oy;
  const layers = [
    { alpha: 0.09 * blur, dx: -dir * 17 * blur, dy: 0.9, stretch: 1.13 },
    { alpha: 0.16 * blur, dx: -dir * 10.5 * blur, dy: 0.5, stretch: 1.09 },
    { alpha: 0.27 * blur, dx: -dir * 5 * blur, dy: 0.2, stretch: 1.05 },
  ];
  for (const layer of layers) {
    drawSprite(g, { ...rec, x: rec.x + layer.dx, y: rec.y + layer.dy }, now, view, {
      freeze: true, noShadow: true, alpha: layer.alpha, stretchX: layer.stretch,
    });
  }
  const color = rec.side === 'us' ? '#ffe0a8' : '#ffc9a8';
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = color;
  for (const [dy, len, alpha] of [[-24, 26, 0.16], [-40, 34, 0.12], [-56, 24, 0.09]]) {
    g.globalAlpha = alpha * blur;
    g.lineWidth = Math.max(1, 2.2 * z);
    g.beginPath();
    g.moveTo(cx - dir * 7 * z, cy + dy * z);
    g.lineTo(cx - dir * (7 + len) * z, cy + dy * z + (dir * 1.5 * z));
    g.stroke();
  }
  g.restore();
}

/* ---------- 球 ---------- */

// 篮球皮肤（挑战链奖励）：只改球的颜色和球缝，不参与任何比赛计算。
const CLASSIC_BALL = { base: '#e07a2f', seam: '#8f4318', hi: 'rgba(255,214,170,.9)', outline: '#1a0e07' };
let ballColors = { ...CLASSIC_BALL };

export function setBallSkin(colors) {
  ballColors = { ...CLASSIC_BALL, ...(colors || {}) };
}

function drawBall(g, x, y, r = 4, spin = 0, alpha = 1) {
  g.globalAlpha = alpha;
  oval(g, x, y, r + Math.max(1, r * 0.2), r + Math.max(1, r * 0.2), ballColors.outline);
  oval(g, x, y, r, r, ballColors.base);
  g.save();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
  const cs = Math.cos(spin); const sn = Math.sin(spin);
  g.strokeStyle = ballColors.seam; g.lineWidth = Math.max(1, r * 0.16);
  g.beginPath(); g.moveTo(x - cs * r, y - sn * r); g.lineTo(x + cs * r, y + sn * r); g.stroke();
  g.beginPath(); g.moveTo(x + sn * r * 0.55, y - cs * r * 0.55); g.lineTo(x - sn * r * 0.55, y + cs * r * 0.55); g.stroke();
  g.restore();
  oval(g, x - r * 0.36, y - r * 0.36, r * 0.24, r * 0.24, ballColors.hi);
  g.globalAlpha = 1;
}

/* ---------- 球场 ---------- */

// 不随镜头改变的看台座位；热度较高时仍逐人按原曲线跳动。
const seats = [];
for (let row=0; row<4; row++) {
  const y=6+row*13;
  for(let x=-78+(row%2)*4;x<W+80;x+=8){
    const n=(x*17+y*11+((x*y)%13)+8000)%23;
    if(n<=19)seats.push({x,y,row,n,phase:x*.41+row*1.7});
  }
}
const crowdShirts=['#2a313c','#353e4b','#20262f','#3a2f28','#2d3a34'];
function crowdPeople(g,t,home,hype,pose) {
  g.fillStyle='#070a0d';g.fillRect(-80,-40,W+160,104);
  g.globalAlpha=.6;
  for(const {x,y,row,n,phase} of seats){
    const up=pose??(Math.sin(t/460+phase)>.94-hype*.5);
    const bob=hype>.05?Math.round(Math.abs(Math.sin(t/120+x*.9+row*2.1))*2.4*hype):0;
    g.fillStyle=SKIN[n%SKIN.length]; g.fillRect(x+1,y+(up?-1:0)-bob,3,3);
    g.fillStyle=n%6===3?home:crowdShirts[n%5];g.fillRect(x,y+3-bob,5,4);
    if(up)g.fillRect(x+4,y-1-bob,1,4);
  }
  g.globalAlpha=1;
}
function drawCrowd(g,t,colors={},hype=0,cache) {
  const home=colors.us||'#f2b23c';
  if(cache&&hype<=.05){
    if(!cache.crowd || cache.crowd.home!==home){
      for(const old of cache.crowd?.layers||[])old?.close?.();
      const layers=[false,true].map(up=>{
        // 全部看台块都落在整数世界坐标；单个世界像素保持清晰。
        const k=3, layer=surface((W+160)*k,104*k,true);
        if(layer){layer.ctx.setTransform(k,0,0,k,80*k,40*k);crowdPeople(layer.ctx,0,home,0,up);}
        return layer&&freezeSurface(layer);
      });
      cache.crowd={home,layers};
    }
    const [down,up]=cache.crowd.layers;
    if(down&&up){
      g.drawImage(down,-80,-40,W+160,104);
      for(const p of seats)if(Math.sin(t/460+p.phase)>.94-hype*.5)
        g.drawImage(up,(p.x+80)*3,(p.y+38)*3,18,30,p.x,p.y-2,6,10);
    }else crowdPeople(g,t,home,hype);
  }else crowdPeople(g,t,home,hype);
  g.fillStyle = 'rgba(255,255,255,.05)';
  for (let y = 17; y < 64; y += 13) g.fillRect(-80, y, W + 160, 1);
  const flash = Math.sin(t / 180) > 0.93 - hype * 0.4;
  if (flash) {
    const n = 12 + Math.round(hype * 24);
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 3 ? '#dce8ff' : '#fff1bd';
      g.fillRect((i * 53 + 17) % W, 4 + ((i * 19) % 52), 2, 2);
    }
  }
}

/** 三分线：底线直段接朝场内的圆弧，整条线留在边线以内。 */
export function threePointLine(side) {
  const hoop = HOOPS[side];
  const radius = 142;
  const baselineX = side === 'right' ? FLOOR.x + FLOOR.w - 8 : FLOOR.x + 8;
  const topY = FLOOR.y + 24;
  const bottomY = FLOOR.y + FLOOR.h - 24;
  const dx = y => Math.sqrt(Math.max(0, radius * radius - (y - hoop.y) ** 2));
  const dir = side === 'right' ? -1 : 1;
  const topX = hoop.x + dir * dx(topY);
  const bottomX = hoop.x + dir * dx(bottomY);
  return {
    hoop, radius, baselineX, topY, bottomY, topX, bottomX,
    topAngle: Math.atan2(topY - hoop.y, topX - hoop.x),
    bottomAngle: Math.atan2(bottomY - hoop.y, bottomX - hoop.x),
    anticlockwise: side === 'right',
  };
}

/** 中圈队标：主场放我方，客场放对手（缩写 + 队名，用队色） */
function drawCenterLogo(g, center) {
  const team = center.home ? center.us : center.them;
  if (!team || !team.abbr) return;
  const cx = W / 2;
  const cy = FLOOR.y + FLOOR.h / 2;
  const col = team.color || '#f2b23c';
  g.save();
  g.beginPath(); g.arc(cx, cy, 31, 0, Math.PI * 2);
  g.fillStyle = shade(col, -0.6); g.fill();
  g.lineWidth = 3; g.strokeStyle = 'rgba(255,240,214,.55)'; g.stroke();
  g.beginPath(); g.arc(cx, cy, 26.5, 0, Math.PI * 2);
  g.lineWidth = 1.1; g.strokeStyle = 'rgba(255,240,214,.32)'; g.stroke();
  g.font = `900 19px ${POP_FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff6e2';
  g.fillText(String(team.abbr).slice(0, 4), cx, cy - 2);
  if (team.name) {
    g.font = `700 9px ${POP_FONT}`;
    g.fillStyle = 'rgba(255,240,214,.62)';
    g.fillText(String(team.name), cx, cy + 45);
  }
  g.restore();
}

// 罚球线距底线 116，禁区与篮圈同轴。站位、涂色和白线共用同一套尺寸。
const LANE_DEPTH = 116;
const LANE_HALF = 46;
const freeThrowX = side => threePointLine(side).baselineX + (side === 'left' ? LANE_DEPTH : -LANE_DEPTH);

function drawLane(g, side, tp) {
  const { baselineX, hoop } = tp;
  const x = freeThrowX(side);
  const y = hoop.y;
  const dir = side === 'left' ? 1 : -1;
  const a = dir === 1 ? -Math.PI / 2 : Math.PI / 2;
  g.save();
  g.strokeStyle = 'rgba(255,248,222,.78)';
  g.lineWidth = 1.65;
  g.strokeRect(baselineX, y - LANE_HALF, dir * LANE_DEPTH, LANE_HALF * 2);
  g.beginPath();
  g.arc(x, y, 35, a, a + Math.PI);
  g.stroke();
  g.setLineDash([5, 4]);
  g.beginPath();
  g.arc(x, y, 35, a + Math.PI, a + 2 * Math.PI);
  g.stroke();
  g.setLineDash([]);
  // 合理冲撞区及罚球时抢篮板的站位标记。
  g.beginPath();
  g.arc(hoop.x, y, 23, a, a + Math.PI);
  for (const sign of [-1, 1]) {
    g.moveTo(hoop.x, y + sign * 23);
    g.lineTo(hoop.x - dir * 9, y + sign * 23);
    for (const d of [42, 48, 66, 84]) {
      g.moveTo(baselineX + dir * d, y + sign * LANE_HALF);
      g.lineTo(baselineX + dir * d, y + sign * (LANE_HALF + 6));
    }
  }
  g.stroke();
  g.restore();
}

function paintFloor(g, colors, center) {
  // 观众席到地板之间的暗带
  g.fillStyle = '#0b0f14';
  g.fillRect(-80, 60, W + 160, 8);
  // 地板：真实木纹贴图；还没载入 / 离线时退回纯色木板
  if (floorTex && floorTex.complete && floorTex.naturalWidth) {
    g.save();
    g.beginPath(); g.rect(FLOOR.x, FLOOR.y, FLOOR.w, FLOOR.h); g.clip();
    const dh = FLOOR.w * floorTex.naturalHeight / floorTex.naturalWidth;
    g.drawImage(floorTex, FLOOR.x, FLOOR.y - (dh - FLOOR.h) * 0.42, FLOOR.w, dh);
    // 压暗：保持暗色场馆的对比，白色边线和小人更显眼
    g.fillStyle = 'rgba(48,19,6,.16)';
    g.fillRect(FLOOR.x, FLOOR.y, FLOOR.w, FLOOR.h);
    g.restore();
  } else {
    g.fillStyle = '#6b4a2c';
    g.fillRect(FLOOR.x, FLOOR.y, FLOOR.w, FLOOR.h);
    for (let i = 0; i < 16; i++) {
      g.fillStyle = i % 2 ? '#75502f' : '#634428';
      g.fillRect(FLOOR.x + i * 37, FLOOR.y, 37, FLOOR.h);
    }
  }
  // 地板高光
  const gl = g.createLinearGradient(0, FLOOR.y, 0, FLOOR.y + FLOOR.h);
  gl.addColorStop(0, 'rgba(44,16,10,.32)');
  gl.addColorStop(0.28, 'rgba(255,198,112,.14)');
  gl.addColorStop(0.66, 'rgba(255,215,145,.22)');
  gl.addColorStop(1, 'rgba(70,24,9,.15)');
  g.fillStyle = gl;
  g.fillRect(FLOOR.x, FLOOR.y, FLOOR.w, FLOOR.h);

  // 禁区涂色（主队色压一层，地板不至于一片棕）
  const tint = colors && colors.us ? colors.us : '#f2b23c';
  g.fillStyle = '#121c30';
  g.fillRect(FLOOR.x, 46, FLOOR.w, 23);
  g.fillRect(FLOOR.x, 329, FLOOR.w, 7);
  g.fillStyle = tint;
  g.fillRect(FLOOR.x, 64, FLOOR.w, 3);
  g.save();
  g.textAlign = 'center';
  g.font = 'italic 900 10px ' + POP_FONT;
  for (let x = 80; x < 616; x += 120) {
    g.fillStyle = '#f4ebda';
    g.fillText('冠军之路', x, 59);
    for (let n = 0; n < 4; n++) {
      const u = x + 43 + 9 * n;
      fillPoly(g, [[u,59],[u+6,50],[u+12,50],[u+6,59]], n === 3 ? '#f8eac9' : tint);
    }
  }
  g.restore();
  for (const side of ['left', 'right']) {
    const paintX = side === 'right' ? freeThrowX(side) : threePointLine(side).baselineX;
    g.fillStyle = shade(tint,-0.42);
    g.globalAlpha = 0.66;
    g.fillRect(paintX, HOOPS[side].y - LANE_HALF, LANE_DEPTH, 2 * LANE_HALF);
    g.globalAlpha = 1;
  }

  g.strokeStyle = 'rgba(255,248,225,.80)';
  g.lineWidth = 1.5;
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
  for (const side of ['left', 'right']) {
    const tp = threePointLine(side);
    drawLane(g, side, tp);
    g.beginPath();
    g.moveTo(tp.baselineX, tp.topY);
    g.lineTo(tp.topX, tp.topY);
    g.arc(tp.hoop.x, tp.hoop.y, tp.radius, tp.topAngle, tp.bottomAngle, tp.anticlockwise);
    g.lineTo(tp.baselineX, tp.bottomY);
    g.stroke();
  }
  // 球场地板边缘
  g.strokeStyle = 'rgba(0,0,0,.45)';
  g.lineWidth = 2;
  g.strokeRect(FLOOR.x, FLOOR.y, FLOOR.w, FLOOR.h);

  if (center) drawCenterLogo(g, center);

}
// 地板木纹、广告字、线和队徽是世界坐标的静态图；LED 独立、仍用原始相位。
// 按高于常用球场镜头的像素密度存储，绝不缩小用户看到的画布。
function drawCourt(g,colors,center,cache) {
  const tint=colors?.us || '#f2b23c';
  const ready=floorTex?.naturalWidth||0,fonts=globalThis.document?.fonts?.status,baseline=g.textBaseline;
  if(cache){
    let floor=cache.floor;
    if(!floor || floor.tint!==tint || floor.center!==center || floor.ready!==ready || floor.fonts!==fonts || floor.baseline!==baseline) {
      const k=3, x=-80,y=42,w=W+160,h=300;
      floor?.image?.close?.();
      const layer=surface(w*k,h*k,true);
      if(layer){
        layer.ctx.setTransform(1,0,0,1,0,0);layer.ctx.clearRect(0,0,layer.node.width,layer.node.height);
        layer.ctx.setTransform(k,0,0,k,-x*k,-y*k);layer.ctx.textBaseline=baseline;paintFloor(layer.ctx,colors,center);
      }
      floor=cache.floor={tint,center,ready,fonts,baseline,image:layer&&freezeSurface(layer),x,y,w,h};
    }
    if(floor.image)g.drawImage(floor.image,floor.x,floor.y,floor.w,floor.h);
    else paintFloor(g,colors,center);
  }else paintFloor(g,colors,center);
  // 灯带保持原 110ms 相位。六个整数世界像素状态只做一次，再贴到两端。
  const phase=Math.floor(performance.now()/110)%6,xs=[FLOOR.x-14,FLOOR.x+FLOOR.w+6],y=FLOOR.y+4;
  let strip=null;
  if(cache){
    if(cache.led?.tint!==tint){for(const im of cache.led?.images||[])im?.close?.();cache.led={tint,images:[]};}
    strip=cache.led.images[phase];
    if(!strip){const tile=surface(8*3,(FLOOR.h-8)*3,true);if(tile){
      tile.ctx.scale(3,3);paintLED(tile.ctx,0,0,tint,phase);
      strip=cache.led.images[phase]=freezeSurface(tile);
    }}
  }
  for(const x of xs) if(strip)g.drawImage(strip,x,y,8,FLOOR.h-8);else paintLED(g,x,y,tint,phase);
}
function paintLED(g,x,y,tint,shift){
  g.fillStyle='#0d1116';g.fillRect(x,y,8,FLOOR.h-8);
  for(let i=0;i<22;i++){
    const on=(i+shift)%6<3;g.fillStyle=on?tint:'#1b212a';g.globalAlpha=on ? .9 : 1;
    g.fillRect(x+1,y+4+i*12,6,9);
  }
  g.globalAlpha=1;
}

// 以球路终点为原点，左右半场和关键球特写共用玻璃板、悬臂和绳网。
function basket(g, height, flash, kick, frontOnly = false) {
  const ink = '#0b1424';
  const line = (points, width, color) => strokePoly(g, points, width, color);
  const panel = (points, color) => fillPoly(g, points, color, ink, 1);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  if (frontOnly) {
    g.translate(0, kick * 2.6);
  } else {
    oval(g, 43, height - 2, 19, 4, '#0006');
    panel([[37, height-5], [43, 13], [19, 1], [20,-8], [52, 7], [49, height-4]], '#40536b');
    line([[46,height-20],[48,11],[20,-3]], 2, '#9eb4cb');
    line([[23,3],[43,37]], 4, ink);
    line([[24,3],[44,37]], 1.5, '#829ab1');
    panel([[32,height-44],[47,height-47],[56,height-43],[56,height-2],[39,height+2],[32,height-2]], '#182d4c');
    fillPoly(g,[[32,height-44],[39,height-40],[39,height+1],[32,height-2]],'#325584');
    line([[34,height-41],[39,height-38],[53,height-41]], 1.6, '#7db4ea');
    for (const y of [21, 27]) line([[43,height-y],[47,height-y-4],[51,height-y-2]], 1.8, '#a9d5ff');
    g.translate(0, kick * 1.4);
    panel([[10,-20],[31,-31],[34,-29],[34,8],[13,19],[10,17]], '#223a57');
    fillPoly(g, [[10,-20],[31,-31],[31,6],[10,17]], '#427fa1', '#ebf7ff', 1);
    fillPoly(g, [[11,-19],[30,-29],[30,-20],[11,0]], '#a9e5ff88');
    line([[12,3],[12,-10],[22,-15],[22,-2],[12,3]], 1.5, '#fff');
    line([[11,16],[31,6]], 3, '#162644');
    line([[12,15],[30,6]], 1, '#7ecdf6');
    line([[9,1],[14,-1],[14,-5]], 3, '#e33b15');
    g.translate(0, kick * 1.2);
  }
  const drop = 15 + flash * 6 + kick * 3;
  const net = flash ? '#fff7cd' : '#e2f1ff';
  for (let i = -2; i <= 2; i++) {
    const x = i * 4;
    line([[x,2],[x*.75+1.7,drop*.42],[x*.58-1,drop*.76],[x*.54,drop]], .85, net);
    line([[x,2],[x*.75-1.7,drop*.42],[x*.58+1,drop*.76],[x*.54,drop]], .75, '#c8dceb');
  }
  oval(g, 0, drop, 4.6, 1, null, net, .55);
  oval(g, 0, 0, 9, 2.7, null, '#762111', 1.95);
  oval(g, 0, -.6, 9, 2.55, null, '#ff6025', 1.22);
  line([[-7,1.1],[-1,2],[5,1.6]], .85, '#ffbd67');
}

function drawHoop(g,side,flash,kick,cache) {
  // 只复用静止的篮板、篮网和立柱。扣篮摇筐、入网和球前缘仍使用逐帧原画。
  if(!cache||flash||kick){paintHoop(g,side,flash,kick);return;}
  const slots=cache.hoops??(cache.hoops={}),hoop=HOOPS[side],right=side==='right';
  const x=hoop.x-(right?12:64),y=hoop.y-RIM_H-34,w=76,h=RIM_H+40, k=4;
  if(!slots[side]){
    const tile=surface(w*k,h*k,true);
    if(!tile){paintHoop(g,side,flash,kick);return;}
    tile.ctx.setTransform(k,0,0,k,-x*k,-y*k);paintHoop(tile.ctx,side,0,0);
    slots[side]=freezeSurface(tile);
  }
  g.drawImage(slots[side],x,y,w,h);
}
function paintHoop(g, side, flash, kick) {
  const hoop = HOOPS[side];
  g.save();
  g.translate(hoop.x, hoop.y - RIM_H);
  g.scale(side === 'right' ? 1 : -1, 1);
  basket(g, RIM_H, flash, kick);
  g.restore();
}

function drawHoopFront(g, side, flash, kick) {
  const hoop = HOOPS[side];
  g.save();
  g.translate(hoop.x, hoop.y - RIM_H);
  g.scale(side === 'right' ? 1 : -1, 1);
  basket(g, RIM_H, flash, kick, true);
  g.restore();
}

/* ---------- 全场画面 ---------- */

/**
 * 建一块像素球场。
 * opts.tall：竖屏手机用 4:3 的画幅（640×480）并把镜头推近，小人更大、上下留白更少。
 */
export function createPixelCourt(host, opts = {}) {
  const viewport = opts.responsive ? globalThis.matchMedia?.('(max-width: 680px) and (orientation: portrait)') : null;
  let tall = viewport ? viewport.matches : !!opts.tall;
  let VH = tall ? 480 : H;               // 画面高度（世界坐标不变，只是取景更紧）
  let ZOOM = tall ? 1.5 : 1.3;
  const CAMY = 164;
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const canvas = el('canvas.court-pixel' + (tall ? '.is-tall' : ''), { width: W * RS, height: VH * RS });
  const wrap = el('div.court-pixel-wrap');
  const tagLayer = el('div.court-pixel-tags');
  wrap.append(canvas, tagLayer);
  host.append(wrap);
  // 场地每一帧都先铺满不透明的背景，让合成器不必把整张画布当半透明层。
  const g = canvas.getContext('2d',{alpha:false});
  g.fillStyle='#07090c';g.fillRect(0,0,canvas.width,canvas.height);
  const cachedDrawing=realSurface(g);
  let renderStamp=0;
  const environment={};

  const state = {
    attackRight: true,
    us: [],
    them: [],
    stamina: {},
    colors: { us: '#f2b23c', them: '#3d6fb5' },
    players: new Map(),
    ballHolder: null,
    shot: null,          // 正在飞行的一球
    loose: null,         // 进球后落地 / 砸框弹出来的球
    transition: null,
    netFlash: 0,
    rimKick: 0,          // 篮筐被砸下去的那一下
    flash: 0,            // 扣篮 / 绝杀时的白闪
    score: null,
    queue: [],            // 还没开演的出手：上一球没演完也不会把飞行中的球掐掉
    pace: 1,              // 动作倍速：越大越快（集锦 1.5，临场慢速 1.15）
    popups: [],           // 进球飘字（+2 / +3 / 扣篮）
    trail: [],            // 飞行中球的拖尾
    camX: 430,
    camY: CAMY,
    camZoom: ZOOM,
    hype: 0,              // 观众热度 0~1：进球后涨，随时间退
    shake: 0,             // 镜头震动：扣篮那一下
    shotNo: 0,
    view: null,
    tagEls: new Map(),
    director: null,       // 5v5 走位脚本：传球 / 挡拆 / 空切，演完再交给出球
    pass: null,           // 正在空中飞的传球
    center: null,         // 中圈队标：{ home, us:{abbr,name,color}, them:{abbr,name,color} }
    onBallKey: null,      // 贴身防守人：滞回保持，避免每帧来回换人抽搐
    onBallHolder: null,
    onBallSwitchAt: -Infinity,
    cutFade: 0,           // 快进后切回比赛时用短暂黑场遮住瞬移
  };

  // 屏幕旋转不推进比赛，也不启动额外 RAF。保留未拉伸的最近完整帧，
  // 下一次正常绘制会使用新的原生取景；连续暂停旋转总是取原图，避免反复缩放失真。
  let frozenView = null;
  function releaseFrozenView() {
    if (frozenView) { frozenView.image.width = 0; frozenView = null; }
  }
  function reframe() {
    const next = viewport.matches;
    if (next === tall) return;
    if (!frozenView) {
      const image = canvas.ownerDocument.createElement('canvas');
      image.width = canvas.width; image.height = canvas.height;
      image.getContext('2d',{alpha:false}).drawImage(canvas,0,0);
      frozenView = { image, view:state.view && {...state.view} };
    }
    tall = next; VH = tall ? 480 : H; ZOOM = tall ? 1.5 : 1.3;
    canvas.height = VH * RS; canvas.classList.toggle('is-tall', tall);
    const {image,view} = frozenView;
    const k = Math.min(canvas.width / image.width, canvas.height / image.height);
    const x = (canvas.width - image.width*k)/2, y = (canvas.height - image.height*k)/2;
    g.fillStyle = '#07090c'; g.fillRect(0,0,canvas.width,canvas.height);
    g.drawImage(image,x,y,image.width*k,image.height*k);
    if (view) state.view = {z:view.z*k,ox:view.ox*k+x/RS,oy:view.oy*k+y/RS};
    updateNameTags();
  }
  viewport?.addEventListener?.('change', reframe);

  function releasePlayer(r){
    if(r.pieceSet)for(const item of Object.values(r.pieceSet.tiles))item?.image?.close?.();
    r.pieceSet=null;
    if(r.bodyTile){r.bodyTile.node.width=0;r.bodyTile=null;}
  }
  function dispose(){
    stopFrames();
    viewport?.removeEventListener?.('change', reframe); releaseFrozenView();
    environment.floor?.image?.close?.();environment.floor=null;
    for(const img of environment.crowd?.layers||[])img?.close?.();environment.crowd=null;
    for(const img of Object.values(environment.hoops||{}))img?.close?.();environment.hoops=null;
    for(const img of environment.led?.images||[])img?.close?.();environment.led=null;
    for(const r of state.players.values())releasePlayer(r);
  }
  const keyOf = (side, p) => `${side}:${p.id}`;

  function sync(list, side) {
    const seen = new Set();
    for (const [i, p] of list.slice(0, 5).entries()) {
      const key = keyOf(side, p);
      seen.add(key);
      let rec = state.players.get(key);
      if (!rec) {
        rec = {
          id: p.id, side, num: p.num, pos: p.pos,
          x: 320 + (side === 'us' ? -1 : 1) * [69, 28, 45, 15, 21][i], y: [191, 277, 149, 106, 222][i],
          tx: 320, ty: 240, dir: 1,
          phase: (hashStr(p.id) % 100) / 20, gait: 0, vx: 0, vy: 0,
          pose: null, moving: false, defending: false, onBall: false,
          shooting: false, contesting: false, hasBall: false,
          ball: null, lastBall: null, headTop: null,
          move: null, lastMove: '', moveCount: 0, nextMoveBounce: 0,
        };
        state.players.set(key, rec);
      }
      rec.p = p;
      rec.num = p.num;
      rec.look = lookOf(p);
      rec.action = actionProfile(p, rec.look);
      rec.style = styleOf(rec.look);
      rec.body = bodyOf(rec.look);
      rec.color = side === 'us' ? state.colors.us : state.colors.them;
      rec.uniform = state.uniforms?.[side];
      rec.dark = shade(rec.color, -0.42);
    }
    for (const [key, rec] of state.players) {
      if (rec.side === side && !seen.has(key)) { releasePlayer(rec);state.players.delete(key); }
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
    const head = state.queue[0];
    if (head && head._prep) applyPrep(head);
  }

  const busy = () => state.transition || state.director || state.shot || state.pass || state.loose || state.queue.length;
  let pendingLineup;
  function update({ us, them, stamina = {} }) {
    // 比赛已结算这个回合。演到一半换人时保留原来的场上对象，落地再同步最新阵容。
    if (busy()) {
      pendingLineup = { us, them, stamina };
      return;
    }
    pendingLineup = null;
    const rosterChanged=decisionIdle && [us||[],them||[]].some((lineup,i)=>{
      const prev=i?state.them:state.us;
      return prev.length!==lineup.length || lineup.some((p,k)=>p.id!==prev[k]?.id);
    });
    state.us = us || [];
    state.them = them || [];
    if(rosterChanged) refreshDecision();
    state.stamina = stamina || {};
    sync(state.us, 'us');
    sync(state.them, 'them');
    retarget();
    const list = state.attackRight ? state.us : state.them;
    if (!list.some(p => p.id === state.ballHolder)) state.ballHolder = list[0]?.id ?? null;
  }

  function setPossession(side) {
    state.transition = null;
    state.attackRight = side === 'us';
    state.shot = null;
    state.loose = null;
    state.netFlash = 0;
    state.trail.length = 0;
    state.director = null;
    state.pass = null;
    if (pendingLineup && !busy()) update(pendingLineup);
    for (const o of state.queue) o._prep = false;
    const list = side === 'us' ? state.us : state.them;
    state.ballHolder = list[0] ? list[0].id : null;
    for (const r of state.players.values()) {
      r.drama = r.reaction = r.steal = null;
      r.cheerUntil = 0;
      r.impact = 0;
      r.dive = 0;
    }
    retarget();
  }

  /** 出手先排队：一次塞好几球也不会互相打断，tick 里按顺序开演 */
  function shoot(o) {
    if (state.queue.length >= 5) state.queue.shift();
    // 犯规事件只记罚球得分。先演被犯规的运动战动作，再按原结果罚球。
    if (o?.ft && o.sig) {
      state.queue.push({ ...o, ft: false, pts: 2, made: false, foul: true });
      o = { ...o, sig: null };
    }
    state.queue.push(o || {});
  }

  function setPace(k) {
    state.pace = Math.max(0.25, Math.min(6, Number(k) || 1));
  }

  // 临场回放用一只可停的钟。集锦仍按原来的 setPace 单独压缩动作。
  let courtTime = performance.now();
  let previousFrame;
  const elapsedOnCourt = createReplayClock();
  let playbackRate = 1;
  let paused = false, frame = null, frameGeneration = 0;
  let decisionIdle=false, idleFrame=null, idleGeneration=0;
  function stopFrames() {
    frameGeneration++;
    if(frame!==null)globalThis.cancelAnimationFrame?.(frame);
    frame=null;
    idleGeneration++;
    if(idleFrame!==null)globalThis.cancelAnimationFrame?.(idleFrame);
    idleFrame=null;
  }
  function setDecisionIdle(value) {
    if(decisionIdle===value)return;
    decisionIdle=value;previousFrame=undefined;
    stopFrames();
    if(!value&&!paused)startCourtFrames();
  }
  function refreshDecision() {
    if(!decisionIdle||paused||idleFrame!==null||!canvas.isConnected)return;
    const mine=idleGeneration;
    idleFrame=requestAnimationFrame(()=>{
      if(mine!==idleGeneration)return;
      idleFrame=null;
      // 按需画当前静帧，不吃掉挂起的回合/出手，不发声，也不积攒后台时间。
      if(decisionIdle&&!paused&&canvas.isConnected&&!busy())tick(courtTime);
    });
  }
  function setPaused(value) {
    if (paused === value) return;
    previousFrame = undefined;
    paused = value;
    if (paused || decisionIdle) stopFrames();
    else startCourtFrames();
    tagLayer.classList.toggle('is-paused', paused);
    updateNameTags();
  }

  function cancelPlay() {
    // 该球已经记入比分。清掉剩下的演出，防止下一节又响篮筐声。
    state.queue.length = state.popups.length = 0;
    state.shake = state.rimKick = state.flash = 0;
    state.ball = null;
    state.playBanner = null;
    setPossession(state.attackRight ? 'us' : 'them');
    for (const r of state.players.values()) {
      r.shooting = r.contesting = r.burst = r.gather = r.screening = false;
      r.rebStart = r.hotUntil = 0;
      r.drawDx = 0;
      r.control = r.pose = null;
    }
  }

  // 快进已跳过多个回合。切镜时从中线展开，不把上一段的位置当成连续跑动。
  function cutTo(side) {
    if (busy()) return;
    setPossession(side);
    for (const r of state.players.values()) {
      r.x = r.tx + (state.attackRight ? -98 : 98);
      r.y = r.ty;
      r.vx = r.vy = 0;
      r.drawDx = 0;
      r.pose = r.control = null;
    }
    state.camX = state.attackRight ? 392 : 248;
    state.ball = null;
    state.popups.length = 0;
    state.trail.length = 0;
    state.cutFade = 1.25;
    state.playBanner = null;
  }

  const DIRECTOR_MS = { pass: 650, to: 700 };
  const BEAT_MAX_MS = 2600;   // 无球跑位到位就结束这一拍，跑不到位最多等这么久
  const beatTempo = () => Math.max(0.85, Math.min(opts.highlight ? 2.4 : 1.6, state.pace || 1));

  // 每拍只等这一拍真正要做动作的人（掩护、空切、接球点），其他人可以边走边接下一拍。
  // 时间按当前距离和球员自己的速度估算，快后卫早到、慢内线晚到，不再统一卡 1.3 秒。
  function beatKeyFrame(beat) {
    if (!beat.frame) return [];
    const focus = new Set(beat.focus || []);
    const key = beat.frame.filter(m => m.burst || m.screen || focus.has(m.r.id));
    return key.length ? key : beat.frame;
  }

  function beatEtaMs(d, rec, burst = false) {
    if (!rec) return 0;
    const prof = athleteProfile(rec.p);
    let speed = playerRunSpeed(state.pace || 1) * prof.top * (opts.highlight ? 1.7 : 1);
    if (rec.id === d.seq.handler && rec === state.ballHolder) speed *= prof.handle;
    if (burst) speed *= 1.28;
    const dist = Math.hypot(rec.tx - rec.x, rec.ty - rec.y);
    return dist / Math.max(12, speed) * 1000;
  }

  function beatEstimateMs(d, beat) {
    if (!beat.frame) return BEAT_MAX_MS;
    let eta = 0;
    for (const m of beatKeyFrame(beat)) {
      eta = Math.max(eta, beatEtaMs(d, state.players.get(`${d.seq.side}:${m.r.id}`), m.burst));
    }
    const minMs = beat.min ?? 260;
    return Math.max(minMs + 160, Math.min(3400, eta + 300));
  }

  // 球权突然易手时在球员头上飘字，别让球静悄悄消失。
  function showTurnover(side, by, now = courtTime) {
    const rec = by != null ? state.players.get(`${side}:${by}`) : null;
    const b = state.ball;
    const x = rec ? rec.x : (b ? b.x : W / 2);
    const y = rec ? rec.y - 82 : (b ? b.y - 16 : 170);
    // 断球方离失误人最近的防守人做一次扑抢动作，别让球静悄悄易手。
    const defSide = side === 'us' ? 'them' : 'us';
    let thief = null;
    let bestD = 48;
    for (const r of state.players.values()) {
      if (r.side !== defSide || r.shooting || r.contesting) continue;
      const d = Math.hypot(r.x - (rec ? rec.x : x), r.y - (rec ? rec.y : y));
      if (d < bestD) { bestD = d; thief = r; }
    }
    if (thief) {
      thief.steal = { t0: now, dur: 520 };
      Sfx.squeak?.(0.35);
    }
    state.popups.push({
      text: side === 'us' ? '失误！' : '抢断！',
      x, y, t0: now, color: side === 'us' ? '#ffb4a1' : '#ffe3a0', big: true,
    });
  }

  // 盖帽发生时在封盖人/出手人头上飘字；横幅由游戏界面另给。
  function showBlock(side, by, blockerId, now = courtTime) {
    const mk = side === 'us' ? 'them' : 'us';
    const shooter = by != null ? state.players.get(`${side}:${by}`) : null;
    const blocker = blockerId != null ? state.players.get(`${mk}:${blockerId}`) : null;
    const rec = side === 'them' ? (blocker || shooter) : (shooter || blocker);
    const x = rec ? rec.x : W / 2;
    const y = rec ? Math.max(86, rec.y - 82) : 170;
    state.popups.push({
      text: side === 'them' ? '盖帽！' : '被盖！',
      x, y, t0: now, color: side === 'them' ? '#ffe3a0' : '#ffb4a1', big: true,
    });
    Sfx.crowd?.(side === 'them' ? 0.38 : 0.24, 0.8);
  }

  // 这一拍的人到位就提前结束；传球/失误按球的飞行时间走
  function beatReady(d, now) {
    const beat = d.curBeat;
    if (!beat || beat.type === 'pass' || beat.type === 'to') return false;
    const rec = state.players.get(`${d.seq.side}:${beat.by}`);
    const frameReady = !beat.frame || beatKeyFrame(beat).every(m => {
      const fr = state.players.get(`${d.seq.side}:${m.r.id}`);
      return !fr || Math.hypot(fr.tx - fr.x, fr.ty - fr.y) < 9;
    });
    const ready = (beat.frame ? true : !rec || Math.hypot(rec.tx - rec.x, rec.ty - rec.y) < 8)
      && frameReady;
    const tempo = beatTempo();
    const minMs = (beat.frame ? (beat.min ?? 260) : 620) / tempo;
    const maxMs = (beat.frame ? (d.beatMax ?? beatEstimateMs(d, beat)) : BEAT_MAX_MS) / tempo;
    if (beat.type === 'screen' && rec) {
      if (!rec.moving && ready) d.planted ??= now;
      else d.planted = null;
      return d.planted != null && now - d.planted >= 180 && now - (d.beatStart || 0) >= minMs;
    }
    return beatGate(now - (d.beatStart || 0), ready, minMs, maxMs);
  }

  function startDirectorBeat(now) {
    const d = state.director;
    if (!d) return;
    if (d.i >= d.steps.length) {
      state.director = null;
      state.pass = null;
      for (const r of state.players.values()) {
        r.burst = false;
        r.screening = false;
      }
      if (d.shot) {
        d.shot.finish = d.play.finish;
        state.ballHolder = d.shot.lobFrom || d.shot.by || state.ballHolder;
        shoot(d.shot);
      } else if (d.curBeat?.type === 'to' && state.ball && (!d.seq.endPeriod || d.stealBreak)) {
        const b = state.ball;
        const dir = state.attackRight ? 1 : -1;
        state.loose = { x: b.x, y: b.y, vx: dir * 40, vy: -18, floorY: b.groundY - 4, t0: now };
        changeEnds('to', d.seq.sig ? d.seq.stealerId : null, d.seq.linked);
        if (d.stealBreak && state.transition) {
          const flow = state.transition;
          flow.stealBreak = true;
          flow.phase = 'push';
          flow.advance();
          state.loose = null;
          state.ballHolder = d.thief.id;
          d.thief.steal = null;
          d.thief.control = { time: now, dur: 130, start: [b.x, b.y] };
          d.thief.tx = state.attackRight ? 524 : 116;
        }
      }
      return;
    }
    const beat = d.steps[d.i++];
    const side = d.seq.side;
    d.setup = false;
    d.curBeat = beat;
    d.passPending = null;
    d.play.target(beat);
    if (beat.motion) {
      const passer = state.players.get(`${side}:${beat.from}`);
      passer.tx = passer.x;
      passer.ty = passer.y;
      const receiver = state.players.get(`${side}:${beat.to}`);
      const outside = beat.motion === 'ray_three' || (d.shot?.teamFinish && d.shot.pts === 3);
      const depth = beat.motion === 'mailman_roll' ? 110 : outside ? 192 : d.shot?.teamFinish ? 58 : 64;
      receiver.tx = state.attackRight ? HOOPS.right.x - depth : HOOPS.left.x + depth;
      receiver.ty = outside && beat.motion !== 'ray_three' ? 245 : 214;
      if (beat.roll) {
        // 先贴着持球人站稳做墙，等传球起手再顺下或外弹。
        beat.catchAt = [receiver.tx, receiver.ty];
        receiver.tx = passer.x + (state.attackRight ? 36 : -36);
        receiver.ty = passer.y + 13;
        receiver.screening = true;
        receiver.burst = true;
      }
    }
    d.beatMax = beatEstimateMs(d, beat);
    if (d.quick) d.beatMax = Math.min(d.beatMax, 1050);
    const tagText = beat.tag || {
      screen: d.seq.def === 'switch' ? '换防' : '挡拆',
      use: d.seq.def === 'switch' ? '换防' : '借掩护',
      cut: '空切', backdoor: '反跑空切', drive: '突破', roll: '顺下', slip: '假掩护',
      horns: '双高位', give: '传切', flare: '弱侧外弹', lift: '底角上提', run: '快攻',
      fake: '假动作',
    }[beat.type];
    const tagRec = state.players.get(`${side}:${beat.by || d.seq.handler || d.seq.shooter}`);
    if (tagText && tagRec && (d.tags || 0) < 2 && !opts.highlight) {
      d.tags = (d.tags || 0) + 1;
      state.popups.push({
        text: tagText, x: tagRec.x, y: tagRec.y - 78, t0: now,
        color: side === 'us' ? '#ffe3a0' : '#ffc0af', big: false,
      });
    }
    if (beat.type === 'pass') {
      const from = state.players.get(`${side}:${beat.from}`);
      const to = state.players.get(`${side}:${beat.to}`);
      if (!from || !to || from === to) { d.until = now; return; }
      const lead = beat.motion || (!d.shot?.sigDefender && (d.shot?.sig || d.seq.sig)) ? 0 : from.action.passLead;
      d.passPending = { from, to, beat, lead };
      if (!beat.frame && !beat.motion) return startPass(d, now);
      d.nextHolder = beat.to;
      // 先等接球人跑到这一拍的位置再传；接球人没到最多等 2.2 秒。
      const eta = beatEtaMs(d, to, true);
      d.beatStart = now;
      d.until = now + Math.max(260, Math.min(2200, eta + 320)) / beatTempo();
      return;
    } else if (beat.type === 'to') {
      state.ballHolder = beat.by;
      const thief = d.seq.sig && state.players.get(`${side === 'us' ? 'them' : 'us'}:${d.seq.stealerId}`);
      if (thief) {
        d.thief = thief;
        thief.steal = { motion: motionKey(d.seq.sig), t0: now, dur: 1150 / beatTempo() };
        d.stealBreak = thief.steal.motion === 'pippen_lock' || thief.steal.motion === 'glove';
      } else showTurnover(d.seq.side, beat.by, now);
    } else if (state.ballHolder == null) {
      state.ballHolder = d.seq.handler;
    }
    const tempo = beatTempo();
    d.beatStart = now;
    const rawBeatMax = beat.type === 'to' ? DIRECTOR_MS.to : (beat.frame ? d.beatMax : BEAT_MAX_MS);
    const beatMax = d.quick ? Math.min(rawBeatMax, 1200) : rawBeatMax;
    d.until = now + (state.pass?.dur ?? (beat.type === 'to' ? DIRECTOR_MS.to : beatMax) / tempo);
    if (d.thief) d.until = now + d.thief.steal.dur;
    if (beat.type === 'screen') {
      const big = state.players.get(`${side}:${beat.by}`);
      const gap = Math.hypot(big.tx - big.x, big.ty - big.y);
      d.until = now + (beat.frame
        ? d.beatMax / tempo
        : Math.min(820 + gap * 1000 / playerRunSpeed(state.pace), d.quick ? 1200 : 1e9) / tempo);
    }
  }

  // 接球人到位后真正传球；飞行时间按当时两人的距离算。
  function startPass(d, now) {
    const p = d.passPending;
    if (!p) return;
    const { from, to, beat, lead } = p;
    d.passPending = null;
    if (beat.roll) [to.tx, to.ty] = beat.catchAt;
    const [x, y] = beat.catchAt || [to.x, to.y];
    const dist = Math.hypot(x - from.x, y - from.y);
    const windup = { oscar_engine: 720, barkley_coast: 1260, nash_wind: 740 }[beat.motion];
    state.pass = {
      motion: beat.motion,
      windup: windup && windup / beatTempo(), origin: windup && [from.x, from.y],
      from, to, start: state.ball, side: (x < from.x ? -1 : 1) * (state.attackRight ? 1 : -1),
      t0: now, dur: Math.max(beat.roll ? 910 : DIRECTOR_MS.pass, 250 + dist * 4) * (1 - 0.24 * lead) / beatTempo(),
    };
    state.ballHolder = null;
    d.nextHolder = beat.to;
    d.seq.handler = beat.to;
    d.beatStart = now;
    d.until = now + (windup ? state.pass.windup + state.pass.dur * 0.7 : state.pass.dur);
    if (beat.motion) to.screening = false;
  }

  /** 5v5 回合导演：先演传球/挡拆/空切，演完再执行真正的出手 */
  function directSeq(seq, shot = null, seqOpts = {}) {
    if (!seq || !seq.side) return false;
    // 前一球 / 上一段走位还没演完：这一球按普通方式排队，别把画面掐断
    if (busy()) {
      // 集锦两球之间不等退防过渡和落地散球，上一球出手结果出来就切下一球。
      if (!opts.highlight || state.director || state.shot || state.pass || state.queue.length) return false;
      state.transition = null;
      state.loose = null;
    }
    if (!state.players.has(`${seq.side}:${seq.handler}`)) return false;
    state.attackRight = seq.side === 'us';
    state.queue.length = 0;
    state.shot = null;
    state.loose = null;
    state.pass = null;
    const hoop = HOOPS[state.attackRight ? 'right' : 'left'];
    const motion = seq.trap || shot?.sigDefender ? null : motionKey(shot?.sig); // 包夹的实际传球不可被招牌送球编排覆盖
    const route = motion && signaturePass(motion, state[seq.side], shot);
    if (route && motion !== 'mailman_roll') shot.teamFinish = true;
    const assist = motion === 'magic_pass' || motion === 'jokic_hub';
    let passer = route?.from || (assist ? shot.passerId : null);
    if (motion === 'ad_lob' || motion === 'ray_three') {
      const first = motion === 'ad_lob' ? shot.passerId : seq.handler;
      const mate = state[seq.side].find(p => p.id === first && p.id !== shot.by)
        || state[seq.side].find(p => p.id !== shot.by);
      passer = mate?.id;
      if (motion === 'ad_lob') shot.lobFrom = passer;
    }
    const specialPass = passer && state.players.has(`${seq.side}:${passer}`);
    const shortShot = seqOpts.quick && motion && !specialPass;
    if (specialPass || shortShot) seq = { ...seq, handler: specialPass ? passer : shot.by };
    const play = createPlay(seq, shot, [...state.players.values()], hoop, state.shotNo % 2 ? -1 : 1);
    if (specialPass) {
      const to = route?.to ?? shot.by;
      const roll = ['stockton_pnr', 'mailman_roll', 'nash_wind'].includes(motion);
      // 空接的传球要和起跳同时演，不能在地面先接住。
      play.steps = shot.lobFrom ? [] : [{ type: 'pass', from: passer, to, motion, roll }];
      if (to !== shot.by) play.steps.push({ type: 'pass', from: to, to: shot.by });
      play.label = '';
    } else if (shortShot) play.steps = [];
    // 连续反击时，推进者和战术发起人不一致就先传球。
    const lead = seq.linked && state.players.get(`${seq.side}:${state.ballHolder}`);
    if (lead && lead.id !== seq.handler) {
      play.steps.unshift({ type: 'pass', from: lead.id, to: seq.handler, entry: true });
    }
    if (seqOpts.quick && !route && play.steps.length > 2) play.steps = play.steps.slice(-2);
    if (play.label && !seqOpts.quick) state.playBanner = { text: play.label, t0: courtTime };
    state.director = {
      seq: { ...seq, handler: seq.handler },
      shot: shot || null,
      play, steps: play.steps,
      i: 0,
      until: 0,
      setup: true,
      holderReady: false,
      curBeat: null,
      passPending: null,
      beatMax: null,
      tags: 0,
      quick: !!seqOpts.quick,

      nextHolder: seq.handler,
    };
    state.ballHolder = lead?.id || seq.handler || null;
    if (shot) shot.seq = seq;
    retarget();
    // 先让两队跑向站位；持球人到弧顶就立刻开战术，队友边跑边进入自己的动作。
    play.target({ type: 'setup' });
    const now = courtTime;
    const speed = playerRunSpeed(state.pace || 1) * (opts.highlight ? 1.7 : 1);
    const holder = state.players.get(`${seq.side}:${seq.handler}`);
    if (specialPass) {
      const depth = { jokic_hub: 99, oscar_engine: 112, kidd_outlet: 383, barkley_coast: 340,
        stockton_pnr: 181, mailman_roll: 163, nash_wind: 187, ad_lob: 203 }[motion] ?? 157;
      holder.tx = hoop.x - (state.attackRight ? 1 : -1) * depth;
      holder.ty = 144;
      const pick = route && play.steps.find(step => step.roll);
      if (pick) {
        const screener = state.players.get(`${seq.side}:${pick.to}`);
        screener.tx = holder.tx + (state.attackRight ? 36 : -36);
        screener.ty = holder.ty + 13;
      }
    }
    // 快进已切镜，直接从战术站位起播，避免十人挤在中圈追球。
    if (seqOpts.quick && !shot?.sigDefender && (motion || seq.sig)) {
      if (shortShot) {
        const setup = { sig: shot.sig, pts: shot.pts, att: state.attackRight ? 1 : -1 };
        stageFinish(setup, hoop, holder);
        if (setup.spot) [holder.tx, holder.ty] = setup.spot;
      }
      play.defend(seq.handler);
      for (const r of state.players.values()) {
        r.x = r.tx; r.y = r.ty;
        r.vx = r.vy = 0;
        r.drawDx = 0;
        r.pose = r.control = null;
        r.shooting = r.contesting = false;
      }
    }
    const waitDist = holder ? Math.hypot(holder.tx - holder.x, holder.ty - holder.y) : 0;
    state.director.until = now + (seqOpts.quick ? 260 : Math.max(800, (waitDist / speed) * 1000 + 800));
    const readTag = { double: '夹击', zone: '联防', press: '紧逼', switch: '换防' }[seq.def];
    if (readTag && holder && !seqOpts.quick) {
      state.popups.push({ text: readTag, x: holder.x, y: holder.y - 78, t0: now, color: '#ffd18a', big: false });
    }
    if (lead && lead.id !== seq.handler) startDirectorBeat(now);
    return true;
  }

  function resolve(side, by) {
    let rec = state.players.get(`${side}:${by}`);
    if (!rec) {
      const first = (side === 'us' ? state.us : state.them)[0];
      rec = first && state.players.get(`${side}:${first.id}`);
    }
    return rec || null;
  }

  /** 准备这一球：换半场、挑出手点、让防守人贴上来、球交到出手人手里 */
  function prepareShot(o) {
    const wasRight = state.attackRight;
    state.attackRight = o.side === 'us';
    state.netFlash = 0;
    if (wasRight !== state.attackRight) retarget();
    const shooter = resolve(o.side, o.by);
    if (!shooter) return;
    o.key = `${o.side}:${shooter.id}`;
    const att = state.attackRight ? 1 : -1;
    const hoop = HOOPS[state.attackRight ? 'right' : 'left'];
    if (o.ft) {
      o.spot = [freeThrowX(state.attackRight ? 'right' : 'left') - att * 7, hoop.y];
      o.att = att;
      o.hoop = state.attackRight ? 'right' : 'left';
      o.def = null;
      o.kind = 'jump';
      state.ballHolder = shooter.id;
      applyPrep(o);
      return;
    }
    const pts = o.pts || 2;
    const defSide = o.side === 'us' ? 'them' : 'us';
    let nearDefDist = 1e9;
    for (const rec of state.players.values()) {
      if (rec.side !== defSide) continue;
      nearDefDist = Math.min(nearDefDist, Math.hypot(rec.x - shooter.x, rec.y - shooter.y));
    }
    const quick = !o.blocked && quickShotFor(pts, Math.hypot(hoop.x - shooter.x, hoop.y - shooter.y), nearDefDist);
    const n = hashStr(`${o.key}#${++state.shotNo}`);
    const table = pts >= 3 ? SPOT3 : SPOT2;
    const spots = table[shooter.pos] || table.SF;
    const base = spots[n % spots.length];
    let spot = [state.attackRight ? base[0] : W - base[0], base[1]];
    if (!quick && !o.finish) {
      // 被贴防要挪一步找点，也选离自己最近的出手点，别横跨半场慢慢跑。
      let bestD = Infinity;
      for (const s of spots) {
        const sx = state.attackRight ? s[0] : W - s[0];
        const dd = Math.hypot(sx - shooter.x, s[1] - shooter.y);
        if (dd < bestD) { bestD = dd; spot = [sx, s[1]]; }
      }
    }
    // 空位接到球就在脚下起，不再慢悠悠跑去固定出手点；被贴防才照常找点。
    o.spot = quick ? [shooter.x, shooter.y] : o.finish || spot;
    o.quick = quick;
    o.roll = (n >> 3) % 100;
    o.att = att;
    o.hoop = state.attackRight ? 'right' : 'left';
    // 离筐近的两分：命中就大概率直接砸进去（只改画面，不改结果），不然就是上篮
    const d = Math.hypot(hoop.x - o.spot[0], hoop.y - o.spot[1]);
    const sig = shooter.look && shooter.look.signature;
    o.kind = 'jump';
    if (pts === 2 && d < 118 && !o.blocked) {
      const chance = d < 80 ? 64 : d < 100 ? 42 : 24;
      o.kind = o.made && o.roll < chance + (sig === 'power' ? 16 : 0) ? 'dunk' : 'layup';
    }
    // 防守招牌只交给防守人，进攻方沿用普通出手和原来的节奏。
    if (o.sigDefender) o.motion = motionKey(o.sig);
    else if (o.sig) stageFinish(o, hoop, shooter);
    o.postUp = !o.finishMotion && pts === 2 && d < 119 && o.kind !== 'dunk'
      && (shooter.pos === 'C' || shooter.pos === 'PF') && (o.seq?.off === 'paint' || o.seq?.play === 'highlow');
    if (o.postUp) { o.kind = 'jump'; o.quick = false; }
    if (!o.finishMotion && o.kind !== 'jump') o.stride = 30 * shooter.action.firstStep;
    if (o.kind !== 'jump') o.quick = false;
    if (!o.teamFinish && (o.motion === 'cp3_mismatch' || o.motion === 'nash_wind')) {
      const mate = state[o.side].find(p => p.id !== o.by && (p.pos === 'C' || p.pos === 'PF'));
      o.screen = mate && state.players.get(`${o.side}:${mate.id}`);
    }
    // 离出手点最近的防守人去贴防
    let best = null; let bd = 1e9;
    for (const rec of state.players.values()) {
      if (rec.side !== defSide) continue;
      const dd = Math.hypot(rec.x - o.spot[0], rec.y - o.spot[1]);
      if (dd < bd) { bd = dd; best = rec; }
    }
    if (o.blocker) best = state.players.get(`${defSide}:${o.blocker}`) || best;
    else if (o.motion === 'cp3_mismatch') {
      const big = state[defSide].find(p => p.pos === 'C' || p.pos === 'PF');
      if (big) best = state.players.get(`${defSide}:${big.id}`);
    }
    o.def = best ? `${defSide}:${best.id}` : null;
    // 快攻落后的防守人从身后追，不穿过上篮人去篮筐另一侧。
    o.trailing = best && (best.x - shooter.x) * att < 8;
    state.ballHolder = o.lobFrom || shooter.id;
    applyPrep(o);
  }

  /** 把出手人和贴防的人的目标点摆好（每次 retarget 之后都要重新摆） */
  function applyPrep(o) {
    const shooter = state.players.get(o.key);
    if (!shooter) return;
    const hoop = HOOPS[o.hoop];
    const att = o.att;
    const d = Math.hypot(hoop.x - o.spot[0], hoop.y - o.spot[1]) || 1;
    if (o.finishMotion) {
      [shooter.tx, shooter.ty] = o.spot;
    } else if (o.kind === 'dunk') {
      shooter.tx = hoop.x - att * 16; shooter.ty = hoop.y + 4;
    } else if (o.kind === 'layup') {
      const k = Math.max(0, 1 - 22 / d);
      shooter.tx = o.spot[0] + (hoop.x - att * 6 - o.spot[0]) * k;
      shooter.ty = o.spot[1] + (hoop.y + 4 - o.spot[1]) * k;
    } else {
      shooter.tx = o.spot[0]; shooter.ty = o.spot[1];
    }
    if (o.stride) shooter.tx -= att * o.stride;
    shooter.gather = true;
    if (o.screen) {
      o.screen.tx = shooter.tx + att * 38;
      o.screen.ty = shooter.ty + 5;
      o.screen.screening = true;
    }
    if (o.ft) { shooter.gather = true; return; }
    const def = o.def && state.players.get(o.def);
    if (def) {
      if (o.motion === 'westbrook_rush') { def.tx = shooter.tx + att * 129; def.ty = shooter.ty; }
      else if (o.motion === 'butler_hard' && !o.sigDefender) { def.tx = shooter.tx + att * 48; def.ty = shooter.ty - 36; }
      else if (o.motion === 'embiid_post') { def.tx = shooter.tx + att * 43; def.ty = shooter.ty - 18; }
      else if (o.motion === 'cp3_mismatch') { def.tx = shooter.tx + att * 89; def.ty = shooter.ty - 15; }
      else if (o.kind === 'dunk') { def.tx = hoop.x + att * 14; def.ty = hoop.y + 18; }
      else if (o.kind === 'layup') {
        def.tx = o.trailing ? shooter.tx - att * 28 : hoop.x + att * 7;
        def.ty = hoop.y + (shooter.ty > hoop.y ? -12 : 14);
      }
      else {
        const k = Math.min(1, 30 / d);
        def.tx = o.spot[0] + (hoop.x - o.spot[0]) * k;
        def.ty = o.spot[1] + (hoop.y - o.spot[1]) * k + 3;
      }
    }
  }

  /** 到位了：起跳、出手 */
  function startShot(o) {
    const shooter = state.players.get(o.key);
    if (!shooter) return;
    const now = courtTime;
    const pace = state.pace || 1;
    const att = o.att;
    const hoop = HOOPS[o.hoop];
    const kind = o.kind || 'jump';
    if (state.ball && shooter.hasBall && o.motion !== 'moses_putback') {
      shooter.control = { time: now, dur: 150 / pace, start: [state.ball.x, state.ball.y] };
    }
    shooter.shooting = true;
    shooter.dunk = kind === 'dunk';
    shooter.layup = kind === 'layup';
    shooter.gather = false;
    shooter.tx = shooter.x;
    shooter.ty = shooter.y;
    shooter.shootStart = now;
    const animDur = kind === 'dunk' ? DUNK_ANIM : kind === 'layup' ? LAYUP_ANIM : o.quick ? 780 : SHOT_ANIM;
    shooter.finishKey = o.finishMotion && !o.teamFinish ? o.motion : null;
    const a = shooter.shotAction = !o.finishMotion ? shooter.action : null;
    shooter.underhand = o.ft && appearanceId(shooter.p) === 'p008';
    shooter.postUp = o.postUp;
    const speed = !a ? 1 : o.stride ? a.firstStep : a.releaseSpeed;
    shooter.shootDur = (o.finishMotion?.ms || animDur / speed) / pace;
    shooter.dir = att;
    if (shooter.dunk) {
      // 用出手时的手腕高度反推起跳量，包含招牌动作自己的抬手和腾空。
      const releasePose = poseDunk(DUNK_RELEASE, 0);
      if (shooter.finishKey) styleFinish(releasePose, shooter.finishKey, DUNK_RELEASE);
      const wrist = jointsOf(releasePose, shooter.body, !!shooter.finishKey).haR;
      shooter.dunkJump = Math.max(0, (shooter.y - hoop.y + RIM_H) / (SPRITE * shooter.body.hs) + wrist[1]);
    }
    state.ballHolder = null;
    state.loose = null;
    state.trail.length = 0;

    // 投手站定后才交给指定防守人，避免提前换防挤动投手。
    const guard = o.sigDefender && state.players.get((o.side === 'us' ? 'them:' : 'us:') + o.sigDefender);
    // 协防招牌和技术统计里的封盖人可能是两个人，保留实际封盖人。
    const help = guard && o.blocked && o.blocker && o.blocker !== guard.id ? guard : null;
    const def = (help ? null : guard) || (o.def && state.players.get(o.def));
    // 出手时就向预计落点卡位，正在封盖的人必须先落地。
    if (o.rebounder && !o.blocked) {
      const board = state.players.get((o.side === 'us' ? 'them:' : 'us:') + o.rebounder);
      if (board && board !== def) {
        board.tx = hoop.x - att * 34;
        board.ty = hoop.y;
        board.burst = true;
      }
    }
    if (def && (o.blocked || o.sigDefender || o.finishMotion || Math.hypot(def.x - shooter.x, def.y - shooter.y) < 54)) {
      def.contesting = true;
      def.guardKey = guard === def && o.motion;
      def.contestReach = !def.guardKey && a && def.action.blockReach;
      def.blockPalm = null;
      if (o.motion === 'westbrook_rush' && !o.blocked) def.guardKey = o.motion;
      def.block = !!o.blocked && (kind === 'jump' || !!o.finishMotion);
      def.contestStart = now + (kind === 'dunk' ? 430 : 140) / pace;
      def.contestDur = 860 / pace;
      def.dir = -att;
    }
    // 5v5 读防小剧场：按这一回合的战术脚本给防守人一个反应；只影响演出，不改结果。
    const nearDef = def && Math.hypot(def.x - shooter.x, def.y - shooter.y) < 84;
    const drama = def && nearDef && !o.ft && !o.blocked ? (o.motion === 'crossover' || o.motion === 'isiah_smile' ? { reaction: 'stumble', text: '晃开' }
      : ['dreamshake', 'mchale_fridge', 'embiid_post'].includes(o.motion) ? { reaction: 'bite', text: '吃晃' }
      : o.finishMotion || o.sigDefender ? null : pickLiveDrama(o.seq || {}, false, kind)) : null;
    if (drama) {
      def.drama = { reaction: drama.reaction, t0: now, dur: drama.reaction === 'bite' ? 1150 : 1100 };
      state.popups.push({
        text: drama.text, x: def.x, y: Math.max(86, def.y - 80), t0: now,
        color: o.side === 'us' ? '#ffe3a0' : '#ffc0af', big: false,
      });
    }

    const to = [hoop.x, hoop.y - RIM_H];
    const dist = Math.hypot(to[0] - shooter.x, to[1] - (shooter.y - 80));
    const release = shooter.shootDur * (kind === 'dunk' ? DUNK_RELEASE : kind === 'layup' ? LAYUP_RELEASE : SHOT_RELEASE);
    if (def?.contestReach && def.contesting) {
      def.contestStart = now + release - (185 + (def.contestReach - 1) * 290) / pace;
    }
    if (def?.guardKey && def.contesting) {
      def.contestStart = now + (def.guardKey === 'westbrook_rush' ? release * 0.5 : release - 190 / pace);
    }
    state.shot = {
      help, guardFrom: guard && !help && (guard !== state.players.get(o.def) || o.motion === 'chase_block') && [guard.x, guard.y],
      motion: o.motion, origin: [shooter.x, shooter.y], drift: o.finishMotion?.drift, stride: o.stride,
      teamFinish: o.teamFinish, screen: o.screen, foul: o.foul,
      tip: o.motion === 'moses_putback' && state.ball,
      lob: o.lobFrom && !o.ft && { motion: o.motion, from: state.players.get(`${o.side}:${o.lobFrom}`),
        to: shooter, side: 1, start: state.ball, t0: now, dur: shooter.shootDur * 0.51 },
      scramble: shooter.finishKey === 'butler_hard' && state.ball,
      key: o.key, side: o.side, by: shooter.id, made: !!o.made, pts: o.pts || 2, hoop: o.hoop, to, kind, att,
      rebounder: o.rebounder, offensiveBoard: o.offensiveBoard, endPeriod: o.endPeriod, linked: o.linked,
      releaseAt: now + release,
      dur: (kind === 'dunk' ? 90 : kind === 'layup' ? 430 : 400 + dist * 1.15) / pace,
      rise: o.finishMotion?.rise ?? (kind === 'jump' ? (24 + dist * 0.11 + ((o.pts || 2) >= 3 ? 8 : 0)) * (a?.arc ?? 1) : 10),
      arc: 0,                             // 出手那一帧按实际出手点再算
      groundY: kind === 'dunk' ? hoop.y + 4 : shooter.y,
      glass: o.motion === 'bankshot' ? [hoop.x + att * 13, hoop.y - RIM_H - 15]
        : kind === 'layup' && !o.finishMotion?.rise ? [hoop.x + att * 10, hoop.y - RIM_H - 9] : null,
      far: shooter.y < 165,
      blocked: !!o.blocked && (kind === 'jump' || !!o.finishMotion), def,
      blocker: o.blocker || null,
      quick: !!o.quick,
      from: null,                         // 出手那一帧才记
    };
  }

  function setColors(us, them, label, themAlt, uniforms) {
    state.uniforms = uniforms;
    let opp = them || '#3d6fb5';
    if (colorDist(us, opp) < 70 && themAlt && colorDist(us, themAlt) > colorDist(us, opp) + 20) opp = themAlt;
    if (colorDist(us, opp) < 35) opp = '#e9e6dc';
    state.colors.us = uniforms?.us.base || us || '#f2b23c';
    state.colors.them = uniforms?.them.base || opp;
    for (const rec of state.players.values()) {
      rec.uniform = uniforms?.[rec.side];
      rec.color = rec.side === 'us' ? state.colors.us : state.colors.them;
      rec.dark = shade(rec.color, -0.42);
    }
  }

  function setScore(score) {
    state.score = score || null;
  }

  function setCenter(center) {
    state.center = center && center.us && center.them ? center : null;
  }

  // 名字标签用 DOM 画（缩放后依然清晰），但位置由骨骼算出的头顶决定，所以起跳、身高、镜头都对得上
  function labelOf(rec) {
    const p = rec.p;
    if (!p || !p.cn) return '';
    const cn = String(p.cn).trim();
    // 英文名（带空格）：只留姓氏，太长才截断
    if (/\s/.test(cn) && !cn.includes('·')) {
      const last = cn.split(/\s+/).pop();
      return last.length > 10 ? `${last.slice(0, 9)}…` : last;
    }
    // 中文名原样显示；只有特别长的（卡里姆·阿卜杜勒-贾巴尔这种）才只留最后一段
    if (cn.length <= 8) return cn;
    const last = cn.split('·').pop().split('-').pop().trim();
    return last.length > 6 ? `${last.slice(0, 5)}…` : last;
  }

  /** 名字牌上的短名：只留姓氏（勒布朗·詹姆斯 → 詹姆斯，卡里姆·阿卜杜勒-贾巴尔 → 贾巴尔） */
  function shortLabel(rec) {
    const p = rec.p;
    if (!p || !p.cn) return '';
    const cn = String(p.cn).trim();
    if (/\s/.test(cn) && !cn.includes('·')) {
      const last = cn.split(/\s+/).pop();
      return last.length > 9 ? `${last.slice(0, 8)}…` : last;
    }
    if (cn.length <= 4) return cn;                         // 姚明、易建联：本来就短
    const seg = cn.split('·').pop().split('-').pop().trim();
    return seg.length > 5 ? `${seg.slice(0, 4)}…` : seg;
  }

  function updateNameTags(now = courtTime) {
    const cw = canvas.clientWidth || W;
    const ch = canvas.clientHeight || (W * VH) / W;
    // 画布可能是 object-fit: contain，标签要按实际显示区域换算，否则会整体偏
    let vw = cw; let vh = (cw * VH) / W; let vx = 0; let vy = 0;
    if (ch > vh + 0.5) { vy = (ch - vh) / 2; }
    else if (ch < vh - 0.5) { vh = ch; vw = (ch * W) / VH; vx = (cw - vw) / 2; }
    const view = state.view || { z: state.camZoom, ox: W / 2 - state.camX * state.camZoom, oy: VH / 2 - state.camY * state.camZoom };
    const z = view.z;
    const ox = view.ox;
    const oy = view.oy;
    const compact = cw < 520;          // 手机竖屏：除了正在持球 / 出手的人，其余只留号码
    // 招牌动作期间只留主角名牌，出手时放到脚下，给球路和手势腾出空间。
    const focus = paused ? null : state.loose?.save?.r || state.loose?.reaction?.actor || state.director?.thief
      || (state.pass?.motion && state.pass.from)
      || state.shot?.help || (state.shot?.motion && (state.shot.def?.guardKey ? state.shot.def : state.players.get(state.shot.key)));
    const placed = [];
    const list = [...state.players.values()].sort((a, b) => a.y - b.y);
    // 按画布实际缩放后的脸部范围避让，不让名牌横跨后排球员的眼睛。
    for (const r of list) {
      if (!r.headTop) continue;
      const size = 17 * z * vw / W;
      placed.push({ x: (r.headTop[0] * z + ox) * vw / W + vx - size / 2,
        y: (r.headTop[1] * z + oy) * vh / VH + vy, w: size, h: size });
    }
    const alive = new Set();
    for (const rec of list) {
      const key = `${rec.side}:${rec.id}`;
      alive.add(key);
      let tag = state.tagEls.get(key);
      if (!tag) {
        tag = el('div.cpx-tag');
        tag.append(el('i.cpx-bar'), el('b.cpx-num'), el('span.cpx-name'), el('i.cpx-stem'));
        tagLayer.append(tag);
        state.tagEls.set(key, tag);
      }
      // 三档名字牌：持球 / 出手 / 刚进球的人给全名，其余给「号码 + 姓氏」，手机上其余只留号码。
      // 标签比人还大的话，谁也看不清场上的动作。
      if (focus && rec !== focus) { tag.style.display = 'none'; continue; }
      const hot = rec === focus || rec.hasBall || rec.shooting || rec.contesting || rec.gather
        || (state.shot && state.shot.key === key) || (rec.hotUntil || 0) > now;
      if (!paused && !hot) { tag.style.display = 'none'; continue; }
      const mode = hot ? 'full' : (compact ? 'num' : 'short');
      const label = mode === 'full' ? labelOf(rec) : mode === 'short' ? shortLabel(rec) : '';
      const num = rec.num != null ? String(rec.num) : '';
      const sig = `${mode}|${num}|${label}`;
      if (tag.dataset.sig !== sig) {
        tag.dataset.sig = sig;
        tag.dataset.mode = mode;
        tag.classList.toggle('is-hot', hot);
        tag.querySelector('.cpx-name').textContent = label;
        tag.querySelector('.cpx-num').textContent = num;
        tag.querySelector('.cpx-bar').style.background = rec.color;
        tag.title = rec.p && rec.p.cn ? String(rec.p.cn) : label;   // 鼠标悬停能看全名
        tag._w = 0;                       // 文字变了，尺寸要重测
      }
      const head = rec.headTop;
      if (!head || (mode !== 'num' && !label)) { tag.style.display = 'none'; continue; }
      const ax = ((head[0] * z + ox) / W) * vw + vx;
      const ay = focus && !state.loose?.save
        ? ((rec.y * z + oy) / VH) * vh + vy + 23
        : ((head[1] * z + oy) / VH) * vh + vy - 3;
      if (ax < -40 || ax > cw + 40 || ay < 0 || ay > ch + 30) { tag.style.display = 'none'; continue; }
      if (!tag._w) {
        tag.style.display = 'flex';
        tag._w = tag.offsetWidth || (label.length * 12 + 34);
        tag._h = tag.offsetHeight || 18;
      }
      const w = tag._w; const h = tag._h;
      const left = Math.max(w / 2 + 2, Math.min(cw - w / 2 - 2, ax));
      // 往上叠着避让；实在避不开就压在重叠最少的位置，名字不能直接消失
      let top = ay; let bestTop = ay; let bestHits = Infinity; let free = false;
      for (let tries = 0; tries < 6 && !free; tries++) {
        if (top < h) break;
        const hits = placed.filter((r) => left - w / 2 < r.x + r.w && left + w / 2 > r.x && top - h < r.y + r.h && top > r.y).length;
        if (hits < bestHits) { bestHits = hits; bestTop = top; }
        if (hits === 0) { free = true; break; }
        top -= h + 2;
      }
      top = bestTop;
      placed.push({ x: left - w / 2, y: top - h, w, h });
      tag.style.display = 'flex';
      tag.style.left = `${left}px`;       // CSS 里 translate(-50%,-100%)，这里给的是标签底边中点
      tag.style.top = `${top}px`;
      const drop = Math.round(ay - top);
      tag.querySelector('.cpx-stem').style.height = drop > 2 ? `${drop}px` : '0';
    }
    for (const [key, tag] of state.tagEls) {
      if (!alive.has(key)) { tag.remove(); state.tagEls.delete(key); }
    }
  }

  function changeEnds(kind, rebounder, endClip) {
    const side = state.attackRight ? 'them' : 'us';
    const flow = startBreak([...state.players.values()], side, kind, state.loose, rebounder);
    if (!flow) return;
    flow.endClip = endClip;
    state.transition = flow;
    state.attackRight = side === 'us';
    state.ballHolder = null;
    for (const r of state.players.values()) r.drama = null;
  }

  function runBreak(flow, now) {
    const { pickup, guard, kind } = flow;
    const gap = r => Math.hypot(r.x - r.tx, r.y - r.ty);
    const catchBall = r => {
      // 晚到时球权可能先交接，让球和举起的双手同时到达接球点。
      const dur = r.rebStart ? (r.rebLate ? 195 : 100) - (now - r.rebStart) : 145;
      r.control = dur > 0 ? { time: now, dur, start: [state.ball.x, state.ball.y] } : null;
      r.bounce = 0;
      state.ballHolder = r.id;
    };
    if (flow.phase === 'recover') {
      const b = state.loose;
      pickup.tx = Math.max(34, Math.min(606, b.x + b.vx * 0.12));
      pickup.ty = b.floorY + 4;
      if (pickup.contesting || gap(pickup) > 15) return;
      if ((kind === 'miss' || kind === 'orb') && b.vy > 0 && b.y < b.floorY - 82 && !pickup.rebStart) {
        pickup.rebStart = now;
        pickup.rebDur = 440;
        pickup.rebPalm = null;
        // 迟到的球员只够抢一次，避免已收球后重新起跳。
        pickup.rebLate = b.y + b.vy * 0.16 + GRAVITY * 0.16 ** 2 / 2 >= b.floorY - 92;
      }
      if (b.y < b.floorY - (pickup.rebStart ? 92 : 68)) return;
      state.loose = null;
      catchBall(pickup);
      if (kind === 'make') flow.baseline();
      flow.phase = 'outlet';
      flow.caught = now;
    }
    if (flow.phase === 'outlet') {
      if (pickup.rebStart || now - flow.caught < 170) return;
      if (kind === 'orb') {
        if (now - flow.caught < 480) return;
        if (flow.endClip) { state.transition = null; return; }
        const b = state.ball;
        state.loose = { x: b.x, y: b.y, vx: 0, vy: 0, floorY: pickup.y - 4, t0: now };
        changeEnds('exchange');
        return;
      }
      // 第二攻在新球权明确后收尾，避免又把第三攻推进到前场才切走。
      if (flow.endClip) {
        if (kind !== 'make' || gap(pickup) <= 4) state.transition = null;
        return;
      }
      if (pickup !== guard) {
        if (kind === 'make' && gap(pickup) > 4) return;
        if (gap(guard) > 22 && now - flow.caught < 1350) return;
        const dist = Math.hypot(guard.x - pickup.x, guard.y - pickup.y);
        state.pass = { from: pickup, to: guard, start: state.ball, t0: now,
          side: (guard.x < pickup.x ? -1 : 1) * (state.attackRight ? 1 : -1), dur: 300 + dist * 2 };
        state.ballHolder = null;
        flow.phase = 'pass';
        return;
      }
      flow.phase = 'push';
      flow.advance();
    }
    if (flow.phase === 'pass') {
      if (now - state.pass.t0 < state.pass.dur) return;
      state.pass = null;
      catchBall(guard);
      flow.phase = 'push';
      flow.advance();
    }
    if (flow.phase === 'push') {
      flow.contain();
      if (flow.stealBreak ? gap(guard) < 12 : flow.crossed()) state.transition = null;
    }
  }

  // 只有离持球人最近的防守人算 onBall：他面向持球人并举手；无球防守不举手。
  // 加滞回：换防要多近一截或等冷却，避免两个距离差不多的防守人每帧来回抢。
  function refreshOnBall(now = courtTime) {
    if (state.shot || state.loose || state.ballHolder == null) {
      for (const r of state.players.values()) r.onBall = false;
      state.onBallKey = null;
      state.onBallHolder = null;
      return null;
    }
    const offense = state.attackRight ? 'us' : 'them';
    const holder = state.players.get(`${offense}:${state.ballHolder}`)
      || [...state.players.values()].find((r) => r.id === state.ballHolder) || null;
    if (!holder) {
      for (const r of state.players.values()) r.onBall = false;
      state.onBallKey = null;
      state.onBallHolder = null;
      return null;
    }
    let best = null; let bestD = Infinity;
    for (const r of state.players.values()) {
      if (r.side === holder.side || r.shooting || r.contesting) continue;
      const d = Math.hypot(r.x - holder.x, r.y - holder.y);
      if (d < bestD) { bestD = d; best = r; }
    }
    const changed = state.onBallHolder !== state.ballHolder;
    let prev = null;
    if (!changed && state.onBallKey) {
      const p = state.players.get(state.onBallKey);
      if (p && p.side !== holder.side && !p.shooting && !p.contesting) prev = p;
    }
    let pick = null;
    if (!state.transition) {
      if (prev && !changed) {
        const pd = Math.hypot(prev.x - holder.x, prev.y - holder.y);
        const challenger = best && best !== prev ? bestD : Infinity;
        const cooling = now - state.onBallSwitchAt < 220;
        if (pd < 112 && (challenger >= pd - 12 || cooling)) pick = prev;
        else if (bestD < 96) pick = best;
        else if (pd < 112) pick = prev;
      } else if (bestD < 96) {
        pick = best;
      }
    }
    const nextKey = pick ? `${pick.side}:${pick.id}` : null;
    if (nextKey !== state.onBallKey) state.onBallSwitchAt = now;
    state.onBallHolder = state.ballHolder;
    state.onBallKey = nextKey;
    for (const r of state.players.values()) r.onBall = r === pick;
    return holder;
  }

  // 长篮板飞向近侧边线。追到起跳点后，脚、手和篮球共用一条时间轴。
  function diveForBall(save, now) {
    const { r, att, start } = save;
    const t = save.t = clamp01((now - save.t0) / save.dur);
    const run = smooth(0, 0.4, t);
    const fly = smooth(0.36, 0.62, t);
    const up = smooth(0.76, 1, t);
    r.dir = att;
    r.dive = fly * (1 - up);
    r.tx = r.x = start[0] + (W / 2 + att * 112 - start[0]) * run + att * 48 * fly;
    r.ty = r.y = start[1] + (284 - start[1]) * run + 74 * fly - 43 * up;
    r.vx = r.vy = 0;
  }

  function savedBall(save) {
    const { r, to, t, rim } = save;
    const u = Math.min(1, t / 0.62);
    if (u < 1) {
      const [x, y] = r.saveHand || rim;
      // 先飞向边线，最后几帧吸到旋转后的掌心。
      const follow = smooth(0.48, 0.62, t);
      const tx = W / 2 + save.att * 216;
      return { x: rim[0] + (tx - rim[0]) * u + (x - tx) * follow,
        y: rim[1] + (325 - rim[1]) * u * u + (y - 325) * follow,
        groundY: 190 + 158 * u };
    }
    if (!save.release || t < 0.71) save.release = r.saveHand || rim;
    const [x, y] = save.release;
    const v = clamp01((t - 0.71) / 0.29);
    return { x: x + (to.x - x) * v, y: y + (to.y - 39 - y) * v - 150 * v * (1 - v),
      groundY: 354 + (to.y - 354) * v, spin: 6 * v };
  }

  function tick(now, present = true, frameElapsed) {
    if (!canvas.isConnected) return;
    // RAF 在 30/60/120 Hz 屏幕上间隔不同。切回后台标签时不补一大步。
    let dt = state.lastFrame == null ? 0 : Math.max(0, now - state.lastFrame) / 1000;
    state.lastFrame = now;
    const pace = state.pace || 1;

    if (state.transition) runBreak(state.transition, now);

    // 5v5 导演：按拍推进传球、挡拆和空切
    if (state.director) {
      const d = state.director;
      if (d.setup) {
        const holder = state.players.get(`${d.seq.side}:${d.seq.handler}`);
        if (holder && !d.holderReady && Math.hypot(holder.tx - holder.x, holder.ty - holder.y) < 6) {
          d.holderReady = true;
        }
        if (d.holderReady || now >= d.until) startDirectorBeat(now);
      } else if (!d.until) startDirectorBeat(now);
      else {
        if (d.passPending) {
          const toRec = state.players.get(`${d.seq.side}:${d.passPending.to.id}`);
          const arrived = toRec && Math.hypot(toRec.tx - toRec.x, toRec.ty - toRec.y) < 10 + 22 * d.passPending.lead;
          if (arrived && d.passPending.beat.roll) d.passPending.planted ??= now;
          const set = arrived && (!d.passPending.beat.roll || now - d.passPending.planted >= 180 / beatTempo());
          if (set || now >= d.until) startPass(d, now);
        }
        // 到位才切下一拍，进攻人提前站稳，防守仍逐帧反应。
        if (!d.passPending && (now >= d.until || beatReady(d, now))) {
          if (state.pass) {
            const { to } = state.pass;
            if (state.ball) to.control = { time: now, dur: 125, start: [state.ball.x, state.ball.y] };
            to.bounce = 0;
            to.cross = false;
            state.pass = null;
            state.ballHolder = d.nextHolder || d.seq.handler || state.ballHolder;
          }
          // 连续转传也要有一个接稳、转身的缓冲，不能球刚到手就反向飞走。
          if (d.steps[d.i]?.type === 'pass' && d.curBeat?.type === 'pass') {
            d.curBeat = null;
            d.until = now + 145 / beatTempo();
          } else startDirectorBeat(now);
        }
      }
    }

    // 队列里的下一球：先让出手人持球跑到出手点、防守人贴上来，到位了再起跳
    if (!state.transition && !state.director && state.queue.length && !state.shot && (!state.loose || now - state.loose.t0 > 380 / pace)) {
      const o = state.queue[0];
      if (!o._prep) { prepareShot(o); o._prep = true; o._t0 = now; }
      else applyPrep(o);
      const sh = state.players.get(o.key);
      const left = sh ? Math.hypot(sh.x - sh.tx, sh.y - sh.ty) : 0;
      const waitLimit = o.quick ? 420 : 2400;
      const guard = (o.finishMotion || o.blocked) && o.motion !== 'ray_three' && state.players.get(o.def);
      const ready = !guard || Math.hypot(guard.tx - guard.x, guard.ty - guard.y) < 14;
      const set = !o.screen || Math.hypot(o.screen.x - o.screen.tx, o.screen.y - o.screen.ty) < 10;
      if ((left < 7 && ready && set) || now - o._t0 > waitLimit) { state.queue.shift(); startShot(o); }
    }

    const ballHolderRec = refreshOnBall(now);
    const att = state.attackRight ? 1 : -1;

    const actors = [...state.players.values()];
    const holderNow = !state.shot && !state.loose && state.ballHolder
      ? state.players.get(`${state.attackRight ? 'us' : 'them'}:${state.ballHolder}`)
      : null;
    if (state.director) state.director.play.defend(state.pass?.to.id || state.ballHolder);
    const thief = state.director?.thief;
    if (thief && holderNow) {
      thief.tx = holderNow.x + att * 20;
      thief.ty = holderNow.y + 5;
      if (thief.steal?.motion === 'glove') {
        const t = (now - thief.steal.t0) / thief.steal.dur;
        thief.ty += 30 * (1 - smooth(0.16, 0.58, t));
      }
      thief.burst = true;
    }
    spacing(actors, holderNow);
    if (!state.shot) spreadTargets(actors, holderNow, 28);
    for (const rec of actors) {
      if (rec.drama && now - rec.drama.t0 > rec.drama.dur) rec.drama = null;
      if (rec.drama && !state.transition) { rec.tx = rec.x; rec.ty = rec.y; rec.vx = rec.vy = 0; rec.burst = false; }
      if (!state.transition && rec.contesting && now >= rec.contestStart) {
        rec.tx = rec.x; rec.ty = rec.y;
      }
      const beforeX = rec.x; const beforeY = rec.y;
      const dx = rec.tx - rec.x; const dy = rec.ty - rec.y;
      const dist = Math.hypot(dx, dy);
      if (rec._profileFor !== rec.p) { rec._profileFor = rec.p; rec.speedProfile = athleteProfile(rec.p); }
      const prof = rec.speedProfile;
      // 换边时无球队员先跑通两翼。落入半场后按战术节奏变速。
      const sprint = state.director && dist > 126 && rec.id !== state.ballHolder;
      let speed;
      if (state.transition) {
        speed = rec.id === state.ballHolder
          ? 94 * (0.78 + prof.handle * 0.22)
          : (rec.defending ? 118 : 128) * prof.top;
        if (rec.shooting || rec.contesting) speed = 0;
        if (state.transition.stealBreak && rec.id === state.ballHolder) speed *= 2.25;
      } else {
        speed = playerRunSpeed(pace) * prof.top * (opts.highlight ? 1.7 : 1);
        const holding = !rec.defending && state.ballHolder != null && rec.id === state.ballHolder;
        if (holding) {
          const guard = state.onBallKey ? state.players.get(state.onBallKey) : null;
          const tight = guard && Math.hypot(guard.x - rec.x, guard.y - rec.y) < 34;
          speed *= prof.handle * (tight ? 0.86 : 1);
        } else if (rec.defending) {
          speed *= rec.onBall ? prof.shuffle : 0.9;
        } else if (dist > 70) {
          speed *= 1.06;
        }
        if (sprint) speed *= 1.38;
        else if (rec.burst) speed *= 1.28;
        if (rec.gather || rec.rebStart) speed *= 1.18;
        const prep = state.queue[0];
        if (prep?.finishMotion && (rec.gather || state.players.get(prep.def) === rec || prep.screen === rec)) speed *= 2.4;
        else if (prep?.blocked && state.players.get(prep.def) === rec) speed *= 2.4;
        if (rec === thief) speed *= 3;
        if (state.director?.curBeat?.roll && state.pass?.to === rec) speed *= 3;
      }
      const ease = Math.min(1, 0.45 + dist / 67);
      const wantV = dist > 0.01 ? speed * ease / dist : 0;
      const avoid = rec.shooting || rec.contesting || rec.gather || rec.screening ? 0 : Math.min(1, dist / 24);
      const wantX = dx * wantV + rec.avoidX * avoid;
      const wantY = dy * wantV + rec.avoidY * avoid;
      const strideScale = runStrideScale(dist, Math.hypot(wantX, wantY), rec.onBall);
      rec.runStride = strideScale;
      // 每个球员有不同加速；急停、变向先减速再起步，不瞬间硬拐。
      const curVx = rec.vx || 0; const curVy = rec.vy || 0;
      const curMag = Math.hypot(curVx, curVy);
      const wantMag = Math.hypot(wantX, wantY);
      const reversing = curMag > 0.1 && wantMag > 0.1 && (curVx * wantX + curVy * wantY) < 0;
      const rate = prof.accel * (reversing ? 1.8 : wantMag < curMag ? 1.65 : 1);
      const k = 1 - Math.exp(-dt * rate);
      let vx = curVx + (wantX - curVx) * k;
      let vy = curVy + (wantY - curVy) * k;
      const vlen = Math.hypot(vx, vy);
      if (vlen > speed) { vx = vx / vlen * speed; vy = vy / vlen * speed; }
      let stepX = vx * dt; let stepY = vy * dt;
      let moved = Math.hypot(stepX, stepY);
      if (dist <= 1.2) {
        stepX = dx; stepY = dy;
        rec.x = rec.tx; rec.y = rec.ty;
        rec.vx = 0; rec.vy = 0;
        moved = dist;
      } else if (stepX * dx + stepY * dy >= dist * dist) {
        stepX = dx; stepY = dy;
        rec.x = rec.tx; rec.y = rec.ty;
        rec.vx = 0; rec.vy = 0;
        moved = dist;
      } else if (moved > 0.001) {
        rec.x += stepX;
        rec.y = state.director ? Math.max(96, Math.min(296, rec.y + stepY)) : rec.y + stepY;
        rec.vx = vx; rec.vy = vy;
      }
      // 到位吸附、撞人让位那一下也算位移；否则身体动了腿还停在原地。
      rec._selfFromX = beforeX; rec._selfFromY = beforeY;
      rec._selfMoved = Math.hypot(rec.x - beforeX, rec.y - beforeY);
      rec._selfWanted = dist;
      rec.exchange = null;
      rec.dt = dt;
      rec.defCloseout = !!(rec.defending && rec.onBall && !state.transition
        && Math.hypot(rec.tx - rec.x, rec.ty - rec.y) > 44);
      if (rec.defending && !state.transition && !rec.drama) {
        rec.defLean = Math.max(-0.16, Math.min(0.18, (rec.vx || 0) / 150));
        rec.defHipX = Math.max(-6, Math.min(6, (rec.vx || 0) / 16));
      } else if (!rec.defending) {
        rec.defLean = 0;
        rec.defHipX = 0;
      }
      if (state.transition && (rec.contesting || rec.shooting)) rec.dir = rec.contesting ? att : -att;
      else if (rec.contesting) rec.dir = -att;
      else if (rec.onBall && ballHolderRec) {
        const hdx = ballHolderRec.x - rec.x;
        if (Math.abs(hdx) > 7) {
          const want = hdx > 0 ? 1 : -1;
          if (rec.dir === want) { rec._faceHold = 0; rec._faceWant = 0; }
          else if (rec._faceWant === want) {
            rec._faceHold = (rec._faceHold || 0) + dt;
            if (rec._faceHold >= 0.16) { rec.dir = want; rec._faceHold = 0; rec._faceWant = 0; }
          } else { rec._faceWant = want; rec._faceHold = 0; }
        }
      }
      else if (rec.shooting || (!rec.defending && rec.id === state.ballHolder)
        || rec === state.pass?.from || rec === state.pass?.to) rec.dir = att;
      else if (Math.abs(dx) > 5) rec.dir = dx > 0 ? 1 : -1;
      else if (!rec.moving) rec.dir = rec.defending ? -att : att;
      if (rec.shooting && now - rec.shootStart > (rec.shootDur || SHOT_ANIM)) rec.shooting = false;
      if (rec.contesting && now - rec.contestStart > (rec.contestDur || 820)) rec.contesting = false;
      if (rec.rebStart && now - rec.rebStart > (rec.rebDur || 640)) rec.rebStart = 0;
    }

    const movingShot = state.shot;
    const driver = movingShot?.stride && state.players.get(movingShot.key);
    if (driver) {
      const step = smooth(0, 0.37, (now - driver.shootStart) / driver.shootDur);
      driver.tx = driver.x = movingShot.origin[0] + movingShot.att * movingShot.stride * step;
    }
    separatePlayers(actors, {
      protected: [holderNow, state.pass?.to, state.pass?.from, driver].filter(Boolean),
    });
    if (state.loose?.save) diveForBall(state.loose.save, now);
    if (movingShot?.drift) {
      const r = state.players.get(movingShot.key);
      const t = clamp01((now - r.shootStart) / (movingShot.releaseAt - r.shootStart));
      moveFinisher(movingShot, r, t);
      if (movingShot.screen && t >= 0.78) movingShot.screen.screening = false;
      if (movingShot.motion === 'westbrook_rush' && movingShot.def && !movingShot.blocked) {
        const d = movingShot.def;
        const bump = smooth(0.5, 0.8, t);
        d.tx = d.x = movingShot.origin[0] + att * (129 + 45 * bump);
        d.ty = d.y = movingShot.origin[1] + 32 * bump;
      }
    }
    if (movingShot?.help && now >= movingShot.releaseAt && !movingShot.from) {
      Object.assign(movingShot.help, { contesting: true, guardKey: movingShot.motion, block: false,
        contestStart: now, contestDur: 640 / pace, dir: -att });
    }
    if (movingShot?.guardFrom && movingShot.def.contesting) {
      const d = movingShot.def;
      const r = state.players.get(movingShot.key);
      const chase = movingShot.motion === 'chase_block';
      const hoop = HOOPS[movingShot.hoop];
      const close = smooth(chase ? movingShot.releaseAt : r.shootStart,
        movingShot.releaseAt + (chase ? 220 / pace : 0), now);
      const x = chase ? hoop.x - att * 10 : r.x + att * 24;
      const y = chase ? hoop.y + 9 : r.y + 5;
      const [sx, sy] = movingShot.guardFrom;
      d.dir = chase ? att : -att;
      d.tx = d.x = sx + (x - sx) * close;
      d.ty = d.y = sy + (y - sy) * close;
    }
    if (!state.transition && !state.loose && holderNow) {
      const minX = state.attackRight ? 326 : 34;
      const maxX = state.attackRight ? 606 : 314;
      // 持球人已经在进攻半场才夹取，避免回合开始从后场冲过来时被瞬移回中线。
      if (holderNow.x >= minX && holderNow.x <= maxX) {
        holderNow.x = Math.max(minX, Math.min(maxX, holderNow.x));
      }
      holderNow.y = Math.max(96, Math.min(296, holderNow.y));
    }
    for (const rec of actors) {
      const fx = rec._selfFromX == null ? rec.x : rec._selfFromX;
      const fy = rec._selfFromY == null ? rec.y : rec._selfFromY;
      const self = rec._selfMoved || 0;
      const wanted = rec._selfWanted || 0;
      const net = Math.hypot(rec.x - fx, rec.y - fy);
      const jammed = wanted > 1.2 && self > 0.005 && net < self * 0.4;
      // 步态只跟主动移动走：到位被挡住、站立被挤开都不驱动腿。
      const gaitMove = self > 0.005 && !jammed ? Math.min(net, self * 1.4) : 0;
      rec.feetSet = gaitMove <= 0.001;
      if (gaitMove > 0.001) rec.gait = (rec.gait || 0) + gaitForDistance(gaitMove, rec.body ? rec.body.ws : 1, rec.runStride || 1);
      const tvx = self > 0.005 && !jammed && dt > 0 ? (rec.x - fx) / dt : 0;
      const tvy = self > 0.005 && !jammed && dt > 0 ? (rec.y - fy) / dt : 0;
      const ka = dt > 0 ? 1 - Math.exp(-dt * (jammed ? 20 : 14)) : 0;
      rec.animVx = (rec.animVx || 0) + (tvx - (rec.animVx || 0)) * ka;
      rec.animVy = (rec.animVy || 0) + (tvy - (rec.animVy || 0)) * ka;
      const animSpeed = Math.hypot(rec.animVx || 0, rec.animVy || 0);
      if (rec.moving) {
        if (animSpeed < 2.5) rec.moving = false;
      } else if (animSpeed > 5.5) {
        rec.moving = true;
      }
      rec._selfMoved = 0;
      rec._selfWanted = 0;
    }
    updateContact(actors, movingShot, now, dt);
    const holder = !state.shot && !state.loose && state.ballHolder
      ? state.players.get(`${state.attackRight ? 'us' : 'them'}:${state.ballHolder}`)
      : null;
    for (const rec of state.players.values()) {
      if (rec === holder && state.transition?.phase !== 'outlet') {
        const canMove = !state.shot && !state.loose && !state.pass
          && !rec.gather && !rec.shooting && !rec.exchange;
        const startedMove = bounceStep(rec, dt, busy(), canMove);
        if (startedMove) {
          const m = DRIBBLE_MOVES[startedMove];
          if (m?.big) {
            state.popups.push({
              text: m.label, x: rec.x, y: rec.y - 82, t0: now, color: '#eaf1ff', big: false,
            });
          }
        }
      }
      rec.hasBall = rec === holder;
      if (rec !== holder) { rec.move = null; rec.cross = false; }
    }

    if (state.pass) passFrame(state.pass, now);
    else if (state.shot?.lob) {
      const lob = state.shot.lob;
      if (now < lob.t0 + lob.dur) passFrame(lob, now);
      else state.shot.lob = null;
    }
    else if (holder && state.transition?.phase === 'outlet') {
      const { kind, caught } = state.transition;
      const low = (kind === 'miss' || kind === 'orb') && holder.control && !holder.rebStart
        ? smooth(-38, -10, holder.control.start[1] - holder.y) * (1 - smooth(30, 145, now - caught)) : 0;
      holder.exchange = { side: 1, reach: 0, low };
    }

    // 慢帧只补人物与传接的短步，不补画人/地板，不重复触发落筐声和完成事件。
    if (!present) return;
    if (frozenView) releaseFrozenView();
    dt = frameElapsed ?? dt; // 镜头、篮网与画面余波按完整绘制间隔衰减。

    // 镜头：跟着进攻半场缓慢横移，有球在空中的时候轻轻推近；扣篮时往篮下推、砸筐那一下震一震
    const live = state.shot || state.loose;
    let camXT = state.attackRight ? 430 : 210;
    let camYT = CAMY;
    let zoomT = ZOOM;
    // 换边先跟球过中线，避免镜头提前跑到空半场。
    if (holder && state.director?.setup) {
      const trail = Math.max(0, (camXT - holder.x) * att - 55);
      camXT -= att * trail;
    }
    if (state.transition && state.ball) {
      zoomT = tall ? 1.23 : 1.07;
      camXT = Math.max(205, Math.min(435, state.ball.x + att * 113));
    }
    const sh = state.shot;
    if (state.pass?.motion === 'kidd_outlet' || state.pass?.motion === 'barkley_coast') {
      camXT = W / 2 + att * 38;
      zoomT = 1.05;
    }
    if (sh) {
      if (sh.motion === 'deepthree' || sh.motion === 'logo_shot' || sh.motion === 'west_logo') { camYT = 133; zoomT = 1.1; }
      if (sh.kind === 'dunk') { camXT = sh.att > 0 ? 500 : 140; zoomT = ZOOM + 0.2; }
      else if (sh.far) camYT = CAMY - 13;
      if (sh.lob) camYT = CAMY - 23;
    }
    if (live) { zoomT += 0.06; camYT -= 5; }
    if (state.loose?.save) { camYT = 218; zoomT = tall ? 1.5 : 1.13; }
    if (sh?.kind === 'jump') {
      // 远侧出手要给弧线让出上沿，同时留住近侧等篮板的球员。
      const near = Math.max(...actors.map(r => r.y));
      zoomT = Math.min(zoomT, (VH / 2 - 6) / Math.max(1, near - camYT));
    }
    const pan = (camXT - state.camX) * (1 - Math.exp(-5 * dt));
    const maxPan = 340 * dt;
    state.camX += Math.max(-maxPan, Math.min(maxPan, pan));
    state.camY += (camYT - state.camY) * (1 - Math.exp(-3.7 * dt));
    state.camZoom += (zoomT - state.camZoom) * (1 - Math.exp(-3.7 * dt));
    state.hype = Math.max(0, state.hype - dt * 0.85);
    state.shake = Math.max(0, state.shake - dt * 4.5);
    state.rimKick = Math.max(0, state.rimKick - dt * 3.2);
    state.flash = Math.max(0, state.flash - dt * 4);
    const shx = state.shake ? (Math.random() - 0.5) * 8 * state.shake : 0;
    const shy = state.shake ? (Math.random() - 0.5) * 6 * state.shake : 0;
    const view = { z: state.camZoom, ox: W / 2 - state.camX * state.camZoom + shx, oy: VH / 2 - state.camY * state.camZoom + shy };
    state.view = view;
    const dv = { z: view.z * RS, ox: view.ox * RS, oy: view.oy * RS };   // 画布是 2 倍分辨率

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#07090c';
    g.fillRect(0, 0, W * RS, VH * RS);
    g.save();
    g.translate(dv.ox, dv.oy);
    g.scale(dv.z, dv.z);
    drawCrowd(g, now, state.colors, state.hype, cachedDrawing && environment);
    drawCourt(g, state.colors, state.center, cachedDrawing && environment);
    g.restore();

    const carrier = holder || (state.pass?.t < 0.3 && state.pass.from)
      || (sh && !sh.lob && now < sh.releaseAt && state.players.get(sh.key));
    spreadSprites(actors, dt, tall, carrier);
    // 只在近乎同排时优先画持球人，避免鞋子盖住前排球员的脸。
    const layer = r => r.dive || (r.shooting && r.dunk) ? 1e6 : r.y + (r === carrier ? 18 : 0);
    const list = actors.slice().sort((a, b) => layer(a) - layer(b));
    // 全员脚影先落在地板上，再按景深绘制同一帧的身体，避免阴影压在后排鞋面上。
    for (const rec of list) drawSprite(g, rec, now, dv, {groundOnly:true,project:true,markBall:rec===carrier});
    if (holder && holder.pose?.motionBlur > 0.05) drawTurnArc(g,holder,dv);
    const stamp=++renderStamp;
    const originalRim=state.rimSide, originalFlash=state.netFlash, originalKick=state.rimKick;
    // 先得到这一帧骨骼/双手，再计算篮球实际位置。视觉深度只决定绘制次序，
    // 不进入引擎、动作时钟或持球判断，也不复算骨骼与球路。
    function paintBody(rec,context=g) {
      drawSprite(context,rec,now,dv,{freeze:true,noShadow:true,projected:true,cacheParts:cachedDrawing});
    }
    function paintGhosts(rec){if(rec.pose?.motionBlur>.05)drawTurnGhosts(g,rec,now,dv);}
    function hoops(){
      g.save();g.translate(dv.ox,dv.oy);g.scale(dv.z,dv.z);
      drawHoop(g,'left',originalRim==='left'?originalFlash:0,originalRim==='left'?originalKick:0,cachedDrawing && environment);
      drawHoop(g,'right',originalRim==='right'?originalFlash:0,originalRim==='right'?originalKick:0,cachedDrawing && environment);
      g.restore();
    }

    // 球：手里 → 传球 → 出手 → 飞行 → 落筐 / 砸框 → 弹跳
    let ball = null;
    const shot = state.shot;
    if (state.pass) {
      ball = passBall(state.pass);
    } else if (shot) {
      const shooter = state.players.get(shot.key);
      const t = (now - shot.releaseAt) / shot.dur;
      if (t < 0) {
        if (shooter && shooter.ball) ball = { x: shooter.ball[0], y: shooter.ball[1], groundY: shooter.y };
        if (shot.lob) ball = passBall(shot.lob);
        if (shot.scramble) {
          const k = (now - shooter.shootStart) / shooter.shootDur;
          const roll = smooth(0, 0.12, k);
          const grab = smooth(0.105, 0.16, k);
          const [x, y] = shooter.ball || shooter.lastBall;
          const bx = shot.scramble.x + (shot.origin[0] + shot.att * 83 - shot.scramble.x) * roll;
          const by = shot.scramble.y + (shooter.y - 5 - shot.scramble.y) * roll;
          ball = { x: bx + (x - bx) * grab, y: by + (y - by) * grab, groundY: shooter.y };
        }
        if (ball && shot.tip) {
          // 第一次挑球碰筐弹回，双手抓下后再起跳。
          const k = (now - shooter.shootStart) / shooter.shootDur;
          const u = k < 0.1 ? k / 0.1 : clamp01((k - 0.1) / 0.11);
          const src = k < 0.1 ? shot.tip : ball;
          const w = k < 0.1 ? u : 1 - u;
          ball.x = src.x + (shot.to[0] - src.x) * w;
          ball.y = src.y + (shot.to[1] - src.y) * w - 52 * u * (1 - u);
        }
      } else {
        if (!shot.from) {
          const src = shooter && (shooter.lastBall || shooter.ball);
          shot.from = src ? src.slice() : [shooter ? shooter.x : shot.to[0], shooter ? shooter.y - 84 : shot.to[1]];
          if (shot.blocked) {
            // 被盖：球飞到封盖人手上就被扇出去
            const d = shot.def;
            if (shot.motion === 'chase_block') {
              const rim = HOOPS[shot.hoop];
              shot.to = [rim.x + shot.att * 10, rim.y - RIM_H - 9];
            }
            else if (d && shot.motion === 'wemby_block') shot.to = [d.x - shot.att * 19, d.y - 119];
            else if (d) shot.to = [d.x - shot.att * 8, d.y - 94];
            shot.dur = Math.min(shot.dur, 240 / pace);
          }
          // 出手点定下来再算弧线：最高点至少高出「出手点 / 筐」里更高的那个 rise，并且不出画面
          const top = state.camY - VH / 2 / state.camZoom + 6;
          const rise = Math.max(shot.motion === 'wilt_hundred' ? 4 : 10, Math.min(shot.rise, Math.min(shot.from[1], shot.to[1]) - top));
          shot.arc = arcFor(shot.from[1], shot.to[1], rise);
          shot.t0 = now - (now - shot.releaseAt);
        }
        const tt = Math.min(1, (now - shot.t0) / shot.dur);
        // 追帽先瞄准篮板，再迎上追来的手掌，其他封盖直接对准掌心。
        if (shot.blocked && shot.def?.blockPalm) {
          const [x, y] = shot.def.blockPalm;
          const reach = shot.motion === 'chase_block' ? smooth(0.35, 1, tt) : 1;
          shot.to = [shot.to[0] + (x - shot.to[0]) * reach, shot.to[1] + (y - shot.to[1]) * reach];
        }
        const hoop = HOOPS[shot.hoop];
        if (shot.glass && !shot.blocked) {
          // 上篮：先擦板，再落进筐
          const gl = shot.glass;
          const bank = shot.motion === 'bankshot';
          const hit = bank ? 0.76 : 0.56;
          if (tt < hit) {
            const u = tt / hit;
            ball = {
              x: shot.from[0] + (gl[0] - shot.from[0]) * u,
              y: shot.from[1] + (gl[1] - shot.from[1]) * u - 4 * (bank ? shot.arc : 9) * u * (1 - u),
              spin: tt * 6, groundY: shot.groundY + (hoop.y - shot.groundY) * tt,
            };
          } else {
            const u = (tt - hit) / (1 - hit);
            ball = {
              x: gl[0] + (shot.to[0] - gl[0]) * u,
              y: gl[1] + (shot.to[1] - gl[1]) * u,
              spin: tt * 6, groundY: hoop.y,
            };
          }
        } else {
          ball = {
            x: shot.from[0] + (shot.to[0] - shot.from[0]) * tt,
            y: shot.from[1] + (shot.to[1] - shot.from[1]) * tt - 4 * shot.arc * tt * (1 - tt),
            spin: tt * 9,
            groundY: shot.groundY + (hoop.y - shot.groundY) * tt,
          };
        }
        if (ball && shot.kind !== 'dunk') {
          state.trail.push({ x: ball.x, y: ball.y, t: now });
          if (state.trail.length > 7) state.trail.shift();
        }
        if (tt >= 1 && shot.foul) {
          state.shot = null;
          state.trail.length = 0;
        } else if (tt >= 1) {
          state.rimSide = shot.hoop;
          if (shot.blocked) {
            Sfx.backboard?.(0.8);
            showBlock(shot.side, shot.by, shot.blocker, now);
            state.loose = {
              x: shot.to[0], y: shot.to[1],
              vx: -shot.att * (shot.motion === 'howard_beast' ? 232 : 110 + (hashStr(shot.key) % 50)), vy: -40,
              floorY: (shot.def ? shot.def.y : hoop.y) - 4,
              t0: now,
            };
          } else {
            state.loose = {
              x: shot.to[0], y: shot.to[1] + 3,
              vx: shot.made ? -att * 12 : -att * (46 + (hashStr(shot.key) % 40)),
              vy: shot.made ? 70 : -175,
              floorY: hoop.y - 4,
              t0: now,
            };
            if (shot.made) {
              const dunk = shot.kind === 'dunk';
              state.netFlash = 1;
              state.hype = Math.max(state.hype, dunk ? 1 : shot.pts >= 3 ? 0.8 : 0.5);
              const gain = shot.side === 'us' ? 0.8 : 0.62;
              if (dunk) {
                Sfx.dunk(gain);
                if (!shot.motion) opts.onDunk?.(shot.side);
              } else Sfx.swish(gain);
              if (dunk || shot.pts >= 3) Sfx.crowd?.(shot.side === 'us' ? 0.6 : 0.42, 1.3);
              if (dunk) {
                state.shake = shot.motion && reduced?.matches ? 0 : shot.motion === 'carter_dunk' ? 1.65 : 1;
                state.rimKick = 1; state.flash = 0.55;
              }
              if (shooter) shooter.hotUntil = now + 1500;      // 刚进球的人，名字牌多留一会儿
              if (shooter?.shotAction && (dunk || shot.pts === 3)) {
                shooter.cheerDur = 790 / pace;
                shooter.cheerUntil = now + shooter.cheerDur;
              }
              state.popups.push({
                text: dunk ? '扣篮' : `+${shot.pts}`, x: shot.to[0], y: shot.to[1] - (dunk ? 26 : 16), t0: now,
                color: shot.side === 'us' ? '#ffe38f' : '#ffb3a1', big: dunk,
              });
            } else {
              Sfx.clank?.(0.6);
              state.rimKick = Math.max(state.rimKick, 0.45);
              // 集锦没有完整回合，仍由就近球员争抢。
              if (shot.motion !== 'save' && (opts.highlight || shot.endPeriod || state.queue.length)) {
                const chase = actors.filter(r => r !== shooter)
                  .sort((a, b) => Math.hypot(a.x - hoop.x, a.y - hoop.y) - Math.hypot(b.x - hoop.x, b.y - hoop.y));
                if (chase.length) {
                  chase[0].rebStart = now;
                  chase[0].rebDur = 640 / pace;
                  chase[0].rebLate = false;
                  chase[0].dir = att;
                }
                state.loose.chase = chase.slice(0, 2).map(r => `${r.side}:${r.id}`);
              }
            }
          }
          state.shot = null;
          const board = shot.offensiveBoard && state.players.get(`${shot.side}:${shot.offensiveBoard}`);
          const celebrate = shot.made && ['kg_roar', 'ewing_mid', 'pierce_truth'].includes(shot.motion) ? shooter
            : shot.blocked && ['fingerwag', 'bigben', 'admiral_block', 'howard_beast'].includes(shot.motion) ? shot.def : null;
          const transition = !opts.highlight && !shot.endPeriod && !state.queue.length;
          if (board && shot.motion === 'save') {
            const to = actors.find(r => r.side === shot.side && r !== board);
            board.shooting = false;
            board.hotUntil = now + 1800 / pace;
            state.loose.save = { r: board, att, to, start: [board.x, board.y], rim: shot.to, t0: now, dur: 1800 / pace };
          } else if (celebrate) {
            celebrate.reaction = { key: shot.motion, t0: now };
            state.loose.reaction = { actor: celebrate, shot, transition };
          } else if (transition) {
            if (board) state.transition = { pickup: board, guard: board, kind: 'orb', phase: 'recover', endClip: shot.linked };
            else changeEnds(shot.made ? 'make' : 'miss', shot.rebounder, shot.linked);
          }
        }
      }
    } else if (state.loose?.save) {
      const save = state.loose.save;
      ball = savedBall(save);
      if (save.t >= 1) {
        state.ballHolder = save.to.id;
        save.to.control = { time: now, dur: 145, start: [ball.x, ball.y] };
        state.loose = null;
      }
    } else if (state.loose) {
      const L = state.loose;
      for (const key of L.chase || []) {
        const rec = state.players.get(key);
        if (rec) {
          rec.tx = Math.max(34, Math.min(W - 34, L.x));
          rec.ty = Math.max(96, Math.min(332, L.floorY));
        }
      }
      // 低帧快档不能把整帧375ms一次喂给重力；只积分球的位置，不重画或重复触发落筐。
      const steps = Math.max(1, Math.min(5, Math.ceil(dt / 0.080001))), h = dt / steps;
      for (let i = 0; i < steps; i++) {
        L.vy += GRAVITY * h;
        L.x += L.vx * h; L.y += L.vy * h;
        if (L.y >= L.floorY) {
          L.y = L.floorY;
          if (Math.abs(L.vy) > 70) { L.vy = -L.vy * 0.55; L.vx *= 0.72; }
          else { L.vy = 0; L.vx *= 0.9; }
        }
      }
      ball = { x: L.x, y: L.y, spin: (now / 80) % 6.283, groundY: L.floorY + 4 };
      // 只把下落末段画到双手间，原始球路仍用于判断到位和球权交接。
      const pickup = state.transition?.pickup;
      if (pickup?.rebStart && pickup.rebPalm && L.vy > 0) {
        const reach = smooth(-124, -92, L.y - L.floorY) * smooth(0, pickup.rebLate ? 195 : 100, now - pickup.rebStart);
        ball.x += (pickup.rebPalm[0] - ball.x) * reach;
        ball.y += (pickup.rebPalm[1] - ball.y) * reach;
      }
      if (L.reaction && now - L.t0 > 780 / pace) {
        const { actor, shot, transition } = L.reaction;
        actor.reaction = L.reaction = null;
        if (transition) changeEnds(shot.made ? 'make' : 'miss', shot.rebounder, shot.linked);
      }
      if (!state.transition && now - L.t0 > 900 / pace) {
        state.loose = null;
        const off = state.attackRight ? state.us : state.them;
        state.ballHolder = off[0] ? off[0].id : null;
      }
    } else if (holder && holder.ball) {
      ball = { x: holder.ball[0], y: holder.ball[1], groundY: holder.y, spin: holder.bounce * 3.8 * holder.dir };
      if (thief?.steal) {
        const u = smooth(0.48, 0.82, (now - thief.steal.t0) / thief.steal.dur);
        ball.x += (thief.x - att * 9 - ball.x) * u;
        const height = thief.steal.motion === 'glove' ? 19 + 18 * u : 40;
        ball.y += (thief.y - height - ball.y) * u;
      }
    }

    const behindHand=!!(ball && holder?.pose?.ballBehind && holder.ball);
    const airborne=!!(ball && !behindHand && !carrier && !(shot?.scramble && state.players.get(shot.key)?.dive));
    const front=airborne ? list.filter(rec=>ballBehind(rec,ball)) : [];
    const behindStart=behindHand ? list.indexOf(holder) : -1;
    const bx=ball?ball.x*dv.z+dv.ox:0, by=ball?ball.y*dv.z+dv.oy:0, maskR=Math.max(4,4.3*dv.z)*1.2+2;
    for(let i=0;i<list.length;i++){
      const rec=list[i];rec.replayVector=false;paintGhosts(rec);
      if(airborne && front.includes(rec))continue; // 前景稍后只画一次，直接盖住球和筐。
      if(behindStart>=0&&i>=behindStart&&cachedDrawing){
        const box=bodyBounds(rec,dv,g.canvas.width,g.canvas.height,SPRITE);
        if(!box)rec.replayVector=true;
        if(box && bx+maskR>=box.x && bx-maskR<=box.x+box.w && by+maskR>=box.y && by-maskR<=box.y+box.h) {
          frameBody(g,rec,dv,stamp,SPRITE,ctx=>paintBody(rec,ctx));continue;
        }
      }
      paintBody(rec);
    }
    hoops();
    state.ball = ball ? { x: ball.x, y: ball.y, groundY: ball.groundY } : null;
    if (ball) {
      const bx = ball.x * dv.z + dv.ox;
      const by = ball.y * dv.z + dv.oy;
      const gy = ball.groundY * dv.z + dv.oy;
      const br = Math.max(4, 4.3 * dv.z);
      // 拖尾：飞行中的球带一串残影
      for (let i = state.trail.length - 1; i >= 0; i--) {
        const tp = state.trail[i];
        const age = now - tp.t;
        if (age > 170) { state.trail.splice(i, 1); continue; }
        const a = (1 - age / 170) * 0.34;
        const r = br * (0.55 + 0.4 * (1 - age / 170));
        g.fillStyle = `rgba(255,170,90,${a.toFixed(3)})`;
        g.beginPath(); g.arc(tp.x * dv.z + dv.ox, tp.y * dv.z + dv.oy, r, 0, Math.PI * 2); g.fill();
      }
      const sk = Math.max(0.4, 1 - Math.max(0, ball.groundY - ball.y) / 150);
      g.fillStyle = `rgba(0,0,0,${(0.34 * sk).toFixed(2)})`;
      g.beginPath();
      g.ellipse(px(bx), px(gy) + 1, 5 * dv.z * sk, 1.8 * dv.z * sk, 0, 0, Math.PI * 2);
      g.fill();
      drawBall(g, bx, by, br, ball.spin || 0);
      // 进筐时先让球落到筐/网后面，再把更靠近镜头的球员盖在球、筐和网前面。
      const rimSide = ballAtRimEntry(ball);
      if (rimSide) {
        g.save();
        g.translate(dv.ox, dv.oy);
        g.scale(dv.z, dv.z);
        const flash = state.rimSide === rimSide ? state.netFlash : 0;
        const kick = state.rimSide === rimSide ? state.rimKick : 0;
        drawHoopFront(g, rimSide, flash, kick);
        g.restore();
      }
      if (behindHand) {
        // 背后运球只重画球覆盖的区域，并保留持球人前面的球员。
        g.save();
        g.beginPath(); g.arc(bx, by, br + Math.max(1, br * 0.2) + 1, 0, Math.PI * 2); g.clip();
        for (let i = list.indexOf(holder); i < list.length; i++) {
          if (!replayBody(g,list[i],stamp) && (!cachedDrawing || list[i].replayVector || list[i].cachedBodyStamp===null)) paintBody(list[i]);
        }
        g.restore();
      } else if (airborne) {
        for (const rec of front) paintBody(rec);
      }
    }
    if (state.playBanner) {
      const age = now - state.playBanner.t0;
      const dur = 1900;
      if (age > dur) state.playBanner = null;
      else {
        const show = Math.min(1, age / 160) * Math.min(1, (dur - age) / 360);
        const cx = W * RS / 2;
        // 提示靠近画面顶端的看台，给底线附近的球员头部留出空间。
        const cy = 20 * RS;
        const fpx = Math.round(15 * RS);
        g.save();
        g.globalAlpha = show;
        g.font = `900 ${fpx}px ${POP_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const tw = Math.max(56, [...state.playBanner.text].length * fpx * 0.95);
        const bw = tw + 26 * RS;
        const bh = 23 * RS;
        g.fillStyle = 'rgba(7,10,20,.78)';
        g.fillRect(cx - bw / 2, cy - bh / 2, bw, bh);
        g.lineWidth = 1.5 * RS;
        g.strokeStyle = 'rgba(255,214,120,.78)';
        g.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);
        g.fillStyle = '#ffe6a8';
        g.fillText(state.playBanner.text, cx, cy + 1);
        g.restore();
      }
    }
    // 进球飘字：+2 / +3 / 扣篮，1 秒内上飘淡出
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pp = state.popups[i];
      const age = now - pp.t0;
      if (age > 1100) { state.popups.splice(i, 1); continue; }
      const k = age / 1100;
      const x = pp.x * dv.z + dv.ox;
      const y = (pp.y - k * 26) * dv.z + dv.oy;
      const size = Math.round((pp.big ? 11 : 8.5) * dv.z * (pp.big ? 1 + Math.max(0, 0.25 - k) * 2 : 1));
      g.globalAlpha = k < 0.65 ? 1 : Math.max(0, 1 - (k - 0.65) / 0.35);
      g.font = `900 ${size}px ${POP_FONT}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = size * 0.26; g.strokeStyle = '#0a0b0f';
      g.strokeText(pp.text, x, y);
      g.fillStyle = pp.color;
      g.fillText(pp.text, x, y);
      g.globalAlpha = 1;
    }
    if (state.flash > 0) {
      g.fillStyle = `rgba(255,250,235,${(state.flash * 0.5).toFixed(3)})`;
      g.fillRect(0, 0, W * RS, VH * RS);
    }
    if (state.cutFade > 0) {
      g.fillStyle = `rgba(7,9,12,${Math.min(1, state.cutFade).toFixed(3)})`;
      g.fillRect(0, 0, W * RS, VH * RS);
      state.cutFade = Math.max(0, state.cutFade - dt * 3.8);
    }
    tagLayer.style.opacity = state.cutFade > 0.01 ? String(Math.max(0, 1 - state.cutFade)) : '';
    updateNameTags(now);
    if (pendingLineup && !busy()) update(pendingLineup);

    if (state.netFlash > 0) state.netFlash = Math.max(0, state.netFlash - dt * 1.8);
  }

  state.ballHolder = null;

  // 每段播放只保留一个 RAF。暂停时消掉已排的帧；迟到的旧回调不能重启循环。
  function startCourtFrames() {
    const mine = ++frameGeneration;
    function loop(now) {
      if (mine !== frameGeneration || paused) return;
      frame = null;
      const elapsed = elapsedOnCourt(previousFrame, now, playbackRate);
      previousFrame = now;
      // 首次需要成画；恢复时显示已有画面，零毫秒不能再做一次碰撞避让。
      // 节间修改战术的显式静帧另由 refreshDecision 处理。
      if (elapsed !== null && (elapsed > 0 || state.lastFrame == null)) {
        // 2.5× 在150ms慢帧中有375ms比赛时间。以约42ms小步推进导演，仍然只画一帧。
        // 空闲、单纯投篮飞行不补跑；长时间挂起也绝不追赶积压的帧。
        const moving = state.director || state.transition || state.queue.length;
        const steps = moving ? Math.max(1, Math.min(10, Math.ceil(elapsed / 42))) : 1;
        for (let i = 1; i <= steps; i++) { courtTime += elapsed / steps; tick(courtTime, i === steps, elapsed / 1000); }
      }
      if (canvas.isConnected && !paused && mine === frameGeneration) frame = requestAnimationFrame(loop);
    }
    frame = requestAnimationFrame(loop);
  }
  startCourtFrames();

  return {
    state,
    node: canvas,
    update,
    directSeq,
    cutTo,
    shoot,
    setPace,
    setPlaybackRate(rate) { playbackRate = rate; },
    setPaused, setDecisionIdle, refreshDecision, dispose,
    cancelPlay,
    setPossession,
    turnover: showTurnover,
    block: showBlock,
    setColors,
    setBallSkin,
    setCenter,
    setScore,
    attack: () => state.attackRight,
  };
}

/* ---------- 头像：和场上同一个小人 ---------- */

/**
 * 把球员画成一张小图，用的是和比赛画面完全同一套骨骼、发型、胡子、护具和号码。
 * mode = 'bust' 头肩 / 'head' 只画头 / 'full' 全身。
 * 画布边长就是 box（CSS 像素，1:1 显示不缩放）。
 */
export function playerSprite(p, { uniform, number, color = uniform?.base || '#f2b23c', dark, box = 64, mode = 'bust' } = {}) {
  // 按屏幕像素比多画一倍，缩放以后号码和发型依然清楚
  const dpr = Math.min(3, Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
  const cv = el('canvas.px-sprite', { width: Math.round(box * dpr), height: Math.round(box * dpr), style: { width: `${box}px`, height: `${box}px` } });
  const g = cv.getContext ? cv.getContext('2d') : null;
  if (!g) return cv;                                  // 没有画布的环境（jsdom）：给个空壳，别炸
  const look = lookOf(p);
  const sty = styleOf(look);
  const body = bodyOf(look);
  const rec = {
    p, id: p.id, num: number ?? p.num, pos: p.pos, look, style: sty, body, uniform,
    color, dark: dark || shade(color, -0.42), dir: 1,
    x: 0, y: 0, phase: 0, pose: poseIdle(0, 0, body),
    moving: false, defending: false, shooting: false, contesting: false, hasBall: false,
    ball: null, lastBall: null, headTop: null,
  };
  const j = jointsOf(rec.pose, body);
  const face = faces[appearanceId(p)];
  const rise = headRise(face, sty, body);
  const topU = rise - j.head[1] * body.hs;
  let s; let oy;
  if (mode === 'head') {
    s = (box - 2) / (rise + (U.headR + 3) * body.headScale);
    oy = box / 2 - j.head[1] * body.hs * s;                  // 头心放正中
  } else if (mode === 'full') {
    s = (box - 4) / (topU + 2);
    oy = box - 2;
  } else {
    const cutU = 57;                                          // 胸口以下裁掉，号码刚好完整
    s = (box - 4) / (topU - cutU * body.hs);
    oy = box + cutU * body.hs * s;
  }
  const ox = box / 2 - j.head[0] * body.ws * s;
  function paint() {
    g.clearRect(0, 0, cv.width, cv.height);
    if (mode === 'head' && face?.img?.naturalWidth) {
      const w = face[3], h = faceHeight(face);
      const k = (cv.width - 2) / Math.max(w, h);
      drawPortrait(g, face, (cv.width-w*k)/2, (cv.height-h*k)/2, w*k, h*k);
      return;
    }
    drawSprite(g, rec, 0, { z: dpr, ox: ox * dpr, oy: oy * dpr }, { scale: s, freeze: true, noShadow: true, kitDetail: box >= 128 });
  }
  paint();
  if (face?.img?.complete === false) face.img.addEventListener('load', paint, {once:true});
  return cv;
}

/* ---------- 图鉴场边舞台：单人运球 / 后仰 ---------- */

function stageHex(color, alpha) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(color || ''));
  if (!m) return `rgba(242,178,60,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/**
 * 场边像素舞台：和比赛共用同一套骨骼、护具、脸图和号码。
 * 返回 { shoot(), destroy() }；canvas 的 CSS 宽高决定绘制尺寸。
 */
export function createPlayerStage(canvas, p, { uniform, number, color = uniform?.base || '#f2b23c', dark } = {}) {
  if (!canvas || !canvas.getContext) return { shoot() {}, destroy() {} };
  const g = canvas.getContext('2d');
  const look = lookOf(p);
  const sty = styleOf(look);
  const body = bodyOf(look);
  const rec = {
    p, id: p.id, num: number ?? p.num, pos: p.pos, look, style: sty, body, uniform,
    color, dark: dark || shade(color, -0.42), dir: 1,
    x: 0, y: 0, phase: 0, pose: null, dt: 0,
    moving: false, defending: false, shooting: false, contesting: false,
    hasBall: true, ball: null, lastBall: null, headTop: null,
    hand: 1, bounce: 0, cross: false, vx: 0, vy: 0,
  };
  const face = faces[appearanceId(p)];
  const j0 = jointsOf(poseIdle(0, 0, body), body);
  const topU = headRise(face, sty, body) - j0.head[1] * body.hs;
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let reduced = !!(mq && mq.matches);
  let W = 0; let H = 0; let dpr = 1; let scale = 2;
  let ox = 0; let oy = 0; let floorY = 0; let hoop = null;
  let raf = 0; let last = 0; let stepDt = 0; let destroyed = false;
  let mode = 'dribble'; let shotAt = 0; let shotFrom = null;

  function fit() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width || 320));
    const h = Math.max(190, Math.round(rect.height || 250));
    const nd = Math.min(2, Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    if (w !== W || h !== H || nd !== dpr) {
      W = w; H = h; dpr = nd;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    floorY = H * 0.86;
    scale = (H * 0.72) / (topU + 2);
    ox = W * 0.5;
    oy = floorY;
    hoop = { x: W * 0.865, y: H * 0.285 };
  }

  function paintBg() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#070a10');
    grad.addColorStop(0.62, '#0b1018');
    grad.addColorStop(1, '#150d0c');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    const glow = g.createRadialGradient(W * 0.5, floorY - H * 0.36, 4, W * 0.5, floorY - H * 0.36, W * 0.7);
    glow.addColorStop(0, stageHex(color, 0.34));
    glow.addColorStop(0.56, stageHex(color, 0.08));
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);

    // 号码和球馆线：只做底，不抢人
    g.save();
    g.font = `italic 900 ${Math.round(H * 0.65)}px ${POP_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,.035)';
    g.fillText(String(p.num ?? 0), W * 0.52, H * 0.51);
    g.restore();

    const fl = g.createLinearGradient(0, floorY - 26, 0, H);
    fl.addColorStop(0, 'rgba(58,34,21,0)');
    fl.addColorStop(0.3, '#2b1a12');
    fl.addColorStop(1, '#120b08');
    g.fillStyle = fl;
    g.fillRect(0, floorY - 26, W, H - floorY + 26);
    g.strokeStyle = 'rgba(255,238,210,.15)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(0, floorY);
    g.lineTo(W, floorY);
    g.stroke();
    g.strokeStyle = 'rgba(255,240,215,.1)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(W * 0.5, floorY + 12, W * 0.44, 38, 0, Math.PI, Math.PI * 2);
    g.stroke();

    // 篮筐轮廓：点一下投一球时的落点
    const hx = hoop.x;
    const hy = hoop.y;
    g.strokeStyle = 'rgba(255,244,225,.28)';
    g.lineWidth = 1.4;
    g.strokeRect(hx + 9, hy - 22, 5, 50);
    g.strokeStyle = stageHex(color, 0.85);
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(hx - 16, hy);
    g.lineTo(hx + 9, hy);
    g.stroke();
    g.strokeStyle = 'rgba(255,244,225,.22)';
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i <= 4; i++) {
      const n = i / 4;
      g.moveTo(hx - 16 + 14 * n, hy);
      g.lineTo(hx - 8 + 12 * n, hy + 14);
    }
    g.stroke();
    g.beginPath();
    g.moveTo(hx - 8, hy + 14);
    g.lineTo(hx + 4, hy + 14);
    g.stroke();

    // 脚下灯
    g.save();
    g.translate(ox, floorY + 4);
    g.scale(1, 0.24);
    const pool = g.createRadialGradient(0, 0, 2, 0, 0, Math.max(64, W * 0.26));
    pool.addColorStop(0, 'rgba(255,226,176,.26)');
    pool.addColorStop(0.5, stageHex(color, 0.14));
    pool.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = pool;
    g.beginPath();
    g.arc(0, 0, Math.max(64, W * 0.26), 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  function drawStage(now) {
    fit();
    if (mode === 'shot') {
      const elapsed = now - shotAt;
      if (elapsed >= SHOT_ANIM + 260) {
        mode = 'dribble';
        rec.shooting = false;
        rec.hasBall = true;
        rec.bounce = 0;
        rec.hand = 1;
        rec.cross = false;
        rec.pose = null;
      } else {
        rec.hasBall = false;
        rec.shooting = true;
        rec.shootStart = shotAt;
        rec.shootDur = SHOT_ANIM;
        rec.forceShootK = Math.min(1, elapsed / SHOT_ANIM);
      }
    } else {
      rec.hasBall = true;
      rec.shooting = false;
      rec.forceShootK = null;
      if (!reduced && stepDt > 0) {
        const prev = rec.bounce;
        rec.bounce += stepDt * 1.68;
        if (Math.floor(rec.bounce) > Math.floor(prev)) {
          if (rec.cross) rec.hand = -rec.hand;
          rec.cross = Math.floor(rec.bounce) % 3 === 2;
        }
      }
    }
    rec.dt = stepDt;
    paintBg();

    const br = 4.3 * scale / SPRITE;
    if (mode === 'shot' && rec.ball && !shotFrom) {
      shotFrom = [rec.ball[0] + ox, rec.ball[1] + oy];
    }
    if (mode === 'shot') {
      const elapsed = now - shotAt;
      const release = SHOT_ANIM * SHOT_RELEASE;
      if (elapsed >= release && !shotFrom) shotFrom = [ox + 9, floorY - H * 0.5];
    }

    drawSprite(g, rec, now, { z: 1, ox, oy }, { scale, kitDetail:true });
    if (rec.ball) {
      shotFrom = mode === 'shot' ? [rec.ball[0] + ox, rec.ball[1] + oy] : shotFrom;
      const bx = rec.ball[0] + ox;
      const by = rec.ball[1] + oy;
      const hz = Math.max(0, Math.min(1, 1 - (floorY - by) / (52 * scale * body.hs)));
      g.fillStyle = `rgba(0,0,0,${(0.06 + 0.28 * hz).toFixed(3)})`;
      g.beginPath();
      g.ellipse(bx, floorY + 2, br * (1.7 - 0.5 * hz), br * (0.42 - 0.08 * hz), 0, 0, Math.PI * 2);
      g.fill();
      drawBall(g, bx, by, br, rec.bounce * 3.8);
    } else if (mode === 'shot') {
      const elapsed = now - shotAt;
      const release = SHOT_ANIM * SHOT_RELEASE;
      const k = clamp01((elapsed - release) / 520);
      if (elapsed >= release && k < 1) {
        const [sx, sy] = shotFrom || [ox + 9, floorY - H * 0.5];
        const tx = hoop.x - 5;
        const ty = hoop.y;
        const px = sx + (tx - sx) * k;
        const py = sy + (ty - sy) * k - Math.sin(Math.PI * k) * H * 0.14;
        drawBall(g, px, py, br, k * 9);
      } else if (elapsed >= release + 520 && elapsed < release + 760) {
        const fade = 1 - (elapsed - release - 520) / 240;
        g.strokeStyle = `rgba(255,240,210,${(fade * 0.6).toFixed(3)})`;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(hoop.x - 12, hoop.y + 3);
        g.lineTo(hoop.x + 3, hoop.y + 3);
        g.stroke();
        g.beginPath();
        g.ellipse(hoop.x - 5, hoop.y + 4, 13 + (1 - fade) * 8, 4 + (1 - fade) * 3, 0, 0, Math.PI * 2);
        g.stroke();
      }
    }
    if (mode === 'dribble') shotFrom = null;
  }

  function loop(now) {
    if (destroyed) return;
    stepDt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 0.016;
    last = now;
    drawStage(now);
    raf = requestAnimationFrame(loop);
  }

  function start() {
    if (destroyed || raf) return;
    last = 0;
    stepDt = 0.016;
    if (reduced) {
      drawStage(0);
      return;
    }
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  }

  function shoot() {
    if (destroyed || mode === 'shot' || reduced) return;
    shotAt = performance.now();
    shotFrom = null;
    mode = 'shot';
    rec.hasBall = false;
    rec.shooting = true;
    rec.shootStart = shotAt;
    rec.shootDur = SHOT_ANIM;
    rec.forceShootK = 0;
  }

  function onResize() {
    drawStage(performance.now());
  }
  function onVisible() {
    if (document.hidden) stop();
    else start();
  }
  function onMotion() {
    reduced = mq ? mq.matches : false;
    if (reduced) { stop(); drawStage(0); }
    else start();
  }
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisible);
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onMotion);
  }
  fit();
  drawStage(performance.now());
  if (!document.hidden) start();

  return {
    shoot,
    setUniform(kit) {
      if (destroyed) return;
      rec.uniform = kit;
      rec.color = color = kit.base;
      rec.dark = shade(color, -0.42);
      if (reduced) drawStage(0);
    },
    destroy() {
      destroyed = true;
      stop();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisible);
      if (mq && mq.removeEventListener) mq.removeEventListener('change', onMotion);
      g.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}

/* ---------- 最后一球：慢镜头回放 ---------- */

const CW = 960;                         // 近景画布
const CH = 540;
const HERO_SCALE = 1.25;                // 近景小人：筐要比人高出一截，球才「够得着」

function drawCinematicCourt(g, v, now, flash, kick, hype) {
  const P = (x, y) => [x * v.z + v.ox, y * v.z + v.oy];
  const R = (x, y, w, h) => g.fillRect(
    Math.round(x * v.z + v.ox), Math.round(y * v.z + v.oy),
    Math.max(1, Math.round(w * v.z)), Math.max(1, Math.round(h * v.z)),
  );
  const L = (x0, y0, x1, y1, w = 1) => {
    const a = P(x0, y0); const b = P(x1, y1);
    g.lineWidth = Math.max(1, w * v.z);
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
  };
  const A = (cx, cy, rx, ry, a0, a1, w = 1) => {
    const c = P(cx, cy);
    g.lineWidth = Math.max(1, w * v.z);
    g.beginPath(); g.ellipse(c[0], c[1], rx * v.z, ry * v.z, 0, a0, a1); g.stroke();
  };
  g.lineCap = 'round';

  // 看台：进球后整片蹦起来
  g.fillStyle = '#05070a';
  R(-120, -80, 760, 180);
  for (let row = 0; row < 6; row++) {
    const y = 6 + row * 14;
    for (let x = -120; x < 640; x += 10) {
      const n = hashStr(`f${row}:${x}`) % 100;
      if (n < 18) continue;
      const bob = hype > 0.05 ? Math.round(Math.abs(Math.sin(now / 110 + x * 0.9 + row * 2.1)) * 4 * hype) : 0;
      g.fillStyle = n < 40 ? '#161c24' : n < 62 ? '#1f2630' : n < 82 ? '#2b2019' : '#3a2a1e';
      R(x, y + 4 - bob, 8, 7);
      g.fillStyle = n % 7 === 0 ? '#a8754f' : n % 5 === 0 ? '#7d5237' : '#5c3b28';
      R(x + 2, y - bob, 4, 4);
    }
  }
  if (hype > 0.2 || Math.sin(now / 160) > 0.9) {
    const cnt = 6 + Math.round(hype * 14);
    for (let i = 0; i < cnt; i++) {
      g.fillStyle = i % 2 ? '#fff3c4' : '#dce8ff';
      R(-100 + ((i * 83 + 40) % 720), 10 + ((i * 29) % 70), 2, 2);
    }
  }
  g.fillStyle = '#0b1016';
  R(-120, 84, 760, 14);

  // 木地板
  g.fillStyle = '#6d4a2c';
  R(-120, 96, 760, 260);
  for (let i = -6; i < 38; i++) {
    g.fillStyle = i % 2 ? '#755130' : '#634226';
    R(i * 20, 96, 20, 260);
  }
  const top = 96 * v.z + v.oy; const bot = 356 * v.z + v.oy;
  const lg = g.createLinearGradient(0, top, 0, bot);
  lg.addColorStop(0, 'rgba(255,236,190,.10)');
  lg.addColorStop(0.55, 'rgba(255,236,190,0)');
  lg.addColorStop(1, 'rgba(0,0,0,.3)');
  g.fillStyle = lg;
  g.fillRect(0, Math.round(top), CW, Math.round(bot - top));

  // 禁区涂色
  g.fillStyle = 'rgba(242,178,60,.16)';
  R(300, 150, 136, 130);

  // 场地线
  g.strokeStyle = 'rgba(255,235,200,.55)';
  L(-120, 104, 436, 104);                // 边线
  L(436, 104, 436, 356);                // 底线
  L(250, 104, 250, 356);                // 中线
  L(300, 150, 436, 150);
  L(300, 150, 300, 280);
  L(300, 280, 436, 280);
  A(300, 215, 34, 30, 0, Math.PI * 2);
  A(392, 236, 190, 122, Math.PI * 0.5, Math.PI * 1.5);
  A(250, 236, 56, 40, 0, Math.PI * 2);

  g.save();
  g.translate(...P(392, 60));
  g.scale(v.z * 1.32, v.z * 1.32);
  basket(g, 134, flash, kick);
  g.restore();
}

export function playClutchShot({
  player, portrait, defender, side, made, blocked = false, points = 2, label = '绝杀',
  usAbbr = 'MAM', themAbbr = 'OPP', usScore = 0, themScore = 0,
  color = '#f2b23c', dark, oppColor = '#3d6fb5', oppDark, uniform, oppUniform,
  clock = 99, duration = 6300, periodStamp = '',
} = {}) {
  return new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      resolve();
      return;
    }
    if (blocked) made = false;
    // 两队同色时，防守方用白色/客场色，别让画面糊成一片
    const shooterColor = color;
    let defenderColor = oppColor;
    if (colorDist(shooterColor, defenderColor) < 40) defenderColor = '#e9e6dc';

    const origin = document.activeElement;
    const ov = el('div.pc', { role: 'dialog', 'aria-label': '最后一球', 'aria-modal': 'true' });
    const card = el('div.pc-card');
    const head = el('div.pc-head');
    head.append(el('span.pc-kicker', { text: periodStamp || '终场前' }));
    const preUs = usScore - (made && side === 'us' ? points : 0);
    const preThem = themScore - (made && side === 'them' ? points : 0);
    const scoreEl = el('span.pc-score', { text: `${usAbbr} ${preUs} : ${preThem} ${themAbbr}` });
    head.append(scoreEl);
    head.append(el('span.pc-live', { text: '● 回放' }));
    card.append(head);

    const canvas = el('canvas.pc-canvas', { width: CW, height: CH });
    const g = canvas.getContext('2d');
    if (!g) { reject(new Error('回放画布不可用')); return; }
    card.append(canvas);
    const stamp = el('div.pc-stamp' + (made ? '' : '.is-miss'), {
      text: made ? label : (blocked ? '被盖' : '没进'),
    });
    card.append(stamp);

    const foot = el('div.pc-foot');
    const idBox = el('div.pc-id');
    if (portrait) idBox.append(portrait);
    const meta = el('div.pc-meta');
    meta.append(el('b', { text: player ? player.cn : '关键一投' }));
    meta.append(el('span', {
      text: player
        ? `${side === 'us' ? usAbbr : themAbbr} · ${player.pos || '球员'} · #${player.num ?? ''}`
        : `${side === 'us' ? usAbbr : themAbbr} · 最后一球`,
    }));
    idBox.append(meta);
    foot.append(idBox);
    const move = pickClutchMove(player || {}, { points, label, clock });
    const reaction = pickDefenseReaction(defender || {}, { move, blocked });
    const resultWord = blocked ? '被盖' : (made ? '命中' : '不中');
    const tag = el('div.pc-tag');
    tag.append(el('b', { text: label }));
    tag.append(el('span', { text: `${CLUTCH_MOVE_LABELS[move]} · ${points} 分 · ${resultWord}` }));
    foot.append(tag);
    const skip = el('button.btn.btn-outline.btn-sm', { text: '跳过' });
    foot.append(skip);
    card.append(foot);
    ov.append(card);
    document.body.append(ov);

    skip.focus?.({ preventScroll: true });

    const start = performance.now();
    let done = false;
    let raf = 0;
    const close = (skipped = false) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      if (skipped) Sfx.stopAll();
      ov.remove();
      if (origin?.isConnected) origin.focus?.({ preventScroll: true });
      document.removeEventListener('keydown', onKey);
      resolve(!!skipped);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(true); };
    document.addEventListener('keydown', onKey);
    skip.onclick = () => close(true);
    ov.onclick = (e) => { if (e.target === ov) close(true); };

    const shooterLook = lookOf(player || { id: 'shooter', en: '', pos: 'SG', era: '1990s' });
    const defLook = defender
      ? lookOf(defender)
      : {
        ...shooterLook,
        frame: null,
        heightScale: 1.03,
        widthScale: 1.02,
        accessory: 'none', style: DEFAULT_STYLE,
      };
    const mk = (o) => ({
      pose: null, moving: false, hasBall: false, defending: false, shooting: false, contesting: false,
      ball: null, lastBall: null, headTop: null, dir: 1, phase: 0, gait: 0, ...o,
    });
    const shooter = mk({
      p: player, id: player ? player.id : 'shooter', num: player ? player.num : 0,
      color: shooterColor, dark: dark || shade(shooterColor, -0.42), uniform,
      look: shooterLook, style: styleOf(shooterLook), body: bodyOf(shooterLook),
      x: 118, y: 244, dir: 1, phase: 0.15,
    });
    const def = mk({
      p: defender, id: 'defender', num: defender ? defender.num : 0,
      color: defenderColor, dark: oppDark || shade(defenderColor, -0.42), uniform: oppUniform,
      look: defLook, style: styleOf(defLook), body: bodyOf(defLook),
      x: 232, y: 250, dir: -1, phase: 0.55, defending: true,
    });

    // 动画时间轴（毫秒）。出手那一下、球到筐那一下放慢，其余正常速度
    const rim = { x: 392, y: 60 };
    const three = points >= 3;
    const baseX = {
      deep: 146, stepback: 250, spin: 186, euro: 186,
      dream: 198, crossover: 194, hesitate: 202, jab: 206,
    }[move] ?? (three ? 196 : 222);
    const T_APPROACH = 760;               // 先运球靠近防守人
    const T_SHOOT = 3120;                 // 单人动作做完整再收球起跳
    const T_MOVE_END = T_SHOOT - 560;     // 个人动作收尾，进入收球
    const T_CONTEST = T_SHOOT + 200;      // 防守人起跳封盖
    const fadeDrift = (shooterLook.signature === 'fadeaway' || move === 'stepback' || move === 'spin' || move === 'deep') ? -30 : -9;
    const defenseAnchor = clutchDefenseAnchor(move, reaction, baseX, fadeDrift);
    const shootDur = 1250;
    const releaseAt = T_SHOOT + shootDur * SHOT_RELEASE;
    const flightDur = 1250;
    const arrive = releaseAt + flightDur;
    const T_END = arrive + 1350;
    const KEYS = [
      [0, 0],
      [T_APPROACH, T_APPROACH],
      [T_MOVE_END, T_MOVE_END + 60],
      [T_SHOOT, T_SHOOT + 140],
      [releaseAt - 120, releaseAt + 140],
      [releaseAt + 360, releaseAt + 650],
      [arrive - 240, arrive + 400],
      [arrive + 300, arrive + 1000],
      [T_END, T_END + 700],
    ];
    const span = duration / (T_END + 700);
    const animAt = (real) => {
      const r = real / span;
      for (let i = 1; i < KEYS.length; i++) {
        if (r <= KEYS[i][1]) {
          const [a0, r0] = KEYS[i - 1]; const [a1, r1] = KEYS[i];
          return a0 + ((a1 - a0) * (r - r0)) / Math.max(1, r1 - r0);
        }
      }
      return T_END;
    };

    let rel = null;
    let arc = 0;
    let loose = null;
    let flash = 0;
    let kick = 0;
    let hype = 0;
    let shake = 0;
    let resultAt = -1;
    let lastReal = 0;
    let puffed = false;
    let gatheredFx = false;
    let releasedFx = false;
    let squeakedMove = false;
    let squeakedShot = false;
    const trail = [];
    const parts = [];                     // 篮网炸开的水花 / 彩带

    const spawn = (x, y, n, cols, speed, up) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.4 + Math.random() * 0.8);
        parts.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6 - up * (0.5 + Math.random()),
          life: 0.7 + Math.random() * 0.7, age: 0, col: cols[i % cols.length], size: 1.4 + Math.random() * 1.8,
        });
      }
    };

    const draw = (real) => {
      const T = animAt(real);
      const dt = Math.min(0.05, Math.max(0, (real - lastReal) / 1000));
      lastReal = real;
      const approachK = smooth(0, T_APPROACH, T);
      const moveK = clamp01((T - T_APPROACH) / Math.max(1, T_MOVE_END - T_APPROACH));
      const gatherK = clamp01((T - T_MOVE_END) / Math.max(1, T_SHOOT - T_MOVE_END));
      const motion = clutchMovePath(move, moveK);
      const motionEnd = clutchMovePath(move, 1);
      const moveMotion = T < T_MOVE_END ? motion : motionEnd;
      let shX; let shY; let defX; let defY;
      if (T < T_APPROACH) {
        shX = 86 + (baseX - 86) * approachK;
        shY = 244;
        defX = 232 + (baseX + 78 - 232) * approachK;
        defY = 250;
      } else {
        const driftK = T < T_SHOOT ? 0 : smooth(0.12, 0.9, clamp01((T - T_SHOOT) / Math.max(1, arrive - T_SHOOT)));
        const lunge = T >= T_CONTEST ? 10 * smooth(T_CONTEST, arrive, T) : 0;
        shX = baseX + moveMotion.dx + fadeDrift * driftK;
        shY = 244 + moveMotion.dy;
        defX = Math.min(rim.x - 40, shX + moveMotion.defGap - lunge);
        defY = 250 + (shY - 244) * 0.5;
      }
      if (defenseAnchor && T >= defenseAnchor.reactAt) {
        // 吃晃之后脚钉在原地，不再跟着投篮人的后撤漂移。
        defX = defenseAnchor.defX;
        defY = defenseAnchor.defY;
      }
      const prevShX = shooter.x; const prevShY = shooter.y;
      const prevDefX = def.x; const prevDefY = def.y;
      const shMoveDist = Math.hypot(shX - prevShX, shY - prevShY);
      const defMoveDist = Math.hypot(defX - prevDefX, defY - prevDefY);
      shooter.moving = T < T_APPROACH ? shMoveDist > 0.001 : (T < T_MOVE_END - 30 && motion.moving);
      def.moving = T < T_CONTEST - 40 && defMoveDist > 0.05;
      shooter.vx = (shX - prevShX) / Math.max(0.012, dt);
      shooter.vy = (shY - prevShY) / Math.max(0.012, dt);
      if (shooter.moving) shooter.gait = (shooter.gait || 0) + gaitForDistance(shMoveDist, shooter.body.ws);
      if (def.moving) def.gait = (def.gait || 0) + gaitForDistance(defMoveDist, def.body.ws);
      shooter.x = shX;
      shooter.y = shY;
      def.x = defX;
      def.y = defY;
      shooter.heroShot = true;
      def.heroShot = true;
      shooter.hasBall = T < T_SHOOT;
      const liveId = clutchLiveMove(move);
      const liveMove = liveId ? DRIBBLE_MOVES[liveId] : null;
      if (T < T_APPROACH) {
        shooter.move = null;
        shooter.clutchLiveMove = false;
        shooter.bounce = T / T_APPROACH;
      } else if (T < T_MOVE_END && liveMove) {
        shooter.move = { id: liveId, from: 0, bounces: liveMove.bounces, hand0: 1, slow: liveMove.slow || 1 };
        shooter.bounce = moveK * liveMove.bounces;
        shooter.clutchLiveMove = true;
      } else {
        shooter.move = null;
        shooter.clutchLiveMove = false;
      }
      if (T >= T_APPROACH && T < T_MOVE_END) shooter.clutchDance = { id: move, k: moveK };
      else if (T >= T_MOVE_END && T < T_SHOOT) shooter.clutchDance = { id: 'gather', k: gatherK };
      else shooter.clutchDance = null;
      shooter.burst = T >= T_APPROACH && T < T_SHOOT ? motion.burst : false;
      shooter.cross = false;
      shooter.hand = 1;
      shooter.shooting = T >= T_SHOOT;
      shooter.shootStart = T_SHOOT; shooter.shootDur = shootDur;
      const holdK = clutchFollowPose(T, T_SHOOT, releaseAt, arrive);
      if (holdK != null) {
        const landStart = arrive + 280;
        const landEnd = landStart + 480;
        shooter.forceShootK = T > landStart
          ? CLUTCH_FOLLOW_K + (1 - CLUTCH_FOLLOW_K) * smooth(landStart, landEnd, T)
          : holdK;
      } else shooter.forceShootK = null;
      def.contestStart = T_CONTEST; def.contestDur = 900;
      let customPose = null;
      const reactionTiming = { tApproach: T_APPROACH, tMoveEnd: T_MOVE_END, tShoot: T_SHOOT, tContest: T_CONTEST, arrive, reactAt: defenseAnchor ? defenseAnchor.reactAt : null };
      if (defenseAnchor && T >= defenseAnchor.reactAt) customPose = defenseReactionPose(reaction, T, reactionTiming);
      def.customPose = customPose;
      def.contesting = !customPose && T >= T_CONTEST;
      def.forceContestK = customPose ? null : clutchContestPose(T, T_CONTEST, arrive);
      def.defending = !customPose && T < T_CONTEST;
      def.block = blocked;
      const settle = T < T_MOVE_END ? 1 : 1 - smooth(T_MOVE_END, T_CONTEST, T);
      def.defLean = T < T_APPROACH ? 0 : (moveMotion.defLean || 0) * settle;
      def.defHipX = T < T_APPROACH ? 0 : (moveMotion.defHipX || 0) * settle;

      // 镜头：先盯着人，球出手后跟着球往筐那边带；进球那一下震一震。
      // 取景要同时装下「出手的人、球路的最高点、篮筐」，所以只轻轻推近，不跟着球上下晃
      const follow = smooth(releaseAt + 80, arrive - 160, T);
      const after = smooth(arrive, T_END, T);
      const movePulse = T >= T_APPROACH && T < T_MOVE_END ? Math.sin(Math.PI * moveK) : 0;
      const gatherPulse = T >= T_MOVE_END && T < T_SHOOT ? Math.sin(Math.PI * gatherK) : 0;
      const shotPulse = T >= T_SHOOT ? Math.sin(Math.PI * clamp01((T - T_SHOOT) / Math.max(1, arrive - T_SHOOT))) : 0;
      let z;
      if (T < T_APPROACH) z = 2.02 + 0.12 * approachK;
      else if (T < T_SHOOT) z = 2.14 + 0.14 * smooth(0, 0.22, moveK) + 0.10 * movePulse + 0.10 * gatherPulse;
      else z = 2.28 + 0.32 * shotPulse - 0.44 * after;
      z += shake * 0.05;
      const camX = (250 + (shooter.x - 230) * 0.26) * (1 - follow) + 306 * follow;
      const camY = 148 - 10 * follow + 7 * after;
      const shx = shake ? (Math.random() - 0.5) * 10 * shake : 0;
      const shy = shake ? (Math.random() - 0.5) * 8 * shake : 0;
      const v = { z, ox: CW / 2 - camX * z + shx, oy: CH / 2 - camY * z + shy };

      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#05070a';
      g.fillRect(0, 0, CW, CH);
      drawCinematicCourt(g, v, real, flash, kick, hype);
      if (!puffed && T >= T_APPROACH + 140) {
        puffed = true;
        spawn(shooter.x - 8, shooter.y - 2, 10, ['#e7d5b8', '#cdb594', '#fff3d4'], 55, 12);
      }
      if (!gatheredFx && T >= T_MOVE_END) {
        gatheredFx = true;
        spawn(shooter.x + 6, shooter.y - 2, 9, ['#eedcbf', '#c9ad86', '#fff5da'], 50, 10);
      }
      if (!squeakedMove && T >= T_APPROACH + 180) {
        squeakedMove = true;
        Sfx.squeak?.(0.4);
      }
      if (!squeakedShot && T >= T_SHOOT) {
        squeakedShot = true;
        Sfx.squeak?.(0.35);
      }
      // 场地聚光 + 动作速度线，让最后一球更像电影回放
      const sx = shooter.x * v.z + v.ox;
      const sy = (shooter.y - 55) * v.z + v.oy;
      const spot = g.createRadialGradient(sx, sy, 20, sx, sy, 250 * v.z);
      spot.addColorStop(0, stageHex(shooterColor, 0.18));
      spot.addColorStop(0.5, stageHex(shooterColor, 0.05));
      spot.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = spot;
      g.fillRect(0, 0, CW, CH);
      const rxs = rim.x * v.z + v.ox;
      const rys = rim.y * v.z + v.oy;
      const rimGlow = g.createRadialGradient(rxs, rys, 8, rxs, rys, 170 * v.z);
      rimGlow.addColorStop(0, 'rgba(255,238,196,.2)');
      rimGlow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rimGlow;
      g.fillRect(0, 0, CW, CH);
      const speed = T >= T_APPROACH && T < T_SHOOT
        ? (moveMotion.burst ? Math.sin(Math.PI * moveK) : 0) : 0;
      if (speed > 0.08) {
        g.save();
        g.lineCap = 'round';
        g.lineWidth = 2;
        for (let i = 0; i < 7; i++) {
          const yy = sy - 42 + i * 15 + (i % 2 ? 5 : 0);
          const x0 = sx - 26 - ((i * 53 + T * 0.12) % 80);
          const len = (26 + (i * 17) % 44) * (0.6 + speed * 0.7);
          g.strokeStyle = `rgba(255,244,220,${(0.24 * speed).toFixed(3)})`;
          g.beginPath();
          g.moveTo(x0, yy);
          g.lineTo(x0 - len, yy + 1);
          g.stroke();
        }
        g.restore();
      }
      for (const rec of [def, shooter]) {
        drawSprite(g, rec, T, v, { scale: HERO_SCALE, blend: 0.35, groundOnly: true });
      }
      if (shooter.pose?.motionBlur > 0.05) {
        drawTurnArc(g, shooter, v);
        drawTurnGhosts(g, shooter, T, v);
      }
      drawSprite(g, def, T, v, { scale: HERO_SCALE, freeze: true, noShadow: true });
      drawSprite(g, shooter, T, v, { scale: HERO_SCALE, freeze: true, noShadow: true });
      if (T >= releaseAt && !releasedFx) {
        releasedFx = true;
        const rp = shooter.lastBall || [shooter.x + 16, shooter.y - 170];
        spawn(rp[0], rp[1], 10, [shooterColor, '#fff2c8', '#ffffff'], 85, 18);
        shake = Math.max(shake, 0.35);
      }

      // 球：手里 → 出手 → 飞行 → 落筐 / 砸框
      let ball = null;
      if (T < releaseAt) {
        if (shooter.ball) ball = { x: shooter.ball[0], y: shooter.ball[1], groundY: shooter.y };
      } else {
        if (!rel) {
          rel = shooter.lastBall ? shooter.lastBall.slice() : [shooter.x + 20, shooter.y - 190];
          arc = arcFor(rel[1], rim.y, made ? 30 : 26);
          Sfx.tick?.(0.3);
        }
        const ft = (T - releaseAt) / flightDur;
        const blockAt = 0.16;
        if (blocked && ft >= blockAt) {
          if (!loose) {
            const bp = {
              x: rel[0] + (rim.x - rel[0]) * blockAt,
              y: rel[1] + (rim.y - rel[1]) * blockAt - 4 * arc * (blockAt - blockAt * blockAt),
            };
            loose = { x: bp.x, y: bp.y, vx: -150, vy: -70, floorY: 226, t0: T };
            resultAt = real;
            kick = 0.8; shake = Math.max(shake, 0.65);
            spawn(bp.x, bp.y, 12, ['#ffffff', '#ffe9a8', shooterColor], 110, 26);
            Sfx.backboard?.(0.85);
            stamp.classList.add('is-on');
          }
        } else if (ft < 1) {
          ball = {
            x: rel[0] + (rim.x - rel[0]) * ft,
            y: rel[1] + (rim.y - rel[1]) * ft - 4 * arc * ft * (1 - ft),
            spin: ft * 9,
            groundY: 244,
          };
          trail.push([ball.x, ball.y, T]);
          if (trail.length > 12) trail.shift();
        } else if (!loose) {
          loose = made
            ? { x: rim.x, y: rim.y + 5, vx: -8, vy: 80, floorY: 228, t0: T }
            : { x: rim.x - 8, y: rim.y - 3, vx: -95, vy: -200, floorY: 228, t0: T };
          resultAt = real;
          if (made) {
            flash = 1; kick = 1; hype = 1; shake = 1;
            spawn(rim.x, rim.y + 16, 16, ['#fff6dc', '#ffffff', '#ffe9a8'], 120, 40);
            spawn(rim.x - 40, 40, 46, [shooterColor, '#ffffff', shooterColor, '#ffe38f'], 260, 120);
            Sfx.swish?.(0.9);
            Sfx.crowd?.(1, 1.5);
            stamp.classList.add('is-on');
            scoreEl.textContent = `${usAbbr} ${usScore} : ${themScore} ${themAbbr}`;
            scoreEl.classList.add('is-bump');
          } else {
            kick = 0.8;
            Sfx.clank?.(0.8);
            stamp.classList.add('is-on');
          }
        }
      }
      if (loose) {
        const sdt = Math.min(0.034, Math.max(0.004, (T - loose.t0) / 1000 + 0.016));
        loose.t0 = T;
        loose.vy += GRAVITY * sdt;
        loose.x += loose.vx * sdt; loose.y += loose.vy * sdt;
        if (loose.y >= loose.floorY) {
          loose.y = loose.floorY;
          if (Math.abs(loose.vy) > 70) { loose.vy = -loose.vy * 0.55; loose.vx *= 0.72; }
          else { loose.vy = 0; loose.vx *= 0.9; }
        }
        ball = { x: loose.x, y: loose.y, spin: (real / 80) % 6.283, groundY: loose.floorY + 8 };
      }
      if (ball) {
        const bx = ball.x * v.z + v.ox; const by = ball.y * v.z + v.oy;
        const gy = ball.groundY * v.z + v.oy;
        for (let i = 0; i < trail.length; i++) {
          const age = T - trail[i][2];
          if (age > 260) continue;                     // 落筐以后拖尾很快散掉
          const k = (i + 1) / trail.length;
          g.fillStyle = `rgba(255,170,90,${(0.3 * k * k).toFixed(3)})`;
          g.beginPath(); g.arc(trail[i][0] * v.z + v.ox, trail[i][1] * v.z + v.oy, 9 * v.z * (0.45 + 0.5 * k), 0, Math.PI * 2); g.fill();
        }
        const sk = Math.max(0.4, 1 - Math.max(0, ball.groundY - ball.y) / 200);
        g.fillStyle = `rgba(0,0,0,${(0.36 * sk).toFixed(2)})`;
        g.beginPath();
        g.ellipse(px(bx), px(gy) + 1, 9 * v.z * sk, 3 * v.z * sk, 0, 0, Math.PI * 2);
        g.fill();
        drawBall(g, bx, by, Math.round(9 * v.z), ball.spin || 0);
      }
      // 水花 / 彩带
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.age += dt;
        if (p.age >= p.life) { parts.splice(i, 1); continue; }
        p.vy += 420 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        g.globalAlpha = 1 - p.age / p.life;
        g.fillStyle = p.col;
        g.fillRect(p.x * v.z + v.ox, p.y * v.z + v.oy, p.size * v.z, p.size * v.z);
      }
      g.globalAlpha = 1;
      if (flash > 0) flash = Math.max(0, flash - dt * 3.2);
      if (kick > 0) kick = Math.max(0, kick - dt * 2.6);
      if (shake > 0) shake = Math.max(0, shake - dt * 3.4);
      if (hype > 0 && resultAt >= 0) hype = Math.max(0.25, hype - dt * 0.35);

      // 电影黑边 + 暗角 + 进球那一下的白闪
      const bar = Math.round(38 * smooth(0, 380, real));
      g.fillStyle = '#000';
      g.fillRect(0, 0, CW, bar);
      g.fillRect(0, CH - bar, CW, bar);
      const vg = g.createRadialGradient(CW / 2, CH / 2, 220, CW / 2, CH / 2, 640);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,.58)');
      g.fillStyle = vg;
      g.fillRect(0, 0, CW, CH);
      if (flash > 0) {
        g.fillStyle = `rgba(255,250,235,${(flash * 0.55).toFixed(3)})`;
        g.fillRect(0, 0, CW, CH);
      }
    };

    const tick = (now) => {
      if (done) return;
      const real = now - start;
      draw(real);
      if (real / span < T_END) raf = requestAnimationFrame(tick);
      else setTimeout(close, 420);
    };
    raf = requestAnimationFrame(tick);
  });
}
