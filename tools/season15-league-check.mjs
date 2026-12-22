// 十场是发布版 ee96255c 的金标；十五场要让玩家和每位对手的同一场同时入账。
import assert from 'node:assert/strict';
import { newRun, buildSchedule, simulateStandings, finalizeRegular } from '../js/state.js';
import { seasonTeams } from '../js/data/teams.js';
import { ensureBracket } from '../js/screens/bracket.js';
import * as league from '../js/sim/league-life.js';

function setup(seed=870001, seasonNo=1, expanded=true) {
  const run = newRun({seed}); run.seasonNo = seasonNo; run.phase = 'season';
  if (expanded) run.seasonFormat = 'expanded15';
  buildSchedule(run);
  return run;
}
function finish(run, won) {
  const s = run.season, g = s.games[s.idx];
  g.result = {us:won ? 108 : 92, them:100, win:won};
  s.record[won ? 'w' : 'l']++; s.idx++;
}
function ids(games) { return games.map(g=>g.oppId); }
function table(rows) { return rows.map(t=>t.id+':'+t.w+','+t.l).join('/'); }
function opportunities(games, flag) { return games.flatMap((g,i)=>g[flag]?[i+1]:[]); }

const classic = setup(870001,1,false);
assert.deepEqual(ids(classic.season.games),[1985,1976,1987,2003,1994,1981,1988,1982,1960,1998].map(y=>'ch'+y));
assert.deepEqual(opportunities(classic.season.games,'b2b'),[6,10]);
assert.deepEqual(opportunities(classic.season.games,'tradeAfter'),[5]);
for(let j=0;j<7;j++) finish(classic,j%3===0);
assert.equal(table(simulateStandings(classic)),'ch2003:6,1/ch1960:5,1/ch1976:5,2/ch1988:4,3/ch2009:4,3/ch2005:4,3/ch1985:3,3/ch1987:3,3/ch1994:3,3/ch1984:3,4/ch1982:3,4/me:3,4/ch1998:2,4/ch1977:2,4/ch1981:2,5/ch2020:0,6');
classic.seasonNo++;
const prev=ids(classic.season.games);
assert.deepEqual(ids(buildSchedule(classic,{previous:prev,priorities:new Map([[prev[0],2],[prev[4],1]])})),
  [1994,1981,1982,1977,1987,1985,1984,2009,2020,2005].map(y=>'ch'+y));
console.log('✓ 旧档十场：发布版赛程/背靠背/交易节点/逐队排名/次季重点轮换金标未变');

