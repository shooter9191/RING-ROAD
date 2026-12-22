// 走实际导演、移动、骨骼与球路。只替换 Node 没有的画布、标签和浏览器时钟。
import assert from 'node:assert/strict';
import { Sfx } from '../js/ui/audio.js';
import { createPlay, separatePlayers, spreadTargets } from '../js/ui/court-play.js';
import { createGame, makeOpponent, simulateFull, teamFromSnapshot } from '../js/sim/engine.js';
import { newRun } from '../js/state.js';
import { teamProfile } from '../js/sim/ratings.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { PLAY_BOOK } from '../js/ui/playbook.js';
import { POOL } from '../js/data/players.js';
import { ALL_PLAYERS } from '../js/data/player-editions.js';
import { SIGNATURES } from '../js/data/signatures.js';
import { lookOf } from '../js/data/player-looks.js';
import { hasPhoto } from '../js/ui/photo.js';
import {
  DRIBBLE_MOVES, DRIBBLE_MOVE_IDS, moveFinalHand, moveHandAt,
  sampleDribbleMove, pickDribbleMove, signatureMoveFor, COMBO_NEXT,
} from '../js/ui/dribble-moves.js';
import {
  createPixelCourt, threePointLine, ik2, jointsOf, uniformTension, poseIdle, poseRun, runCycle, runArmFk, fkArmJoint, defenseStepCycle,
  runStrideScale, gaitForDistance, armLayers, runArmLayersActive,
  pickLiveDrama, athleteProfile, dribbleCadence, quickShotFor,
  ballBehind, ballAtRimEntry, poseDefendMove, poseSteal, poseDribble,
} from '../js/ui/court-pixel.js';

// 抬臂只牵动同侧肩带，屈膝只收同侧裤脚。整个人倾斜和转向不改变受力。
{
  const b = {torso:30,upper:16,thigh:24,shin:24};
  const j = {chest:[0,-30],hip:[0,0],shL:[-12,-30],shR:[12,-30],elL:[-12,-46],elR:[12,-14],
    hpL:[-6,0],hpR:[6,0],anL:[-6,48],anR:[6,32]};
  for (const pose of [j,Object.fromEntries(Object.entries(j).map(([k,[x,y]]) => [k,[y,x]]))]) {
    assert.deepEqual(uniformTension(pose,b,'L'),{lift:1,bend:0});
    assert.deepEqual(uniformTension(pose,b,'R'),{lift:0,bend:1});
  }
  const mid = uniformTension({...j,elR:[28,-30],anR:[6,44]},b,'R');
  assert.equal(mid.lift,.5);
  assert.ok(mid.bend > 0 && mid.bend < 1);
}
console.log('✓ 肩带与裤脚独立跟随动作，倾斜和镜像不改变褶皱');

// 手腕经过肩膀前方时，肘不能突然从身体一侧跳到另一侧。
for (const side of [-1, 1]) {
  let prev;
  for (let i = -30; i <= 30; i++) {
    const a = ik2(0, 0, side * 10, 10 + i / 4, 15, 15, side, 1);
    const b = ik2(0, 0, -side * 10, 10 + i / 4, 15, 15, -side, 1);
    assert.ok(Math.abs(a.jx + b.jx) < 1e-6 && Math.abs(a.jy - b.jy) < 1e-6, '双臂镜像');
    if (prev) assert.ok(Math.hypot(a.jx - prev.jx, a.jy - prev.jy) < 2, '肘部连续');
    prev = a;
  }
}

let frame;
let time;
const noop = () => {};
const ink = new Proxy({ createLinearGradient: () => ({ addColorStop: noop }) }, {
  get: (g, k) => g[k] ?? noop,
});
function element() {
  return {
    append: noop, remove: noop, setAttribute: noop, getContext: () => ink,
    isConnected: true, style: {}, dataset: {}, querySelector: element, classList: { toggle: noop },
  };
}
globalThis.document = { createElement: element };
globalThis.requestAnimationFrame = (cb) => { frame = cb; };
Object.defineProperty(globalThis, 'performance', { value: { now: () => time } });
function court(hz = 60, positions = ['PG', 'SG', 'SF', 'PF', 'C'], opts) {
  time = 100;
  const game = createPixelCourt(element(), opts);
  const team = (key) => positions.map((pos, i) => ({ id: key + i, pos, num: 10 + i, cn: '球员' + i }));
  game.update({ us: team('a'), them: team('b') });
  const tick = () => frame(time += 1000 / hz);
  frame(time);
  return { ...game, tick, player: (id) => game.state.players.get((id.startsWith('a') ? 'us:' : 'them:') + id) };
}

{
  const calls = [];
  const dunks = [];
  const saved = { ...Sfx };
  for (const type of ['dunk', 'swish', 'clank']) Sfx[type] = () => calls.push(type);
  for (const [kind, made] of [['dunk', true], ['jump', true], ['jump', false]]) {
    const { state, tick } = court(60, undefined, { onDunk: side => dunks.push(side) });
    state.shot = { kind, made, hoop: 'right', side: 'us', key: 'us:a0', t0: 0,
      releaseAt: 0, dur: 100, from: [480, 150], to: [584, 74], groundY: 190, arc: 30 };
    tick();
    tick();
  }
  Object.assign(Sfx, saved);
  assert.deepEqual(dunks, ['us'], '只在画面实际扣进时通知一次横幅');
  assert.deepEqual(calls, ['dunk', 'swish', 'clank'], '扣篮、跳投、打铁分别只响一次');
}

for (const side of ['us', 'them']) {
  const arcs = [];
  ink.arc = (x, y, radius) => { if (radius === 35) arcs.push([x, y]); };
  const { shoot, tick, state } = court();
  const ft = { side, by: side === 'us' ? 'a0' : 'b0', ft: true, pts: 1, made: true };
  shoot(ft);
  tick();
  const x = side === 'us' ? 492 : 148;
  assert.ok(arcs.some(([cx, cy]) => cx === x && cy === 190), '罚球圈对齐篮筐');
  assert.deepEqual(ft.spot, [x + (side === 'us' ? -7 : 7), 190], '罚球人脚尖停在线后');
  assert.equal(state.ballHolder, ft.by);
  delete ink.arc;
}

{
  const team = { five: ['Stephen Curry', 'Michael Jordan'], off: 90, def: 90 };
  const opp = makeOpponent(team, POOL, 42);
  for (const p of opp.players) {
    const original = POOL.find(o => o.cn === p.cn);
    if (!original) continue;
    assert.deepEqual(lookOf(p), lookOf(original), '对手按球员资料还原外观，不能按席位随机生成');
    assert.equal(hasPhoto(p), hasPhoto(original));
  }
  const snap = teamFromSnapshot({ players: opp.players.slice(0, 2).map(({ cn, pos }) => ({ cn, pos })) });
  assert.deepEqual(lookOf(snap.players[1]), lookOf(opp.players[1]), '挑战阵容按唯一姓名找回人物资料');
  const rookie = { ...POOL[0], id: 'rk3-4', en: 'Rookie 5', cn: '虚构新秀', era: '2020s' };
  const guest = makeOpponent({ ...team, five: [rookie.en] }, [rookie], 42).players[0];
  assert.deepEqual(lookOf(guest), lookOf(rookie), '虚构球员换队保持外观');
  assert.equal(new Set(POOL.map(p => lookOf(p).style.jaw)).size, 3, '小人有三种下颌轮廓');
}
console.log('✓ 扣篮音效、罚球线与对手身份');

{
  const game = court();
  const bodies = new Map();
  for (let i = 0; i < ALL_PLAYERS.length; i += 5) {
    const us = ALL_PLAYERS.slice(i, i + 5);
    const them = us.map(({ id, cn, pos }, k) => ({ id:'o' + k, sourceId:id, cn, pos }));
    game.update({ us, them });
    us.forEach((p,k) => {
      const b = game.state.players.get('us:' + p.id).body;
      const wear = game.state.players.get('us:' + p.id).style;
      assert.deepEqual(wear,game.state.players.get('them:o' + k).style,p.id + ' 对手穿戴一致');
      assert.deepEqual(lookOf({id:p.id}).style,lookOf(p).style,p.id + ' 精简名单保留时期穿戴');
      assert.ok(['high','mid','low'].includes(wear.shoeCut) && wear.sockHeight >= 7 && wear.sockHeight <= 16,p.id);
      assert.ok(Object.values(b).every(v => Number.isFinite(v) && v > 0), p.id);
      assert.deepEqual(b, game.state.players.get('them:o' + k).body, p.id + ' 对手体型一致');
      const id = p.personId || p.id;
      if (bodies.has(id)) assert.deepEqual(b, bodies.get(id), p.id + ' 时期体型一致');
      bodies.set(id, b);
    });
  }
  assert.equal(bodies.size, POOL.length);
  const ai = bodies.get('p105'), lebron = bodies.get('p099');
  const shaq = bodies.get('p075'), wemby = bodies.get('p184');
  assert.ok(ai.hs < lebron.hs && lebron.hs < shaq.hs && shaq.hs < wemby.hs);
  for (const key of ['shoulderW','hipW','armW','legW','neckW']) {
    assert.ok(ai[key] < lebron[key] && wemby[key] < shaq[key], key);
  }
  assert.ok(bodies.get('p112').armW > bodies.get('p129').armW, '霍华德上臂更粗');
  assert.ok(bodies.get('p112').hipW < bodies.get('p129').hipW, '约基奇腰胯更宽');
  assert.ok(wemby.upper + wemby.fore > shaq.upper + shaq.fore, '修长体型有更长的手臂');
  for (const [id, b] of bodies) {
    assert.ok(Math.abs(b.thigh + b.shin + b.torso - 76) < 1e-6, id + ' 调腿长不改变总身高');
    const stand = poseIdle(0,0,b);
    for (let t=0; t<6000; t+=250) {
      const j = jointsOf(poseIdle(t,0,b),b);
      for (const side of ['L','R']) {
        const [x,y] = j['an'+side];
        assert.ok(Math.abs(x-stand['foot'+side][0]) < .001 && Math.abs(y+3) < .001, id + ' 待机时脚掌固定贴地');
      }
      assert.ok(j.haL[0] < j.hpL[0] && j.haR[0] > j.hpR[0], id + ' 放松时双手落在髋外');
    }
    for (const stride of [1, 1.5]) for (let i = 0; i < 32; i++) {
      const p = poseRun(i * Math.PI / 16, 0, 1, b.shoulderW, stride);
      const j = jointsOf(p, b);
      for (const side of ['L','R']) {
        const [x,y] = j['an'+side], toe = p['toe'+side];
        const sole = y + 3 * Math.cos(toe) + Math.max(-5 * Math.sin(toe), 10 * Math.sin(toe));
        assert.ok(sole < .001, id + ' 鞋底不穿地');
        if (p['foot'+side][1] >= -3.001) {
          assert.ok(sole > -.001 && Math.abs(x - p['foot'+side][0]) < .001, id + ' 支撑脚贴地');
        }
      }
    }
  }
}
console.log('✓ 实战体型、时期卡及对手映射');

