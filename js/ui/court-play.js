import { offballChoreo } from './offball-choreo.js';
import { zoneChoreo } from './zone-choreo.js';
// 临场五人配合。所有点用「离底线篮筐的纵深，离中路的横移」表示，左右半场共用。
// 只读本次回合的出手、传球与战术，不参与模拟和抽签。
import { PLAY_BOOK } from './playbook.js';
import { positionsOf } from '../sim/ratings.js';

const POS = ['PG', 'SG', 'SF', 'PF', 'C'];

const order = (a, b) => POS.indexOf(a.pos) - POS.indexOf(b.pos);

// 以新进攻方的底线为原点。先分道跑开，发球人和接应后卫最后跟进。
export function startBreak(players, side, kind, ball, rebounder) {
  const off = players.filter(r => r.side === side).sort(order);
  const def = players.filter(r => r.side !== side).sort(order);
  if (off.length < 2) return null;
  const x = value => side === 'us' ? value : 640 - value;
  const spot = (r, depth, y) => { r.tx = x(depth); r.ty = y; };
  const nearest = r => Math.hypot(r.x - ball.x, r.y - ball.floorY);
  const pg = [...off].sort((a, b) => (b.p.r?.play || 0) - (a.p.r?.play || 0))[0];
  const pickup = off.find(r => r.id === rebounder) || off
    .filter(r => kind !== 'make' || r !== pg).sort((a, b) => nearest(a) - nearest(b))[0];
  const guard = kind === 'to' || pickup === pg ? pickup : pg;
  const runners = off.filter(r => r !== guard && r !== pickup).sort((a, b) => a.y - b.y);
  for (const r of players) {
    r.defending = r.side !== side;
    r.screening = r.gather = r.burst = false;
  }
  // 先护筐，再落两侧，留一人在弧顶接球压迫。按所在侧分配，减少交叉跑动。
  const safety = [...def].sort((a, b) => x(b.x) - x(a.x))[0];
  if (safety) spot(safety, 541, 191);
  const lanes = [[465, 124], [399, 175], [488, 225], [441, 275]];
  const cover = def.filter(r => r !== safety).sort((a, b) => a.y - b.y);
  cover.forEach((r, i) => spot(r, ...lanes[i]));
  const routes = runners.length === 4
    ? [[466, 104], [370, 144], [504, 198], [464, 289]]
    : [[466, 104], [504, 198], [464, 289]];
  runners.forEach((r, i) => spot(r, ...routes[i]));
  const outlet = Math.min(303, Math.max(144, x(ball.x) + 76));
  if (guard !== pickup) spot(guard, outlet, guard.y < 190 ? 145 : 242);
  return {
    kind, pickup, guard, phase: 'recover',
    baseline() { spot(pickup, 14, 217); },
    advance() {
      if (pickup !== guard) spot(pickup, 345, 246);
      spot(guard, 374, 191);
    },
    contain() {
      // 第一线在中圈后拦球，两翼收在进攻人和篮筐之间。
      if (cover[1]) spot(cover[1], Math.max(368, x(guard.x) + 34), guard.y + (190 - guard.y) * 0.35);
      if (cover[0] && runners.length) spot(cover[0], Math.max(435, x(runners[0].x) + 29), 131);
      if (cover[3] && runners.length) spot(cover[3], Math.max(435, x(runners.at(-1).x) + 29), 263);
    },
    crossed() { return x(guard.x) >= 350; },
  };
}

