// 公开基础赛季 + 生成器真实候选，不读取/修改任何线上存档。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { wishlistFixture } from './draft-wishlist-check.mjs';
import { advanceLotteryNight,continueLotteryNight } from '../js/sim/draft-assets.js';
import { signPlayer,startNextSeason,runOffseason } from '../js/dynasty.js';
import { executeTrade } from '../js/sim/trade-market.js';
import { overallOf } from '../js/sim/ratings.js';
import { rng } from '../js/ui/dom.js';
import { FOCUS,setPlayerFocus,playerFocus,rookieYear,focusOptions,redistributeGrowth,focusReceiptText } from '../js/sim/rookie-development.js';

export function developmentFixture(seed=25,pos='C') {
  const r=wishlistFixture(seed);
  advanceLotteryNight(r.offseason,{skip:true});continueLotteryNight(r.offseason);
  const p=r.offseason.rookies.find(p=>p.rookie && !p.realRookie && p.pos===pos);
  assert(p);assert(signPlayer(r,p,{rookie:true,replace:true,overCap:true}).ok);
  startNextSeason(r);
  return {r,pid:p.id};
}
const sum = r=>Object.values(r).reduce((a,b)=>a+b,0);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
function check() {
  assert.equal(focusReceiptText({id:'rim',gains:[]}), '');assert.equal(focusReceiptText({id:'rim',gains:[1,null]}),'');
  const {r,pid}=developmentFixture();
  const p=r.roster.find(x=>x.id===pid), historical=r.roster.find(x=>!x.rookie);
  assert.equal(rookieYear(r,p),1);assert.equal(playerFocus(r,p),'balanced');
  for(const other of [historical,{...p,realRookie:true},{...p,edition:{kind:'rookie'}},{...p,id:'historic'}, {...p,era:'walkon'}])assert.equal(rookieYear(r,other),0);
  assert(!setPlayerFocus(r,historical.id,'rim'));assert(!setPlayerFocus(r,pid,'creation'));
  assert(!setPlayerFocus(r,pid,'bogus'));assert(!setPlayerFocus({...r,seasonNo:5},pid,'rim'));
  for (const options of [{seasonFormat:'expanded15'}, {seasonFormat:'rescue15'}, {period:{type:'weekly'}},{singleSeason:true}, {mode:'free'}, {dynastyEnded:true}])assert(!setPlayerFocus({...r,...options},pid,'rim'));
  assert.deepEqual(focusOptions(p),['balanced','rim','post']);
  assert(setPlayerFocus(r,pid,'rim'));assert(setPlayerFocus(r,pid,'balanced'));assert(!r.rookieDevelopment);
  // 真实休赛期循环含选秀/签约进入第二季；无计划、取消计划、同一名新人两条方向对照。
  let pairs=0, adjusted=0;
  for(const pos of ['PG','SG','SF','PF','C'])for (const seed of [21,25,32,41]) {
    const {r,pid}=developmentFixture(seed,pos), base=structuredClone(r), owner=base.roster.find(x=>x.id===pid);
    const off0=runOffseason(base), natural=base.roster.find(x=>x.id===pid).r;
    for (const id of focusOptions(owner).slice(1)) {
      let run=structuredClone(r);
      assert(setPlayerFocus(run,pid,id));
      run=JSON.parse(JSON.stringify(run));
      assert.equal(playerFocus(run,run.roster.find(x=>x.id===pid)),id);
      const off=runOffseason(run),trained=run.roster.find(x=>x.id===pid);
      assert(!run.rookieDevelopment); assert.equal(trained.overall,base.roster.find(x=>x.id===pid).overall);
      near(sum(trained.r),sum(natural));near(overallOf(trained.r),overallOf(natural));
      const receipt=off.aged.find(x=>x.pid===pid).development;
      assert.equal(receipt.id,id);
      if(receipt.moved){for(const k of FOCUS[id].dims)assert(trained.r[k]>natural[k]);adjusted++;}
      else assert.deepEqual(trained.r,natural,'没有调配余量时沿用原有成长');
      for(const k of Object.keys(natural))if(!FOCUS[id].dims.includes(k))assert(trained.r[k]<=natural[k]);
      assert.deepEqual(base.roster.filter(x=>x.id!==pid),run.roster.filter(x=>x.id!==pid));
      assert.deepEqual(off0.rookies,off.rookies);assert.deepEqual(off0.retired,off.retired);
      const first=structuredClone(run);runOffseason(run);assert.deepEqual(run,first,'重进不能发第二次');
      startNextSeason(run);assert.equal(playerFocus(run,trained),'balanced');assert.equal(rookieYear(run,trained),2);
      pairs++;
    }
  }
  assert(adjusted>=pairs*.9);
  // 真交易：用已设定方向的自家生成新秀换别队一个次轮签。对手持有的那张卡不携带培养指令。
  const {r:t,pid:id}=developmentFixture(25);t.season.idx=5;const sa=t.league.picks.find(k=>k.owner!=='me'&&k.round===2&&k.year===3);
  const targetTeam=sa.owner;const cleared=structuredClone(t);assert(setPlayerFocus(t,id,'rim'));
  for(const run of [cleared,t]){
    const trade=executeTrade(run,{teamId:targetTeam,outIds:[id],inPickIds:[sa.id]});
    assert(trade.done,JSON.stringify(trade.reasons));assert(!run.roster.some(x=>x.id===id));
    const sold=run.league.aiRosters[targetTeam].find(x=>x.id===id);assert(sold);assert(!sold.development && !sold.rookieDevelopment);
    assert(!setPlayerFocus(run,id,'post'));runOffseason(run);assert(!run.rookieDevelopment);
    assert(!run.offseason.aged.some(x=>x.pid===id));
  }
  // 极端旧档：进入退休年龄时绝不发额外点，也不会延长职业生涯。
  const retired=structuredClone(r);retired.roster.find(x=>x.id===pid).age=37;
  const untrained=structuredClone(retired);setPlayerFocus(retired,pid,'rim');
  assert(runOffseason(retired).retired.includes(pid));assert(runOffseason(untrained).retired.includes(pid));
  assert.deepEqual(retired.retiredIds,untrained.retiredIds);assert.equal(retired.offseason.aged.find(x=>x.pid===pid).development.moved,false);assert(!retired.rookieDevelopment);
  // 封顶与正常负波动，所有方案都守住原总点、综合、上下限。不可用的增长不借不送。
  const rand=rng(801);let cases=0;
  for(let i=0;i<1800;i++){
    const cap=i%2?99:106, before={},natural={};
    for(const k of Object.keys(p.r)){
      before[k]=35+rand()*(cap-35);
      natural[k]=Math.min(cap,Math.max(35,before[k]+(rand()-.24)*8));
      if(i%11===0) natural[k]=cap;
      if(i%17===0) natural[k]=Math.max(35,before[k]-2);
    }
    for(const id of Object.keys(FOCUS).slice(1)){
      const out={...natural};const moved=redistributeGrowth(id,before,out,cap);
      near(sum(out),sum(natural));near(overallOf(out),overallOf(natural));
      for(const k of Object.keys(out)){
        assert(out[k]>=35-1e-9 && out[k]<=cap+1e-9);
        if (out[k]<natural[k])assert(out[k]>=before[k]-1e-9);
      }
      if(i%11===0 || i%17===0)assert.equal(moved,0);
      cases++;
    }
  }
  console.log('新秀培养：五位置、真实选秀到跨季 '+pairs+' 组同种子比较；'+cases+' 组上下限/预算检查，权重与总量均守恒；真交易离队、退役、旧档/实验分区、不重结算通过。');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)check();
