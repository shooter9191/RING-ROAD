import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POOL } from '../js/data/players.js';
import { newRun, buildSchedule, autoLineup } from '../js/state.js';
import { seedContracts, runOffseason, computeSeasonAwards, release, signPlayer, recomputeCap } from '../js/dynasty.js';
import { findTeam } from '../js/data/teams.js';
import { quickSim } from '../js/screens/season.js';
import { settleGame } from '../js/sim/settle-game.js';
import { recordAlmanacGame } from '../js/sim/almanac.js';
import { gameMilestones } from '../js/sim/game-milestones.js';
import { checkAchievements } from '../js/data/achievements.js';
import { ensureLeagueRosters, executeTrade, ownedPicks } from '../js/sim/trade-market.js';

function fixture(seed = 8191) {
  const run = newRun({seed});
  run.phase = 'season'; run.system = 'twin-towers';
  run.roster = POOL.slice(0,8).map(p => ({...p, r:{...p.r}, price:5, age:24}));
  seedContracts(run); autoLineup(run); buildSchedule(run); recomputeCap(run);
  return run;
}
function play(run, count=10) {
  for (let i=0;i<count;i++) {
    const fixture = run.season.games[run.season.idx];
    const {g} = quickSim(run, findTeam(fixture.oppId), fixture);
    assert.ok(g);
  }
}
function endRegular(run) {
  run.season.record={w:10,l:0}; run.season.idx=10;
  run.season.seed=1;run.phase='result';
}

test('top-3 keeps weaker prior seasons when a new best is recorded', () => {
  const run=fixture();
  run.seasonNo=5;
  run.savedLineups=[{seasonNo:1,paper:20,players:[]},{seasonNo:2,paper:30,players:[]},{seasonNo:3,paper:10,players:[]}];
  endRegular(run);
  runOffseason(run);
  assert.deepEqual(run.savedLineups.map(x=>x.seasonNo),[5,2,1]);
});

test('retired scoring leader keeps actual season name and individual games average', () => {
  const run=fixture(8012);
  run.roster[0].age=37;
  const p=run.roster[0];
  play(run,1);
  const stat=run.stats.players[p.id];
  assert.ok(stat.name);
  // Give the known leader a distinct appearance count; season total also contains teammates' games.
  stat.pts=100; stat.reb=20; stat.ast=12; stat.gp=1;
  run.stats.team.games=2;
  endRegular(run);
  runOffseason(run);
  assert.ok(!run.roster.some(x=>x.id===p.id));
  assert.deepEqual(run.history.at(-1).top[0],{cn:p.cn,ppg:100,rpg:20,apg:12});
});

test('real trade credits departing player with this season points before jersey retirement', () => {
  const run=fixture(8081);
  run.seasonNo=9;
  const p=run.roster[0];
  Object.assign(p,{teamPts:7000,teamSeasons:8,teamTitles:1,peakOvr:95});
  play(run,5);
  const stats=run.stats.players[p.id];
  assert.ok(stats.pts>0);
  const target=Object.keys(ensureLeagueRosters(run))[0];
  const pick=ownedPicks(run,target).find(x=>x.round===2);
  assert.ok(pick);
  const originalPts=p.teamPts;
  const result=executeTrade(run,{teamId:target,outIds:[p.id],inPickIds:[pick.id]});
  assert.equal(result.done,true,JSON.stringify(result.reasons));
  const jersey=run.retiredJerseys.find(j=>j.id===p.id);
  assert.ok(jersey);
  assert.equal(jersey.pts,originalPts+stats.pts);
  assert.equal(jersey.seasons,8,'离队者不得虚增整个赛季的效力年限');
});

test('release, return same card, play more and settle career totals exactly once', () => {
  let run=fixture(23);
  play(run,2);
  const original=run.roster[0], before=run.stats.players[original.id];
  assert.ok(before.pts > 0);
  const previous=500;
  original.teamPts=previous;
  release(run,original.id);
  assert.equal(original.teamPts,previous+before.pts);
  // Use actual off-season FA signing entry; save/reload in between.
  run=JSON.parse(JSON.stringify(run));
  assert.ok(signPlayer(run,{...original,salary:0,walkOn:true},{overCap:true}).ok);
  const returned=run.roster.find(x=>x.id===original.id);
  assert.equal(returned.teamPts,previous+before.pts);
  autoLineup(run);
  play(run,2);
  const total=run.stats.players[original.id].pts;
  endRegular(run);
  runOffseason(run);
  assert.equal(returned.teamPts,previous+total);
  const after=returned.teamPts;
  runOffseason(run);
  assert.equal(returned.teamPts,after,'反复打开休赛期不可再次累计');
});