export function createPlay(seq, shot, players, hoop, flank) {
  const att = seq.side === 'us' ? 1 : -1;
  flank = seq.flank ?? flank;
  const off = players.filter(r => r.side === seq.side).sort(order);
  const def = players.filter(r => r.side !== seq.side).sort(order);
  const find = id => off.find(r => r.id === id);
  const pg = find(seq.handler) || off[0];
  const fin = find(shot?.by || seq.shooter) || pg;
  const raw = seq.steps || [];
  const screen = raw.find(b => b.type === 'screen');
  const cut = raw.find(b => b.type === 'cut' || (b.type === 'run' && b.by !== pg.id));
  const paint = seq.off === 'paint';
  const three = seq.off === 'three';
  const fast = seq.off === 'fast';
  const iso = seq.off === 'iso';
  const turnover = raw.some(b => b.type === 'to');
  // 内线强攻让终结人掩护后顺下。外线战术让射手绕过掩护。
  const user = paint ? pg : fin;
  const free = off.filter(r => r !== pg && r !== fin);
  const big = paint && pg !== fin ? fin : free.find(r => r.id === screen?.by) || free.at(-1);
  const wing = free.find(r => r !== big && r.id === cut?.by) || free.find(r => r !== big);
  const rest = free.filter(r => r !== big && r !== wing);
  const steps = [];
  const add = (type, by) => { if (by) steps.push({ type, by: by.id }); };
  const choice = seq.variant ?? 0;
  const give = choice === 1 && !fast && !iso && !turnover && wing;
  const slip = paint && big && choice >= 4;
  const playName = seq.play || '';
  const pb = playName && PLAY_BOOK[playName];
  const readPhases = pb && pb.reads ? (pb.reads[seq.def] || pb.reads.man || pb.phases) : null;
  // 新战术库只换走位脚本，不改出手人/命中率/随机数。原始 steps 仍保留给测试看战术类型。
  const pass = (from, to, tag) => (from && to && from.id !== to.id
    ? { type: 'pass', from: from.id, to: to.id, ...(tag ? { tag } : {}) } : null);
  const pickRole = (test, used) => free.find(r => !used.includes(r) && test(r))
    || free.find(r => !used.includes(r)) || null;
  const at = (r, ...want) => positionsOf(r.p || r).some((x) => want.includes(x));
  const rBig = pickRole(r => at(r, 'C', 'PF'), [pg, fin]);
  const rBig2 = pickRole(r => at(r, 'C', 'PF') && r !== rBig, [pg, fin, rBig]);
  const rWing = pickRole(r => at(r, 'SG', 'SF'), [pg, fin, rBig, rBig2]);
  const rOther = pickRole(() => true, [pg, fin, rBig, rBig2, rWing]);
  let custom = null;
  let setupFrame = null;
  const trap = seq.trap, core = trap && find(trap.coreId), outlet = trap && find(trap.outletId);
  const zonePlay = zoneChoreo(seq,off);
  const drawn = zonePlay || offballChoreo(seq,off,shot?.pts);
  if (drawn) {
    setupFrame=drawn.setup; custom=drawn.steps;
  } else if (core && outlet && !turnover) {
    const other = off.filter(p => p !== core && p !== outlet);
    const frame = (r, d, l) => ({ r, d, l, burst: false });
    setupFrame = [frame(core, 157, 53), frame(outlet, trap.lane === 'space' ? 151 : 68, -70),
      ...other.map((r, i) => frame(r, [34, 101, 202][i], [49, 9, -39][i]))];
    custom = [{ type: 'motion', by: core.id, frame: setupFrame, tag: '双人包夹', focus: [core.id], min: 240, max: 580 }];
    if (trap.decision === 'pass') custom.push({ type: 'pass', from: core.id, to: outlet.id, tag: '分到弱侧' });
  } else if (pb && !turnover) {
    // 五个场上人按持球发起、终结、其余位置排成固定槽位，白盒脚本按槽位走位。
    const slots = [];
    const addSlot = (p) => { if (p && !slots.includes(p)) slots.push(p); };
    addSlot(pg); addSlot(fin);
    addSlot(off.find(r => at(r, 'C', 'PF')));
    addSlot(off.find(r => at(r, 'SG', 'SF')));
    for (const r of off) addSlot(r);
    const S = slots.slice(0, 5);
    const frameOf = (phase) => phase.pts.map((pt, i) => {
      const r = S[i];
      return r ? { r, d: pt[0], l: pt[1],
        burst: !!(phase.bursts && phase.bursts.includes(i)),
        screen: phase.screen === i } : null;
    }).filter(Boolean);
    const focusOf = (phase) => [...new Set([
      ...(phase.bursts || []),
      ...(phase.screen != null ? [phase.screen] : []),
      ...(phase.pass ? [phase.pass[1]] : []),
    ])].map(i => S[i]).filter(Boolean).map(p => p.id).slice(0, 2);
    const misOf = (phase) => (phase.mislead || [])
      .map(i => S[i]).filter(Boolean).map(p => p.id);
    setupFrame = frameOf({ pts: pb.setup, bursts: [] });
    custom = [];
    let cur = pg;
    for (const phase of (readPhases || pb.phases || [])) {
      if (!phase.pts) continue;
      const frame = frameOf(phase);
      const tag = phase.tag;
      const meta = {
        tag, frame,
        focus: focusOf(phase),
        misIds: misOf(phase),
        screenId: phase.screen != null && S[phase.screen] ? S[phase.screen].id : null,
        min: phase.min, max: phase.max,
      };
      if (phase.pass) {
        const from = S[phase.pass[0]], to = S[phase.pass[1]];
        if (!from || !to || from.id === to.id) continue;
        if (cur.id !== from.id) {
          custom.push({ type: 'pass', from: cur.id, to: from.id, ...meta, tag: null, min: 240, max: 520, focus: [], misIds: [] });
          cur = from;
        }
        custom.push({ type: 'pass', from: from.id, to: to.id, ...meta });
        cur = to;
      } else {
        const bySlot = phase.screen != null ? phase.screen
          : (phase.bursts && phase.bursts.length ? phase.bursts[0] : 0);
        const actor = S[bySlot] || cur;
        custom.push({
          type: phase.screen != null ? 'screen' : 'motion',
          by: actor.id,
          ...meta,
        });
      }
    }
    custom = custom.filter(Boolean);
    if (!custom.length) custom = null;
  }
  let last = pg;
  if (custom) {
    steps.push(...custom);
    for (const beat of custom) {
      if (beat.type === 'pass' && find(beat.to)) last = find(beat.to);
    }
  } else {
    if (!turnover) {
      if (give) {
        steps.push({ type: 'pass', from: pg.id, to: wing.id, entry: true });
        add('give', pg);
        steps.push({ type: 'pass', from: wing.id, to: pg.id, entry: true });
      } else if (choice === 2 && !fast && !iso) add('horns', big);
      else if (choice === 3 && !fast) add('backdoor', wing);
      else if (choice === 4 && !paint && !fast) add('flare', wing);
      else if (choice === 5 && !paint && !fast) add('lift', rest[0]);
      if (fast) add('run', fin);
      if (fast && choice >= 3) add('trail', rest[0]);
      if (iso) add('clear', pg);
      if (!choice && cut && !fast && !iso && !three && !paint) add('cut', wing);
      if (slip) add('slip', big);
      else if (screen && big && !give) {
        add('screen', big);
        add('use', user);
        add(paint ? 'roll' : 'pop', paint ? big : user);
      }
      if (iso || (fast && pg === fin)) add('drive', fin);
    }
    for (const beat of raw) {
      if (beat.type === 'pass' && find(beat.to) && last.id !== beat.to) {
        steps.push({ type: 'pass', from: last.id, to: beat.to });
        last = find(beat.to);
      } else if (beat.type === 'to') steps.push(beat);
    }
  }
  if (shot && last !== fin) steps.push({ type: 'pass', from: last.id, to: fin.id });

  const point = (depth, lane) => [hoop.x - att * depth, 200 + flank * lane];
  const outside = shot?.pts >= 3;
  let finish = outside ? point(three ? 163 : 156, iso ? 34 : choice === 5 ? 12 : 65)
    : paint || fast ? point(52, 31) : iso ? point(110, 43) : point(97, 48);
  if (drawn) {
    finish=point(...drawn.finish);
  } else if (core && outlet) {
    const lane = trap.decision === 'pass' ? -1 : 1;
    finish = outside ? point(160, 66 * lane) : point(trap.lane === 'cut' && lane < 0 ? 45 : 95, 43 * lane);
  } else if (pb?.finish) {
    const fp = pb.finish[outside ? 3 : 2];
    if (fp) finish = point(fp[0], fp[1]);
  }
  function mark(r, depth, lane, burst = false) {
    if (!r) return;
    [r.tx, r.ty] = point(depth, lane);
    r.burst = burst;
  }

  const pairs = new Map(def.map((r, i) => [r, off[i]]));
  const guard = o => def.find(r => pairs.get(r) === o);
  if (core && outlet) {
    // 点名主防可能打乱原位置对位。把真实协防人留给他实际放空的人。
    const assign = (id, who) => {
      const keeper = def.find(r => r.id === id), was = guard(who);
      if (keeper && was && keeper !== was) { pairs.set(was, pairs.get(keeper)); pairs.set(keeper, who); }
    };
    assign(trap.primaryId, core); assign(trap.helperId, outlet);
  }
  let switched = false;
  let action;
  let activeBeat = null;
  // 目标点查重：两个人不能把同一个点当成目标，否则每帧被推开又吸回来会原地抖。
  function spread(list, gap = 30) {
    const minX = att > 0 ? 326 : 34;
    const maxX = att > 0 ? 606 : 314;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        let dx = b.tx - a.tx; let dy = b.ty - a.ty;
        let d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        if (d < 0.01) { dx = 0; dy = j % 2 ? gap : -gap; d = gap; }
        const push = (gap - d) / 2;
        a.tx -= dx / d * push; a.ty -= dy / d * push;
        b.tx += dx / d * push; b.ty += dy / d * push;
      }
    }
    for (const r of list) {
      r.tx = Math.max(minX, Math.min(maxX, r.tx));
      r.ty = Math.max(96, Math.min(296, r.ty));
    }
  }
  function target(beat) {
    action = beat.type;
    activeBeat = beat;
    for (const r of off) {
      r.burst = false;
      r.screening = false;
    }
    if (setupFrame && action === 'setup') {
      for (const m of setupFrame) {
        mark(m.r, m.d, m.l, false);
      }
      spread(off, 30);
      return;
    }
    if (beat.frame) {
      for (const m of beat.frame) {
        mark(m.r, m.d, m.l, m.burst);
        if (m.screen) m.r.screening = true;
      }
      spread(off, 30);
      return;
    }
    if (setupFrame && action === 'pass') {
      const to = find(beat.to);
      if (to === fin) {
        [to.tx, to.ty] = finish;
        to.burst = true;
      }
      spread(off, 30);
      return;
    }
    if (action === 'setup') {
      mark(pg, fast ? 221 : 204, iso ? 42 : -8, fast);
      if (fin !== pg) mark(fin, fast ? 126 : 79, 83, fast);
      if (big !== fin) mark(big, fast ? 105 : 113, fast ? -9 : 19, fast);
      mark(wing, 132, -61, fast);
      mark(rest[0], 42, -83);
      mark(rest[1], 191, -80);
      if (iso) {
        mark(big, 48, -18);
        mark(wing, 148, -68);
        mark(rest[1], 210, -55);
      }
      if (paint && big === fin) mark(big, 99, 43);
    } else if (action === 'horns') {
      mark(big, 109, 38, true);
      mark(wing, 109, -38, true);
      mark(pg, 187, 0);
    } else if (action === 'give') {
      mark(pg, 100, 3, true);
      mark(big, 55, 54);
      mark(wing, 154, -61);
    } else if (action === 'backdoor') {
      mark(wing, 42, -13, true);
      mark(rest[0], 144, -79);
      mark(pg, 177, 26);
    } else if (action === 'flare') {
      mark(big, 133, -53, true);
      mark(wing, 163, -82, true);
      mark(rest[0], 55, -19);
    } else if (action === 'lift') {
      mark(rest[0], 155, -78, true);
      mark(wing, 52, -51);
    } else if (action === 'trail') {
      mark(rest[0], 139, -24, true);
      mark(pg, 116, 20);
    } else if (action === 'slip') {
      mark(big, 42, 18, true);
      mark(pg, 150, 46);
      mark(wing, 163, -69);
    } else if (action === 'clear') {
      mark(pg, 166, 69);
      mark(wing, 102, -50, true);
      mark(big, 44, -4);
      mark(rest[1], 188, -77);
    } else if (action === 'run') {
      mark(pg, 136, 0, true);
      if (fin !== pg) mark(fin, outside ? 159 : 76, outside ? 68 : 51, true);
      mark(wing, 82, -75, true);
      mark(big, 49, -12, true);
      mark(rest[0], 175, -65);
    } else if (action === 'cut') {
      const cutter = find(beat.by) || wing;
      const depth = beat.depth ?? (beat.alley ? 38 : beat.ucla ? 118 : 71);
      const lane = beat.lane ?? (beat.alley ? -10 : beat.ucla ? 10 : -24);
      mark(cutter, depth, lane, true);
      if (pg !== cutter) mark(pg, 171, -31);
      if (rest[0] && rest[0] !== cutter) mark(rest[0], 92, -88);
    } else if (action === 'fake') {
      const actor = find(beat.by) || pg;
      mark(actor, beat.depth ?? 132, beat.lane ?? 28, true);
      if (fin !== actor) mark(fin, 150, 58);
      if (pg !== actor) mark(pg, 171, -31);
    } else if (action === 'screen' || action === 'use') {
      const using = action === 'use';
      const userBeat = custom
        ? (using ? (find(beat.by) || user) : (find(beat.for) || find(beat.by) || user))
        : user;
      const scr = (custom
        ? (using ? (find(beat.for) !== userBeat ? find(beat.for) : null) : find(beat.by))
        : big) || big;
      const onBall = userBeat === pg;
      mark(scr, onBall ? 139 : 106, onBall ? 15 : 36, !using);
      if (scr) scr.screening = true;
      if (onBall) mark(pg, using ? 136 : 171, using ? 51 : 18, using);
      else {
        mark(pg, using ? 183 : 195, using ? -3 : -24);
        mark(userBeat, using ? 119 : 75, using ? 65 : 57, true);
      }
      // 弱侧有人切入，底角球员随之上提，腾出篮下。
      if (!custom && (three || paint)) {
        mark(wing, using ? 62 : 98, using ? -31 : -48, true);
        mark(rest[0], using ? 131 : 89, -86);
        mark(rest[1], 201, -61);
      }
      if (using && seq.def === 'switch' && !switched) {
        const a = guard(scr), b = guard(userBeat);
        if (a && b) { pairs.set(a, userBeat); pairs.set(b, scr); switched = true; }
      }
    } else if (action === 'roll' || action === 'pop') {
      const roller = (custom && find(beat.by)) || big;
      mark(roller, paint ? 56 : 80, paint ? 22 : 7, true);
      if (fin !== roller) mark(fin, outside ? 163 : 105, outside ? 65 : 61, true);
      if (pg !== fin && pg !== roller) mark(pg, paint ? 142 : 181, paint ? 75 : -21);
      mark(wing, 34, -73);
    } else if (action === 'drive') {
      const driver = find(beat.by) || pg;
      mark(driver, outside ? 158 : 119, outside ? 35 : 38, true);
      if (iso) mark(wing, 68, -46);
    } else if (action === 'pass') {
      const to = find(beat.to);
      if (to === fin && !turnover && !beat.entry) {
        // 接到外线出球可以直接投。内线接球后留一步冲筐空间。
        [to.tx, to.ty] = finish;
        to.burst = true;
      }
      if (!beat.entry && beat.from === pg.id && pg !== fin) mark(pg, 195, paint ? 53 : -8);
    }
    spread(off, 30);
  }

  function defend(holder) {
    const ball = find(holder) || pg;
    const pressure = seq.def === 'press';
    const help = core && ball === core && def.find(r => r.id === trap.helperId);
    // 联防不是五个点站死：按战术名稳定挑 2-3 / 3-2 / 1-3-1 三种站位。
    const zoneShapes = {
      '2-3': [[150, -48], [150, 0], [150, 48], [78, -68], [78, 68]],
      '3-2': [[150, -52], [150, 52], [108, 0], [62, -66], [62, 66]],
      '1-3-1': [[150, 0], [106, -54], [106, 54], [58, 0], [84, -74]],
    };
    const zoneSeed = [...(playName || 'spain')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    const zone = zoneShapes[['2-3', '3-2', '1-3-1'][zoneSeed % 3]];
    const screening = off.filter(r => r.screening);
    const minX = att > 0 ? 326 : 34;
    const maxX = att > 0 ? 606 : 314;
    for (const [i, r] of def.entries()) {
      const o = pairs.get(r);
      if (!o) continue;
      r.burst = pressure && o === ball;
      const zoneSpot=zonePlay?.defense(r.id,activeBeat?.zonePhase);
      if (zoneSpot) {
        [r.tx,r.ty]=point(...zoneSpot);
      } else if (seq.def === 'zone') {
        const [depth, lane] = zone[i];
        const offset = Math.max(-24, Math.min(24, (ball.y - 200) * 0.34));
        r.tx = hoop.x - att * depth + (ball.x - (hoop.x - att * 155)) * 0.13;
        r.ty = 200 + lane + offset;
      } else if (r === help) {
        r.tx = core.x - att * 20;
        r.ty = core.y - flank * 26;
      } else {
        // 反应跟实际位置走，快攻时先退守篮下。过掩护时盯人挤过，换防延续到出手。
        const onBall = o === ball;
        const back = pressure ? (onBall ? FOOTPRINT : 38) : onBall ? 27 : 48;
        const recover = action === 'setup' && !pressure ? 0.63 : 0;
        r.tx = o.x + (o.tx - o.x) * recover + att * back;
        r.ty = o.y + (o.ty - o.y) * recover
          + (200 - o.y) * (pressure ? 0.08 : onBall ? 0.2 : 0.28)
          + (onBall ? 0 : (200 - ball.y) * 0.04);
        if (action === 'use' && !switched && o === user && !pressure) {
          const screenBy = big || user;
          r.tx = screenBy.tx + att * 32;
          r.ty = screenBy.ty - flank * 30;
        }
      }
      r.tx = Math.max(minX, Math.min(maxX, r.tx));
      // 防守人不会跑进站稳的掩护者体内。
      for (const scr of screening) {
        if (scr !== o && Math.hypot(r.tx - scr.tx, r.ty - scr.ty) < 32) {
          r.tx = scr.tx + att * 32;
        }
      }
      // 假动作、反跑、假手递手骗得防守人先迈错半步；只是走位，不改出手结果。
      const misled = activeBeat?.misIds || [];
      if (o && misled.includes(o.id)) {
        r.tx += att * 18;
        r.ty += flank * (i % 2 ? 12 : -12);
      }
      r.ty = Math.max(106, Math.min(293, r.ty));
      r.tx = Math.max(minX, Math.min(maxX, r.tx));
    }
    spread(def, 30);
  }
  return { steps, target, defend, finish, setupFrame, label: zonePlay ? '破联防 · 高位策应' : drawn ? '点名无球 · 双掩护' : trap ? (trap.decision === 'pass' ? '破包夹 · 弱侧接应' : '核心迎夹强攻') : pb?.label || '', play: playName };
}

