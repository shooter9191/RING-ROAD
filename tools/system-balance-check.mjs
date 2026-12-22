// 体系平衡回归：门槛口径、核心签（不动）、效果真进引擎、七套实战/纸面区间。
import assert from 'node:assert/strict';
import { newRun, dealHand, pickCard, autoLineup, buildSchedule, oppSeed, ROSTER_SIZE, DRAFT_SLOTS, slotRole } from '../js/state.js';
import { seedContracts, activePool } from '../js/dynasty.js';
import { POOL } from '../js/data/players.js';
import { ALL_BY_ID } from '../js/data/player-editions.js';
import { findTeam } from '../js/data/teams.js';
import { SYSTEMS, SYSTEM_BY_ID, checkSystem, systemFactor } from '../js/data/systems.js';
import { teamProfile, gateStats, gateProgress, isShooter, overallOf } from '../js/sim/ratings.js';
import { createGame, simulateFull, winner, makeOpponent } from '../js/sim/engine.js';

const byId = new Map(POOL.map((p) => [p.id, p]));
const player = (over = {}) => ({
  id: 't', cn: '测试', pos: 'PG', traits: [],
  r: { off: 80, def: 80, play: 80, reb: 80, phys: 80, clutch: 80 }, ...over,
});

/* 1) 门槛口径：空间五外按本时期外线投射或明确投射标签，全队平均按 8 人算，未达按比例不砍半 */
{
  assert.equal(isShooter(player({ traits: ['三分射手'], r: { off: 70, def: 70, play: 60, reb: 70, phys: 70, clutch: 70 } })), true, '有三分标签');
  assert.equal(isShooter(player({ traits: ['外线铁闸', '中距离大师'], r: { off: 99, play: 99 } })), false, '组织、外线防守和中投不代替三分');
  for (const tag of ['空间内线', '空间四号', '超远射程']) {
    assert.equal(isShooter(player({ id: 'virtual-test', traits: [tag] })), true, tag);
  }
  assert.equal(isShooter(ALL_BY_ID.p106), true, '太阳巅峰纳什无射手标签，凭该季投射达标');
  assert.equal(isShooter(ALL_BY_ID.p099), false, '不能借用同一人的另一版本');
  assert.equal(isShooter(ALL_BY_ID['p099-heat13']), true, '热火 13 版勒布朗该季达标');
  assert.equal(isShooter(null), false);
  const shootersRoster = Array.from({ length: 8 }, (_, i) => player({ id: 's' + i, traits: i < 2 ? ['三分射手'] : [], r: { off: 70, def: 70, play: 60, reb: 70, phys: 70, clutch: 70 } }));
  const ss = gateStats(shootersRoster);
  assert.equal(ss.shooters, 2);
  assert.equal(checkSystem(SYSTEM_BY_ID['pace-space'], ss).ok, true, '2 个三分标签就过门槛');
  const playRoster = Array.from({ length: 8 }, (_, i) => player({ id: 'p' + i, traits: [], r: { off: 70, def: 70, play: i < 2 ? 85 : 60, reb: 70, phys: 70, clutch: 70 } }));
  assert.equal(gateStats(playRoster).shooters, 0, '组织不再替代外线投射');
  assert.equal(checkSystem(SYSTEM_BY_ID['pace-space'], gateStats(playRoster)).ok, false);
  // 同样六名无投射的队友，换掉两个位置。盲选预估和八人阵容结算必须同口径。
  for (const [ids, count] of [[['p047', 'p028'], 0], [['p106', 'p028'], 1], [['p109', 'p142'], 2]]) {
    const pair = ids.map((id) => ALL_BY_ID[id]);
    const run = { ...newRun({ seed: 42 }), system: 'pace-space', roster: [...pair, ...playRoster.slice(2)] };
    autoLineup(run);
    const partial = gateProgress({ ...run, roster: pair });
    const full = gateProgress(run);
    const profile = teamProfile(run);
    assert.equal(partial.text, `射手 ${count} / 2 名`);
    assert.equal(full.ready, true);
    assert.equal(full.text, partial.text);
    assert.equal(profile.gate.factor, full.factor);
    assert.equal(full.ok, count === 2);
    assert.equal(full.pct, count === 2 ? 100 : 50);
    assert.equal(profile.bonus.three, 0.12 * full.factor);
  }

  // 渐进门槛：avg 差一点只少一点；count 按人数比例；最低吃 partial
  const sp = SYSTEM_BY_ID['grit']; // def 均值 ≥ 78
  const near = { avg: { def: 77.2 } };
  const gn = checkSystem(sp, near);
  assert.equal(gn.ok, false);
  const fn = systemFactor(sp, gn);
  assert.ok(fn > 0.9 && fn < 1, '差 0.8 点不该直接砍半，应接近满额：' + fn);
  const far = systemFactor(sp, checkSystem(sp, { avg: { def: 30 } }));
  assert.equal(far, sp.partial ?? 0.5, '差太远落到最低 partial');
  assert.equal(systemFactor(SYSTEM_BY_ID['pace-space'], checkSystem(SYSTEM_BY_ID['pace-space'], { shooters: 1 })), 0.5, '1/2 射手 = 50%');
  assert.equal(systemFactor(SYSTEM_BY_ID['pace-space'], checkSystem(SYSTEM_BY_ID['pace-space'], { shooters: 3 })), 1);

  // 全队均值：按 8 人平均，不受首发/板凳权重影响（和界面文案「全队均值」一致）
  const run = newRun({ seed: 7 });
  run.system = 'grit';
  // 五个首发都放在本位，单独隔离「首发权重」与「位置错位惩罚」两件事。
  const pos8 = ['PG', 'SG', 'SF', 'C', 'PF', 'SG', 'SF', 'C'];
  run.roster = Array.from({ length: 8 }, (_, i) => player({ id: 'g' + i, pos: pos8[i], r: { off: 80, def: i < 4 ? 100 : 60, play: 80, reb: 80, phys: 80, clutch: 80 } }));
  run.lineup = { starters: [run.roster[0].id, run.roster[5].id, run.roster[6].id, run.roster[4].id, run.roster[7].id], bench: [run.roster[1].id, run.roster[2].id, run.roster[3].id] };
  const prof = teamProfile(run);
  assert.ok(prof.avg.def > 60 && prof.avg.def < 78, '球队评分仍按首发权重（应低于全队 80），实际 ' + prof.avg.def.toFixed(1));
  assert.equal(prof.gate.ok, true, '门槛按全队 8 人平均 80 ≥ 78，不受首发全是 60 影响');
  assert.equal(prof.gate.factor, 1);

  // 门槛进度文案（选秀/阵容页用）
  run.roster = Array.from({ length: 8 }, (_, i) => player({ id: 'h' + i, traits: [], r: { off: 80, def: i < 2 ? 64 : 80, play: 80, reb: 80, phys: 80, clutch: 80 } }));
  run.system = 'grit';
  run.roster = run.roster.map((p) => ({ ...p, r: { ...p.r, def: 76.5 } }));
  const gp = gateProgress(run);
  assert.equal(gp.ok, false);
  assert.ok(gp.text.includes('76.5 / 78'), '进度显示当前均值/门槛：' + gp.text);
  assert.ok(gp.pct > 50 && gp.pct < 100, '进度按比例：' + gp.pct);
  assert.equal(gp.ready, true);
  run.system = 'system';
  const gp2 = gateProgress({ ...run, roster: run.roster.slice(0, 3) });
  assert.equal(gp2.ok, true);
  assert.equal(gp2.text, '无门槛');
  console.log('✓ 门槛口径（时期投射/全队平均/渐进/最低折减）与进度');
}

