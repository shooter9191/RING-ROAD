// 球队社媒：发帖上限、球市工资帽、球星来投、流言与成就。
import assert from 'node:assert/strict';
import {
  ensureSocial, marketSummary, postGains, postHype, supportPlayer, criticizePlayer, postSeasonWrap,
  getRumors, respondRumor, advanceSocialSeason, marketStarFreeAgents, capLimit, fmtFans,
  SOCIAL_BASE_FOLLOWERS, SOCIAL_POSTS_PER_SEASON,
} from '../js/sim/social.js';
import { ACHIEVEMENTS, checkAchievements } from '../js/data/achievements.js';

function makeRun(over = {}) {
  return {
    seed: 424242,
    seasonNo: 1,
    baseCap: 140,
    cap: 140,
    phase: 'season',
    team: { name: '测试队' },
    roster: [{
      id: 'p1', cn: '测试球员', pos: 'PG', price: 20, salary: 20,
      r: { off: 85, def: 82, play: 88, reb: 60, phys: 80, clutch: 84 },
    }],
    season: { record: { w: 7, l: 3 }, games: [], idx: 0 },
    trades: { offers: [], done: false },
    ...over,
  };
}

// 旧档没有 social 也能自动补齐，默认 4 万粉、帽不涨
{
  const run = makeRun();
  const s = ensureSocial(run);
  assert.equal(s.followers, SOCIAL_BASE_FOLLOWERS);
  assert.equal(marketSummary(run).capLimit, 140);
  assert.ok(marketSummary(run).attendancePct >= 60 && marketSummary(run).attendancePct <= 100);
  assert.ok(marketSummary(run).gateM > 0);
  assert.equal(capLimit(makeRun({ baseCap: 110 })), 110);
}

// 每季 4 次发帖，第 5 次被拦；同种子结果可复现
{
  const a = makeRun();
  const b = makeRun();
  const firstA = postHype(a);
  const firstB = postHype(b);
  assert.equal(firstA.ok, true);
  assert.equal(firstA.entry.title, firstB.entry.title);
  assert.equal(firstA.gain, firstB.gain);
  assert.ok(firstA.gain > 0 && a.social.followers > SOCIAL_BASE_FOLLOWERS);
  for (let i = 1; i < SOCIAL_POSTS_PER_SEASON; i += 1) assert.equal(postHype(a).ok, true);
  assert.equal(postHype(a).ok, false);
  assert.equal(a.social.seasonPosts, SOCIAL_POSTS_PER_SEASON);
  assert.equal(a.social.feed.length, SOCIAL_POSTS_PER_SEASON);
}

// 发帖和回应共用额度；自动结算不消耗也不补发，换季才刷新。
{
  const run = makeRun();
  const [first, second] = getRumors(run);
  assert.ok(postHype(run).ok);
  assert.ok(supportPlayer(run, 'p1').ok);
  assert.ok(criticizePlayer(run, 'p1').ok);
  assert.equal(marketSummary(run).postsLeft, 1);
  assert.ok(respondRumor(run, first).ok);
  run.phase = 'result';
  advanceSocialSeason(run);
  assert.equal(marketSummary(run).postsLeft, 0, '赛季结算不能再送四次发帖');
  assert.equal(postSeasonWrap(run).ok, false);
  run.phase = 'offseason';
  assert.equal(respondRumor(run, second).ok, false);
  assert.equal(postHype(run).ok, false);
  assert.equal(run.social.posts, 4);
  run.seasonNo = 2;
  run.phase = 'season';
  assert.equal(marketSummary(run).postsLeft, 4);
  assert.ok(postHype(run).ok);
  assert.equal(marketSummary(run).postsLeft, 3);
}

// 旧档结算时清过计数，按本季发帖动态补回；自动战绩播报不算发帖。
{
  const run = makeRun({ phase: 'result', social: {
    settledSeason: 1, postSeason: 1, seasonPosts: 0, posts: 3,
    feed: [{ seasonNo: 1, kind: 'season' }, { seasonNo: 1, kind: 'hype' },
      { seasonNo: 1, kind: 'criticize' }, { seasonNo: 0, kind: 'support' }],
  } });
  assert.equal(marketSummary(run).postsLeft, 2);
  assert.ok(postSeasonWrap(run).ok);
  assert.equal(marketSummary(run).postsLeft, 1);
}

// 力挺/批评球员要有正增长，不在名单里要被拒绝
{
  const run = makeRun();
  assert.equal(supportPlayer(run, 'p1').ok, true);
  assert.equal(criticizePlayer(run, 'p1').ok, true);
  assert.equal(supportPlayer(run, 'missing').ok, false);
}

