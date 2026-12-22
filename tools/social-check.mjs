// 球队社媒：发帖上限、球市工资帽、球星来投、流言与成就。
import assert from 'node:assert/strict';
import {
  ensureSocial, marketSummary, postGains, postHype, supportPlayer, criticizePlayer, postSeasonWrap,
  getRumors, respondRumor, advanceSocialSeason, marketStarFreeAgents, capLimit, fmtFans,
  marketDiscount, homeMarketBoost, teamBuff, playerFormBuff, tradeDiscount, consumeGameBuffs,
  criticismFires, teamChemBuff, lastGameLost, latestSocialGame,
  SOCIAL_BASE_FOLLOWERS, SHORT_MODE_FOLLOWERS, SOCIAL_POSTS_PER_SEASON,
} from '../js/sim/social.js';
import { ACHIEVEMENTS, checkAchievements } from '../js/data/achievements.js';
import { salaryOf } from '../js/sim/ratings.js';
import { POOL } from '../js/data/players.js';
import { ALL_PLAYERS } from '../js/data/player-editions.js';
import { newRun, autoLineup, buildSchedule } from '../js/state.js';
import { seedContracts } from '../js/dynasty.js';
import { findTeam } from '../js/data/teams.js';
import { teamProfile } from '../js/sim/ratings.js';
import { quickSim } from '../js/screens/season.js';
import { currentSeries, quickPlayoffGame, settleQuickPlayoffGame } from '../js/screens/bracket.js';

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

// 实际引擎比赛：常规赛与季后赛胜负相反时，批评必须按最近一次季后赛结果结算。
{
  const covered = new Set();
  for (let seed=1; seed<=24 && covered.size<2; seed++) {
    const run = newRun({seed});
    run.system = 'twin-towers';
    run.phase = 'season';
    run.roster = POOL.slice(0,8).map(p => ({ ...p, r: {...p.r} }));
    seedContracts(run); autoLineup(run); buildSchedule(run);
    const fixture=run.season.games[0];
    const regular=quickSim(run,findTeam(fixture.oppId),fixture);
    assert.ok(regular.g);
    run.phase='playoffs';
    run.bracket={round:0,rounds:[{name:'首轮',bestOf:5,series:[{a:'me',b:'ch2017',seedA:1,seedB:2,w:{a:0,b:0},done:false}]}]};
    const info=currentSeries(run);
    const game=quickPlayoffGame(run,findTeam(info.oppId),info,teamProfile(run));
    assert.ok(settleQuickPlayoffGame(run,game,info));
    const playoff=run.gameRecaps[0];
    assert.equal(playoff.playoff,true);
    if (playoff.win===fixture.result.win || covered.has(playoff.win)) continue;
    covered.add(playoff.win);
    assert.equal(lastGameLost(run), !playoff.win, '社媒必须使用真正最后一场季后赛结果');
    assert.equal(latestSocialGame(run), playoff, '预览标题和比分必须来自同一真实战报');
    const normal=run.roster.find(p=>!criticismFires(p));
    assert.ok(normal);
    assert.ok(criticizePlayer(run,normal.id).ok);
    assert.equal(run.social.buffs.players[normal.id].form,playoff.win ? -.2 : .1);
  }
  assert.equal(covered.size,2,'要覆盖常规胜季后负和常规负季后胜两方向');
}


// 无完整季后赛记录的老档只读确定的胜负；下一季不沿用上一季战报。
{
  const run=makeRun({seasonNo:2, phase:'playoffs',
    gameRecaps:[{seasonNo:1,playoff:true,win:false,us:70,them:100}],
    season:{record:{w:1,l:0},games:[{result:{win:true,us:101,them:90}}]}});
  const series={a:'me',b:'ch2017',w:{a:0,b:2},done:false};
  run.bracket={round:0,rounds:[{series:[series]}]};
  assert.deepEqual(latestSocialGame(run),{playoff:true,win:false});
  assert.equal(lastGameLost(run),true);
  series.w={a:1,b:2};
  assert.deepEqual(latestSocialGame(run),{playoff:true,win:null},'缺单场记录不可杜撰最后一局');
  series.w={a:1,b:3};series.done=true;series.winner='ch2017';
  assert.equal(lastGameLost(run),true,'旧档系列赛收官结果可以确定末场败');
  run.seasonNo=3;run.bracket=null;run.season={games:[],record:{w:0,l:0}};
  assert.equal(latestSocialGame(run),null,'新赛季不沿用上一季战报');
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
  assert.equal(postSeasonWrap(run).ok, true, '赛季总结独立于 4 次发帖额度');
  assert.equal(postSeasonWrap(run).ok, false, '赛季总结一季只能发一次');
  run.phase = 'offseason';
  assert.equal(respondRumor(run, second).ok, false);
  assert.equal(postHype(run).ok, false);
  assert.equal(run.social.posts, 5);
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
  assert.equal(marketSummary(run).postsLeft, 2, '免费总结不消耗已迁移的剩余额度');
}