function finalGame(run, n, player) {
  const box=Object.fromEntries(run.roster.map(p => [p.id, {
    side:'us', sec:1200, pts:p===player?60:1, orb:1,drb:3,ast:2,stl:0,blk:0,
    fgm:1,fga:2,tpm:0,tpa:0,ftm:0,fta:0,to:0,pf:0
  }]));
  const game={rosters:{us:run.roster,them:[]}, box, score:{us:67,them:60}, quarters:[{us:67,them:60}],
    oppName:'测试总决赛',seed:23+n};
  const info={roundIndex:2,gameNo:n,myW:n-1,oppW:0,needs:4};
  assert.ok(settleGame(run,game,{playoff:true,oppId:'test',home:true},{playoffInfo:info}));
}

test('regular awards frozen, Finals MVP based only on all four finals games', () => {
  const run=fixture(8191);
  play(run,10);
  const original=computeSeasonAwards(run);
  assert.ok(original.some(a=>a.kind!=='fmvp'),'fixture has at least one regular award');
  const topId=Object.entries(run.stats.players).sort((a,b)=>b[1].pts+b[1].reb*.7+b[1].ast*.7-a[1].pts-a[1].reb*.7-a[1].ast*.7)[0][0];
  const finalsHero=run.roster.find(p=>p.id!==topId && run.stats.players[p.id].pts < run.stats.players[topId].pts/2);
  assert.ok(finalsHero);
  // Simulate an old save loaded at the postseason entrance, without frozen awards.
  delete run.season.regularAwards;
  for(let n=1;n<=4;n++) finalGame(run,n,finalsHero);
  assert.deepEqual(run.season.regularAwards,original);
  run.champion=true;
  const awards=computeSeasonAwards(run);
  assert.deepEqual(awards.filter(a=>a.kind!=='fmvp'),original);
  assert.deepEqual(awards.filter(a=>a.kind==='fmvp'),[{pid:finalsHero.id,kind:'fmvp'}]);
  const old=structuredClone(run);
  delete old.season.regularAwards;
  // Legacy archive can reconstruct from complete, actual regular game recap data.
  assert.deepEqual(computeSeasonAwards(old),awards);
  // Missing old finals evidence must not result in a fabricated FMVP.
  old.gameRecaps=old.gameRecaps.filter(g=>g.id!=='s1-p3-g2');
  assert.equal(computeSeasonAwards(old).some(a=>a.kind==='fmvp'),false);
  old.gameRecaps=old.gameRecaps.filter(g=>g.id!=='s1-r1');
  assert.deepEqual(computeSeasonAwards(old),[],'资料欠缺时不从混合总计猜常规赛荣誉');
});

test('yearbook peak points uses scoring leader rather than overall game MVP', () => {
  const run=fixture(23);
  const [mvp,scorer]=run.roster;
  const game={rosters:{us:[mvp,scorer]},score:{us:100,them:90},quarters:[],
    box:{[mvp.id]:{pts:39,orb:10,drb:10,ast:10},[scorer.id]:{pts:41,orb:0,drb:0,ast:0}}};
  const entry=recordAlmanacGame(run,game,run.season.games[0],{won:true});
  assert.equal(entry.top.cn,mvp.cn);
  assert.equal(run.almanac.records.playerHigh.pts,41);
  assert.equal(run.almanac.records.playerHigh.cn,scorer.cn);
  assert.ok(run.almanac.moments.some(m=>m.kind==='show'&&m.text.includes(scorer.cn)));
});

test('50-point milestone satisfies 40+ achievement without duplicate highlight', () => {
  const run=fixture(206);
  const p=run.roster[0];
  const game={rosters:{us:[p],them:[]},box:{[p.id]:{side:'us',pts:53,orb:0,drb:0,ast:0,stl:0,blk:0,sec:1200}}};
  const milestones=gameMilestones(game);
  assert.ok(milestones.some(m=>m.id==='fifty')); assert.ok(!milestones.some(m=>m.id==='forty'));
  for(const m of milestones) run.stats[m.id]=1;
  const storage=new Map();
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  assert.ok(checkAchievements(run).some(a=>a.id==='forty'));
  assert.ok(!checkAchievements(run).some(a=>a.id==='forty'));
});

test('same card returning after jersey retirement updates existing honor, never double counts', () => {
  const run=fixture(8081);
  const p=run.roster[0];
  Object.assign(p,{teamPts:7000,teamSeasons:8,teamTitles:1,peakOvr:95});
  play(run,2);
  release(run,p.id);
  const originalJersey=run.retiredJerseys[0];
  assert.ok(originalJersey);
  const num=originalJersey.num;
  assert.ok(signPlayer(run,{...p,salary:0,walkOn:true},{overCap:true}).ok);
  const returned=run.roster.find(x=>x.id===p.id);
  assert.notEqual(returned.num,num);
  play(run,2);
  release(run,p.id);
  assert.equal(run.retiredJerseys.length,1,'同一张卡的累计履历不可在不同号码重复计分');
  assert.equal(run.retiredJerseys[0].num,num);
  assert.equal(run.retiredJerseys[0].pts,7000+run.stats.players[p.id].pts);
});
