// 回归检查：把这一轮修的几条纯逻辑盯住，防止以后又改坏。
// 用法：node tools/check-fixes.mjs
import { POOL } from '../js/data/players.js';
import { readFileSync } from 'node:fs';
import { LEGEND_TEAMS } from '../js/data/league.js';
import {
  newRun, simulateStandings, autoLineup, dealHand, pickCard, slotRole, ROSTER_SIZE,
} from '../js/state.js';
import { makeOpponent, createGame, simulate, simulateFull, nextQuarter, winner } from '../js/sim/engine.js';
import { teamProfile, positionsOf } from '../js/sim/ratings.js';
import { ensureBracket, currentSeries, simOthers } from '../js/screens/bracket.js';
import { buildOffers } from '../js/screens/trade.js';
import { DRIBBLE_MOVES } from '../js/ui/dribble-moves.js';
import {
  clutchFollowPose, clutchContestPose, playerRunSpeed, gaitForDistance, runCycle, beatGate,
  pickClutchMove, clutchMovePath, CLUTCH_MOVE_LABELS, pickDefenseReaction,
  clutchDefenseAnchor, clutchLiveMove,
  turnBlurAt,
} from '../js/ui/court-pixel.js';
import { pickHighlights } from '../js/ui/highlight.js';

let failed = 0;
function ok(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}
{
  const source = ['season', 'bracket']
    .map((name) => readFileSync(new URL(`../js/screens/${name}.js`, import.meta.url), 'utf8'))
    .join('\n');
  ok('集锦跳到最后仍会接着播最后一球', !/if\s*\(\s*skipped\s*\)\s*done\s*\(/.test(source));
  ok('集锦关闭直接结算，不再接最后一球', /onClose:\s*\(\)\s*=>\s*\{\s*done\(\);\s*\}/.test(source));
  const highlightSource = readFileSync(new URL('../js/ui/highlight.js', import.meta.url), 'utf8');
  ok('集锦关闭不触发 onFinish', !/if \(!finished\) finish\(true\)/.test(highlightSource));
  ok('快速模拟集锦按 5v5 回合演出', /court\.directSeq\(e\.seq/.test(highlightSource) && /g\.highlightEvents/.test(highlightSource));
  ok('快速集锦用短回合快速演出', /court\.directSeq\(e\.seq, shot, \{ quick: true \}\)/.test(highlightSource)
    && /setPace\(3\.0\)/.test(highlightSource));
  const sampleMakes = (side, kind, pts = 2) => ({ side, kind, pts, text: '', seq: { side } });
  const pickedHl = pickHighlights({
    highlightEvents: [
      sampleMakes('us', 'make', 3), sampleMakes('us', 'make'), sampleMakes('us', 'miss'),
      sampleMakes('them', 'make'), sampleMakes('them', 'miss'), sampleMakes('them', 'to'),
    ],
  });
  ok('快速集锦两队轮流且最多 4 条', pickedHl.length === 4
    && pickedHl.filter((e) => e.side === 'us').length === 2
    && pickedHl.filter((e) => e.side === 'them').length === 2);
  ok('双方都有两球时按队交替播放', pickedHl.map(e => e.side).join(',') === 'us,them,us,them');
  ok('快速集锦双方都留进球', pickedHl.some((e) => e.side === 'us' && e.kind === 'make')
    && pickedHl.some((e) => e.side === 'them' && e.kind === 'make'));
  const gameSource = readFileSync(new URL('../js/screens/game.js', import.meta.url), 'utf8');
  ok('临场倍速默认中档且不记忆上次选择', /speed:\s*1\b/.test(gameSource) && !/rr\.speed/.test(gameSource));
  const finalShotSource = readFileSync(new URL('../js/ui/final-shot.js', import.meta.url), 'utf8');
  ok('每场最后一球不再限定最后两分钟或罚球', !/shot\.clock\s*>\s*120/.test(finalShotSource) && !/shot\.kind\s*===\s*'ft'/.test(finalShotSource));
  const engineSource = readFileSync(new URL('../js/sim/engine.js', import.meta.url), 'utf8');
  ok('最后一球记录覆盖全场运动战出手', /else if \(ev\.kind === 'make' \|\| ev\.kind === 'miss'\)/.test(engineSource)
    && !/game\.q >= 4 && game\.clock <= 120/.test(engineSource));
}

console.log('选秀按位置走');
{
  const positions = new Set();
  let bad = 0;
  for (let t = 0; t < 40; t++) {
    const run = newRun({ seed: 900 + t * 13 });
    run.system = ['twin-towers', 'run-gun', 'grit', 'pace-space', 'iso', 'motion', 'system'][t % 7];
    run.phase = 'draft';
    let guard = 0;
    while (run.roster.length < ROSTER_SIZE && guard++ < 40) {
      if (!run.draft.hand.length) dealHand(run, POOL);
      // 每次挑最便宜的，保证 40 局都不会因为工资帽卡死
      const idx = run.draft.hand
        .map((c, i) => ({ c, i }))
        .sort((a, b) => a.c.price - b.c.price)[0].i;
      const res = pickCard(run, POOL, idx);
      if (!res.ok) break;
    }
    if (run.roster.length !== ROSTER_SIZE) { bad++; continue; }
    const starters = run.roster.filter((p) => p.slotIndex < 5);
    if (starters.map((p) => p.slot).sort().join(',') !== 'C,PF,PG,SF,SG'
      || !starters.every((p) => positionsOf(p).includes(p.slot))) bad++;
    for (const p of run.roster) positions.add(p.slot);
  }
  ok('40 局都能签满 8 人', bad === 0, `bad=${bad}`);
  ok('首发永远是 PG/SG/SF/PF/C 各一且都在能打的位置', bad === 0);
  ok('替补只可能是内线/锋线/后卫', [...positions].every((x) => ['PG', 'SG', 'SF', 'PF', 'C', 'F', 'G'].includes(x)), [...positions].join(','));
}

console.log('体系决定核心位');
{
  const run = newRun({ seed: 1 });
  run.system = 'twin-towers';
  const roles = [0, 1, 2, 3, 4].map((i) => slotRole(run, i));
  ok('双塔：前两签 + PF/C 是核心', roles.join(',') === 'core,core,green,core,core', roles.join(','));
  run.system = 'run-gun';
  const roles2 = [0, 1, 2, 3, 4].map((i) => slotRole(run, i));
  ok('跑轰：前两签 + SG 是核心', roles2.join(',') === 'core,core,green,green,green', roles2.join(','));
  ok('最后三签都是板凳', [5, 6, 7].every((i) => slotRole(run, i) === 'bench'));
}


console.log('对手名单回退');
{
  const fake = { id: 'x', name: '测试队', abbr: 'TST', color: '#888', off: 88, def: 88, pace: 98, style: '磨', five: ['Nobody One', 'Nobody Two', 'Nobody Three'] };
  const opp = makeOpponent(fake, POOL, 7);
  ok('名字里不出现英文', opp.players.every((p) => !/[A-Za-z]/.test(p.cn)), opp.players.map((p) => p.cn).join(','));
  ok('对不上号的用同位置真人补，不再叫「角色球员 N」', opp.players.filter((p) => p.cn.startsWith('角色球员')).length === 0, opp.players.map((p) => p.cn).join(','));
  ok('八个人不重复', new Set(opp.players.map((p) => p.cn)).size === opp.players.length);
  // 榜上写的攻防，应该在首发身上打出来
  const starters = opp.players.slice(0, 5);
  const avgOff = starters.reduce((s, p) => s + p.r.off, 0) / 5;
  const avgDef = starters.reduce((s, p) => s + p.r.def, 0) / 5;
  ok('首发平均攻防≈球队标称（±2）', Math.abs(avgOff - fake.off) <= 2 && Math.abs(avgDef - fake.def) <= 2, `off ${avgOff.toFixed(1)} def ${avgDef.toFixed(1)}`);
}

console.log('交易报价不重复送人');
{
  const run = newRun({ seed: 424242 });
  for (let i = 0; i < 8; i++) run.roster.push({ ...POOL[i * 3], price: POOL[i * 3].salary });
  const offers = buildOffers(run);
  const outs = offers.flatMap((o) => o.giveIds || [o.giveId]);
  ok('三笔报价都有内容', offers.length === 3, `got ${offers.length}`);
  ok('送出球员互不相同', new Set(outs).size === outs.length, outs.join(','));
  const gets = offers.flatMap((o) => o.getIds || [o.getPid]);
  ok('得到球员互不相同', new Set(gets).size === gets.length, gets.join(','));
}

console.log('季后赛主场分配');
{
  const run = newRun({ seed: 99 });
  run.season.record = { w: 4, l: 6 };
  run.season.idx = 10;
  run.season.standings = simulateStandings(run);
  const b = ensureBracket(run);
  const s = b.rounds[0].series[0];
  s.a = 'me'; s.b = 'chi96'; s.seedA = 8; s.seedB = 1; s.done = false;
  const homes = [];
  for (let g = 1; g <= 5; g++) {
    s.w = { a: g - 1, b: 0 };
    const inf = currentSeries(run);
    homes.push(inf ? (inf.home ? 'H' : 'A') : '?');
  }
  const bo5 = homes.join('');
  ok('BO5 低种子主场 = AAHHA', bo5 === 'AAHHA', bo5);
}

console.log('BO7 走 2-2-1-1-1');
{
  const run = newRun({ seed: 1001 });
  run.season.record = { w: 4, l: 6 };
  run.season.idx = 10;
  run.season.standings = simulateStandings(run);
  const b = ensureBracket(run);
  b.round = 2;
  b.rounds[2].series = [{
    a: 'me', b: 'chi96', seedA: 8, seedB: 1,
    w: { a: 0, b: 0 }, done: false, winner: null,
  }];
  const homes = [];
  for (let g = 1; g <= 7; g++) {
    b.rounds[2].series[0].w = { a: g - 1, b: 0 };
    const inf = currentSeries(run);
    homes.push(inf.home ? 'H' : 'A');
  }
  const pat = homes.join('');
  ok('BO7 低种子主场 = AAHHAHA', pat === 'AAHHAHA', pat);
}

console.log('其他系列赛走种子 rng');
{
  function runOnce() {
    const run = newRun({ seed: 20260101 });
    run.season.record = { w: 6, l: 4 };
    run.season.idx = 10;
    run.season.standings = simulateStandings(run);
    ensureBracket(run);
    const b = run.bracket;
    const mine = b.rounds[0].series.find((s) => s.a === 'me' || s.b === 'me');
    mine.done = true; mine.winner = 'me'; mine.w = { a: 3, b: 1 };
    simOthers(run);
    return b.rounds[0].series.filter((s) => s !== mine).map((s) => `${s.w.a}-${s.w.b}`).join(',');
  }
  const a = runOnce();
  const b = runOnce();
  ok('两次模拟结果一致', a === b, `${a} vs ${b}`);
}

console.log('引擎冒烟：300 场无 NaN / 无平局');
{
  const rnd = (() => { let s = 12345; return () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; }; })();
  let bad = 0, ties = 0, noShot = 0, badHl = 0, totalUs = 0, totalThem = 0;
  for (let i = 0; i < 300; i++) {
    const players = POOL.slice().sort(() => rnd() - 0.5).slice(0, 8);
    const run = newRun({ seed: i * 31 + 7 });
    run.roster = players.map((p) => ({ ...p, price: p.salary }));
    autoLineup(run);
    const profile = teamProfile(run);
    const team = LEGEND_TEAMS[i % LEGEND_TEAMS.length];
    const opp = makeOpponent(team, POOL, (i * 7919) ^ 0x1234);
    const g = createGame({ run, profile, opponent: opp, home: i % 2 === 0, seed: i * 97 + 3 });
    simulateFull(g);
    if (!Number.isFinite(g.score.us) || !Number.isFinite(g.score.them)) bad++;
    if (winner(g) === 'tie') ties++;
    if (!g.lastAttempt || !['make', 'miss'].includes(g.lastAttempt.kind)) noShot++;
    const hl = g.highlightEvents || [];
    if (!hl.length || !hl.every((e) => e.side && e.seq && e.onCourt && Array.isArray(e.onCourt.us))) badHl++;
    totalUs += g.score.us; totalThem += g.score.them;
  }
  ok('没有 NaN', bad === 0, `bad=${bad}`);
  ok('没有平局收场', ties === 0, `ties=${ties}`);
  ok('每场都有最后一球可回放', noShot === 0, `noShot=${noShot}`);
  ok('每场快进都留下带 seq / 当时阵容的集锦回合', badHl === 0, `badHl=${badHl}`);
  const avgUs = totalUs / 300, avgThem = totalThem / 300;
  ok('比分在合理区间', avgUs > 90 && avgUs < 135 && avgThem > 90 && avgThem < 135, `${avgUs.toFixed(1)} - ${avgThem.toFixed(1)}`);
  console.log(`    场均 ${avgUs.toFixed(1)} - ${avgThem.toFixed(1)}`);
}

console.log('最后一球动作保持');
{
  ok('转身全身运动模糊覆盖整个动作', turnBlurAt(0) === 0 && turnBlurAt(1) === 0
    && turnBlurAt(0.25) > 0.8 && turnBlurAt(0.5) > 0.99 && turnBlurAt(0.75) > 0.8);
  const courtSource = readFileSync(new URL('../js/ui/court-pixel.js', import.meta.url), 'utf8');
  ok('转身不再切侧脸画片', !/drawSideHead|sideTurn/.test(courtSource) && /motionBlur/.test(courtSource));
  const tShoot = 620, releaseAt = 1170, arrive = 2270, tContest = 880;
  ok('出手前不出手', clutchFollowPose(tShoot - 1, tShoot, releaseAt, arrive) === null);
  ok('出手瞬间跟上', clutchFollowPose(releaseAt, tShoot, releaseAt, arrive) === 0.5);
  ok('球到筐前投篮者保持跟随动作', Math.abs(clutchFollowPose(arrive, tShoot, releaseAt, arrive) - 0.74) < 1e-9);
  ok('球到筐后仍保持跟随动作', clutchFollowPose(arrive + 300, tShoot, releaseAt, arrive) === 0.74);
  ok('防守者起跳到球到筐一直举手', clutchContestPose(tContest - 1, tContest, arrive) === null
    && Math.abs(clutchContestPose(arrive, tContest, arrive) - 0.45) < 1e-9);
  ok('球到筐后才收手', clutchContestPose(arrive + 300, tContest, arrive) === 1);
  const descending = clutchContestPose(arrive + 130, tContest, arrive);
  ok('关键球封盖从最高点连续落下', descending > 0.45 && descending < 1);
}

console.log('最后一球多段动作');
{
  const jordan = { id: 'p074', en: 'Michael Jordan', pos: 'SG', era: '1980s', traits: ['中距离大师', '关键先生'] };
  const shaq = { id: 'p075', en: "Shaquille O'Neal", pos: 'C', era: '1990s', traits: ['内线霸主'] };
  const curry = { id: 'p127', en: 'Stephen Curry', pos: 'PG', era: '2010s', traits: ['三分核弹', '无球跑动'] };
  const iverson = { id: 'p105', en: 'Allen Iverson', pos: 'SG', era: '2000s', traits: ['突破尖刀', '持球大核'] };
  const ctx = (points, clock, label = '最后一投') => ({ points, label, clock });
  const mj = pickClutchMove(jordan, ctx(2, 12));
  const sh = pickClutchMove(shaq, ctx(2, 12));
  ok('乔丹关键球走招牌后仰类动作', ['spin', 'stepback', 'jab'].includes(mj), mj);
  ok('大个子关键球走脚步或强起', ['euro', 'dream', 'jab', 'spin'].includes(sh), sh);
  ok('同样条件总是选到同一个动作', pickClutchMove(jordan, ctx(2, 12)) === mj);
  ok('三分压哨彩蛋能出超远', pickClutchMove(curry, ctx(3, 1, '绝杀')) === 'deep');
  ok('普通三分不乱用超远', pickClutchMove(curry, ctx(3, 30)) !== 'deep');
  const seen = new Set();
  for (const p of [jordan, shaq, curry, iverson]) {
    for (const points of [2, 3]) for (const clock of [1, 5, 10, 20, 30]) {
      seen.add(pickClutchMove(p, ctx(points, clock)));
    }
  }
  ok('八套动作都能出现', Object.keys(CLUTCH_MOVE_LABELS).every((id) => seen.has(id)), [...seen].join(','));
  ok('最后一球每个动作都接上 5v5 运球库', Object.keys(CLUTCH_MOVE_LABELS).every((id) => DRIBBLE_MOVES[clutchLiveMove(id)]));
  ok('后撤步真的往回走', clutchMovePath('stepback', 1).dx < -15);
  ok('拜佛会在中间停住', clutchMovePath('hesitate', 0.5).moving === false);
  ok('试探步先迈再收', clutchMovePath('jab', 1).dx > 5 && clutchMovePath('jab', 1).moving === false);
  ok('超远压哨站得更靠后', clutchMovePath('deep', 1).dx >= 0 && clutchMovePath('crossover', 1).dx > 20);
}

console.log('最后一球防守反应');
{
  ok('超远压哨防守人定在原地', pickDefenseReaction({ id: 'p099' }, { move: 'deep' }) === 'frozen');
  ok('拜佛会点飞防守人', pickDefenseReaction({ id: 'p099' }, { move: 'hesitate' }) === 'bite');
  ok('试探步会点飞防守人', pickDefenseReaction({ id: 'p099' }, { move: 'jab' }) === 'bite');
  ok('变向会晃倒防守人', pickDefenseReaction({ id: 'p099' }, { move: 'crossover' }) === 'stumble');
  ok('转身会晃倒防守人', pickDefenseReaction({ id: 'p099' }, { move: 'spin' }) === 'stumble');
  ok('后撤步会晃倒防守人', pickDefenseReaction({ id: 'p099' }, { move: 'stepback' }) === 'stumble');
  ok('慢脚欧洲步会晃倒，顶级防守不会', pickDefenseReaction({ r: { def: 74 } }, { move: 'euro' }) === 'stumble'
    && pickDefenseReaction({ r: { def: 90 } }, { move: 'euro' }) === 'normal');
  ok('被盖时防守人正常起跳', pickDefenseReaction({ id: 'p099' }, { move: 'crossover', blocked: true }) === 'normal');
  {
    const stumbleBase = { crossover: 194, spin: 186, stepback: 250, euro: 186 };
    const clear = ['crossover', 'spin', 'stepback', 'euro'].every((move) => {
      const fade = move === 'stepback' || move === 'spin' ? -30 : -9;
      const a = clutchDefenseAnchor(move, 'stumble', stumbleBase[move], fade);
      return a && a.defX - a.finalShX >= 60;
    });
    ok('晃倒后防守人落在投篮人落脚点之外', clear);
  }
}

console.log('临场跑位速度');
{
  const speeds = [0.9, 1.1, 1.6].map((p) => playerRunSpeed(p));
  ok('倍速切换也不会把跑位拉成瞬移', speeds.every((v) => v >= 40 && v <= 54), speeds.map((v) => v.toFixed(1)).join('/'));
  ok('跑位到位才提前切下一拍', !beatGate(400, true, 620, 2600) && beatGate(650, true, 620, 2600));
  ok('跑位没到位也不会无限等', !beatGate(2000, false, 620, 2600) && beatGate(2600, false, 620, 2600));
}

console.log('临场跑位脚步');
{
  const a = runCycle(0, 1);
  const b = runCycle(Math.PI, 1);
  const fwd = runCycle(Math.PI / 2, 1);
  const back = runCycle(Math.PI * 1.5, 1);
  ok('左右脚交替抬起', a.footL[1] < a.footR[1] && b.footR[1] < b.footL[1]);
  ok('左右脚前后交替迈步', fwd.footL[0] > fwd.footR[0] && back.footR[0] > back.footL[0]);
  ok('跑动相位跟着移动距离累加', gaitForDistance(120, 1) > gaitForDistance(60, 1) && gaitForDistance(60, 1) > 0);
  ok('身体随着步频上下起伏', a.bob > 0 && runCycle(Math.PI / 2, 1).bob < 0.01);
  ok('脚尖跟着落地翘起 / 蹬地下压', a.toeL < 0 && runCycle(Math.PI * 1.5, 1).toeL > 0 && runCycle(0, 1).toeL !== runCycle(0, 1).toeR);
}

console.log('逐回合临场与整场快进一致');
{
  const run = newRun({ seed: 7 });
  run.roster = POOL.slice(0, 8).map((p) => ({ ...p, price: p.salary }));
  autoLineup(run);
  const profile = teamProfile(run);
  const opp = makeOpponent(LEGEND_TEAMS[0], POOL, 11);
  const a = createGame({ run, profile, opponent: opp, home: true, seed: 77 });
  simulateFull(a);
  const b = createGame({ run, profile, opponent: opp, home: true, seed: 77 });
  b.autoManageUs = true;
  let guard = 0;
  let sequences = 0;
  let blocked = null;
  while (b.stage !== 'final' && guard++ < 400) {
    if (b.stage === 'break') nextQuarter(b);
    simulate(b, { maxPossessions: 1, stopAtClutch: false });
    for (const e of b.courtEvents || []) {
      if (e.seq?.steps?.some((s) => ['pass', 'screen', 'cut', 'run'].includes(s.type))) sequences++;
      if (!blocked && e.kind === 'miss' && e.blocked) blocked = e;
    }
    if (b.stage === 'break') nextQuarter(b);
  }
  ok('逐回合推进能打完整场', b.stage === 'final', `stage=${b.stage}`);
  ok('临场逐回合结果与快进完全相同', a.score.us === b.score.us && a.score.them === b.score.them
    && JSON.stringify(a.quarters) === JSON.stringify(b.quarters), `${a.score.us}-${a.score.them} / ${b.score.us}-${b.score.them}`);
  ok('5v5 回合脚本里真的跑传球 / 掩护 / 空切', sequences > 0, `sequences=${sequences}`);
  ok('被盖事件带封盖人 id 和名字', !!blocked && !!blocked.blocker && !!blocked.blockerName
    && blocked.text.includes(blocked.blockerName), blocked ? `${blocked.blockerName}` : 'no blocked miss');
}

console.log('');
console.log(failed === 0 ? '全部通过' : `${failed} 项未通过`);
process.exit(failed === 0 ? 0 : 1);