{
  const wear = id => lookOf({id}).style;
  const outfits = new Map();
  for (const {id,personId} of ALL_PLAYERS) {
    if (!outfits.has(personId)) outfits.set(personId,new Set());
    const s = wear(id);
    const outfit = JSON.stringify([s.shoulder,s.sockHeight,s.shoeCut,s.shoe,s.sock,s.wrist,s.elbow,s.knee,s.sleeve,s.tights]);
    assert.ok(!outfits.get(personId).has(outfit),id + ' 与同一球员其他时期的造型重复');
    outfits.get(personId).add(outfit);
  }
  assert.deepEqual(['p100-rookie','p100','p100-lakers09'].map(id=>wear(id).shoeCut),['high','mid','low']);
  assert.ok(wear('p027').classic && wear('p027').sockHeight > wear('p105').sockHeight);
  assert.ok(wear('p075-magic95').shoulder < wear('p075').shoulder);
  assert.ok(!wear('p105-rookie').sleeve && wear('p105').sleeve && wear('p105').sleeveArm === 'L');
  assert.ok(wear('p099-lakers20').tights && !wear('p099').tights);
  assert.equal(wear('p074-veteran').knee,'both');
}
console.log('✓ 球员时期穿戴、肩臂轮廓和护具侧别');

for (const side of ['us', 'them']) {
  const { state, shoot, tick, player } = court();
  const by = side === 'us' ? 'a4' : 'b4';
  const finish = [side === 'us' ? 560 : 80, 190];
  [player(by).x, player(by).y] = finish;
  shoot({ side, by, made:true, pts:2, finish });
  for (let i = 0; i < 600 && !state.shot?.from; i++) tick();
  assert.equal(state.shot?.kind, 'dunk');
  const r = player(by), j = jointsOf(r.pose, r.body);
  const palm = r.y + j.haR[1] * .62 * r.body.hs;
  assert.ok(Math.abs(palm - state.shot.to[1]) < 4, side + ' 离手时掌心应靠近篮筐 ' + palm);
}
console.log('✓ 双向扣篮手掌高度');

// 走实际回合时钟与姿势混合，检查起跳、离手和落地，而非只看关键帧。
for (const hz of [30, 60, 120]) for (const kind of ['jump', 'layup', 'dunk', 'block']) {
  const { state, shoot, tick, player } = court(hz);
  const block = kind === 'block', rim = kind === 'layup' || kind === 'dunk';
  const r = player(block ? 'b0' : 'a4');
  const finish = rim ? [560, 190] : undefined;
  if (rim) [r.x, r.y] = finish;
  shoot({ side: 'us', by: 'a4', pts: rim ? 2 : 3, finish, made: kind === 'dunk',
    blocked: block, blocker: block ? 'b0' : undefined, endPeriod: true });
  const label = kind + ' ' + hz + ' Hz';
  let loaded = false, released = false, landed = false;
  for (let i = 0; i < hz * 6; i++) {
    tick();
    if (!(block ? r.contesting : r.shooting)) continue;
    const k = block ? (time - r.contestStart) / r.contestDur : (time - r.shootStart) / r.shootDur;
    if (k < 0) continue;
    const p = r.pose, j = jointsOf(p, r.body);
    assert.ok(p.jump >= 0 && j.anL[1] <= -3 + 1e-6 && j.anR[1] <= -3 + 1e-6, label + ' 起跳不穿地');
    if (k < 0.3 && p.hipY > -42 && p.jump < 1) loaded = true;
    if (!released && !block && state.shot?.from) {
      assert.equal(state.shot.kind, kind);
      const [x, y] = state.shot.from;
      const dx = x - r.x - (j.haR[0] - 1) * .62 * r.body.ws * r.dir;
      const dy = y - r.y - (j.haR[1] - 4) * .62 * r.body.hs;
      assert.ok(Math.hypot(dx, dy) < 4, label + ' 球路起点在手边');
      if (kind === 'layup') assert.ok(j.knR[1] < j.knL[1] - 6, '右手上篮提右膝');
      if (kind === 'dunk') assert.ok(j.anL[0] < j.hpL[0] - 10, '扣篮后收脚');
      released = true;
    }
    if (block && state.loose && r.blockPalm && p.jump > 10) released = true;
    if (k > 0.89 && p.hipY > -42 && Math.min(j.anL[1], j.anR[1]) > -4) {
      landed = true;
      break;
    }
  }
  assert.ok(loaded && released && landed, label + ' 蓄力、腾空触球、落地屈膝');
}
console.log('✓ 跳投、上篮、扣篮和封盖在 30 / 60 / 120 Hz 下动作完整');

for (const side of ['us', 'them']) {
  const { player, state, shoot, tick } = court();
  const dir = side === 'us' ? 1 : -1;
  const a = player(dir > 0 ? 'a4' : 'b4'), b = player(dir > 0 ? 'b4' : 'a4');
  const finish = [320 + dir * 184, 190];
  [a.x, a.y] = finish;
  b.x = a.x + dir * 30; b.y = 193;
  shoot({ side, by: a.id, pts: 2, made: false, finish, seq: { off: 'paint' } });
  let protectedBall = false, pivot = false;
  for (let i = 0; i < 300 && !state.shot?.from; i++) {
    tick();
    if (!a.shooting) continue;
    const k = (time - a.shootStart) / a.shootDur;
    if (k > 0.06 && k < 0.12 && b.postGuard && b.pose.hipY > -42 && (state.ball.x - a.x) * dir < -6) protectedBall = true;
    if (k > 0.16 && k < 0.2 && a.pose.footL[1] < -6 && Math.abs(a.pose.footR[1] + 3) < 0.1) pivot = true;
  }
  assert.ok(protectedBall && pivot && state.shot?.from, side + ' 背打护球、贴防、抬脚转身后出手');
}

for (const hz of [30, 60, 120]) for (const offensive of [false, true]) {
  const { player, state, shoot, tick } = court(hz);
  const r = player(offensive ? 'a3' : 'b4'), other = player(offensive ? 'b3' : 'a3');
  Object.assign(r, { x: 550, tx: 550, y: 190, ty: 190 });
  Object.assign(other, { x: 519, tx: 519, y: 193, ty: 193 });
  r.action.rebSecondJump = offensive ? 1 : 0;
  shoot({ by: 'a1', side: 'us', made: false, pts: 3, finish: [361, 209],
    rebounder: offensive ? null : r.id, offensiveBoard: offensive ? r.id : null });
  let boxed = false, jumps = 0, airborne = false, caught = false, tucked = false;
  for (let i = 0; i < hz * 8; i++) {
    tick();
    if (r.boxOut > 0.5 && other.boxOut < -0.5 && r.pose.hipY > -42) boxed = true;
    if (!r.rebStart) { if (caught) break; continue; }
    if (r.pose.jump > 4 && !airborne) jumps++;
    airborne = r.pose.jump > 4;
    if (!r.hasBall) continue;
    assert.equal(state.ballHolder, r.id);
    const j = jointsOf(r.pose, r.body);
    const x = r.x + ((j.haL[0] + j.haR[0]) / 2 - 1) * .62 * r.body.ws * r.dir;
    const y = r.y + ((j.haL[1] + j.haR[1]) / 2 - 4) * .62 * r.body.hs;
    assert.ok(Math.hypot(state.ball.x - x, state.ball.y - y) < 1, '摘板后球贴合双手');
    caught = true;
    if (r.pose.jump < 4 && r.y - y < 50) tucked = true;
  }
  assert.equal(jumps, offensive ? 2 : 1, hz + ' Hz 连续起跳次数');
  assert.ok(boxed && caught && tucked && !r.boxOut, hz + ' Hz 内外侧卡位、指定人收板和落地护球');
}

for (const height of [16, 89, 115]) {
  const { player, tick, state, shoot } = court();
  const r = player('b4');
  r.action.rebSecondJump = 1;
  shoot({ by: 'a1', side: 'us', made: false, pts: 3, finish: [361, 209], rebounder: 'b4' });
  for (let i = 0; i < 500 && !state.loose; i++) tick();
  const ball = state.loose;
  Object.assign(ball, { x: 550, vx: 0, vy: 220, y: ball.floorY - height });
  Object.assign(r, { x: 550, y: ball.floorY + 4, vx: 0, vy: 0 });
  state.ball = { x: ball.x, y: ball.y };
  let up = false, jumps = 0;
  for (let i = 0; i < 27; i++) {
    tick();
    if (!up && r.pose.jump > 4) jumps++;
    up = r.pose.jump > 4;
    if (i === 3 && height === 16) assert.ok(r.pose.hipY > -43 && r.pose.handR[1] > -45, '低球屈膝伸手捡起');
    if (i === 5 && height > 80) assert.ok(r.y - state.ball.y > 70, '晚到抢板时不能先把球拉到腰间');
  }
  assert.equal(jumps, height === 16 ? 0 : 1, '低球不起跳，晚到不重复起跳');
}

{
  const { player, state, tick } = court();
  const a = player('a3'), b = player('b3');
  for (const r of state.players.values()) {
    r.y = r.ty = 100;
    r.x = r.tx = (r.side === 'us' ? 100 : 400) + Number(r.id[1]) * 40;
  }
  Object.assign(a, { x: 310, y: 210, tx: 385, ty: 210, vx: 50, vy: 0 });
  Object.assign(b, { x: 334, y: 210, tx: 250, ty: 210, vx: -50, vy: 0 });
  tick();
  assert.ok(a.impact < -0.5 && b.impact > 0.5, '正面碰撞向相反方向缓冲');
  for (const r of [a, b]) { r.tx = r.x - 20 * Math.sign(r.vx); r.vx = r.vy = 0; }
  for (let i = 0; i < 50; i++) tick();
  assert.ok(!a.impact && !b.impact, '分开后恢复平衡');
}
console.log('✓ 双向背打、碰撞缓冲、卡位与前后场篮板');

{
  const seen = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const run = newRun({ seed });
    const ids = ['p127','p074','p099','p062','p025','p082','p047','p114'];
    run.roster = ids.map(id => ({ ...POOL.find(p => p.id === id) }));
    // 此处验四位球员的招牌都能进入转播，不是验自动选首发。让他们真的首发。
    run.lineup = { starters: ids.slice(0, 5), bench: ids.slice(5) };
    const opponent = makeOpponent(LEGEND_TEAMS[seed % LEGEND_TEAMS.length], POOL, seed * 19);
    const game = simulateFull(createGame({ run, profile: teamProfile(run), opponent, seed }));
    for (const e of game.highlightEvents) {
      if (e.sig === '平行救球') assert.equal(e.offensiveBoard, 'p062');
      if (e.sig) seen.add(e.sig);
    }
  }
  for (const name of ['平行救球', '追身大帽', '超远三分', '天勾']) assert.ok(seen.has(name), name + '进入转播');
}

