import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { newRun, autoLineup, buildSchedule, simulateStandings } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { initLeague, seedContracts, runOffseason, signPlayer, signingPrice } from '../js/dynasty.js';
import { continueLotteryNight, advanceLotteryNight } from '../js/sim/draft-assets.js';
import { publicRookiePool, wishlistRows } from '../js/ui/draft-wishlist.js';

export function wishlistFixture(seed = 25) {
  const r = newRun({seed});
  Object.assign(r, {phase:'season',system:'twin-towers',systemLocked:true});
  r.roster = structuredClone(POOL.slice(-8)).map(p => ({...p,price:10}));
  autoLineup(r); buildSchedule(r); initLeague(r); seedContracts(r);
  r.season.standings = simulateStandings(r);
  const off = runOffseason(r); off.step='draft';
  return r;
}
function check() {
  for (let seed=21; seed<=45; seed++) {
    const r=wishlistFixture(seed), off=r.offseason;
    const baseline=structuredClone(r), pre=publicRookiePool(r), ai=off.draft.log[0];
    const chosen=off.rookies.slice(7).find(p => !p.scout && !p.realRookie);
    off.draftWishlist=[...(ai?[ai.playerId]:[]),chosen.id];
    // 提前选择首签之前备选目标；阻断读取隐藏选秀结果，看看是否仍能展示。
    const log=off.draft.log, pool=off.rookies;
    Object.defineProperty(off.draft,'log',{configurable:true,get(){throw Error('提前读取选人结果');}});
    Object.defineProperty(off,'rookies',{configurable:true,get(){throw Error('提前读取剩余池');}});
    assert.ok(wishlistRows(r).every(x => x.available && x.result==='选前关注'));
    assert.equal(pre.length,r.draftClasses[2].length);
    Object.defineProperty(off.draft,'log',{configurable:true,writable:true,value:log});
    Object.defineProperty(off,'rookies',{configurable:true,writable:true,value:pool});
    for(const run of [r,baseline]) {
      advanceLotteryNight(run.offseason,{skip:true});continueLotteryNight(run.offseason);
    }
    if(ai) assert.ok(wishlistRows(r)[0].result.includes('选走'));
    assert.ok(publicRookiePool(r).findIndex(p=>p.id===chosen.id)>=7);
    for(const run of [r,baseline]) {
      const p=run.offseason.rookies.find(p=>p.id===chosen.id);
      assert.ok(signPlayer(run,p,{rookie:true,cutId:run.roster.find(p=>!p.locked).id,overCap:true}).ok);
      assert.equal(run.roster.find(q=>q.id===chosen.id).price,signingPrice(run,p,true));
    }
    delete off.draftWishlist;
    assert.deepEqual(r,baseline,'收藏不得改变选人、AI、工资、排名、资产或存档内其他内容');
  }
  console.log('✓ 25 个固定种子：选前全名单不读已预演结果；选走后才提醒；第八名及以后签约价、AI、签位、剩余池与无愿望单对照一致');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) check();