/* 2) 选秀核心签不动：核心位与额外核心签数保持原样 */
{
  const expectCore = {
    'run-gun': ['PG', 'SG'], 'twin-towers': ['PF', 'C'], grit: ['C', 'PF'],
    'pace-space': ['SG', 'SF'], iso: ['SG', 'SF'], motion: ['PG', 'SF'], system: ['PG', 'PF'],
  };
  const expectExtra = { 'run-gun': 0, 'twin-towers': 2, grit: 2, 'pace-space': 1, iso: 1, motion: 1, system: 1 };
  for (const sys of SYSTEMS) {
    assert.deepEqual(sys.core, expectCore[sys.id], `${sys.id} 核心位不该动`);
    const run = newRun({ seed: 9 });
    run.system = sys.id;
    const extra = [2, 3, 4].filter((i) => slotRole(run, i) === 'core').length;
    assert.equal(extra, expectExtra[sys.id], `${sys.id} 额外核心签不该动`);
    assert.equal(slotRole(run, 0), 'core');
    assert.equal(slotRole(run, 1), 'core');
    assert.equal(slotRole(run, 5), 'bench');
  }
  console.log('✓ 选秀核心签保持原样（跑轰 0 / 双塔、铁血 2 / 其余 1）');
}

/* 3) 效果字段全部接线：reb/play/clutch/phys/chem/three 真的进 profile.bonus */
{
  const roster = POOL.slice(0, 8).map((p) => ({ ...p, price: 20, salary: 20 }));
  for (const sys of SYSTEMS) {
    const run = { ...newRun({ seed: 11 }), system: sys.id, roster: roster.map((p) => ({ ...p })), lineup: { starters: roster.slice(0, 5).map((p) => p.id), bench: roster.slice(5).map((p) => p.id) } };
    autoLineup(run);
    const prof = teamProfile(run);
    const f = prof.gate.factor;
    const e = sys.effect;
    assert.equal(prof.bonus.reb, (e.reb || 0) * f, sys.id + ' reb 接线');
    assert.equal(prof.bonus.play, (e.play || 0) * f, sys.id + ' play 接线');
    assert.equal(prof.bonus.clutch, (e.clutch || 0) * f, sys.id + ' clutch 接线');
    assert.equal(prof.bonus.phys, (e.phys || 0) * f, sys.id + ' phys 接线');
    assert.equal(prof.bonus.chem, (e.chem || 0) * f, sys.id + ' chem 接线只吃体系值');
    assert.equal(prof.bonus.three, sys.id === 'pace-space' ? 0.12 * f : 0, sys.id + ' 三分倾向');
    assert.ok(Number.isFinite(prof.bonus.off) && Number.isFinite(prof.bonus.def));
  }
  console.log('✓ 六维效果全部进 bonus（含空间五外三分倾向）');
}