for (const side of ['us', 'them']) {
  const by = side === 'us' ? 'a0' : 'b0';
  const saver = side === 'us' ? 'a3' : 'b3';
  for (const sig of ['平行救球', '超远三分', 'Logo Shot', '打板中投', '金鸡独立', '死亡之扣', '霸王步']) {
    const { shoot, tick, state, player } = court(30);
    const save = sig === '平行救球';
    const deep = ['超远三分', 'Logo Shot'].includes(sig);
    shoot({ side, by, sig, pts: deep ? 3 : 2, made: !save, offensiveBoard: save ? saver : null });
    let shown = false;
    for (let i = 0; i < 360; i++) {
      tick();
      if (state.ball) assert.ok(Number.isFinite(state.ball.x + state.ball.y), sig);
      if (save) shown ||= Math.abs(player(saver).pose.rot) > 1.4 && state.ball?.groundY > 336;
      else if (deep) shown ||= state.shot?.from && Math.abs(state.shot.from[0] - 320) < 42 && state.shot.rise > 70;
      else if (sig === '打板中投') shown ||= state.shot?.kind === 'jump' && Math.abs(state.ball?.x - 320) > 270;
      else if (sig === '金鸡独立') shown ||= player(by).pose.lean < -0.22 && player(by).pose.footR[1] < -20;
      else shown ||= state.shot?.kind === 'dunk' && state.shot.from;
      if (shown) break;
    }
    assert.ok(shown, side + ' ' + sig);
  }
}
console.log('✓ 招牌技事件、镜像出手、打板和飞身救球');

// 同一出手点、同一防守阵型。用实际球场时钟采样，避免只检查参数表。
function sampleShot(id, ft = false, sig = null) {
  const { state, player, tick, shoot, update } = court();
  const p = POOL.find(p => p.id === id);
  update({ us: state.us.map(r => r.id === 'a1' ? { ...p, id: 'a1', personId: id } : r), them: state.them });
  const r = player('a1');
  shoot({ by: 'a1', side: 'us', made: true, pts: ft ? 1 : 3, ft, sig, endPeriod: true });
  for (let i = 0; i < 400; i++) {
    tick();
    if (state.shot?.from) return { dur: r.shootDur, rise: state.shot.rise, hand: r.pose.handR[1] };
  }
  assert.fail(id + ' 出手超时');
}
{
  const fast = sampleShot('p127'), heavy = sampleShot('p075');
  assert.ok(fast.dur < heavy.dur && fast.rise > heavy.rise);
  assert.equal(sampleShot('p127', false, '超远三分').dur, 840, '专属演出优先');
  const barry = sampleShot('p008', true), curry = sampleShot('p127', true), shaq = sampleShot('p075', true);
  assert.ok(curry.dur < shaq.dur && curry.rise > shaq.rise, '罚球速度和弧线分人');
  assert.ok(barry.hand > -72 && curry.hand < -80 && shaq.hand < -80, '低手罚球仅用于巴里');
  assert.ok(sampleShot('p008').hand < -80, '巴里普通出手仍是跳投');
}
for (const id of ['p127', 'p184']) {
  const { state, player, tick, shoot, update } = court();
  const p = POOL.find(p => p.id === id);
  update({ us: state.us, them: state.them.map(r => r.id === 'b0' ? { ...p, id: 'b0', personId: id } : r) });
  const blocker = player('b0');
  shoot({ by: 'a1', side: 'us', made: false, blocked: true, blocker: blocker.id, pts: 2, endPeriod: true });
  for (let i = 0; i < 400 && !state.loose; i++) tick();
  assert.ok(state.loose && blocker.blockPalm, '普通盖帽使用本回合指定的封盖人');
  assert.ok(Math.hypot(state.loose.x - blocker.blockPalm[0], state.loose.y - blocker.blockPalm[1]) < 1, '触球点对准手掌');
}

// 第三批：回合导演实际跑到落地。按球路、步幅和姿态检查，不能只有横幅。
for (const id of ['p002','p048','p004','p026','p003','p051','p027','p077','p052',
  'p076','p130','p053','p106','p050','p078','p057','p054','p133']) {
  const { name: sig, key } = SIGNATURES[id];
  const { state, tick, player, directSeq } = court(30);
  const pass = ['p004','p053','p078'].includes(id);
  const steal = id === 'p077', block = id === 'p076';
  const owner = player(steal || block ? 'b3' : pass ? 'a3' : 'a1');
  owner.p.personId = id;
  const seq = { side: 'us', handler: 'a1', shooter: 'a1', sig, endPeriod: true,
    stealerId: steal ? 'b3' : null, steps: steal ? [{ type: 'to', by: 'a1' }] : [] };
  directSeq(seq, steal ? null : { side: 'us', by: 'a1', pts: ['p048','p003'].includes(id) ? 3 : 2,
    sig, made: !block, blocked: block, sigDefender: block ? 'b3' : null, endPeriod: true }, { quick: true });
  let shown = false, jumps = 0, up = false, low = 360, high = 0, screened = false;
  for (let i = 0; i < 450; i++) {
    tick();
    const s = state.shot, p = owner.pose, b = state.ball;
    const pick = state.director?.passPending;
    if (pick?.to.screening && Math.hypot(pick.to.x - pick.from.x, pick.to.y - pick.from.y) < 45) screened = true;
    if (b) assert.ok(Number.isFinite(b.x + b.y), sig);
    if (s && !s.from) {
      low = Math.min(low, owner.y);
      high = Math.max(high, owner.y);
      if (!up && p.jump > 14) jumps++;
      up = p.jump > 14;
    }
    if (state.pass?.motion === key && state.pass.from === owner) {
      if (id === 'p053') shown ||= state.pass.t > 0.4 && b.groundY - b.y < 10;
      if (id === 'p078') shown ||= state.pass.to.x - owner.x > 260 && b.y < 100;
      if (id === 'p004') shown ||= p.lookAway && p.hipX > 4;
    }
    if (steal) shown ||= state.ballHolder === owner.id && owner.x < 320;
    if (block) shown ||= state.loose?.reaction?.actor === owner && p.handR[1] < -73;
    if (id === 'p054') shown ||= state.loose?.reaction?.actor === owner;
    if (s?.from) {
      assert.equal(s.by, 'a1', sig + '保留出手人');
      if (id === 'p002') shown ||= s.rise < 10 && !s.glass;
      if (id === 'p048') shown ||= s.releaseAt - owner.shootStart > 760;
      if (id === 'p026') shown ||= s.kind === 'dunk' && Math.abs(s.origin[0] - 492) < 8 && owner.x > 555;
      if (id === 'p003') shown ||= s.rise > 70;
      if (id === 'p051') shown ||= s.kind === 'dunk' && owner.x - s.origin[0] > 68;
      if (id === 'p027') shown ||= jumps === 2;
      if (id === 'p052') shown ||= s.origin[0] < 320 && owner.x > 520;
      if (id === 'p130') shown ||= high - low > 46 && owner.x - s.origin[0] > 200;
      if (id === 'p106') shown ||= s.rise > 35 && p.footL[1] < -17;
      if (id === 'p050') shown ||= high - low > 28;
      if (id === 'p057') shown ||= jumps === 2 && high - low > 12;
      if (id === 'p133') shown ||= s.kind === 'jump' && high - low > 27 && owner.x < 510;
    }
    if (!state.director && !s && !state.transition && !state.loose && !state.queue.length) break;
  }
  assert.ok(shown, sig + '专属动作');
  if (id === 'p053' || id === 'p051') assert.ok(screened, sig + '传球前先掩护');
  assert.ok(!state.director && !state.shot && !state.transition && !state.loose && !state.queue.length, sig + '收尾');
}
// 犯规回合的第一段只演动作，罚球才显示原本的得分结果。
{
  const { state, tick, directSeq } = court(30);
  const sig = SIGNATURES.p026.name;
  directSeq({ side: 'them', handler: 'b2', shooter: 'b2', steps: [], sig },
    { side: 'them', by: 'b2', sig, ft: true, pts: 1, made: true, endPeriod: true }, { quick: true });
  const shots = new Set();
  for (let i = 0; i < 300; i++) {
    tick();
    if (state.shot) shots.add(state.shot);
  }
  assert.deepEqual([...shots].map(s => [s.kind, !!s.foul, s.made, s.by]),
    [['dunk', true, false, 'b2'], ['jump', false, true, 'b2']]);
  assert.equal([...shots][1].pts, 1);
}
console.log('✓ 第三批 18 种招牌技逐条完成');

for (const sig of ['不看人传球', '约老师', '手套', '追梦指挥', '摇手指', '大本钟', '追身大帽']) {
  const { directSeq, tick, state, player, cancelPlay } = court(30);
  const pass = ['不看人传球', '约老师'].includes(sig);
  const steal = ['手套', '追梦指挥'].includes(sig);
  const seq = { side: 'us', handler: 'a0', shooter: 'a1', sig, endPeriod: true,
    stealerId: steal ? 'b4' : null, steps: steal ? [{ type: 'pass', from: 'a0', to: 'a1' }, { type: 'to', by: 'a1' }] : [] };
  directSeq(seq, steal ? null : { side: 'us', by: 'a1', pts: 2, made: pass, sig, passerId: pass ? 'a3' : null,
    blocked: !pass, blocker: 'b4', sigDefender: pass ? null : 'b4', endPeriod: true }, { quick: true });
  let seen = false;
  for (let i = 0; i < 360; i++) {
    tick();
    if (pass && state.pass?.t > 0.3) {
      const p = player('a3');
      assert.equal(state.pass.from, p, '使用实际助攻人');
      seen ||= sig === '约老师' ? p.pose.handR[1] < -80 : Math.abs(p.pose.headDx) > 3;
    } else if (steal) seen ||= !!player('b4').steal;
    else if (sig === '追身大帽') seen ||= state.shot?.from && state.shot.def === player('b4') && state.shot.to[0] > 584;
    else if (state.loose) {
      const p = player('b4').pose;
      seen ||= sig === '摇手指' ? p.finger != null : p.handL[0] < -35 && p.handR[0] > 35;
    }
    if (seen) break;
  }
  assert.ok(seen, sig + '由事件指定球员完成');
  cancelPlay();
  tick();
  assert.ok(!state.pass && !player('b4').reaction && !player('b4').steal, '跳过后清除招牌动作');
}

