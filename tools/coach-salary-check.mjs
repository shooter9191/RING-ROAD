// 社媒改版：教练组解读、降薪谈判、包装销与旧档兼容。
import assert from 'node:assert/strict';
import { rng } from '../js/ui/dom.js';
import { POOL } from '../js/data/players.js';
import { newRun, makeCard } from '../js/state.js';
import { autoLineup } from '../js/state.js';
import { teamProfile } from '../js/sim/ratings.js';
import { createGame, makeOpponent, nextQuarter } from '../js/sim/engine.js';
import {
  PLAN_BY_ID, coachRead, coachStaffForTier, opponentPlanFor, opponentTacticsFor, COACH_LEVELS,
} from '../js/data/scouting.js';
import {
  ensureSocial, marketSummary, postGains, postSeasonWrap, supportPlayer, criticizePlayer,
  salaryCutInfo, salaryCutEligibility, salaryWillingness, negotiateSalaryCut,
  voluntarySalaryCutOffer, resolveVoluntaryCut, seasonFinish, lastGameLost,
} from '../js/sim/social.js';
import { recomputeCap } from '../js/dynasty.js';

function mkPlayer(id, price, age = 35, overall = 70) {
  const r = { off: overall, def: overall, play: overall, reb: overall, phys: overall, clutch: overall };
  return {
    id, cn: id, pos: 'PG', price, salary: price + 5, contract: 2, age,
    teamSeasons: 6, teamTitles: 2, teamPts: 2000, r, overall: 70, traits: [], num: 1,
  };
}

function salaryRun(over = {}) {
  const roster = [
    mkPlayer('cut-a', 40, 35, 78), mkPlayer('cut-b', 30, 22, 72),
    mkPlayer('cut-c', 20, 31, 80), mkPlayer('cut-d', 5, 29, 68),
  ];
  return {
    seed: 90210, seasonNo: 1, phase: 'offseason', baseCap: 140, cap: 140,
    team: { name: '测试队', abbr: 'TST', city: '测试', palette: { primary: '#123456' } },
    roster, lineup: { starters: roster.slice(0, 5).map((p) => p.id), bench: [] },
    season: { record: { w: 8, l: 2 }, games: [{ result: { us: 100, them: 90, win: true } }], idx: 1, seed: 3 },
    trades: { offers: [], done: false }, career: { titles: 2, seasons: 3, w: 20, l: 10 },
    social: { followers: 10000000, posts: 0, seasonPosts: 0, postSeason: 1, feed: [], rumorReplies: {}, settledSeason: 0, wrapSeason: 0 },
    ...over,
  };
}

// 1) 教练组：5 档，按社媒档位；解读可重放，等级越高越准、候选越少
{
  assert.equal(COACH_LEVELS.length, 5);
  assert.equal(coachStaffForTier(0).name, '临时教练组');
  assert.equal(coachStaffForTier(4).name, '冠军智囊团');
  const seed = 12345;
  const a = opponentPlanFor(seed, '快');
  const b = opponentPlanFor(seed, '快');
  assert.equal(a.id, b.id);
  assert.ok(PLAN_BY_ID[a.id]);
  assert.deepEqual(opponentTacticsFor('run-and-gun', 0), { off: 'fast', def: 'man' });
  assert.equal(opponentTacticsFor('lock-star', -9).def, 'press');
  assert.equal(opponentTacticsFor('lock-star', 9).def, 'zone');
  let low = 0, high = 0;
  for (let s = 1; s <= 200; s++) {
    const plan = opponentPlanFor(s, '磨');
    const rl = coachRead(plan.id, s, 0);
    const rh = coachRead(plan.id, s, 4);
    assert.equal(rl.guessId, coachRead(plan.id, s, 0).guessId);
    assert.equal(rl.candidates.length, 3);
    assert.equal(rh.candidates.length, 1);
    if (rl.correct) low++;
    if (rh.correct) high++;
  }
  assert.ok(high > low + 80, `高等级解读应明显更准（${low} vs ${high}）`);
}

// 2) 引擎：对手隐藏计划由种子决定，节间按比分确定性换战术
{
  const run = newRun({ seed: 789 });
  run.system = 'system';
  run.phase = 'season';
  run.roster = POOL.slice(0, 8).map((p) => ({ ...p, r: { ...p.r }, price: p.salary }));
  autoLineup(run);
  const profile = teamProfile(run);
  const opponent = makeOpponent({ five: [], off: 85, def: 85, style: '磨' }, POOL, 2);
  const g1 = createGame({ run, profile, opponent, home: true, seed: 140 });
  const g2 = createGame({ run, profile, opponent, home: true, seed: 140 });
  assert.equal(g1.oppPlanId, opponentPlanFor(140, opponent.style).id);
  assert.equal(g1.oppPlanId, g2.oppPlanId);
  g1.score.us = 90; g1.score.them = 75;
  nextQuarter(g1);
  assert.equal(g1.tactics.them.def, opponentTacticsFor(g1.oppPlanId, 15).def);
  assert.equal(g1.tactics.them.off, opponentTacticsFor(g1.oppPlanId, 15).off);
}