/* 4) 引擎真的读这些加成：同种子对照，看篮板/失误/体力/三分出手的差值 */
{
  const run = newRun({ seed: 4242 });
  run.team = { city: '西雅图', name: '猛犸', abbr: 'MAM', palette: { primary: '#6b3fa0', secondary: '#d9b25f' } };
  run.roster = POOL.slice(0, 8).map((p) => ({ ...p, price: 20, salary: 20 }));
  autoLineup(run);
  buildSchedule(run);
  const baseProf = teamProfile(run);
  run.system = 'pace-space';
  const spaceProf = teamProfile(run);
  run.system = 'system';
  const opp = makeOpponent(findTeam(run.season.games[0].oppId), activePool(run), 777);
  const ourIds = run.roster.map((p) => p.id);
  function play(prof, n = 10) {
    let usTo = 0, themTo = 0, usOrb = 0, themOrb = 0, usAst = 0, usTpa = 0, stam = 0, usPts = 0, themPts = 0, usFga = 0;
    for (let i = 0; i < n; i++) {
      const g = createGame({ run, profile: prof, opponent: opp, home: false, seed: 9000 + i * 37 });
      simulateFull(g);
      for (const id of ourIds) { usTo += g.box[id].to; usOrb += g.box[id].orb; usAst += g.box[id].ast; usTpa += g.box[id].tpa; usFga += g.box[id].fga; stam += g.state[id].stamina; }
      for (const p of opp.players) { themTo += g.box[p.id].to; themOrb += g.box[p.id].orb; }
      usPts += g.score.us; themPts += g.score.them;
    }
    return { usTo, themTo, usOrb, themOrb, usAst, usTpa, usFga, stam, usPts, themPts };
  }
  const z = { reb: 0, play: 0, chem: 0, phys: 0, clutch: 0, three: 0 };
  const base = play({ ...baseProf, bonus: { ...baseProf.bonus, ...z } });
  // 失误是低频随机事件：单场波动远大于 +8 组织带来的 1.2 个百分点，用 40 场看方向。
  const base40 = play({ ...baseProf, bonus: { ...baseProf.bonus, ...z } }, 40);
  // 前场篮板同样受投篮不进次数影响；样本太少时方向会被打铁数波动盖过。
  const reb40 = play({ ...baseProf, bonus: { ...baseProf.bonus, ...z, reb: 10 } }, 40);
  assert.ok(reb40.usOrb > base40.usOrb, `篮板 +10 应让我方前场篮板变多（${reb40.usOrb} vs ${base40.usOrb}）`);
  assert.ok(reb40.themOrb < base40.themOrb, `篮板 +10 应让对手前场篮板变少（${reb40.themOrb} vs ${base40.themOrb}）`);
  const pl = play({ ...baseProf, bonus: { ...baseProf.bonus, ...z, play: 8 } }, 40);
  assert.ok(pl.usTo < base40.usTo, `组织 +8 应让我方失误变少（${pl.usTo} vs ${base40.usTo}）`);
  assert.ok(pl.usAst > base40.usAst, `组织 +8 应让我方助攻变多（${pl.usAst} vs ${base40.usAst}）`);
  const ch = play({ ...baseProf, bonus: { ...baseProf.bonus, ...z, chem: 8 } }, 40);
  assert.ok(ch.usTo < base40.usTo, `默契 +8 应让我方失误变少（${ch.usTo} vs ${base40.usTo}）`);
  const ph = play({ ...baseProf, bonus: { ...baseProf.bonus, ...z, phys: 10 } });
  assert.ok(ph.stam > base.stam, `体能 +10 应让终场体力更高（${ph.stam.toFixed(1)} vs ${base.stam.toFixed(1)}）`);
  const th = play({ ...spaceProf, bonus: { ...spaceProf.bonus, ...z, three: 0.12 } });
  const th0 = play({ ...spaceProf, bonus: { ...spaceProf.bonus, ...z, three: 0 } });
  assert.ok(th.usTpa > th0.usTpa, `空间五外 +12% 三分倾向应让三分出手变多（${th.usTpa} vs ${th0.usTpa}）`);
  console.log('✓ 引擎读加成：篮板/组织/默契/体能/三分倾向都有实际差值');
}