{
  const { state, tick, update, directSeq, player } = court(30);
  const steps = [{ type: 'screen', by: 'a4', for: 'a1' }, { type: 'pass', from: 'a0', to: 'a1' }];
  directSeq({ side: 'us', off: 'three', def: 'man', handler: 'a0', shooter: 'a1', steps },
    { side: 'us', by: 'a1', pts: 3, made: true });
  for (let i = 0; i < 30; i++) tick();
  const replace = (list, id, next) => list.map(p => p.id === id ? { ...p, id: next } : p);
  const us = replace(state.us, 'a4', 'a5');
  update({ us, them: state.them });
  update({ us: replace(us, 'a1', 'a6'), them: state.them });
  let shot;
  for (let i = 0; i < 500; i++) {
    tick();
    if (state.shot) shot = state.shot.key;
    if (shot && !state.shot && !state.loose && !state.transition) break;
  }
  assert.equal(shot, 'us:a1', '回合中换下掩护人和射手，当前回合仍由原射手完成');
  assert.ok(player('a5') && player('a6') && !player('a4') && !player('a1'), '落地后应用最后一次换人');
}
console.log('✓ 临场回合中连续换人');

{
  const { setCenter, state } = court();
  assert.equal(state.center, null, '默认没有中圈队标');
  setCenter({ home: true, us: { abbr: 'MAM', name: '西雅图猛犸' }, them: { abbr: 'CHI', name: '96 公牛' } });
  assert.equal(state.center.home, true, '中圈队标记住主客场');
  assert.equal(state.center.us.abbr, 'MAM', '主场放我方队标');
  setCenter({ home: false, us: { abbr: 'MAM', name: '西雅图猛犸' }, them: { abbr: 'CHI', name: '96 公牛' } });
  assert.equal(state.center.home, false, '客场换对手队标');
}
console.log('✓ 中圈队标主客场');

function travel(hz) {
  const { player, tick } = court(hz);
  const center = player('a0');
  const start = center.x;
  for (let i = 0; i < hz; i++) tick();
  return center.x - start;
}
const slow = travel(30);
const fast = travel(120);
console.log('1 秒位移 30 / 120 Hz', slow.toFixed(2), fast.toFixed(2));
assert.ok(slow > 35 && Math.abs(slow - fast) < 2, '跑速不随刷新率翻倍');

for (const hz of [30, 60, 120]) {
  const { player, tick, state } = court(hz);
  const pg = player('a0');
  const contacts = [];
  let floor = false;
  let sawMove = false;
  for (let i = 0; i < 4 * hz; i++) {
    tick();
    if (pg.move) {
      sawMove = true;
      assert.ok(Number.isInteger(pg.move.from), hz + ' Hz 花式从整拍开始');
    }
    const ball = state.ball;
    assert.ok(ball && ball.y <= pg.y - 3, '运球不穿地');
    if (pg.y - ball.y < 6) floor = true;
    if (pg.y - ball.y > 26) contacts.push((ball.x - pg.x) * pg.dir);
  }
  assert.ok(sawMove && floor && Math.min(...contacts) < -6 && Math.max(...contacts) > 6, hz + ' Hz 推进中有花式、触地和换手');
}

{
  const { player, tick, state, directSeq } = court();
  directSeq({ side: 'us', off: 'balanced', handler: 'a0', shooter: 'a1',
    steps: [{ type: 'pass', from: 'a0', to: 'a1' }] });
  let last, passed = false;
  for (let i = 0; i < 400; i++) {
    tick();
    const b = state.ball;
    assert.ok(b, '传接球不断帧');
    if (last) assert.ok(Math.hypot(b.x - last.x, b.y - last.y) < 9, '传接球从手到手，球路连续');
    last = b;
    if (state.pass) passed = true;
    if (state.ballHolder === 'a1') {
      assert.ok(Math.abs(b.x - player('a1').x) < 18);
      break;
    }
  }
  assert.ok(passed && state.ballHolder === 'a1', '传球到指定接球人');
}
console.log('✓ 临场控球、换手与传接球');

// 同一套传接球到投篮落地，测量整段占用的真实时间。
function duration(rate) {
  const game = court();
  game.setPlaybackRate(rate);
  game.directSeq({ side: 'us', off: 'balanced', handler: 'a0', shooter: 'a1',
    steps: [{ type: 'pass', from: 'a0', to: 'a1' }] }, { side: 'us', by: 'a1', pts: 2, made: true });
  const s = game.state;
  while (s.director || s.pass || s.shot || s.loose || s.transition || s.queue.length) {
    game.tick();
    assert.ok(time < 30000);
  }
  return Math.round(time - 100);
}
const durations = [0.75, 1.25, 2.5].map(duration);
assert.ok(durations[0] > durations[1] * 1.4 && durations[1] > durations[2] * 1.7);
console.log('✓ 同一回合慢、中、快耗时（毫秒）', ...durations);

// 用真正的投篮、落筐和失误触发转换，不能让原进攻方捡回球。
for (const side of ['us', 'them']) {
  for (const kind of ['make', 'miss', 'to', 'buzzer', 'dunk']) {
    const game = court(60, Array(5).fill('C'));
    const { state: s, tick } = game;
    const right = side === 'them';
    const by = right ? 'b0' : 'a0';
    const next = right ? 'us' : 'them';
    const forward = x => right ? x : 640 - x;
    const reb = right ? 'a3' : 'b3';
    game.directSeq({ side, handler: by, shooter: by, off: kind === 'dunk' ? 'paint' : 'balanced',
      steps: kind === 'to' ? [{ type: 'to', by }] : [] },
      kind === 'to' ? null : { side, by, made: kind !== 'miss', pts: kind === 'dunk' ? 2 : 3, rebounder: reb, endPeriod: kind === 'buzzer' });
    let start, passed = false, caught = false;
    const players = [...s.players.values()];
    for (let i = 0; i < 1200; i++) {
      tick();
      if (s.transition) {
        if (kind === 'dunk' && !start) {
          const rimGuard = players.find(r => r.side === next && r !== s.transition.pickup && r !== s.transition.guard);
          rimGuard.contesting = true;
          rimGuard.contestStart = s.lastFrame;
          rimGuard.contestDur = 180;
        }
        if (!start) {
          start = time;
          assert.equal(s.attackRight, right);
          assert.ok(players.filter(r => r.side === side).every(r => r.defending && forward(r.tx) > 320), '五人立即退防');
          assert.ok(players.filter(r => r.side === next && forward(r.tx) > 320).length >= 3, '两翼和中路先下');
          const x = players.map(r => r.x);
          game.setPaused(true); tick(); tick(); game.setPaused(false);
          assert.deepEqual(players.map(r => r.x), x);
        }
        assert.ok(s.ball, '转换期间篮球不消失');
        assert.ok(players.filter(r => r.side === next && forward(r.tx) > 320).length >= 3, '封盖落地后继续跟进');
        if (s.ballHolder === reb) caught = true;
        if (s.pass) {
          if (kind === 'make') assert.ok(forward(s.pass.from.x) < 24, '底线外发球');
          passed = true;
        }
        assert.ok(time - start < 8000, '不能卡住');
      }
      if (!s.transition && !s.director && !s.shot && !s.loose && !s.queue.length) break;
    }
    if (kind === 'buzzer') { assert.ok(!start); continue; }
    assert.ok(start && !s.transition, kind + ' 需要完成攻防转换');
    if (kind === 'make') assert.ok(passed);
    if (kind === 'miss') assert.ok(caught, '记录篮板的球员接到球');
    assert.ok(forward(s.players.get(next + ':' + s.ballHolder).x) > 320, '新持球人推进过半场');
  }
}
console.log('✓ 双向退防、底线发球、指定篮板、失误、过半场、暂停和节末');

{
  const { state } = court();
  const actions = new Set();
  for (const off of ['balanced', 'fast', 'three', 'iso', 'paint']) {
    for (let variant = 0; variant < 6; variant++) {
      const plan = createPlay({ side:'us', handler:'a0', off, variant, steps:[{type:'screen', by:'a4'}] },
        { by:'a1', pts:off === 'three' ? 3 : 2 }, [...state.players.values()], { x:584 }, 1);
      let holder = 'a0';
      plan.target({type:'setup'});
      for (const beat of plan.steps) {
        plan.target(beat);
        actions.add(beat.type);
        if (beat.type === 'pass') { assert.equal(beat.from, holder); holder = beat.to; }
      }
      assert.equal(holder, 'a1');
    }
  }
  for (const action of ['horns','give','backdoor','slip','trail','lift','flare']) assert.ok(actions.has(action), action);
}
console.log('✓ 七种跑位变化、传球链和最终出手人');
{
  const { state, tick, shoot } = court(30);
  shoot({side:'us', by:'a0', made:false, offensiveBoard:'a3', pts:2});
  let caught = false;
  for (let i = 0; i < 600; i++) {
    tick();
    if (state.transition?.kind === 'orb' && state.ballHolder === 'a3') caught = true;
    if (caught && !state.transition) break;
  }
  assert.ok(caught && !state.attackRight && !state.transition, '二次前板仍演出投失、抢球和下一攻');
}

// 两侧使用同一套人选与脚本，比较实际站位、球权和出手，而不依赖内部坐标表。
function runPlay(off, def, side = 'us', samePos = false, pace = 1) {
  const { player, tick, state, directSeq, setPace } = court(30, samePos ? Array(5).fill('C') : undefined);
  setPace(pace);
  if (off === 'paint' || samePos) state.shotNo = 1; // 覆盖从另一侧顺下和远侧投篮
  const us = side === 'us';
  const id = (i) => (us ? 'a' : 'b') + i;
  const attack = (i) => player(id(i));
  const guard = (i) => player((us ? 'b' : 'a') + i);
  const handler = id(0);
  const shooter = off === 'iso' || off === 'balanced' ? handler : id(1);
  const steps = {
    three: [{ type: 'screen', by: samePos ? handler : id(4), for: shooter }, { type: 'cut', by: id(2), weak: true }],
    paint: [{ type: 'screen', by: id(4), for: shooter }, { type: 'cut', by: id(2) }],
    balanced: [{ type: 'cut', by: id(2), weak: true }, { type: 'pass', from: handler, to: id(2) }],
    fast: [{ type: 'run', by: handler }, { type: 'run', by: id(2) }],
    iso: [{ type: 'clear', by: shooter }, { type: 'cut', by: id(2), weak: true }],
  }[off];
  if (shooter !== handler) steps.push({ type: 'pass', from: handler, to: shooter });
  const pts = off === 'three' ? 3 : 2;
  assert.ok(directSeq({ side, off, def, handler, shooter, steps }, { side, by: shooter, pts, made: off !== 'paint' }));
  let count = 0, lastPass = false, sent, shot, planted = 0;
  for (let i = 0; i < 600; i++) {
    tick();
    const actors = [...state.players.values()];
    for (const [n, a] of actors.entries()) {
      for (const b of actors.slice(n + 1)) {
        const gap = Math.hypot(a.x - b.x, (a.y - b.y) * 0.8);
        assert.ok(gap >= 21, `${off} 第 ${i} 帧 ${a.id} / ${b.id} 身体重叠，间距 ${gap}`);
      }
    }
    if (state.pass && !lastPass) {
      count++;
      sent = [0, 1, 2, 3, 4].map((j) => [attack(j), guard(j)].map((r) => [us ? r.tx : 640 - r.tx, r.ty]));
    }
    lastPass = !!state.pass;
    if (attack(4).screening && !attack(4).moving) planted++;
    if (state.director && time > 1200) {
      assert.ok([...state.players.values()].every(r => r.y * state.view.z + state.view.oy <= 360), '阵地进攻近侧跑动不裁脚');
    }
    if (state.shot) {
      assert.equal(state.shot.key, side + ':' + shooter);
      const r = player(shooter);
      if (state.shot.kind === 'layup' && time >= state.shot.releaseAt) {
        for (const d of state.players.values()) {
          if (d.side !== side) assert.ok(Math.hypot(r.x - d.x, r.y - d.y) > 18, '上篮起跳人和封盖人错开');
        }
      }
      shot = Math.hypot(r.x - (us ? 584 : 56), r.y - 190);
      assert.ok(r.y * state.view.z + state.view.oy < 358, '近侧出手时整个人都在画面里');
      if (pts === 3) {
        assert.ok([...state.players.values()].every(p => p.y * state.view.z + state.view.oy <= 360),
          '远侧三分出手时镜头也能容下近侧球员');
      }
      if (time < state.shot.releaseAt) assert.ok(state.ball, '起跳到出手之间不能丢球');
    }
    if (shot && !state.shot && !state.loose) break;
  }
  assert.ok(shot && time < 15100, off + ' 在临场等待时限内完成');
  return { count, sent, shot, planted };
}