// 3) 包装销与批评平衡
{
  const champ = salaryRun({ phase: 'result', champion: true });
  assert.equal(seasonFinish(champ), 'champion');
  const champGain = postGains(champ).wrap;
  const miss = salaryRun({ phase: 'result', champion: false, eliminated: false, season: { record: { w: 2, l: 8 }, games: [], idx: 10, seed: 15 } });
  assert.equal(seasonFinish(miss), 'missed');
  assert.ok(champGain > postGains(miss).wrap);
  assert.ok(postSeasonWrap(miss).ok, '赛季总结独立于 4 次发帖额度');
  assert.equal(postSeasonWrap(miss).ok, false, '一季只能发一次总结');

  const a = salaryRun();
  ensureSocial(a);
  a.social.posts = 0; a.social.seasonPosts = 0;
  assert.ok(supportPlayer(a, 'cut-a').ok);
  a.social.buffs.players['cut-a'].games = 1;
  // 刚才只是验证力挺 2 场；单独测试批评
  const b = salaryRun();
  b.season.games = [{ result: { us: 90, them: 100, win: false } }];
  assert.equal(lastGameLost(b), true);
  assert.ok(criticizePlayer(b, 'cut-a').ok);
  const buff = b.social.buffs.players['cut-a'];
  assert.ok(buff && buff.form >= -0.2 && buff.form <= 0.3);
  assert.ok(b.social.buffs.chem || buff.form > 0, '批评有明确收益或代价');
}

// 4) 降薪谈判：档位上限、核心资格、同合同一次、失败扣默契、上限 15%
{
  const run = salaryRun();
  const info = salaryCutInfo(run);
  assert.equal(info.tier.id, 4);
  assert.equal(info.capPct, 0.15, '冠军核心在最高档可到 15%');
  assert.equal(info.slots, 2);
  assert.equal(salaryCutEligibility(run, run.roster[3]).ok, false, '低薪非核心不能谈');
  const inSeason = salaryRun({ phase: 'season' });
  const corePotential = inSeason.roster.filter((p) => salaryCutEligibility(inSeason, p, { ignorePhase: true }).ok);
  assert.ok(corePotential.length >= 1, '赛季中也能预告休赛期候选人');
  assert.equal(salaryCutEligibility(inSeason, corePotential[0]).ok, false, '赛季中默认仍不能实际谈判');
  const p = run.roster[0];
  const w = salaryWillingness(run, p);
  assert.ok(w.acceptPct > 0 && w.acceptPct <= info.capPct);
  const req = Math.max(0.01, Math.floor(w.acceptPct * 100) / 100);
  const before = p.price;
  const res = negotiateSalaryCut(run, p.id, req);
  assert.equal(res.ok, true, res.msg);
  assert.ok(p.price < before && p.salaryCut?.used && p.salaryCut.failed === false);
  assert.equal(salaryCutInfo(run).left, 1);
  recomputeCap(run);
  assert.ok(run.cap < 140);
  const again = negotiateSalaryCut(run, p.id, 0.01);
  assert.equal(again.ok, false, '同一份合同不能谈第二次');

  const run2 = salaryRun();
  run2.career = { titles: 0, seasons: 2, w: 10, l: 10 };
  const p2 = run2.roster[1];
  const w2 = salaryWillingness(run2, p2);
  const ask = Math.min(0.12, Math.max(0.05, w2.acceptPct + 0.03));
  if (ask > w2.acceptPct) {
    const bad = negotiateSalaryCut(run2, p2.id, ask);
    assert.equal(bad.ok, false);
    assert.equal(p2.salaryCut.failed, true);
    assert.equal(run2.social.buffs.chem.chem, -1);
    assert.equal(salaryCutInfo(run2).left, 1);
  }
  // 旧档字段自动补齐
  const legacy = { ...salaryRun(), social: undefined };
  assert.equal(ensureSocial(legacy).cutUsedSlots, 0);
  assert.equal(ensureSocial(legacy).guideSeen, false);

  // 主动降薪：接受不占名额，婉拒不扣默契
  const run3 = salaryRun({ champion: true });
  let offer = null;
  for (let s = 1; s <= 30 && !offer; s++) {
    run3.seed = s;
    offer = voluntarySalaryCutOffer(run3);
  }
  assert.ok(offer, '高粉丝冠军球队会出现主动降薪报价');
  const slotsBefore = salaryCutInfo(run3).left;
  const accepted = resolveVoluntaryCut(run3, true);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.accepted, true);
  assert.equal(salaryCutInfo(run3).left, slotsBefore, '主动降薪不占手动名额');
  assert.equal(voluntarySalaryCutOffer(run3), null, '每季只有一个主动报价');
  const run4 = salaryRun({ champion: true });
  let offer4 = null;
  for (let s = 1; s <= 30 && !offer4; s++) {
    run4.seed = s;
    offer4 = voluntarySalaryCutOffer(run4);
  }
  assert.ok(offer4);
  const declined = resolveVoluntaryCut(run4, false);
  assert.equal(declined.accepted, false);
  assert.equal(run4.social.buffs.chem || null, null, '婉拒不扣默契');
}

// 5) 旧档线索：makeCard 一定记录 clueTruth；缺字段也能回退
{
  const run = newRun({ seed: 44 });
  let sawFake = false;
  for (let i = 0; i < 120; i++) {
    const card = makeCard(run, POOL, rng(1000 + i), null, POOL);
    assert.ok(card.clueTruth, '卡必须带真实线索');
    if (card.clueFake) {
      sawFake = true;
      assert.notEqual(card.clue, card.clueTruth, '假线索不等于真实线索');
    }
  }
  assert.ok(sawFake, '样本里应出现烟雾弹线索');
}

console.log('✓ 教练组解读、对手隐藏计划、包装销与批评平衡、降薪谈判、主动降薪与旧档兼容');