// 免费总结和薪资动态不占额度；旧版曾把它们误计入已用次数，应补回。
{
  const run = makeRun({ phase: 'result', champion: true });
  advanceSocialSeason(run);
  assert.equal(marketSummary(run).postsLeft, 4);
  assert.ok(postSeasonWrap(run).ok);
  assert.equal(marketSummary(run).postsLeft, 4, '冠军总结免费，不触发错误回填');
  for (let i = 0; i < 4; i++) assert.ok(postHype(run).ok, '仍然能发完四条正常动态');
  assert.equal(postHype(run).ok, false);
  const loaded = makeRun({ phase: 'offseason', social: {
    settledSeason: 1, postSeason: 1, seasonPosts: 4, posts: 3,
    feed: [{ seasonNo: 1, kind: 'salary' }, { seasonNo: 1, kind: 'wrap' },
      { seasonNo: 1, kind: 'hype' }, { seasonNo: 1, kind: 'rumor' },
      { seasonNo: 1, kind: 'season' }, { seasonNo: 0, kind: 'support' }],
  } });
  assert.equal(marketSummary(loaded).postsLeft, 2, '旧档回填多算了两条免费动态');
  assert.ok(postHype(loaded).ok);
  assert.equal(marketSummary(loaded).postsLeft, 1, '新计数不能再次被免费动态占用');
  assert.ok(postHype(loaded).ok);
  assert.equal(postHype(loaded).ok, false);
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
  assert.equal(gains.hype, 5000);
  assert.equal(gains.support, 4800);
  assert.equal(gains.criticize, 6000, '点名批评涨粉高于力挺');
  assert.equal(gains.rumor['高'], 5500);
  assert.equal(gains.wrap, 8000);
  assert.equal(marketSummary(run).postsLeft, 4);
  assert.equal(marketSummary(run).followers, 40000);
  assert.equal(postGains(makeRun({ champion: true })).wrap, 45000);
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
  assert.ok(starsA.every((p) => p.marketStar && p.overall >= 83 && /愿意听报价/.test(p.marketNote) && p.age <= 24));
  const starBase = starsA[0];
  const starSrc = ALL_PLAYERS.find((p) => p.id === starBase.id);
  assert.equal(starBase.salary, Math.round(salaryOf(starSrc) * 2) / 2, '球星来投不预扣球市折扣');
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

// 球市加成与发帖短期效果：折扣 / 主场 / 赛前喊话 / 力挺 / 批评 / 流言折扣
{
  const run = makeRun({
    social: { followers: 2500000, posts: 0, seasonPosts: 0, postSeason: 1, feed: [], rumorReplies: {}, settledSeason: 0, wrapSeason: 0 },
  });
  assert.equal(marketDiscount(run), 0.03, '大球市：续约/自由球员 -3%');
  assert.equal(homeMarketBoost(run), 3, '大球市：主场进攻 1.2 + 3×0.6');
  // 赛前喊话：下一场进攻 +4，打完一场消耗
  assert.equal(postHype(run).ok, true);
  const tb = teamBuff(run);
  assert.ok(tb && ['off', 'def', 'tempo', 'chem'].includes(tb.kind), '喊话随机抽一种下一场加成');
  consumeGameBuffs(run);
  assert.equal(teamBuff(run), null, '打完一场消耗');
  // 力挺 2 场 +0.25 / 不吃激将的批评 2 场 -0.2 并拖累默契
  assert.equal(supportPlayer(run, 'p1').ok, true);
  assert.equal(playerFormBuff(run, 'p1'), 0.25);
  consumeGameBuffs(run);
  assert.equal(playerFormBuff(run, 'p1'), 0.25, '力挺还剩 1 场');
  consumeGameBuffs(run);
  assert.equal(playerFormBuff(run, 'p1'), 0);
  assert.equal(criticizePlayer(run, 'p1').ok, true);
  assert.equal(playerFormBuff(run, 'p1'), -0.2);
  assert.equal(teamChemBuff(run), -1, '不吃激将的性格会被批评拖累默契');
  consumeGameBuffs(run);
  assert.equal(playerFormBuff(run, 'p1'), -0.2, '批评作用 2 场');
  consumeGameBuffs(run);
  assert.equal(playerFormBuff(run, 'p1'), 0);
  assert.equal(teamChemBuff(run), 0, '默契惩罚只作用下一场');
  // 吃激将的性格：点名批评后 3 场手感 +0.3
  const firedRun = makeRun();
  const firedPlayer = POOL.find((p) => criticismFires(p));
  assert.ok(firedPlayer, '卡池里应有吃激将的球员');
  firedRun.roster[0] = { ...firedPlayer, price: 20 };
  assert.equal(criticizePlayer(firedRun, firedPlayer.id).ok, true);
  assert.equal(playerFormBuff(firedRun, firedPlayer.id), 0.3);
  assert.equal(teamChemBuff(firedRun), 0);
  consumeGameBuffs(firedRun);
  assert.equal(playerFormBuff(firedRun, firedPlayer.id), 0.3, '激将效果持续 3 场');
  consumeGameBuffs(firedRun);
  assert.equal(playerFormBuff(firedRun, firedPlayer.id), 0.3, '激将还剩 1 场');
  consumeGameBuffs(firedRun);
  assert.equal(playerFormBuff(firedRun, firedPlayer.id), 0);
  // 回应流言：本季交易折扣，换季后失效
  const rumors = getRumors(run, null);
  assert.ok(rumors.length);
  assert.equal(respondRumor(run, rumors[0]).ok, true);
  assert.equal(tradeDiscount(run), 0.08);
  run.seasonNo = 2;
  assert.equal(tradeDiscount(run), 0, '交易折扣只在本季有效');
}

// 喊话随机抽的四种加成都要能抽到（按种子固定）
{
  const kinds = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const run = makeRun({
      seed,
      social: { followers: 40000, posts: 0, seasonPosts: 0, postSeason: 1, feed: [], rumorReplies: {}, settledSeason: 0, wrapSeason: 0 },
    });
    postHype(run);
    kinds.add(teamBuff(run)?.kind);
  }
  assert.deepEqual([...kinds].sort(), ['chem', 'def', 'off', 'tempo'], '喊话能抽到进攻 / 防守 / 节奏 / 默契');
}