// 跑动摆臂走 FK：肘保持在肩下，双手不过身体中线，左右反相。
{
  const { state, tick, directSeq, player } = court();
  directSeq({ side: 'us', off: 'fast', handler: 'a0', shooter: 'a1', steps: [] });
  let sawFk = false;
  for (let i = 0; i < 32; i++) {
    tick();
    const r = player('a1');
    if (i < 8 || !r.moving || r.exchange || state.shot) continue;
    const p = r.pose;
    assert.equal(runArmLayersActive(p), true, '跑动/慢跑时手臂层次一直启用');
    if (p.armFkL >= 0.9 && p.armFkR >= 0.9) sawFk = true;
    const middle = (p.handL[0] + p.handR[0]) / 2 - 28 * Math.sin(p.lean);
    assert.ok(Math.abs(middle - 5) < 0.1, '左右手的平均位置保持在肩前，不能一起甩到身后');
    assert.ok(p.handR[0] - p.handL[0] > 6, '跑动时双手不能交叉抱在胸前');
  }
  assert.ok(sawFk, '跑动摆臂切到 FK');
  for (const phase of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const a = runArmFk(phase);
    assert.equal(a.armFkL, 1); assert.equal(a.armFkR, 1);
    assert.ok((a.armForeL - a.armUpL) > 0.45 && (a.armForeL - a.armUpL) < 1.55, '肘保持自然弯曲');
    assert.ok((a.armForeR - a.armUpR) > 0.45 && (a.armForeR - a.armUpR) < 1.55, '肘保持自然弯曲');
    const sl = [-12.5, -70]; const sr = [12.5, -70];
    const jl = fkArmJoint(sl, a.armUpL, a.armForeL);
    const jr = fkArmJoint(sr, a.armUpR, a.armForeR);
    assert.ok(jl.elbow[1] > sl[1] && jr.elbow[1] > sr[1], '手肘不能翻到肩膀上面');
    assert.ok(jl.hand[0] < sr[0] && jr.hand[0] > sl[0], '跑动摆臂不过身体中线');
  }
  {
    const fBack = runArmFk(Math.PI / 2);
    const jlBack = fkArmJoint([-12.5, -70], fBack.armUpL, fBack.armForeL);
    const jrFwd = fkArmJoint([12.5, -70], fBack.armUpR, fBack.armForeR);
    const fFwd = runArmFk(Math.PI * 1.5);
    const jlFwd = fkArmJoint([-12.5, -70], fFwd.armUpL, fFwd.armForeL);
    const jrBack = fkArmJoint([12.5, -70], fFwd.armUpR, fFwd.armForeR);
  assert.ok(jlBack.hand[0] < 0 && jrFwd.hand[0] > 0, '后摆的手在本侧、前摆的外侧手仍在外侧');
  assert.ok(jlFwd.hand[0] > 0, '只有内侧手摆到身体另一侧');
  assert.ok(jrBack.hand[0] > 0, '外侧手不越过身体中线');
  assert.deepEqual(armLayers(1), { inner: 'R', outer: 'L' }, '镜像由画布完成，向右跑层次不能翻边');
  assert.deepEqual(armLayers(-1), { inner: 'R', outer: 'L' }, '向左跑层次一致');
  assert.equal(runArmLayersActive({ runPose: 1 }), true, '跑动/慢跑/运球推进时分前后层次');
  assert.equal(runArmLayersActive({ runPose: 0 }), false, '防守、传球、投篮等双手留在身体前层');
}
  const f1 = runArmFk(Math.PI / 2); const f2 = runArmFk(Math.PI * 1.5);
  assert.ok(f1.armUpL < 0 && f1.armUpR > 0 && f2.armUpL > 0 && f2.armUpR < 0, '左右臂反相摆动');
  const legL = runCycle(Math.PI / 2, 1); const armL = runArmFk(Math.PI / 2, 1);
  const legR = runCycle(Math.PI * 1.5, 1); const armR = runArmFk(Math.PI * 1.5, 1);
  assert.ok(legL.footL[0] > legL.footR[0] && armL.armUpR > armL.armUpL, '左脚在前时右手在前');
  assert.ok(legR.footR[0] > legR.footL[0] && armR.armUpL > armR.armUpR, '右脚在前时左手在前');
}

// 长距离跑动要跨大步、大摆臂；临近目标或贴身防守收回碎步，步幅与步频同步。
{
  assert.equal(runStrideScale(90, 46, true), 1, '贴身防守保持碎步');
  assert.ok(runStrideScale(90, 46) >= 1.45, '远距离奔跑跨大步');
  assert.ok(runStrideScale(18, 46) < 1.12, '临近目标收回碎步');
  assert.ok(runStrideScale(90, 21) < 1.12, '慢速移动不拖大步');
  const base = runCycle(Math.PI / 2, 1, 1);
  const long = runCycle(Math.PI / 2, 1, 1.5);
  assert.ok((long.footL[0] - long.footR[0]) > (base.footL[0] - base.footR[0]) + 8, '长跑步幅明显更大');
  assert.ok(long.bob > base.bob, '长跑身体起伏更大');
  const armBase = runArmFk(Math.PI / 2, 1, 1);
  const armLong = runArmFk(Math.PI / 2, 1, 1.5);
  assert.ok((armLong.armUpR - armLong.armUpL) > (armBase.armUpR - armBase.armUpL) + 0.3, '长跑摆臂更大');
  const g1 = gaitForDistance(30, 1, 1);
  const g15 = gaitForDistance(30, 1, 1.5);
  assert.ok(Math.abs(g15 * 1.5 - g1) < 1e-9, '步幅放大后步频按比例放慢，脚不滑');
  for (const scale of [1, 1.5]) {
    for (const [foot, phase] of [['footR', 0], ['footL', Math.PI]]) {
      const start = runCycle(phase - Math.PI / 2, 1, scale)[foot][0];
      for (let i = 1; i <= 16; i++) {
        const x = runCycle(phase + (i / 16 - 0.5) * Math.PI, 1, scale)[foot][0];
        assert.ok(Math.abs(start - x - 30 * scale * i / 16) < 1e-6, foot + ' 支撑期不受另一条腿抬膝影响');
      }
    }
  }
}

// 小位移到位 / 防守碎步同样要推进步态，不能身体动了腿不动。
{
  const { tick, player } = court();
  const r = player('a1');
  tick();
  r.x = r.tx - 0.7; r.y = r.ty; r.vx = 0; r.vy = 0; r.gait = 0; r.moving = false;
  tick();
  assert.ok(r.gait > 0, '小位移也要累计步态');
  assert.equal(r.moving, true, '小位移到位后不能装成站住');
  assert.equal(runArmLayersActive(r.pose), true, '慢走/小位移也遵循手臂前后层次');
}

// 在空场单独观察换向、急停和回防，避免碰撞干扰落脚。
for (const hz of [30, 60, 120]) {
  const { state, tick, player } = court(hz);
  const r = player('a1');
  let x = 30;
  for (const other of state.players.values()) {
    x += 48;
    Object.assign(other, { x, tx: x, y: 105, ty: 105, vx: 0, vy: 0 });
  }
  Object.assign(r, { x: 300, tx: 460, y: 245, ty: 245, phase: 0, gait: 0 });
  const headX = () => jointsOf(r.pose, r.body).head[0] * r.dir;
  for (let i = 0; i < hz / 2; i++) tick();
  const before = headX();
  r.tx = 160;
  tick();
  assert.equal(r.dir, -1);
  assert.ok(Math.abs(headX() - before) < 165 / hz, '换向第一帧头肩不能直接翻到身体另一侧');
  for (let i = 1; i < hz / 2; i++) tick();
  assert.ok(headX() < 0, '转身后向新方向前倾');
  r.tx = r.x;
  const gait = r.gait;
  for (let i = 0; i < hz / 15; i++) tick();
  assert.ok(r.moving && r.pose.runPose < .3, '速度还在衰减时已经收脚');
  const crouch = r.pose.hipY;
  for (let i = 0; i < hz / 2; i++) tick();
  assert.equal(r.gait, gait, '急停不额外推进步态');
  assert.ok(r.pose.hipY < crouch - 1, '屈膝缓冲后起身');
  for (const foot of [r.pose.footL, r.pose.footR]) assert.ok(Math.abs(foot[1] + 3) < .01, '双脚落地');
  r.defending = true;
  r.tx = r.x + 9;
  for (let i = 0; i < Math.round(hz * .15); i++) tick();
  assert.ok(r.moving && !r.onBall && r.pose.armFkL < .1, '无球慢移时张手滑步');
  r.tx = 500;
  for (let i = 0; i < hz / 2; i++) tick();
  assert.ok(r.pose.armFkL > .9, '长距离回防恢复摆臂');
}
console.log('✓ 30 / 60 / 120 Hz 无球转向、急停落脚和防守滑步');