// 点击前能比较行动效果，预览不消耗额度，不修改球迷人数。
{
  const run = makeRun();
  const gains = postGains(run);
  assert.equal(gains.hype, 3000);
  assert.equal(gains.support, 2200);
  assert.equal(gains.criticize, 2000);
  assert.equal(gains.rumor['高'], 3300);
  assert.equal(gains.wrap, 5000);
  assert.equal(marketSummary(run).postsLeft, 4);
  assert.equal(marketSummary(run).followers, 40000);
  assert.equal(postGains(makeRun({ champion: true })).wrap, 18000);
}

// 球市升级立刻兑现工资帽加成；大球市会出现愿意来投的球星
{
  const run = makeRun({
    social: {
      followers: 2499990, posts: 0, seasonPosts: 0, postSeason: 1,
      feed: [], rumorReplies: {}, settledSeason: 0, wrapSeason: 0,
    },
  });
  const res = postHype(run);
  assert.equal(res.ok, true);
  assert.ok(run.social.followers >= 2500000);
  assert.equal(marketSummary(run).tier.id, 3);
  assert.equal(run.cap, 141, '从全国热门升到大球市，工资帽空间立刻 +1M');
  assert.equal(capLimit(run), 143, '大球市工资帽 = 基础 140 + 3');
  const starsA = marketStarFreeAgents(run, []);
  const starsB = marketStarFreeAgents(makeRun({ social: { ...run.social, feed: [], rumorReplies: {} } }), []);
  assert.equal(starsA.length, 2);
  assert.deepEqual(starsA.map((p) => p.id), starsB.map((p) => p.id));
  assert.ok(starsA.every((p) => p.marketStar && p.overall >= 83 && /少付/.test(p.marketNote)));
}

// 赛季结算只结算一次，冠军涨粉更多且有赛季帖子；总结不能重复发
{
  const a = makeRun();
  const first = advanceSocialSeason(a);
  const again = advanceSocialSeason(a);
  assert.equal(first.skipped, false);
  assert.ok(first.gain > 0);
  assert.equal(again.skipped, true);
  assert.equal(a.social.settledSeason, 1);

  const b = makeRun({ season: { record: { w: 6, l: 4 }, games: [], idx: 10 }, champion: true, phase: 'result' });
  const wrapRes = postSeasonWrap(b);
  assert.equal(wrapRes.ok, true);
  assert.equal(postSeasonWrap(b).ok, false);
  assert.ok(wrapRes.gain >= 12000);
}

// 流言有可信度、可回应一次，且不能绕过发帖上限
{
  const run = makeRun({
    social: { followers: 400000, posts: 3, seasonPosts: 3, postSeason: 1, feed: [], rumorReplies: {}, settledSeason: 0, wrapSeason: 0 },
  });
  const offers = [{ id: 'o1', giveId: 'p1', getPlayer: { id: 'p2', cn: '来投球员', pos: 'SF', r: { off: 80, def: 80, play: 75, reb: 78, phys: 80, clutch: 78 } }, fromName: '对手城', delta: 2 }];
  const rumors = getRumors(run, offers);
  assert.equal(rumors.length, 1);
  assert.ok(['高', '中', '低'].includes(rumors[0].trust));
  const reply = respondRumor(run, rumors[0]);
  assert.equal(reply.ok, true);
  assert.equal(respondRumor(run, rumors[0]).ok, false);
  assert.equal(postHype(run).ok, false, '回应流言也占本赛季发帖次数');
}

// 成就：新增社媒/球市/半世纪顶流，并保留旧成就
{
  const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
  for (const id of ['social-first', 'social-100k', 'social-1m', 'market-big', 'social-30m', 'dynasty-10', 'dynasty-50', 'dynasty-50-social']) {
    assert.ok(ids.has(id), `缺成就 ${id}`);
  }
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
  };
  const run = makeRun({
    phase: 'legacy',
    career: { seasons: 50, w: 300, l: 200, titles: 3 },
    social: { followers: 30000000, posts: 1, feed: [], rumorReplies: {} },
  });
  const got = checkAchievements(run).map((a) => a.id);
  assert.ok(got.includes('social-30m'));
  assert.ok(got.includes('dynasty-50'));
  assert.ok(got.includes('dynasty-50-social'));
  assert.ok(fmtFans(30000000).includes('3000 万'));
  delete globalThis.localStorage;
}

console.log('✓ 球队社媒：4 次发帖、球市帽、大球市球星来投、流言回应、成就与旧档兼容');
