// 赛制与球市联动：标准/每日每周/挑战（盲选）/娱乐局（自选）规则、徽章与成就、球市对比赛与续约的加成。
import assert from 'node:assert/strict';
import { newRun, autoLineup } from '../js/state.js';
import {
  CHALLENGES, applyChallenge, CHALLENGE_BY_ID, dailyChallenge, weeklyChallenge,
  runKind, isRankedRun, singleSeasonRun, canContinueDynasty, singleBadge, runLabel,
} from '../js/data/challenges.js';
import { DYNASTY_MAX_SEASONS, startNextSeason, resignPriceOf } from '../js/dynasty.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent } from '../js/sim/engine.js';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import {
  socialFollowers, marketSummary, postHype, supportPlayer, consumeGameBuffs,
  homeMarketBoost, marketDiscount, SHORT_MODE_FOLLOWERS, SOCIAL_BASE_FOLLOWERS,
} from '../js/sim/social.js';
import { BADGES, loadBadges, markBadge } from '../js/data/badges.js';
import { checkAchievements, ACHIEVEMENTS } from '../js/data/achievements.js';

function fresh(kind, over = {}) {
  const run = newRun({ mode: 'blind', seed: 4242 });
  if (kind === 'daily') applyChallenge(run, dailyChallenge(new Date(2026, 11, 15)));
  else if (kind === 'weekly') applyChallenge(run, weeklyChallenge(new Date(2026, 11, 15)));
  else applyChallenge(run, CHALLENGE_BY_ID[kind]);
  return Object.assign(run, over);
}

// 1) 赛制：标准局；每日 1 季、每周 5 季（盲选）；挑战条件链（盲选）；娱乐局（自选）
{
  const kinds = new Map(CHALLENGES.map((c) => [c.id, c.group]));
  assert.equal(kinds.get('standard'), 'standard');
  assert.equal(kinds.get('daily'), 'period');
  assert.equal(kinds.get('weekly'), 'period');
  for (const id of ['chain-cap', 'chain-nostar', 'chain-twin', 'chain-old']) assert.equal(kinds.get(id), 'challenge', `${id} 是挑战`);
  for (const id of ['free', 'tight-cap', 'era-90s', 'no-superstar']) {
    assert.equal(kinds.get(id), 'casual', `${id} 是娱乐局`);
    assert.equal(CHALLENGE_BY_ID[id].free, true, `${id} 只能自选`);
  }

  const standard = fresh('standard');
  assert.equal(runKind(standard), 'standard');
  assert.equal(standard.mode, 'blind', '标准局只能盲选');
  assert.equal(isRankedRun(standard), true, '标准局上王朝排行榜');
  assert.equal(canContinueDynasty(standard), true);
  assert.equal(singleBadge(standard), null);
  assert.equal(socialFollowers(standard), SOCIAL_BASE_FOLLOWERS, '标准局仍从 4 万粉起步');
  assert.equal(runLabel(standard), '标准局');

  // 娱乐局：无论入口传什么模式，applyChallenge 都纠正成自选；单赛季；不上榜；有徽章
  for (const [id, badge, name] of [['free', '自由组队冠军', '自由组队'], ['tight-cap', '紧箍咒冠军', '工资帽紧箍咒'], ['era-90s', '年代冠军', '80–90 年代'], ['no-superstar', '无超巨冠军', '无超巨']]) {
    const r = fresh(id);
    assert.equal(r.mode, 'free', `${id} 只能自选`);
    assert.equal(runKind(r), 'casual');
    assert.equal(isRankedRun(r), false, `${id} 不上榜`);
    assert.equal(singleSeasonRun(r), true);
    assert.equal(canContinueDynasty(r), false, `${id} 单赛季`);
    assert.deepEqual(singleBadge(r), { id, name: badge });
    assert.equal(runLabel(r), name);
    assert.equal(socialFollowers(r), SHORT_MODE_FOLLOWERS, `${id} 短赛程起步 9 万粉`);
  }
  // 入口误传自选也不能把挑战/标准局变成自选
  const forcedBlind = newRun({ mode: 'free', seed: 42 });
  applyChallenge(forcedBlind, CHALLENGE_BY_ID['chain-cap']);
  assert.equal(forcedBlind.mode, 'blind', '挑战只能盲选');

  for (const [id, badge] of [['chain-cap', '链一通关'], ['chain-nostar', '链二通关'], ['chain-twin', '链三通关'], ['chain-old', '链四通关']]) {
    const r = fresh(id);
    assert.equal(r.mode, 'blind', `${id} 只能盲选`);
    assert.equal(runKind(r), 'challenge');
    assert.equal(isRankedRun(r), false, `${id} 不上榜`);
    assert.equal(canContinueDynasty(r), false, `${id} 单赛季`);
    assert.equal(singleBadge(r).name, badge, `${id} 徽章`);
    assert.equal(socialFollowers(r), SHORT_MODE_FOLLOWERS, `${id} 短赛程起步粉`);
  }

  const daily = fresh('daily');
  assert.equal(runKind(daily), 'daily');
  assert.equal(daily.mode, 'blind', '每日只能盲选');
  assert.equal(isRankedRun(daily), false, '每日挑战走种子榜');
  assert.equal(canContinueDynasty(daily), false, '每日只打 1 季，打完结束');
  assert.equal(singleBadge(daily), null, '每日挑战不发单季徽章');
  assert.equal(daily.period.sprint, 1);
  assert.equal(socialFollowers(daily), SHORT_MODE_FOLLOWERS);

  const weekly = fresh('weekly');
  assert.equal(runKind(weekly), 'weekly');
  assert.equal(weekly.mode, 'blind', '每周只能盲选');
  assert.equal(isRankedRun(weekly), false, '每周冲刺走种子榜');
  assert.equal(canContinueDynasty(weekly), true, '每周第 1-4 季可以继续');
  weekly.seasonNo = 5;
  assert.equal(canContinueDynasty(weekly), false, '每周第 5 季打完结束');
  assert.equal(singleBadge(weekly), null);

  // 旧档：没有 singleSeason 标记的自选/挑战局仍可打完，但不上榜
  const oldFree = fresh('free');
  delete oldFree.shortMode;
  delete oldFree.singleSeason;
  oldFree.social.followers = SOCIAL_BASE_FOLLOWERS;
  assert.equal(isRankedRun(oldFree), false, '旧档自选局不上榜');
  assert.equal(canContinueDynasty(oldFree), true, '旧档照常打完');
  assert.equal(runLabel(oldFree), '自由组队');

  // 王朝上限 15 季
  const run = fresh('standard');
  run.seasonNo = DYNASTY_MAX_SEASONS;
  startNextSeason(run);
  assert.equal(run.seasonNo, DYNASTY_MAX_SEASONS, '标准局最多 15 季，不能误开第 16 季');
}
console.log('✓ 赛制：标准/每日每周盲选上榜、挑战条件链盲选单赛季、娱乐局自选单赛季');