// 只有离持球人最近的防守人举手并面向持球人；无球防守双手放低。
{
  const { state, tick, player } = court();
  const place = (id, x, y) => {
    const r = player(id);
    r.x = x; r.y = y; r.tx = x; r.ty = y; r.vx = 0; r.vy = 0;
  };
  place('a0', 300, 190); place('a1', 200, 100); place('a2', 200, 220);
  place('a3', 400, 100); place('a4', 400, 260);
  place('b0', 340, 190); place('b1', 470, 110); place('b2', 470, 230);
  place('b3', 520, 170); place('b4', 520, 250);
  state.ballHolder = 'a0';
  for (let i = 0; i < 14; i++) tick();
  const defenders = [...state.players.values()].filter(r => r.side === 'them');
  assert.equal(defenders.filter(r => r.onBall).length, 1, '同时只有一个贴身防守人');
  const on = player('b0'); const off = player('b1');
  assert.ok(on.onBall && !off.onBall, '离持球人最近的防守人负责对位');
  assert.equal(on.dir, -1, '持球防守人面向持球人');
  assert.ok(on.pose.handR[1] < -65, '持球防守人举手封投');
  assert.equal(runArmLayersActive(on.pose), false, '防守站姿不把手藏到身后');
  assert.ok(off.pose.handL[1] > -55 && off.pose.handR[1] > -55, '无球防守人双手放低');
  const j = jointsOf(off.pose,off.body);
  assert.ok(j.haL[0] < j.elL[0] && j.haR[0] > j.elR[0], '无球防守向两侧伸手');
}

// 防守移动用短碎步：步频比跑动快，左右脚交替离地。
{
  assert.ok(Math.abs(defenseStepCycle(1).phase - 1.5) < 1e-9, '防守碎步按短步幅加快步频');
  let liftL = false; let liftR = false;
  for (let i = 0; i < 24; i++) {
    const c = defenseStepCycle(i * 0.22);
    if (c.footL[1] < -3.5) liftL = true;
    if (c.footR[1] < -3.5) liftR = true;
    assert.ok(Math.abs(c.footL[0]) <= 24.01 && Math.abs(c.footR[0]) <= 24.01, '防守碎步脚不甩开');
  }
  assert.ok(liftL && liftR, '防守碎步左右脚交替离地');
}
const right = runPlay('three', 'switch');
const left = runPlay('three', 'switch', 'them');
assert.ok(right.planted >= 4, '掩护人停稳，给队友绕过的时间');
assert.ok(right.sent.flat(2).every((n, i) => Math.abs(n - left.sent.flat(2)[i]) < 1), '左右半场战术镜像');
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const wing = right.sent[1][0];
assert.ok(gap(right.sent[4][1], wing) < gap(right.sent[1][1], wing), '换防后原内线防守人继续跟外弹射手');
assert.ok(right.shot > 142 && runPlay('paint', 'zone').shot < 80, '外线出手和顺下攻筐落点不同');
assert.equal(runPlay('balanced', 'man').count, 2, '转传后要回传给出手人');
assert.equal(runPlay('iso', 'double').count, 0, '拉开单打不强行传球');
runPlay('fast', 'press', 'them');
runPlay('three', 'switch', 'us', true, 1.6);
console.log('✓ 临场攻防、镜像、回传、同位置阵容与出手');

{
  for (const side of ['left', 'right']) {
    const tp = threePointLine(side);
    let sweep = tp.bottomAngle - tp.topAngle;
    if (tp.anticlockwise) {
      while (sweep > 0) sweep -= Math.PI * 2;
    } else {
      while (sweep < 0) sweep += Math.PI * 2;
    }
    for (let i = 0; i <= 24; i++) {
      const a = tp.topAngle + sweep * i / 24;
      const x = tp.hoop.x + Math.cos(a) * tp.radius;
      const y = tp.hoop.y + Math.sin(a) * tp.radius;
      assert.ok(x >= 32 && x <= 608 && y >= 72 && y <= 328, side + ' 三分弧在边线内');
    }
    const mid = tp.topAngle + sweep / 2;
    assert.ok(Math.sign(Math.cos(mid)) === (side === 'left' ? 1 : -1), side + ' 三分弧朝向场内');
    assert.ok(tp.topY >= 72 && tp.bottomY <= 328 && tp.topX > 32 && tp.topX < 608 && tp.bottomX > 32 && tp.bottomX < 608,
      side + ' 三分线直段和连接点都在场内');
  }
}
console.log('✓ 三分线完整留在边线内并朝向场内');

// 5v5 读防小剧场：按回合脚本选反应，被封盖不演；只改演出不改结果。
assert.equal(pickLiveDrama({ off: 'balanced', steps: [{ type: 'screen' }] }).reaction, 'bite', '挡拆 / 掩护照样吃晃');
assert.equal(pickLiveDrama({ off: 'iso', steps: [{ type: 'drive' }] }).reaction, 'stumble', '突破 / 单打晃开');
assert.equal(pickLiveDrama({ off: 'three', steps: [] }).reaction, 'frozen', '三分空位看呆');
assert.equal(pickLiveDrama({ off: 'three', steps: [] }, true), null, '被封盖不演防守吃晃');
console.log('✓ 5v5 读防小剧场按脚本触发');

// 新 5v5 战术库：每套都要能完整跑完、不重叠、不出界，球仍是原出手人投。
{
  const plays = Object.keys(PLAY_BOOK);
  const labels = new Set();
  for (const id of plays) {
    const pb = PLAY_BOOK[id];
    assert.ok(pb && pb.label && pb.setup && pb.finish, `缺少战术 ${id}`);
    assert.ok(pb.phases.length >= 4, `${id} 五段式不足四拍`);
    assert.ok(!labels.has(pb.label), `${pb.label} 重名`);
    labels.add(pb.label);
    for (const [readId, phases] of Object.entries(pb.reads || {})) {
      assert.ok(Array.isArray(phases) && phases.length >= 4, `${id} 读防分支 ${readId} 不足四拍`);
    }
    for (const readId of ['man', 'zone', 'press', 'switch', 'double']) {
      assert.ok(pb.reads && pb.reads[readId], `${id} 缺读防分支 ${readId}`);
    }
  }
  assert.ok(labels.size >= 30, '战术库至少 30 套');
  for (const [pi, play] of plays.entries()) {
    const { state, tick, directSeq } = court(30);
    // 让回合各不相同，覆盖同队射手/持球人/大个子的角色分配。
    const shooter = pi % 2 ? 'a0' : 'a1';
    assert.ok(directSeq({ side: 'us', off: pi % 3 ? 'three' : 'balanced', def: ['man', 'zone', 'press', 'switch', 'double'][pi % 5],
      handler: 'a0', shooter, play, steps: [] }, { side: 'us', by: shooter, pts: pi % 2 ? 3 : 2, made: true }),
    play + ' 能开场');
    let shot = false;
    let holderId = null;
    let seenFront = false;
    for (let i = 0; i < 700; i++) {
      tick();
      const actors = [...state.players.values()];
      for (const r of actors) {
        assert.ok(Number.isFinite(r.x) && Number.isFinite(r.y), play + ' 坐标有效');
        assert.ok(r.x >= 10 && r.x <= 630 && r.y >= 80 && r.y <= 330, play + ' 不出场');
      }
      for (let n = 0; n < actors.length; n++) {
        for (const b of actors.slice(n + 1)) {
          const gap = Math.hypot(actors[n].x - b.x, (actors[n].y - b.y) * 0.8);
          assert.ok(gap >= 16, `${play} 第 ${i} 帧 ${actors[n].id}/${b.id} 重叠 ${gap.toFixed(1)}`);
        }
      }
      if (state.ballHolder && !state.transition && !state.loose) {
        const holder = actors.find(r => r.id === state.ballHolder);
        if (holder) {
          if (state.ballHolder !== holderId) { holderId = state.ballHolder; seenFront = false; }
          const minX = state.attackRight ? 326 : 34;
          const maxX = state.attackRight ? 606 : 314;
          const inside = holder.x >= minX - 0.5 && holder.x <= maxX + 0.5;
          if (inside) seenFront = true;
          else assert.ok(!seenFront, play + ' 持球人进入前场后不能被顶过中线');
        }
      }
      if (state.shot) {
        shot = true;
        assert.equal(state.shot.key, 'us:' + shooter, play + ' 仍由原出手人完成');
      }
      if (shot && !state.shot && !state.loose) break;
    }
    assert.ok(shot, play + ' 能跑完并出手');
  }
}
console.log('✓ 三十套 5v5 战术脚本与读防分支都能跑完且不重叠');

// 战术拍长跟人的速度走：同一套战术，全后卫阵容应该比全中锋阵容先跑完。
{
  function runPlay(positions) {
    const game = court(60, positions);
    game.directSeq({ side: 'us', off: 'three', def: 'man', handler: 'a0', shooter: 'a1',
      play: 'spain', steps: [] }, { side: 'us', by: 'a1', pts: 2, made: true });
    let ticks = 0;
    let last = null;
    let beatStart = 0;
    const spans = [];
    for (let i = 0; i < 900 && !game.state.shot; i++) {
      const d = game.state.director;
      if (d && d.curBeat && d.curBeat !== last) {
        if (last) spans.push(Math.round(time - beatStart));
        last = d.curBeat;
        beatStart = time;
      }
      game.tick();
      ticks++;
    }
    return { ticks, spans, shot: !!game.state.shot };
  }
  const fast = runPlay(Array(5).fill('PG'));
  const slow = runPlay(Array(5).fill('C'));
  assert.ok(fast.shot !== false && slow.shot !== false, '速度测试的两套阵容都要跑完');
  assert.ok(fast.ticks > 60, '战术不能一瞬跳完');
  assert.ok(fast.ticks < slow.ticks * 0.9, `全后卫应比全中锋先跑完 (${fast.ticks} / ${slow.ticks} 帧)`);
  assert.ok(new Set(fast.spans).size > 1, '战术每拍时长不再固定');
}
console.log('✓ 战术拍长随球员速度变化');

// 碰撞保护：持球人不会被防守人推走，推挤只落到防守人身上。
{
  const holder = { x: 330, y: 190, side: 'us' };
  const guard = { x: 336, y: 190, side: 'them' };
  separatePlayers([holder, guard], { holder });
  assert.equal(holder.x, 330, '持球人在碰撞中不被推走');
  assert.equal(holder.y, 190, '持球人在碰撞中不被上下推走');
  assert.ok(Math.hypot(holder.x - guard.x, holder.y - guard.y) >= 23, '防守人被推离持球人');
}
console.log('✓ 持球人碰撞保护');

