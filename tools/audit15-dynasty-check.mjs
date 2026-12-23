import assert from 'node:assert/strict';
import { retiredRun, haywood, mvpSeason, play } from './audit15-dynasty-fixtures.mjs';
import { endDynasty, dynastyScore, computeSeasonAwards, freezeRegularAwards, runOffseason, maybeRetireJersey, release } from '../js/dynasty.js';
import { ALL_BY_ID } from '../js/data/player-editions.js';
import { simulateStandings } from '../js/state.js';
import { settleGame } from '../js/sim/settle-game.js';
import { simOthers } from '../js/screens/bracket.js';
import { jerseyGames, saveJerseyKeepsake, jerseyKeepsake } from '../js/sim/jersey-keepsake.js';
import { seasonTeams } from '../js/data/teams.js';

const r=retiredRun(),flags=r.retiredJerseys;
assert.deepEqual(flags.map(j=>[j.id,j.num]),[['p049',34],['p106',13],['p108',34],['p002',13]]);
assert.deepEqual(flags.slice(2).map(j=>j.score),[351,278]);
assert.equal(dynastyScore(r),flags[0].score+flags[1].score+629);
const old=structuredClone(flags);
maybeRetireJersey(r,{...ALL_BY_ID.p108,num:99,teamSeasons:8,teamTitles:4,teamPts:4720,peakOvr:95});
assert.deepEqual(flags,old);
assert.equal(r.pendingHonors.length,4);const summary=endDynasty(JSON.parse(JSON.stringify(r)));
assert.equal(summary.score,dynastyScore(r));assert.equal(summary.jerseys,4);
console.log('✓ 同号的皮尔斯 351 分、张伯伦 278 分均结算，原两件与代表作记录不变；不达标者、返队同卡不重复。');

const {r:m,leader,internalBest}=mvpSeason(),awards=computeSeasonAwards(m);
const shared=structuredClone(m);
for (const id of ['p074','p099']) {const p=shared.roster.find(x=>x.id===id);Object.assign(p,{teamSeasons:8,teamTitles:2});}
release(shared,'p074');
const pick=jerseyGames(shared,'p074')[0];assert.ok(pick);assert.ok(saveJerseyKeepsake(shared,'p074',pick.game,()=>true));
release(shared,'p099');const loaded=JSON.parse(JSON.stringify(shared));
assert.deepEqual(loaded.retiredJerseys.map(j=>j.num),[23,23]);
assert.deepEqual(jerseyKeepsake(loaded,'p074'),pick);assert.equal(jerseyKeepsake(loaded,'p099'),null);
assert.deepEqual(awards.filter(a=>a.kind==='mvp'),[{kind:'mvp',pid:leader.id}]);
const oldAwards=structuredClone(m);oldAwards.season.regularAwards=[];
freezeRegularAwards(oldAwards);assert.deepEqual(computeSeasonAwards(oldAwards),[]);
const third=structuredClone(m);delete third.season.regularAwards;third.season.seed=3;
assert.ok(!computeSeasonAwards(third).some(a=>a.kind==='mvp'));
const below=structuredClone(m);delete below.season.regularAwards;
for(const x of Object.values(below.stats.players))x.pts=19*below.stats.team.games;
assert.ok(!computeSeasonAwards(below).some(a=>a.kind==='mvp'));
const {seed}=m.season, p=m.roster.find(p=>p.id===leader.id);
m.phase='result';runOffseason(m);assert.equal(p.honors.mvps,1);assert.ok(m.history.at(-1).awards.some(a=>a.kind==='mvp'&&a.cn===leader.cn));
runOffseason(m);assert.equal(p.honors.mvps,1);
console.log('✓ 实打常规赛：seed',m.seed,'球队种子',seed,'球星榜首',leader.cn,leader.ppg,'分；旧公式榜首',internalBest,'。MVP入本人履历/队史一次，旧已冻结名单不回改。');

const right=r=>r.league.rookieRights.p036;
const medical=r=>[right(r).player.injury,r.league.aiRosters[right(r).owner].find(p=>p.id==='p036-rookie').injury];
const rowGP=r=>{const row=simulateStandings(r).find(x=>x.id===right(r).owner);return row.w+row.l;};
for (const expanded of [false,true]) {
  let a=haywood(2,expanded);const healthy=haywood(0,expanded);let clock=2,previousGP=rowGP(a);const start=a.season.idx,owner=right(a).owner;
  let faced=false;
  for(let i=start;i<a.season.games.length;i++){
    const f=a.season.games[i],g=play(a),control=play(healthy);
    const gp=rowGP(a);if(gp>previousGP || f.oppId===owner)clock=Math.max(0,clock-1);
    assert.deepEqual(medical(a),[clock,clock]);const expected=structuredClone(medical(a));
    // 读榜、重复已结算事务、读档都不得恢复额外一场。
    simulateStandings(a);assert.equal(settleGame(a,g,f),null);assert.deepEqual(medical(a),expected);
    previousGP=gp;
    if(i===start+2){assert.ok(gp>=start+2);assert.equal(clock,0);a=JSON.parse(JSON.stringify(a));assert.deepEqual(medical(a),[0,0]);}
    if(f.oppId===owner){
      const sec=g=>{const p=g.rosters.them.find(p=>p.sourceId==='p036-rookie');return p?g.box[p.id].sec:0;};
      assert.equal(sec(g),sec(control));assert.ok(sec(g)>0);faced=true;
      console.log('✓',expanded?'15场':'10场','海伍德→'+owner+'，第'+(i+1)+'场对玩家，带伤成交后恢复，出场',Number((sec(g)/60).toFixed(2)),'分钟，等于健康对照。');
    }
  }
  assert.ok(faced);
}
const invalid=haywood(2,true);invalid.season.games[14].oppId=invalid.season.games[13].oppId;
assert.notEqual(invalid.season.games[invalid.season.idx].oppId,right(invalid).owner);play(invalid);
assert.deepEqual(medical(invalid),[2,2]);assert.equal(rowGP(invalid),0);

const post=haywood(9),ids=seasonTeams(post).map(t=>t.id).filter(id=>id!=='ch1993');
post.bracket={round:0,rounds:[{bestOf:5,series:[
  {a:'ch1993',b:ids[0],w:{a:0,b:0},done:false},
  {a:ids[1],b:'me',w:{a:0,b:0},done:false}
]}]};
simOthers(post);const s=post.bracket.rounds[0].series[0],gp=s.w.a+s.w.b;
assert.ok(gp>=3&&gp<=5);assert.deepEqual(medical(post),[9-gp,9-gp]);
simOthers(post);assert.deepEqual(medical(post),[9-gp,9-gp]);assert.equal(post.bracket.rounds[0].series[1].done,false);
console.log('✓ 无效实验赛表不虚构AI比赛；季后赛AI系列赛实际'+gp+'场，重复打开对阵树不多扣。');
