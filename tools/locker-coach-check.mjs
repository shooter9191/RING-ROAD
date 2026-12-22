// 真实赛果/伤病/新秀，旧档、重复领取、当季预算、独立教学回合。
import assert from 'node:assert/strict';
import { newRun, autoLineup, buildSchedule, saveState, loadState, SAVE_KEY } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { ALL_PLAYERS, editionsOf, personIdOf } from '../js/data/player-editions.js';
import { capLimit } from '../js/sim/social.js';
import { nextCap, recomputeCap, startNextSeason, initLeague } from '../js/dynasty.js';
import { seasonStory, resolveStory } from '../js/sim/season-stories.js';
import { drillBrief, playDrill } from '../js/sim/coach-drill.js';

const stored = new Map();
globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)), removeItem: (k) => stored.delete(k) };

function fixture() {
  const run = newRun({ seed: 2424 });
  Object.assign(run, { phase: 'season', seasonNo: 2, system: 'twin-towers', roster: POOL.slice(0, 8).map((p) => ({ ...structuredClone(p), price: 12 })) });
  autoLineup(run); initLeague(run); buildSchedule(run); recomputeCap(run);
  run.season.idx = 1;
  run.season.games[0].result = { us: 107, them: 99, win: true };
  run.season.record = { w: 1, l: 0 };
  return run;
}
const setPending = (run, id) => (run.storyPending = { key: `${run.seasonNo}:${run.season.idx}`, idx: run.season.idx, seasonNo: run.seasonNo, id });
const show = (run, id) => { setPending(run, id); return seasonStory(run); };
const find = (story, kind) => story.options.find((o) => o.change.kind === kind);
const r = fixture();
const pristine = JSON.stringify(r);
assert.equal(seasonStory(r).id, 'fans');
assert.equal(JSON.stringify(r), pristine, '只读预览不能写档、消耗随机数或发奖');
assert.equal(show(r, 'locker').id, 'fans', '赢球不应出现输球争执，包括旧档挂起的故事');
assert.equal(show(r, 'owner').id, 'fans', '没有伤病就不推空医疗奖励');
assert.equal(show(r, 'rookie').id, 'fans');
assert.equal(show(r, 'rival').id, 'fans');
const opponent = r.season.games[1];
r.rivalries = { [opponent.oppId]: { meetings: 2, w: 0, l: 2, name: '旧称' } };
const rivalry = show(r, 'rival');
assert.equal(rivalry.id, 'rival'); assert.ok(rivalry.body.includes(opponent.oppName)); assert.match(rivalry.body, /0 胜 2 负/);
r.season.games[0].result = { us: 96, them: 100, win: false };
const locker = show(r, 'locker');
assert.match(locker.body, /96 比 100/);
assert.ok(!find(locker, 'heal'));
r.training.chem = 3;
assert.ok(!show(r, 'locker').options.some((o) => o.change.skill === 'chem'), '满级不能冒充 +1');
r.training.chem = 1;
const talk = show(r, 'locker');
const trained = resolveStory(r, talk, talk.options.find(o => o.change.skill === 'chem').key);
assert.equal(r.training.chem, 2); assert.equal(trained.change.after, 2);
assert.equal(resolveStory(r, talk, talk.options[0].key), null); assert.equal(r.training.chem, 2);

const h = fixture();
h.roster[0].injury = 1; h.roster[1].injury = 3;
let story = show(h, 'owner');
assert.match(story.body, /3 场/);
const firstOffer = find(story, 'heal');
assert.equal(firstOffer.change.playerId, h.roster[1].id); assert.match(firstOffer.change.text, /3 → 1 场/);
h.roster[1].injury = 0;
assert.equal(resolveStory(h, story, firstOffer.key), null, '旧按钮不能悄悄换患者或换数值');
assert.equal(h.roster[0].injury, 1); assert.equal(h.storyLog?.length || 0, 0);
story = show(h, 'owner'); h.roster[0].playHurt = true;
const healed = resolveStory(h, story, find(story, 'heal').key);
assert.equal(h.roster[0].injury, 0); assert.equal(h.roster[0].playHurt, false); assert.match(healed.change.text, /1 → 0 场/);
assert.ok(saveState(h));
const reloaded = loadState();
assert.equal(reloaded.storyLog.length, 1); assert.equal(seasonStory(reloaded), null); assert.equal(resolveStory(reloaded, story, firstOffer.key), null);
setPending(reloaded, 'owner'); assert.equal(seasonStory(reloaded), null, '日志优先于残留挂起状态');

