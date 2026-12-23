import assert from 'node:assert/strict';
import { franchiseRecords, retainFranchiseNames } from '../js/sim/franchise-records.js';
import { publicRace,qualification } from '../js/sim/franchise-race.js';
import { archiveJerseyGames } from '../js/sim/jersey-keepsake.js';
import { newRun,buildSchedule,simulateStandings } from '../js/state.js';
import { seasonTeams } from '../js/data/teams.js';
import { settledLeagueRounds } from '../js/sim/league-life.js';

// 同名不同人、同人不同时期、两人同场越过旧榜首和同时追平；保留旧战报时点。
const r={roster:[{id:'alice',cn:'甲'},{id:'bob',cn:'乙'},{id:'twin',cn:'甲'}],gameRecaps:[]};
const row=(id,ast,sec=10)=>({id,name:r.roster.find(p=>p.id===id)?.cn || id,sec,pts:1,reb:0,ast,stl:0,blk:0});
const report=(id,us)=>({id,seasonNo:Number(id.match(/^s(\d+)/)[1]),playoff:id.includes('-p'),us:85,them:75,oppName:'客队',players:{us,them:[row('alice',100)]}});
const add=(id,rows)=>{const x=report(id,rows);archiveJerseyGames(r,x);r.gameRecaps.unshift(x);};
add('s1-r9',[row('alice',8),row('bob',4),row('twin',0),row('bench',88,0)]);
add('s1-r10',[row('alice',0),row('bob',4),row('twin',1)]);
add('s1-p1-g1',[row('twin',19)]);
add('s2-r1',[row('alice',2),row('bob',3),row('twin',8)]);
const at=(id)=>franchiseRecords(r,id.includes('-p'),id).results[2];
assert.equal(at('s1-r9').high,8);
assert.deepEqual(at('s1-r10').leaders,['甲','乙']);
assert.deepEqual(at('s1-r10').peaks,[{players:['乙'],value:8,tied:true}]);
assert.deepEqual(at('s2-r1').leaders,['乙']);assert.deepEqual(at('s2-r1').peaks,[{players:['乙'],tied:false,value:11}]);
assert.equal(at('s2-r1').high,11);assert.equal(at('s2-r1').chase.tie,1);
assert.equal(at('s1-p1-g1').high,19);
assert.equal(franchiseRecords(r,true).count,1);
assert.equal(franchiseRecords(r,false,'s3-r1'),null);
const departed={};const veteran=report('s1-r1',[row('gone',11)]);
veteran.players.us[0].name='已离队新秀';
archiveJerseyGames(departed,veteran);retainFranchiseNames(departed,veteran);
assert.deepEqual(franchiseRecords(JSON.parse(JSON.stringify(departed))).results[2].leaders,['已离队新秀']);
const afterRolling=structuredClone(r);afterRolling.gameRecaps=[];
assert.equal(franchiseRecords(afterRolling,false).results[2].source.id,'s2-r1');
const clone=JSON.stringify(r);franchiseRecords(r);assert.equal(JSON.stringify(r),clone);
const lone={gameRecaps:[report('s2-r4',[row('alice',3)])]};
assert.equal(franchiseRecords(lone).count,1); assert.equal(franchiseRecords(lone).results[2].high,3);
assert(!lone.jerseyGameArchive);
const editions={gameRecaps:[report('s1-r1',[row('p127',3)]),report('s2-r1',[row('p127-warriors22',5)])]};
assert.equal(franchiseRecords(editions).results[2].high,8);
const missing={gameRecaps:[report('s1-r1',[{...row('x',3),ast:null}])]};
assert.equal(franchiseRecords(missing).results[2].known,false);
for(const scope of [{seasonFormat:'expanded15'},{seasonFormat:'rescue15'},{mode:'free'},{period:{type:'daily'}},{singleSeason:true}])
 assert.equal(franchiseRecords({...r,...scope}),null);

// 独立 oracle：按“每场赢家”的二进制位从头计胜负；所有并列分别用最高、最低实力裁决。
// 与功能不同的按位遍历，所得第八线资格必须涵盖真实 standings 的排序。
let checked=0,limits=0,mixed=0;const statuses=new Set();
for(const idx of [8,9])for(const seed of [384,306,21,128,87]){
  const run=newRun({seed});run.phase='season';buildSchedule(run);
  const teams=seasonTeams(run);const keys=teams.map(t=>t.id);const ord=new Map(keys.map((id,i)=>[id,i]));
  for(const wins of [0,Math.floor(idx/2),idx]){
    run.season.idx=idx;run.season.record={w:wins,l:idx-wins};
    run.season.games.forEach((g,i)=>g.result=i<idx?{win:i<wins}:null);
    const rows=simulateStandings(run), snapshot=JSON.stringify(run);
    const model=publicRace(run,teams,rows);
    assert.equal(JSON.stringify(run),snapshot);assert.equal(model.scenarios,2**(7*(10-idx)));
    const fixtures=[...settledLeagueRounds(teams,10)].slice(idx).flatMap(q=>q.roundGames.map(pair=>pair.map(x=>ord.get(x))));
    for(const c of model.cases){
      const exp={best:16,worst:1,assured:0,excluded:0,tied:0};
      const base=keys.map(id=>rows.find(t=>t.id===id).w);
      const total=keys.map(id=>{const t=rows.find(t=>t.id===id);return t.w+t.l+fixtures.filter(p=>p.includes(ord.get(id))).length});
      for(let mask=0;mask<model.scenarios;mask++){
        const w=[...base];fixtures.forEach(([a,b],j)=>w[mask&(1<<j)?a:b]++);
        // 每个候选赛果完整重建16支球队及名次；从排序检验，而非沿用被测函数。
        const ai=w.map((win,j)=>2*win-total[j]); const my=2*(wins+c.w)-10;
        ai.sort((a,b)=>b-a);
        const rank=(allow)=>{const i=ai.findIndex(n=>allow?n<=my:n<my);return i<0?16:i+1};
        const best=rank(true),worst=rank(false);
        exp.best=Math.min(exp.best,best);exp.worst=Math.max(exp.worst,worst);
        if(worst<=8)exp.assured++;else if(best>8)exp.excluded++;else exp.tied++;
        if(c.hint){
          const occurs=c.hint.aWins===!!(mask & (1<<c.hint.index));
          if(c.hint.kind==='enough' && occurs) assert(worst<=8);
          if(c.hint.kind==='needed' && !occurs) assert(best>8);
        }
        checked++;
      }
      assert.deepEqual(Object.fromEntries(Object.keys(exp).map(k=>[k,c[k]])),exp);
      statuses.add(qualification(c,model.scenarios));if(c.tied)limits++;if(c.tied&&c.assured&&c.excluded)mixed++;
    }
    assert.equal(publicRace({...run,seasonFormat:'expanded15'},teams,rows),null);
    assert.equal(publicRace({...run,season:{...run.season,record:{w:99,l:0}}},teams,rows),null);
    assert.deepEqual(publicRace({...run,seed:seed+1},teams,rows),model); // 同一公开对阵与已结算战绩，改变隐藏种子不能影响推论。
  }
}
assert(limits&&mixed);assert(statuses.has('锁定前八')&&statuses.has('无缘前八'));
console.log('队史逐场实录、旧档、追平/超越、两种赛段和同期卡核对通过；独立枚举',checked,'组含本队结果的收官情形，',limits,'组命中同战绩第八线，',mixed,'组同时存在晋级/出局/待同分裁决。');