const probe=setup();
assert.equal(probe.season.games.length,15,'实验赛制必须安排15场而非默认10场');
const inverse = (win)=>win?'l':'w';
function checkRound(r, n) {
  const rows=simulateStandings(r);
  assert.equal(rows.length,16);
  assert.ok(rows.every(t=>t.w+t.l===n),'每支队每轮都打一场');
  assert.equal(rows.reduce((s,t)=>s+t.w,0),8*n);
  assert.equal(rows.reduce((s,t)=>s+t.l,0),8*n);
  assert.deepEqual(rows.map(t=>t.seed),Array.from({length:16},(_,i)=>i+1));
  if(n){const g=r.season.games[n-1],op=rows.find(t=>t.id===g.oppId),me=rows.find(t=>t.me);
    assert.equal(op.form.last5.at(-1),inverse(g.result.win),'真实对手同轮登记相反胜负');
    assert.equal(me.form.last5.at(-1),g.result.win?'w':'l');assert.equal(me.w,r.season.record.w);}
  return rows;
}
const rounds=15; let seasons=0,realRounds=0; const qualified=new Set();
for(let k=0;k<24;k++) for(let y=1;y<=15;y++) {
  const r=setup(7321+k*947,y),gs=r.season.games,exp=ids(gs);
  assert.deepEqual([...exp].sort(),seasonTeams(r).map(t=>t.id).sort());
  assert.deepEqual(opportunities(gs,'b2b'),[6,10,14]);
  assert.deepEqual(opportunities(gs,'tradeAfter'),[7]);
  assert.ok([7,8].includes(gs.filter(g=>g.home).length));
  const pairs=new Set(), homeCount=new Map(),teams=['me',...exp];
  for(let i=0;i<rounds;i++){
    const matches=league.expandedRoundPairs(gs,i);
    assert.equal(matches.length,8);assert.deepEqual(matches.flat().sort(),teams.slice().sort());
    const mine=matches.find(([a,b])=>a==='me'||b==='me');
    assert.deepEqual(mine,gs[i].home?['me',exp[i]]:[exp[i],'me']);
    for(const [a,b] of matches){const key=[a,b].sort().join('/');assert.ok(!pairs.has(key),key);pairs.add(key);homeCount.set(a,(homeCount.get(a)||0)+1);}
  }
  assert.equal(pairs.size,120);assert.ok(teams.every(t=>[7,8].includes(homeCount.get(t))));
  checkRound(r,0);
  for(let j=0;j<rounds;j++){
    const won=k===0?true:k===1?false:((j*11+y+k)%15)<(5+(k%7));
    finish(r,won);const rows=checkRound(r,j+1);
    if(j===6||j===13||j===14)assert.deepEqual(simulateStandings(JSON.parse(JSON.stringify(r))),rows,'读档不重抽本轮或近况');
    if(j===9){finalizeRegular(r);assert.equal(r.phase,'season','不能在十场时偷跑进季后赛');assert.equal(r.season.seed,undefined);}
    realRounds++;
  }
  const before=JSON.stringify(gs);const rows=finalizeRegular(r);assert.equal(JSON.stringify(gs),before);
  assert.equal(r.phase,r.season.seed<=8?'playoffs':'result');qualified.add(r.phase);
  if(k===0&&y===1){const top=ensureBracket(r).rounds[0].series.flatMap(s=>[s.a,s.b]).sort();
    assert.equal(top.length,8);assert.deepEqual(top,rows.slice(0,8).map(t=>t.id).sort());}
  seasons++;
}
assert.deepEqual(qualified,new Set(['playoffs','result']));
const gap=setup();finish(gap,true);gap.season.idx=6;gap.season.record={w:6,l:0};
gap.season.games[4].result={us:110,them:80,win:true};
assert.ok(simulateStandings(gap).every(t=>t.w+t.l===1),'缺赛果不能趁机给玩家、对手或整轮造战绩');
gap.season.idx=15;finalizeRegular(gap);assert.equal(gap.phase,'season','有缺口不冻结最终排位');
// 错误分数停在最后一轮可信结果；不能自动补分、补胜或锁定前八。
for (const broken of [null, {us:91,them:91}, {us:-1,them:2}, {us:2.5,them:3}, {us:90}, {win:'true'}]) {
  const r=setup(7321); for(let n=0;n<15;n++) finish(r,n%3===0);
  r.season.games[12].result=broken;
  assert.ok(simulateStandings(r).every(t=>t.w+t.l===12));
  finalizeRegular(r); assert.equal(r.phase,'season'); assert.equal(r.season.seed,undefined);
}
console.log('✓ '+seasons+' 季、'+realRounds+' 轮：120组唯一对阵；逐轮实战互记、胜负守恒、重载稳定、G15才进前八');

// 跳过界面直调休赛期也不能把缺赛果的王朝记入队史，哪怕旧字段还留有一个种子。
const {runOffseason}=await import('../js/dynasty.js');
for(const staleSeed of [undefined,4]){
  const r=setup();for(let n=0;n<15;n++)finish(r,n%3===0);
  r.season.games[12].result=null;finalizeRegular(r);
  if(staleSeed)r.season.seed=staleSeed;
  const saved=JSON.stringify(r);
  assert.equal(runOffseason(r),null,'缺第13场时不能进入休赛期');
  assert.equal(JSON.stringify(r),saved,'不能结算、老化、归档或补写赛果');
}