const k = fixture();
Object.assign(k.roster[0], { rookie: true, id: 'rk1-9', cn: '赵新' });
assert.match(show(k, 'rookie').body, /赵新/);
k.roster[0].injury = 1; assert.notEqual(show(k, 'rookie').id, 'rookie');
k.roster[0].injury = 0; k.seasonNo = 3;
assert.notEqual(show(k, 'rookie').id, 'rookie', '转队或保留 rookie 标志不能重算新秀年');
const real = ALL_PLAYERS.find(p => p.edition?.kind === 'rookie');
const forms = editionsOf(personIdOf(real));
k.roster[0] = { ...real, realRookie: true, rookie: true };
for (const f of forms) k.league.debut[f.id] = 3;
assert.equal(show(k, 'rookie').id, 'rookie');
k.league.debut[forms[0].id] = 2;
assert.notEqual(show(k, 'rookie').id, 'rookie', '同一人的较早时期进联盟不算当届新秀');

const budgetRun = fixture();
budgetRun.roster[2].injury = 2;
const { cap, baseCap } = budgetRun;
const capBefore = capLimit(budgetRun);
const forecast = nextCap(budgetRun);
const offer = show(budgetRun, 'owner');
const funding = find(offer, 'cap');
assert.equal(resolveStory(budgetRun, offer, 'wrong'), null);
const paid = resolveStory(budgetRun, offer, funding.key);
assert.equal(paid.change.after, cap + 3); assert.equal(capLimit(budgetRun), capBefore + 3);
assert.equal(recomputeCap(budgetRun), cap + 3); assert.equal(budgetRun.baseCap, baseCap);
assert.deepEqual(nextCap(budgetRun), forecast, '不把一次性预算算入下季预测');
const after = structuredClone(budgetRun);
assert.equal(resolveStory(budgetRun, offer, funding.key), null); assert.deepEqual(budgetRun, after);
startNextSeason(budgetRun);
assert.equal(budgetRun.seasonNo, 3); assert.equal(budgetRun.season.storyCapBonus, undefined);
assert.equal(capLimit(budgetRun), forecast.limit); assert.equal(recomputeCap(budgetRun), Math.round((cap + forecast.base - baseCap) * 10) / 10);

const maxed = fixture();
for (const key of Object.keys(maxed.training)) maxed.training[key] = 3;
const fallback = show(maxed, 'fans');
assert.deepEqual(fallback.options.map(o => o.change.kind), ['cap', 'pass']);
const oldMoney = maxed.cap;
assert.equal(resolveStory(maxed, fallback, 'pass').change.kind, 'pass');
assert.equal(maxed.cap, oldMoney);
const inert = fixture(); inert.phase = 'playoffs'; assert.equal(seasonStory(inert), null);
inert.phase = 'season'; inert.season.idx = 2; assert.equal(seasonStory(inert), null);

const originalStorage = new Map(stored);
assert.ok(stored.has(SAVE_KEY));
const originalCards = JSON.stringify(POOL);
const brief = drillBrief(); assert.equal(brief.clock, '0:18'); assert.equal(brief.score, '98 : 100');
assert.equal(brief.plays.length, 3); assert.equal(brief.leads.length, 2);
assert.ok(!('oppPlanId' in brief), '开打前只给教练判断');
const scores = new Set(), leadMatters = [];
for (const plan of brief.plays) {
  const attempts = brief.leads.map((p) => {
    const one = playDrill(plan.id, p.id);
    assert.deepEqual(playDrill(plan.id, p.id), one, '相同输入与种子可复现');
    assert.ok(one.report && one.insight.includes(p.name)); scores.add(one.points); return one;
  });
  leadMatters.push(attempts[0].report !== attempts[1].report);
}
assert.ok(scores.size > 1 && leadMatters.some(Boolean), '两组选择都应真正影响场上结果');
assert.equal(playDrill('fake', brief.leads[0].id), null); assert.equal(playDrill('iso', 'not-on-court'), null);
assert.equal(JSON.stringify(POOL), originalCards); assert.deepEqual(stored, originalStorage);
console.log('✓ 更衣室：赛果/医疗/真实新秀/宿敌/满级、过期与重复领取、旧档、本季预算和换季；练一球：六组选择、同条件重试、存档与卡池零写入');
