import assert from 'node:assert/strict';
import * as recaps from '../js/sim/game-recaps.js';
import { recordPlayoffRecap, settleGame } from '../js/sim/settle-game.js';

const run = {seasonNo:2};
const game = {
  score:{us:98,them:91}, oppName:'芝加哥公牛',
  quarters:[{us:18,them:30},{us:32,them:19},{us:24,them:22},{us:24,them:20}],
  rosters:{us:[{id:'a',cn:'邓肯'},{id:'dnp',cn:'没打'},{id:'wing',cn:'防守侧翼'}],them:[{id:'o0',cn:'科比'}]},
  box:{
    a:{pts:28,reb:14,ast:5,stl:1,blk:2,to:2,fga:18,fgm:12,sec:2200},
    dnp:{pts:0,fga:0,fgm:0,sec:0},
    wing:{pts:4,reb:5,stl:4,blk:3,to:0,fga:2,fgm:1,sec:1600},
    o0:{pts:8,reb:2,ast:2,stl:0,blk:0,to:4,fga:18,fgm:4,sec:1800}
  }
};
const info = (gameNo, myW, oppW,roundIndex=1) => ({roundIndex,gameNo,myW,oppW,needs:3,home:true});
const a=recordPlayoffRecap(run,game,info(1,0,0),true);
assert.deepEqual(a.series,{roundIndex:1,gameNo:1,us:1,them:0,finished:false});
assert.equal(recaps.playoffHighlights(a).best.name,'邓肯');
assert.equal(recaps.playoffHighlights(a).slump.name,'科比');
assert.equal(recaps.playoffHighlights({...a,players:{us:[],them:[{name:'无统计',pts:8}]}}).slump,null);
assert.equal(recaps.playoffSeriesSummaries(run.gameRecaps).length,0);
const old={...a,id:'s2-p2-g2',series:undefined};
run.gameRecaps.unshift(old);
const finale=recordPlayoffRecap(run,game,info(3,2,0),true);
assert.deepEqual(finale.series,{roundIndex:1,gameNo:3,us:3,them:0,finished:true});
let [s]=recaps.playoffSeriesSummaries(run.gameRecaps);
assert.deepEqual(s.games.map(g=>g.id),['s2-p2-g1','s2-p2-g2','s2-p2-g3']);
assert.equal(s.mvp.name,'邓肯');
assert.equal(s.comeback.deficit,12);
[s]=recaps.playoffSeriesSummaries(run.gameRecaps.filter(r=>r.id!==old.id));
assert.equal(s.games[1],null);
assert.equal(s.mvp,null);
assert.equal(recaps.playoffSeriesSummaries([old]).length,0);
const lossGame={...game,score:{us:90,them:101}};
const loss=recordPlayoffRecap(run,lossGame,{...info(6,2,3,2),needs:4},false);
assert.equal(loss.series.finished,true);
assert.equal(loss.series.them,4);
assert.equal(recaps.playoffSeriesSummaries(run.gameRecaps)[0].finale.id,loss.id);
const dupe=recordPlayoffRecap(run,game,info(3,2,0),true);
assert.equal(dupe,finale);
const live = {seasonNo:2,season:{},roster:[]};
const liveSummary = settleGame(live,game,{playoff:true},{playoffInfo:info(3,2,0)});
assert.equal(liveSummary.recapId,finale.id);
assert.deepEqual(live.gameRecaps[0].series,finale.series, '临场和快速模拟存同一个赛后大比分');
assert.deepEqual(live.gameRecaps[0].players,finale.players);
assert.deepEqual(game.score,{us:98,them:91});
console.log('✓ 系列赛胜负、逐场发挥、轮次总结、旧档缺失与重复结算');