// 2) 单赛季夺冠：专属成就 + 徽章；没夺冠不算通关
{
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
  };
  assert.equal(BADGES.length, 8, '8 枚单季徽章');
  const championRun = (kind) => fresh(kind, {
    phase: 'result', champion: true,
    season: { record: { w: 8, l: 2 }, games: [], idx: 10, seed: 3 },
    roster: POOL.slice(0, 8).map((p) => ({ ...p, r: { ...p.r }, price: p.salary, salary: p.salary })),
    trades: { offers: [], done: false },
    career: { w: 8, l: 2, titles: 1, seasons: 1 },
  });
  for (const [kind, ach] of [['free', 'free-champ'], ['tight-cap', 'tight-champ'], ['era-90s', 'era-champ'], ['no-superstar', 'nostar-champ'], ['chain-old', 'chain-4']]) {
    const r = championRun(kind);
    const got = checkAchievements(r).map((a) => a.id);
    assert.ok(got.includes(ach), `${kind} 夺冠解锁 ${ach}`);
    if (kind !== 'free') assert.ok(!got.includes('free-champ'), `${kind} 不应拿自由组队成就`);
    assert.equal(markBadge(singleBadge(r).id), true, `${kind} 首次点亮徽章`);
  }
  assert.equal(loadBadges().length, 5, '点亮 5 枚徽章');
  const lost = fresh('tight-cap', {
    phase: 'result', champion: false,
    season: { record: { w: 5, l: 5 }, games: [], idx: 10, seed: 6 },
    roster: POOL.slice(0, 8).map((p) => ({ ...p, r: { ...p.r }, price: p.salary, salary: p.salary })),
    trades: { offers: [], done: false },
  });
  const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
  assert.ok(ids.has('tight-champ'));
  assert.ok(!checkAchievements(lost).map((a) => a.id).includes('tight-champ'), '没夺冠不算通关');
  delete globalThis.localStorage;
}
console.log('✓ 单赛季通关：夺冠点亮徽章与专属成就，没夺冠不算');

// 3) 球市影响主线：主场加成、发帖手感/进攻、续约折扣
{
  const players = POOL.slice(0, 8).map((p) => ({ ...p, price: p.salary }));
  const run = newRun({ seed: 77 });
  run.roster = players;
  autoLineup(run);
  const profile = teamProfile(run);
  const opp = makeOpponent(LEGEND_TEAMS[0], POOL, 11);
  const baseOff = (r, home) => createGame({ run: r, profile, opponent: opp, home, seed: 9 }).bonus.us.off - profile.bonus.off;

  assert.equal(baseOff(run, true), 1.2, '本地新军主场 +1.2');
  assert.equal(baseOff(run, false), 0, '客场没有主场加成');

  run.social = { followers: 2500000, posts: 0, seasonPosts: 0, postSeason: 1, feed: [], rumorReplies: {}, settledSeason: 0, wrapSeason: 0 };
  assert.equal(homeMarketBoost(run), 3);
  assert.equal(baseOff(run, true), 3, '大球市主场 +3.0');
  assert.equal(marketDiscount(run), 0.03, '大球市续约/自由球员 -3%');
  const p0 = POOL[0];
  const withDisc = resignPriceOf(run, p0);
  const noDisc = Math.round(p0.salary * 1.1 * 1 * 2) / 2;
  assert.ok(withDisc < noDisc, '球市折扣作用到续约价');

  const before = createGame({ run, profile, opponent: opp, home: true, seed: 9 });
  postHype(run);
  supportPlayer(run, players[0].id);
  const after = createGame({ run, profile, opponent: opp, home: true, seed: 9 });
  assert.equal(after.bonus.us.off - before.bonus.us.off, 4, '赛前喊话给下一场 +4 进攻');
  assert.ok(after.state[players[0].id].form - before.state[players[0].id].form >= 0.19, '力挺让该球员手感 +0.2');
  consumeGameBuffs(run);
  const later = createGame({ run, profile, opponent: opp, home: true, seed: 9 });
  assert.equal(later.bonus.us.off, before.bonus.us.off, '打一场后喊话加成消耗');
  assert.equal(marketSummary(run).homeBoost, 3);
}
console.log('✓ 球市影响主线：主场加成、续约折扣、发帖进攻/手感加成随比赛消耗');

console.log('全部通过');
