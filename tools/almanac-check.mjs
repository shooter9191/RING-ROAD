// 活联盟 / 性格 / 王朝年鉴的边界：老档能读、快进能记、新闻不出 undefined。
import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule, simulateStandings, reserveSaveSlot, saveState, activateSaveSlot } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { quickSim, maybeNewsFlash } from '../js/screens/season.js';
import { closeModal } from '../js/ui/dom.js';
import { almanacSummary, recordAlmanacGame } from '../js/sim/almanac.js';
import { leagueHeadlines } from '../js/sim/league-life.js';
import { personalityOf, personalityPair } from '../js/data/personalities.js';

const run = newRun({ seed: 24681 });
run.phase = 'season';
run.roster = POOL.slice(0, 8).map((p) => ({ ...p }));
autoLineup(run);
buildSchedule(run);

const rows = simulateStandings(run);
assert.ok(rows.length > 8);
assert.ok(rows.every((r) => r.seed > 0 && r.w >= 0 && r.l >= 0 && (r.me || r.form)));
assert.deepEqual(simulateStandings(run), rows, '同一种子排名/近况必须稳定');
const news = leagueHeadlines(rows, run.seasonNo || 1);
assert.ok(news.length > 0);
assert.ok(news.every((n) => n.tag && n.text && !/undefined|NaN/.test(n.text)));

const game = run.season.games[0];
const opp = findTeam(game.oppId);
const { g } = quickSim(run, opp, game);
assert.ok(g, '快进应打出比赛');
const seqEvents = (g.events || []).filter((e) => e.seq);
assert.ok(seqEvents.length >= 5, '正式比赛应带 5v5 走位脚本');
const rosterIds = new Set([...g.rosters.us, ...g.rosters.them].map((p) => p.id));
for (const e of seqEvents) {
  assert.equal(e.seq.side, e.side, '走位脚本方向必须和事件一致');
  const last = e.seq.steps.at(-1)?.type;
  assert.ok(e.seq.steps.length >= 1 && (last === 'shot' || last === 'to'), '脚本应以出手或球权转换收尾');
  assert.ok(rosterIds.has(e.seq.handler) && rosterIds.has(e.seq.shooter), '脚本球员必须在场上');
  for (const s of e.seq.steps) for (const k of ['by', 'from', 'to']) {
    if (s[k]) assert.ok(rosterIds.has(s[k]), '走位步骤引用了不存在的球员');
  }
}
assert.equal(run.season.gameLog.length, 1);
const meRow = simulateStandings(run).find((r) => r.me);
assert.ok(meRow.form, '玩家队的近况应来自真实战绩');
assert.match(run.season.gameLog[0].oppName, new RegExp(opp.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
let summary = almanacSummary(run);
assert.equal(summary.gameLog.length, 1);
assert.ok(summary.seasons.length >= 1);

// 合成一场压哨险胜，验证纪录与瞬间
const me = run.roster[0];
const testPts = Math.max(41, (summary.records.playerHigh?.pts || 0) + 1);
const fake = {
  score: { us: 101, them: 100 },
  quarters: [{ us: 25, them: 25 }],
  box: { [me.id]: { pts: testPts, orb: 4, drb: 6, ast: 5, stl: 1, blk: 1 } },
  rosters: { us: run.roster.slice() },
  lastAttempt: { kind: 'make', q:4, clock: 0, side: 'us', pts: 2, by: me.id, score:{us:101,them:100} },
};
recordAlmanacGame(run, fake, run.season.games[1], { won: true, oppName: '测试队' });
summary = almanacSummary(run);
assert.equal(summary.records.playerHigh.pts, testPts);
assert.ok(summary.moments.some((m) => m.text.includes('压哨')), '压哨绝杀应进年鉴瞬间');
assert.ok(summary.moments.some((m) => m.text.includes(String(testPts))), '40+ 应进年鉴瞬间');

const rivalShot = { ...fake, rosters: { ...fake.rosters, them: [{ id: 'rival', cn: '对手前锋' }] },
  lastAttempt: { ...fake.lastAttempt, side: 'them', by: 'rival' } };
recordAlmanacGame(run, rivalShot, null, { won: true, playoff: true, oppName: '测试队' });
const buzzer = almanacSummary(run).moments.find(m => m.kind === 'buzzer');
assert.ok(buzzer.text.includes('对手前锋') && !buzzer.text.includes('绝杀'), '压哨追分要记给真正的出手人');
rivalShot.lastAttempt.score = { us: 100, them: 100 };
assert.equal(recordAlmanacGame(run, rivalShot, null, { won: true, playoff: true }).buzzer, false, '随后有罚球得分');

// 没玩过的新档、缺字段的旧档也不能把年鉴页打崩
const old = { seed: 1, seasonNo: 1, season: {}, roster: [], history: [], phase: 'season' };
const oldSummary = almanacSummary(old);
assert.equal(oldSummary.gameLog.length, 0);
assert.equal(oldSummary.moments.length, 0);

const a = personalityOf(POOL[0]);
const b = personalityOf(POOL[1]);
assert.equal(personalityOf(POOL[0]).id, a.id, '同一球员性格必须稳定');
assert.equal(personalityPair(a, a).v, personalityPair(a, a).v);
assert.ok(personalityPair(a, b).v >= -0.45 && personalityPair(a, b).v <= 0.4);

console.log('  ✓ 活联盟：近况可复现、新闻完整、老档年鉴可读');

// 同一个页面切换两个独立存档（即使种子相同），各自都应弹一次号外。
{
  class NodeDouble {
    constructor() { const classes=new Set(); this.classList={contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c)}; }
    append() {}
    setAttribute() {}
    addEventListener() {}
  }
  const modalRoot=new NodeDouble();
  globalThis.Node=NodeDouble;
  globalThis.document={createElement:()=>new NodeDouble(),getElementById:()=>modalRoot,querySelector:()=>modalRoot,
    body:new NodeDouble(),addEventListener(){},removeEventListener(){}};
  const data=new Map();
  globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
  const make=()=>{
    const r=newRun({seed:1});
    r.season.gameLog=[{no:1,seasonNo:1,oppName:'测试队',us:130,them:90,win:true,margin:40,home:true}];
    assert.ok(reserveSaveSlot(r)); assert.ok(saveState(r));
    return r;
  };
  const first=make(), second=make();
  maybeNewsFlash(first);assert.ok(modalRoot.classList.contains('is-open'));
  closeModal();
  maybeNewsFlash(second);assert.ok(modalRoot.classList.contains('is-open'),'换档不应吞掉第二局号外');
  closeModal();
  const reload=activateSaveSlot(second.slotId);
  maybeNewsFlash(reload);
  assert.equal(modalRoot.classList.contains('is-open'),false,'同一局读档后不重复弹');
}