// 贴身防守人不能每帧来回抢：两个防守人距离接近时加滞回。
{
  const { state, tick, player } = court();
  const place = (id, x, y) => {
    const r = player(id);
    r.x = x; r.y = y; r.tx = x; r.ty = y; r.vx = 0; r.vy = 0;
  };
  place('a0', 300, 190); place('a1', 200, 100); place('a2', 200, 220);
  place('a3', 400, 100); place('a4', 400, 260);
  place('b0', 340, 190); place('b1', 470, 130); place('b2', 470, 230);
  place('b3', 520, 170); place('b4', 520, 250);
  state.ballHolder = 'a0';
  tick();
  assert.ok(player('b0').onBall, '最近防守人先贴上');
  const keep = () => {
    place('a0', 300, 190); place('b0', 400, 190); place('b1', 386, 190);
    place('b2', 470, 230); place('b3', 520, 170); place('b4', 520, 250);
  };
  keep();
  tick();
  assert.ok(player('b0').onBall && !player('b1').onBall, '冷却内不因小距离差换人');
  for (let i = 0; i < 18; i++) { keep(); tick(); }
  assert.ok(player('b1').onBall && !player('b0').onBall, '冷却结束且明显更近才换防');
  assert.equal([...state.players.values()].filter(r => r.onBall).length, 1, '贴身防守人始终只有一个');
}
console.log('✓ 贴身防守滞回，不来回抽搐');

// 快进后切场用短暂黑场遮住瞬移。
{
  const { state, tick, cutTo } = court();
  cutTo('them');
  assert.ok(state.cutFade > 0.5, '切到下一个画面先盖黑场');
  const before = state.cutFade;
  tick(); tick();
  assert.ok(state.cutFade < before, '黑场随后淡出');
}
console.log('✓ 快进后切场有黑场过渡');

// 5v5 普通回合同样会触发读防反应（只演出，不改结果）。
{
  const { state, tick, directSeq, player } = court(30);
  directSeq(
    { side: 'us', off: 'three', def: 'man', handler: 'a0', shooter: 'a1',
      steps: [{ type: 'screen', by: 'a4', for: 'a1' }] },
    { side: 'us', by: 'a1', pts: 3, made: true },
  );
  let sawShot = false;
  let sawDrama = false;
  for (let i = 0; i < 1800; i++) {
    tick();
    if (state.shot) {
      sawShot = true;
      const d = [...state.players.values()].find(r => r.drama);
      if (d) { sawDrama = true; assert.equal(d.drama.reaction, 'bite', '挡拆出手对应吃晃反应'); break; }
    }
    if (!state.director && !state.shot && !state.queue.length && !state.transition && !state.loose) break;
  }
  assert.ok(sawShot && sawDrama, '5v5 回合会演读防反应');
  const madeShots = state.shot?.made;
  if (sawShot) assert.equal(madeShots, true, '读防反应不改命中结果');
  assert.ok(player('a1'), '场上球员仍在');
}
console.log('✓ 5v5 回合读防反应真实触发');

// 速率档案：位置/属性决定速度，运球与快出手按场面变化。
{
  const fast = athleteProfile({ pos: 'PG', r: { phys: 95, play: 92, def: 88 } });
  const slow = athleteProfile({ pos: 'C', r: { phys: 40, play: 35, def: 40 } });
  assert.ok(fast.top > slow.top + 0.08, '后卫最高速明显快于慢大个');
  assert.ok(fast.accel > slow.accel, '后卫启动比大个快');
  assert.ok(fast.handle > slow.handle, '控球好的持球速度更高');
  assert.ok(fast.shuffle > slow.shuffle, '防守好的横移更快');
  assert.ok(dribbleCadence(0) < dribbleCadence(42), '推进越快运球节奏越快');
  assert.ok(dribbleCadence(42, 0.83, true) > dribbleCadence(42), '加速运球拍球更快');
  assert.ok(dribbleCadence(16, 0.92) > dribbleCadence(16, 0.8), '控球好的运球节奏更稳更快');
  assert.ok(quickShotFor(2, 150, 60), '空位两分直接起');
  assert.ok(!quickShotFor(2, 150, 30), '贴防不快起');
  assert.ok(quickShotFor(3, 170, 60), '空位三分直接起');
  assert.ok(!quickShotFor(3, 110, 60), '离三分线太近不按三分快起');
  assert.ok(!quickShotFor(3, 350, 60), '超远不直接快起');
}

// 两人卡位后目标相近：不能原地跑腿抽搐，位置与步态都要停稳。
{
  const { state, tick, player } = court();
  const place = (id, x, y, tx, ty) => {
    const r = player(id);
    r.x = x; r.y = y; r.tx = tx; r.ty = ty; r.vx = 0; r.vy = 0; r.gait = 0; r.moving = false;
  };
  place('a1', 300, 190, 342, 190);
  place('a2', 302, 190, 343, 190);
  for (const [id, x, y] of [['a0', 200, 100], ['a3', 200, 260], ['a4', 500, 120],
    ['b0', 520, 280], ['b1', 520, 300], ['b2', 500, 260], ['b3', 480, 140], ['b4', 540, 160]]) place(id, x, y, x, y);
  for (let i = 0; i < 240; i++) tick();
  const a1 = player('a1'); const a2 = player('a2');
  const gait0 = (a1.gait || 0) + (a2.gait || 0);
  const x1 = a1.x; const y1 = a1.y; const x2 = a2.x; const y2 = a2.y;
  let moving = false;
  for (let i = 0; i < 60; i++) {
    tick();
    if (a1.moving || a2.moving) moving = true;
  }
  assert.equal(moving, false, '两人卡位后不能原地疯狂跑动');
  assert.ok(Math.abs((a1.gait || 0) + (a2.gait || 0) - gait0) < 0.5, '卡位后步态不能继续推进');
  assert.ok(Math.hypot(a1.x - x1, a1.y - y1) < 2 && Math.hypot(a2.x - x2, a2.y - y2) < 2, '卡位后位置稳定');
  assert.ok(Math.hypot(a1.x - a2.x, (a1.y - a2.y) * 0.8) >= 21, '两人保持身体间距');
}

// 空位接球快速起跳；贴防仍走准备动作。
{
  const trial = (defX) => {
    const { state, tick, player, shoot } = court();
    const place = (id, x, y) => {
      const r = player(id);
      r.x = x; r.y = y; r.tx = x; r.ty = y; r.vx = 0; r.vy = 0;
    };
    place('a1', 460, 190);
    place('b0', defX, 190);
    for (const [id, x, y] of [['a0', 200, 100], ['a2', 200, 260], ['a3', 520, 280], ['a4', 480, 120],
      ['b1', 520, 300], ['b2', 480, 260], ['b3', 540, 140], ['b4', 540, 160]]) place(id, x, y);
    state.ballHolder = 'a1';
    shoot({ side: 'us', by: 'a1', pts: 2, made: true });
    for (let i = 0; i < 420 && !state.shot; i++) tick();
    return { shot: state.shot, shooter: player('a1') };
  };
  const open = trial(600);
  assert.ok(open.shot && open.shot.quick === true, '空位接球直接起');
  assert.ok(open.shooter.shootDur <= 850, '空位出手动作更快');
  const tight = trial(475);
  assert.ok(tight.shot && tight.shot.quick === false, '贴防不直接快起');
  assert.ok(tight.shooter.shootDur > 900, '贴防仍走完整准备动作');
}

console.log('✓ 速率档案、卡位防抽搐与空位快出手');

// 跨队目标重合时也不能原地互推：目标先拉开，位置和步态最终停稳。
{
  const { state, tick, player } = court();
  const place = (id, x, y, tx, ty) => {
    const r = player(id);
    r.x = x; r.y = y; r.tx = tx; r.ty = ty; r.vx = 0; r.vy = 0; r.gait = 0; r.moving = false;
  };
  place('a1', 380, 190, 420, 190);
  place('b1', 420, 190, 420, 190);
  for (const [id, x, y] of [['a0', 200, 100], ['a2', 200, 260], ['a3', 500, 120], ['a4', 500, 260],
    ['b0', 560, 100], ['b2', 560, 260], ['b3', 540, 140], ['b4', 540, 240]]) place(id, x, y, x, y);
  for (let i = 0; i < 300; i++) tick();
  const a = player('a1'); const b = player('b1');
  const ax = a.x; const bx = b.x; const gait = (a.gait || 0) + (b.gait || 0);
  for (let i = 0; i < 60; i++) tick();
  assert.ok(Math.hypot(a.x - b.x, (a.y - b.y) * 0.8) >= 21, '跨队两人保持身体间距');
  assert.equal(a.moving || b.moving, false, '跨队目标重合后不能原地抽搐');
  assert.ok(Math.abs(a.x - ax) < 2 && Math.abs(b.x - bx) < 2, '跨队目标不抖');
  assert.ok(Math.abs((a.gait || 0) + (b.gait || 0) - gait) < 0.5, '跨队卡位后步态停住');
  // 纯函数：同点两个目标分开，持球/出手目标保持不动
  const p = [
    { tx: 400, ty: 200, holding: false },
    { tx: 400, ty: 200, holding: false },
  ];
  spreadTargets(p, null, 28);
  assert.ok(Math.hypot(p[0].tx - p[1].tx, (p[0].ty - p[1].ty) * 0.8) >= 27.9, '同点目标自动拉开');
  const q = [
    { tx: 400, ty: 200, holding: true },
    { tx: 400, ty: 200, holding: false },
  ];
  spreadTargets(q, q[0], 28);
  assert.deepEqual([q[0].tx, q[0].ty], [400, 200], '持球目标不被挤走');
  assert.ok(Math.hypot(q[0].tx - q[1].tx, (q[0].ty - q[1].ty) * 0.8) >= 27.9, '对面让开持球目标');
}

// 同一列的前后排错开显示，世界坐标、持球位置和战术目标保持不变。
for (const tall of [false, true]) for (const hz of [30, 60, 120]) {
  const { state, player, tick, cancelPlay } = court(hz, undefined, { tall });
  const holder = player('a0'), front = player('b0');
  let x = 70;
  for (const r of state.players.values()) {
    const [px, py] = r === holder ? [490, 170] : r === front ? [490, 206] : [x += 44, 100];
    Object.assign(r, { x: px, y: py, tx: px, ty: py, vx: 0, vy: 0 });
  }
  let last = 0;
  for (let i = 0; i < hz / 2; i++) {
    tick();
    assert.ok(Math.abs(front.drawDx - last) <= 110 / hz + 1e-6, '错位速度不随刷新率突变');
    assert.equal(holder.drawDx, 0, '原地运球不挪动持球人');
    last = front.drawDx;
  }
  assert.deepEqual([front.x, front.y, front.tx, front.ty], [490, 206, 490, 206]);
  assert.ok(Math.abs(last) > (tall ? 20 : 16), '前排给持球人让出视线');
  const head = jointsOf(front.pose, front.body).head;
  assert.ok(Math.abs(front.headTop[0] - front.x - last - head[0] * .62 * front.body.ws * front.dir) < 1e-6, '名牌随画面中的头部移动');
  front.tx = front.x = 504;
  for (let i = 0; i < hz / 2; i++) tick();
  assert.ok(front.x + front.drawDx - holder.x >= 30, '前排错开时给持球人身侧的运球留出空间');
  front.tx = front.x = 550;
  for (let i = 0; i < hz; i++) tick();
  assert.ok(Math.abs(front.drawDx) < 0.1, '离开拥挤区后恢复正常显示');
  cancelPlay();
  assert.ok([...state.players.values()].every(r => r.drawDx === 0), '快进清掉上一回合的错位');
}
console.log('✓ 桌面和手机的前后排错位、持球位置及名牌对齐');

