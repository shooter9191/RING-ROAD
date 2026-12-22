// 角色与球权回归：主攻/副攻多出手，蓝领和组织后卫少抢分，内线少投三分，总分不膨胀。
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { newRun, autoLineup } from '../js/state.js';
import { teamProfile } from '../js/sim/ratings.js';
import { makeOpponent, createGame, simulateFull, winner } from '../js/sim/engine.js';
import { attackRoleOf } from '../js/sim/roles.js';
import { EDITION_THREE_SHARE } from '../js/data/shot-mix-editions.js';

let failed = 0;
function ok(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const roleKeys = new Set(['star', 'second', 'creator', 'big', 'glue', 'stretch']);
const poolRoles = new Set(POOL.map((p) => attackRoleOf(p).key));
ok('六种进攻角色都能推导出来', [...poolRoles].every((k) => roleKeys.has(k)) && poolRoles.size >= 5, [...poolRoles].join(','));

const stats = {};
const stretchSample = { fga: 0, tpa: 0, expected: 0 };
const bigMix = { high: { fga: 0, tpa: 0 }, low: { fga: 0, tpa: 0 } };
const top = { star: 0, second: 0, creator: 0, big: 0, glue: 0, stretch: 0 };
let totalUs = 0, totalThem = 0, topTotal = 0, ties = 0, bad = 0;
for (let i = 0; i < 80; i++) {
  const rnd = (() => { let s = 12345 + i * 17; return () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; }; })();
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
  totalUs += g.score.us;
  totalThem += g.score.them;
  for (const side of ['us', 'them']) {
    const roster = g.rosters[side];
    const seen = new Set();
    let best = null;
    for (const p of roster) {
      const role = attackRoleOf(p).key;
      if (!seen.has(p.id)) {
        seen.add(p.id);
        (stats[role] ??= { fga: 0, tpa: 0, players: 0 }).players++;
      }
      const b = g.box[p.id];
      if (!b) continue;
      const s = (stats[role] ??= { fga: 0, tpa: 0, players: 0 });
      s.fga += b.fga;
      s.tpa += b.tpa;
      const pct = EDITION_THREE_SHARE[p.sourceId || p.id];
      if (typeof pct === 'number') {
        if (role === 'stretch') {
          stretchSample.fga += b.fga; stretchSample.tpa += b.tpa;
          stretchSample.expected += b.fga * pct / 100;
        }
        const group = pct >= 30 ? bigMix.high : pct <= 10 ? bigMix.low : null;
        if (group && (p.pos === 'PF' || p.pos === 'C')) { group.fga += b.fga; group.tpa += b.tpa; }
      }
      if (b.fga && (!best || b.pts > best.pts)) best = { role, pts: b.pts };
    }
    if (best) { top[best.role]++; topTotal++; }
  }
}

const per = (k) => stats[k]?.fga / Math.max(1, stats[k]?.players) || 0;
const threeRate = (k) => (stats[k]?.tpa || 0) / Math.max(1, stats[k]?.fga || 1);
const avgUs = totalUs / 80, avgThem = totalThem / 80;
ok('80 场没有 NaN / 平局', bad === 0 && ties === 0, `bad=${bad} ties=${ties}`);
ok('两队平均得分仍在 90–135', avgUs > 90 && avgUs < 135 && avgThem > 90 && avgThem < 135, `${avgUs.toFixed(1)}-${avgThem.toFixed(1)}`);
ok('主攻核心场均出手明显高于蓝领', per('star') > per('glue') * 1.4, `${per('star').toFixed(1)} vs ${per('glue').toFixed(1)}`);
ok('蓝领和纯组织后卫很少拿队内得分王', (top.glue + top.creator) / Math.max(1, topTotal) < 0.1, `${top.glue + top.creator}/${topTotal}`);
ok('主攻/副攻占队内得分王多数', (top.star + top.second) / Math.max(1, topTotal) >= 0.6, `${top.star + top.second}/${topTotal}`);
ok('内线三分出手率明显低于后卫', threeRate('big') < threeRate('creator') * 0.7 && threeRate('big') < threeRate('second') * 0.7,
  `big ${threeRate('big').toFixed(2)} creator ${threeRate('creator').toFixed(2)} second ${threeRate('second').toFixed(2)}`);
// “空间内线”标签是球权角色，不等于他的每个年代都把 ≥25% 的球投在三分线外。
// 整组要吻合真实时期的出手量；原先的 25% 护栏保留给确有远投产量的 PF/C，再和低产量组对照。
const { fga, tpa, expected } = stretchSample;
const highRate = bigMix.high.tpa / bigMix.high.fga, lowRate = bigMix.low.tpa / bigMix.low.fga;
ok('有记录的空间角色出手分布贴近其时期样本', fga >= 200 && Math.abs((tpa - expected) / fga) < 0.08,
  `实测 ${(tpa / fga).toFixed(2)} 对照 ${(expected / fga).toFixed(2)}`);
ok('高三分产量内线三分占比仍 ≥25%，且显著高于传统内线',
  bigMix.high.fga >= 200 && bigMix.low.fga >= 200 && highRate >= 0.25 && highRate >= lowRate + 0.15,
  `高 ${highRate.toFixed(2)} 低 ${lowRate.toFixed(2)}`);

// 同种子临场逐回合与快进结果不变（角色权重不消耗额外随机数）
{
  const run = newRun({ seed: 77 });
  run.roster = POOL.slice(0, 8).map((p) => ({ ...p, price: p.salary }));
  autoLineup(run);
  const profile = teamProfile(run);
  const team = LEGEND_TEAMS[0];
  const opp = makeOpponent(team, POOL, 11);
  const a = createGame({ run, profile, opponent: opp, home: true, seed: 77 });
  simulateFull(a);
  const b = createGame({ run, profile, opponent: opp, home: true, seed: 77 });
  simulateFull(b);
  ok('同种子结果完全一致', a.score.us === b.score.us && a.score.them === b.score.them);
}

if (failed) { console.log(`\n${failed} 项未过`); process.exit(1); }
console.log('全部通过');