// 在移动方向上提前给邻近球员留半步。只调整目标速度，不直接挪动坐标。
const FOOTPRINT = 23; // 脚底椭圆：x 半径和纵深折算与最终接触判定共用。
const closeContact = (a,b,holder,press) => a.side !== b.side && (a.screening || b.screening ||
  (press && ((a === holder && b.onBall) || (b === holder && a.onBall))));

export function spacing(players, holder = null, press = false) {
  for (const r of players) { r.avoidX = 0; r.avoidY = 0; }
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      const dx = a.x - b.x + (a.vx - b.vx) * 0.15;
      const dy = a.y - b.y + (a.vy - b.vy) * 0.15;
      const gap = Math.hypot(dx, dy * 0.78);
      const radius = a.side === b.side ? 32 : closeContact(a,b,holder,press) ? FOOTPRINT : 26;
      if (gap >= radius) continue;
      const active = r => Math.hypot(r.tx - r.x, r.ty - r.y) > 2 || Math.hypot(r.vx || 0, r.vy || 0) > 3;
      if (!active(a) && !active(b)) continue;
      const push = (radius - gap) * 3.7 / Math.max(1, gap);
      // 迎面相遇时错开路线，两人沿相反方向让道。
      const cross = (a.tx - a.x) * (b.tx - b.x) < 0 && Math.abs(dy) < 12;
      const x = dx * push, y = (dy || 1) * push + (cross ? Math.sign(dy || 1) * 19 : 0);
      if (a === holder) { b.avoidX -= x; b.avoidY -= y; }
      else if (b === holder) { a.avoidX += x; a.avoidY += y; }
      else { a.avoidX += x; a.avoidY += y; b.avoidX -= x; b.avoidY -= y; }
    }
  }
}