// 在同一个镜头中记录地面绘制，检查脚影跟随实际落点，离地时消失。
{
  const { state, player, tick } = court();
  const r = player('a1');
  let x = 30;
  for (const a of state.players.values()) {
    x += 48;
    Object.assign(a, { x, tx: x, y: 110, ty: 110, vx: 0, vy: 0 });
  }
  Object.assign(r, { x: 290, tx: 290, y: 240, ty: 240 });
  const contacts = [];
  ink.ellipse = (cx, cy, rx, ry) => {
    const v = state.view, s = .62 * v.z * 2;
    if (Math.abs(ry - 1.65 * s) < 1e-6 && Math.abs(cy - ((r.y * v.z + v.oy) * 2 + .45 * s)) < 1e-6) contacts.push(cx);
  };
  for (const jump of [0, 20]) {
    r.pose = null;
    r.customPose = { ...poseIdle(0, 0, r.body), jump };
    contacts.length = 0;
    tick();
    assert.equal(contacts.length, jump ? 0 : 2, '只在鞋底落地时画接触阴影');
    const v = state.view;
    contacts.forEach((cx, i) => {
      const foot = i ? r.pose.footR : r.pose.footL;
      const soleX = r.x + r.drawDx + (foot[0] + 2.5) * r.dir * .62 * r.body.ws;
      assert.ok(Math.abs(cx - (soleX * v.z + v.ox) * 2) < .01, '脚影对准鞋底中心');
    });
  }
  delete ink.ellipse;
  const h = player('a0');
  h.move = { id: 'spin', from: 0, bounces: 2, hand0: 1 };
  h.bounce = 1;
  const clips = [];
  let arc;
  ink.beginPath = () => { arc = null; };
  ink.arc = (x, y, radius) => { arc = [x, y, radius]; };
  ink.clip = () => { if (arc) clips.push(arc); };
  tick();
  delete ink.beginPath;
  delete ink.arc;
  delete ink.clip;
  const { ball, view } = state;
  const radii = clips.filter(([x, y]) => x === ball.x * view.z * 2 + view.ox * 2 && y === ball.y * view.z * 2 + view.oy * 2);
  assert.ok(h.pose.ballBehind && radii.length === 2 && radii[1][2] > radii[0][2], '背后运球的遮挡只在球的外沿内重画');
}
console.log('✓ 双脚接触阴影、起跳离地和背后运球局部遮挡');

// 篮球遮挡：飞行中按景深遮挡，持球时避免其他人盖住球。
{
  assert.equal(ballBehind({ y: 211 }, { groundY: 200 }), true, '靠前球员盖住球');
  assert.equal(ballBehind({ y: 211 }, { groundY: 200 }, true), false, '前排不能重画盖住持球人的球');
  assert.equal(ballBehind({ y: 200 }, { groundY: 200 }), false, '持球人本帧不被重画盖住球');
  assert.equal(ballBehind({ y: 190 }, { groundY: 200 }), false, '靠后球员在球后面');
  assert.equal(ballBehind({ y: 200 }, null), false, '没球时不遮挡');
  assert.equal(ballAtRimEntry({ x: 584, y: 74 }), 'right', '右筐进筐时盖上网');
  assert.equal(ballAtRimEntry({ x: 56, y: 90 }), 'left', '左筐落网时盖上网');
  assert.equal(ballAtRimEntry({ x: 584, y: 60 }), null, '球在筐上方不提前遮挡');
  assert.equal(ballAtRimEntry({ x: 500, y: 74 }), null, '离筐远不遮挡');
  assert.equal(ballAtRimEntry(null), null, '没球不遮挡');
  console.log('✓ 篮球按前后景遮挡，进筐不穿网');
}

// 运球花式：球路连续，起点终点贴手，换手和选动作可复现。
{
  assert.ok(DRIBBLE_MOVE_IDS.length >= 24, '运球花式至少 24 套');
  const moveLabels = new Set();
  for (const id of DRIBBLE_MOVE_IDS) {
    const m = DRIBBLE_MOVES[id];
    assert.ok(m.label && m.bounces >= 1 && m.bounces <= 2, `${id} 配置完整`);
    assert.ok(!moveLabels.has(m.label), `${m.label} 运球动作重名`);
    moveLabels.add(m.label);
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      const s = sampleDribbleMove(id, u, 1);
      assert.ok(s && s.ball.every(Number.isFinite), `${id} 球路有效`);
      assert.ok(s.ball[0] >= -36 && s.ball[0] <= 30, `${id} 球不飞出场外`);
      assert.ok(s.ball[1] <= -3 && s.ball[1] >= -72, `${id} 球不穿过地板`);
      assert.ok((s.turnScale ?? 1) >= 0.88, `${id} 转身不压扁整张图`);
    }
    for (const hand of [-1, 1]) {
      const s0 = sampleDribbleMove(id, 0, hand);
      const s1 = sampleDribbleMove(id, 1, hand);
      assert.ok(Math.abs(s0.ball[0] - hand * 21) < 1e-6, `${id} 起点贴手`);
      assert.ok(Math.abs(s0.ball[1] + 46) < 1e-6, `${id} 起点贴手高度`);
      assert.ok(Math.abs(s1.ball[1] + 46) < 1e-6, `${id} 终点贴手高度`);
      assert.ok(Math.abs(s1.ball[0] - moveFinalHand(id, hand) * 21) < 1e-6, `${id} 终点球在换手后的手里`);
      assert.equal(moveFinalHand(id, hand), moveHandAt(id, 1, hand), `${id} 完成换手一致`);
      let last = s0.ball;
      for (let i = 1; i <= 1000; i++) {
        const ball = sampleDribbleMove(id, i / 1000, hand).ball;
        assert.ok(Math.hypot(ball[0] - last[0], ball[1] - last[1]) < 0.5, `${id} 第 ${i} 步球路连续`);
        assert.ok(ball[1] <= -4 + 1e-6, `${id} 球底不穿地`);
        last = ball;
      }
      const move = { id, hand0: hand, bounces: m.bounces, from: 0 };
      const pose = (u, opts) => poseDribble({ moving: true, vx: 32, bounce: u * m.bounces, ...opts }, 0, 0, 12);
      const checkJoin = (a, b) => {
        for (const k of ['ball', 'handL', 'handR', 'armFkL', 'armFkR', 'hipX', 'hipY', 'headDx', 'headDy', 'lean']) {
          const delta = Array.isArray(a[k]) ? Math.hypot(a[k][0] - b[k][0], a[k][1] - b[k][1]) : Math.abs(a[k] - b[k]);
          assert.ok(delta < 0.01, `${id} 换手或切换动作时 ${k} 连续`);
        }
      };
      checkJoin(pose(0, { hand }), pose(0, { move }));
      checkJoin(pose(1, { move }), pose(1, { hand: s1.hand }));
      for (const at of m.switches) checkJoin(pose(at - 1e-6, { move }), pose(at + 1e-6, { move }));
      if (id === 'crossover') {
        checkJoin(pose(0, { hand }), pose(0, { hand, cross: true }));
        checkJoin(pose(1 - 1e-6, { hand, cross: true }), pose(1, { hand: -hand }));
      }
    }
  }
  assert.equal(moveFinalHand('crossover', 1), -1, '变向换手');
  assert.equal(moveFinalHand('double_cross', 1), 1, '双变向换两次手');
  assert.equal(moveFinalHand('hesitation', 1), 1, '犹豫步不换手');
  assert.equal(moveHandAt('crossover', 0.49, 1), 1, '换手前');
  assert.equal(moveHandAt('crossover', 0.51, 1), -1, '换手后');
  const ctx = { handle: 0.9, pos: 'PG', moving: true, speed: 20, last: '' };
  assert.equal(pickDribbleMove('seed-x', ctx), pickDribbleMove('seed-x', ctx), '选动作可复现');
  let picked = 0; let skipped = 0; const seen = new Set();
  for (let i = 0; i < 240; i++) {
    const id = pickDribbleMove(`seed-${i}`, { ...ctx, moving: i % 2 === 0, speed: i % 3 === 0 ? 4 : 20 });
    if (id) { picked++; seen.add(id); assert.ok(DRIBBLE_MOVES[id], '选到存在的动作'); } else skipped++;
  }
  assert.ok(picked > 30 && skipped > 20, '花式不是每拍都出');
  assert.ok(seen.size >= 5, '花式动作有变化');
  for (const id of ['spin', 'shamgod']) {
    const s = sampleDribbleMove(id, 0.5, 1);
    assert.ok(s.turn === 1, `${id} 是转身动作`);
    assert.ok(!(s.sideTurn > 0.05), `${id} 不做侧脸翻面`);
    assert.ok(s.ballBehind, `${id} 转身时球在身后`);
  }
  assert.ok(DRIBBLE_MOVES.spin.slow >= 1.4 && DRIBBLE_MOVES.shamgod.slow >= 1.3, '转身动作放慢，能看清');
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C']) {
    const a = signatureMoveFor('p074', pos);
    assert.equal(a, signatureMoveFor('p074', pos), `${pos} 招牌动作可复现`);
    assert.ok(DRIBBLE_MOVES[a], `${pos} 招牌动作存在`);
  }
  for (const [id, next] of Object.entries(COMBO_NEXT)) {
    assert.ok(DRIBBLE_MOVES[id], `${id} 连招起手存在`);
    assert.ok(Array.isArray(next) && next.length >= 2, `${id} 连招不少于 2 个后续`);
    for (const nid of next) assert.ok(DRIBBLE_MOVES[nid], `${id} 连招后续存在: ${nid}`);
  }
  console.log('✓ 运球花式动作库与选动作');
}

// 防守演出：closeout 压低重心高举一手；扑抢从收手到伸手、身体前倾。
{
  const base = poseDefendMove({ defending: true, onBall: true, moving: true, gait: 1, defLean: 0, defHipX: 0 }, 0, 0);
  const close = poseDefendMove({ defending: true, onBall: true, moving: true, gait: 1, defCloseout: true, defLean: 0, defHipX: 0 }, 0, 0);
  assert.ok(close.lean > base.lean, 'closeout 身体更前倾');
  assert.ok(close.handL[1] < base.handL[1] - 5, 'closeout 双臂抬起封投');
  assert.ok(close.handR[1] < -10, 'closeout 封投手举高');
  const s0 = poseSteal(0);
  const s1 = poseSteal(0.5);
  assert.ok(s1.handR[0] > s0.handR[0] + 10, '扑抢手向前伸');
  assert.ok(s1.lean > s0.lean, '扑抢身体前压');
  console.log('✓ 防守 closeout 与扑抢动作');
}