// 短赛程（单赛季 / 每日 / 每周）：起步 9 万粉、发帖涨粉 ×2
{
  const run = makeRun({
    shortMode: true,
    social: { followers: SHORT_MODE_FOLLOWERS, posts: 0, seasonPosts: 0, postSeason: 1, feed: [], rumorReplies: {}, settledSeason: 0, wrapSeason: 0 },
  });
  assert.equal(marketSummary(run).shortMode, true);
  assert.ok(postGains(run).hype >= 10000, '短赛程涨粉翻倍');
}

// 摆烂赛季会掉粉，但不会跌出当前球市等级
{
  const run = makeRun({
    phase: 'result',
    season: { record: { w: 2, l: 8 }, games: [], idx: 10 },
    social: { followers: 120000, posts: 0, seasonPosts: 0, postSeason: 1, feed: [], rumorReplies: {}, settledSeason: 0, wrapSeason: 0 },
  });
  const res = advanceSocialSeason(run);
  assert.ok(res.gain < 0, '2 胜 8 负会掉粉');
  assert.ok(run.social.followers >= 100000, '掉粉不跌破地区劲旅门槛');
}

// 成就：球市等级成就 + 单赛季挑战专属成就；半世纪 / 3000 万随 50 季一起取消
{
  const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
  for (const id of ['social-first', 'social-100k', 'social-1m', 'market-big', 'social-10m', 'dynasty-10', 'free-champ', 'tight-champ', 'era-champ', 'nostar-champ', 'chain-4']) {
    assert.ok(ids.has(id), `缺成就 ${id}`);
  }
  for (const id of ['social-30m', 'dynasty-50', 'dynasty-50-social']) assert.ok(!ids.has(id), `应删掉的成就 ${id}`);
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
  };
  const run = makeRun({
    phase: 'result',
    career: { seasons: 10, w: 60, l: 40, titles: 2 },
    social: { followers: 10000000, posts: 1, feed: [], rumorReplies: {} },
  });
  const got = checkAchievements(run).map((a) => a.id);
  assert.ok(got.includes('social-10m'));
  assert.ok(got.includes('dynasty-10'));
  assert.ok(!got.includes('dynasty-50'));
  assert.ok(fmtFans(10000000).includes('1000 万'));
  delete globalThis.localStorage;
}

console.log('✓ 球队社媒：4 次发帖、球市帽与折扣、主场、发帖短期效果、流言折扣、掉粉、成就与旧档兼容');