// tx/ty 是导演的原始战术点。只在临时落点上疏开人群；上帧的让位不成为这帧的战术点。
export function spreadTargets(players, holder = null, gap = 28, bounds = {}) {
  const { minX = 0, maxX = 640, minY = 96, maxY = 296, press = false } = bounds;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const fixed = r => r === holder || r.shooting || r.gather || r.contesting || r.screening;
  for (const r of players) {
    r.walkX = clamp(r.tx, minX, maxX);
    r.walkY = clamp(r.ty, minY, maxY);
  }

  // 靠边时往法线外推可能完全没有空位，改找沿边最近的可达落点。
  function alongEdge(r, anchor, clearance) {
    const dx = r.walkX - anchor.walkX, dy = (r.walkY - anchor.walkY) * .8;
    const h = Math.sqrt(Math.max(0, clearance ** 2 - dx ** 2)) / .8;
    const w = Math.sqrt(Math.max(0, clearance ** 2 - dy ** 2));
    let best = Infinity, bestX = r.walkX, bestY = r.walkY;
    for (const [x,y] of [[r.walkX,anchor.walkY-h], [r.walkX,anchor.walkY+h],
      [anchor.walkX-w,r.walkY], [anchor.walkX+w,r.walkY]]) {
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      const distance = (x-r.walkX)**2 + (y-r.walkY)**2;
      if (distance < best) { best = distance; bestX = x; bestY = y; }
    }
    r._pushX += bestX - r.walkX; r._pushY += bestY - r.walkY;
  }

  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (const r of players) { r._pushX = 0; r._pushY = 0; }
    for (let i = 0; i < players.length; i++) {
      const a = players[i];
      for (let j = i + 1; j < players.length; j++) {
        const b = players[j], dx = b.walkX - a.walkX, dy = b.walkY - a.walkY;
        const d = Math.hypot(dx, dy * .8);
        const clearance = closeContact(a,b,holder,press) ? FOOTPRINT : gap;
        if (d >= clearance - .01) continue;
        const fa = fixed(a), fb = fixed(b);
        if (fa && fb) continue;
        const wa = fa ? 0 : fb ? 1 : .5;
        const ux = d > .01 ? dx/d : 0;
        const uy = d > .01 ? dy/d : (String(a.id) < String(b.id) ? 1 : -1) / .8;
        const push = clearance - d;
        const ax = clamp(a.walkX-ux*push*wa,minX,maxX), ay = clamp(a.walkY-uy*push*wa,minY,maxY);
        const bx = clamp(b.walkX+ux*push*(1-wa),minX,maxX), by = clamp(b.walkY+uy*push*(1-wa),minY,maxY);
        if (Math.abs(ax-a.walkX)+Math.abs(ay-a.walkY)+Math.abs(bx-b.walkX)+Math.abs(by-b.walkY) < .01) {
          if (fb) alongEdge(a,b,clearance); else alongEdge(b,a,clearance);
        } else {
          a._pushX += ax - a.walkX; a._pushY += ay - a.walkY;
          b._pushX += bx - b.walkX; b._pushY += by - b.walkY;
        }
        moved = true;
      }
    }
    if (!moved) break;
    for (const r of players) {
      r.walkX = clamp(r.walkX + r._pushX, minX, maxX);
      r.walkY = clamp(r.walkY + r._pushY, minY, maxY);
    }
  }
}