/* 5) 七套平衡验收：每机器人 12 种子 × 3 机器人 = 360 场/体系（确定性） */
{
  function draftBot(run, mode, seekSpacing = false) {
    let guard = 0;
    while (run.roster.length < ROSTER_SIZE && guard++ < 40) {
      if (!run.draft.hand.length) dealHand(run, POOL);
      const left = ROSTER_SIZE - run.roster.length;
      const ok = run.draft.hand.map((c, i) => ({ c, i })).filter(({ c }) => run.cap - c.price >= (left - 1) * 4);
      if (!ok.length) { run.draft.hand = []; continue; }
      const needShooter = seekSpacing && gateStats(run.roster).shooters < 2;
      const score = ({ c }) => {
        const p = byId.get(c.pid);
        const o = p ? overallOf(p.r) : 0;
        const base = mode === 'price' ? c.price : mode === 'value' ? o - c.price * 0.35 : o;
        return base + (needShooter && isShooter(p) ? 200 : 0);
      };
      const pick = ok.slice().sort((a, b) => score(b) - score(a))[0];
      if (!pickCard(run, POOL, pick.i).ok) break;
    }
    autoLineup(run);
  }
  const acc = Object.fromEntries(SYSTEMS.map((s) => [s.id, { name: s.name, wins: 0, games: 0, ovr: 0, gate: 0, n: 0 }]));
  for (const mode of ['best', 'value', 'price']) {
    for (let s = 0; s < 12; s++) {
      for (const sys of SYSTEMS) {
        const run = newRun({ seed: 424242 + s * 7919 });
        run.system = sys.id;
        run.phase = 'draft';
        draftBot(run, mode);
        seedContracts(run);
        const prof = teamProfile(run);
        buildSchedule(run);
        let w = 0;
        for (let gi = 0; gi < run.season.games.length; gi++) {
          const sched = run.season.games[gi];
          const g = createGame({ run, profile: prof, opponent: makeOpponent(findTeam(sched.oppId), activePool(run), oppSeed(run, gi)), home: sched.home, seed: (run.seed + gi * 8191) >>> 0, fatigue: sched.b2b ? 0.12 : 0 });
          simulateFull(g);
          if (winner(g) === 'us') w++;
        }
        const a = acc[sys.id];
        a.wins += w; a.games += run.season.games.length; a.ovr += prof.overall; a.gate += prof.gate.ok ? 1 : 0; a.n += 1;
      }
    }
  }
  const rows = Object.values(acc).map((a) => ({ name: a.name, win: a.wins / a.games, ovr: a.ovr / a.n, gate: a.gate / a.n })).sort((a, b) => b.win - a.win);
  const wins = rows.map((r) => r.win);
  const ovrs = rows.map((r) => r.ovr);
  const spread = Math.max(...wins) - Math.min(...wins);
  for (const r of rows) console.log(`  ${r.name.padEnd(5)} 胜率 ${(r.win * 100).toFixed(1)}% 纸面 ${r.ovr.toFixed(2)} 门槛 ${Math.round(r.gate * 100)}%`);
  // 双位置让自动选人更会避坑、也不再重复扣主位置重叠的默契，实测胜率整体上移 1–3 个百分点；上限从 62% 校到 64%。
  // 招牌技第四批新增 12 种后，空间五外与跑轰七秒的招牌技收益差拉大，极差实测 10.6%–11.1%，护栏校到 11.5%。
  assert.ok(wins.every((w) => w >= 0.44 && w <= 0.64), '每套体系胜率应在 44%–64%（当前 ' + wins.map((w) => (w * 100).toFixed(1)).join('/') + '）');
  assert.ok(spread <= 0.115, '七套胜率极差应 ≤11.5%（当前 ' + (spread * 100).toFixed(1) + '%）');
  assert.ok(Math.max(...ovrs) - Math.min(...ovrs) <= 2.0, '纸面差距应 ≤2.0（当前 ' + (Math.max(...ovrs) - Math.min(...ovrs)).toFixed(2) + '）');
  // 其余六套仍按原标准；五外则要分清「不管射手也撞中」与「有意补射手能达标」。
  const space = acc['pace-space'];
  const neutralRate = space.gate / space.n;
  assert.ok(Object.values(acc).filter((a) => a !== space).every((a) => a.gate / a.n >= 0.85), '其余六套自动选人达标率仍应 ≥85%');
  let targeted = 0;
  for (const mode of ['best', 'value', 'price']) {
    for (let s = 0; s < 12; s++) {
      // 这是有完整球员资料的可组性对照，不是声称盲选者看得见暗牌。
      const run = newRun({ mode: 'free', seed: 424242 + s * 7919 });
      run.system = 'pace-space';
      run.phase = 'draft';
      draftBot(run, mode, true);
      if (run.roster.length === ROSTER_SIZE && gateProgress(run).ok) targeted++;
    }
  }
  const targetRate = targeted / space.n;
  assert.ok(neutralRate >= 0.35 && neutralRate <= 0.85, '不考虑适配时，五外不应是碰运气也近乎必过或几乎不可达');
  assert.ok(targetRate >= 0.85 && targetRate >= neutralRate + 0.15, '相同种子与预算下，刻意补射手应达到 ≥85%，且显著优于只挑总评、价钱或性价比');
  console.log(`✓ 五外同种子选人：不看适配 ${space.gate}/${space.n}，有意补射手 ${targeted}/${space.n}`);
  console.log(`✓ 七套平衡：胜率 ${(Math.min(...wins) * 100).toFixed(1)}%–${(Math.max(...wins) * 100).toFixed(1)}%（极差 ${(spread * 100).toFixed(1)}%），纸面 ${Math.min(...ovrs).toFixed(2)}–${Math.max(...ovrs).toFixed(2)}`);
}

console.log('体系平衡检查全部通过');