// 预判避让在球员到达目标、速度归零时会失效。按脚下的椭圆处理剩余接触。
export function separatePlayers(players, opts = {}) {
  const protectedSet = new Set((opts.protected || []).filter(Boolean));
  if (opts.holder) protectedSet.add(opts.holder);
  const fixed = r => r.shooting || r.gather || r.screening || r.contesting;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let i = 0; i < players.length; i++) {
      const a = players[i];
      for (let j = i + 1; j < players.length; j++) {
        const b = players[j];
        const dx = a.x - b.x, dy = a.y - b.y;
        const d = Math.hypot(dx, dy * 0.8);
        if (d >= FOOTPRINT) continue;
        const pa = protectedSet.has(a), pb = protectedSet.has(b);
        if (pa && pb) continue;
        const fa = fixed(a), fb = fixed(b);
        // 受保护者不动，另一方让开；普通固定姿势（投篮/掩护/封盖）之间保留旧版互相让位，避免卡在一起。
        const weight = pa ? 0 : pb ? 1 : (fa === fb ? 0.5 : fa ? 0 : 1);
        const x = d ? dx * (FOOTPRINT - d) / d : FOOTPRINT;
        const y = d ? dy * (FOOTPRINT - d) / d : 0;
        a.x += x * weight;
        b.x -= x * (1 - weight);
        a.y = Math.max(96, Math.min(296, a.y + y * weight));
        b.y = Math.max(96, Math.min(296, b.y - y * (1 - weight)));
        moved = true;
      }
    }
    if (!moved) break;
  }
}
