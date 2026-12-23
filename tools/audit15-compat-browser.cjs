// 离线旧档→新版的真实文件选择、继续王朝与结算。两个目录均须是本机源码或静态构建。
// CHROMIUM_EXECUTABLE=/path/chromium node tools/audit15-compat-browser.cjs <旧目录> <新目录> [expanded15]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const [oldArg, newArg, mode] = process.argv.slice(2);
if (!oldArg || !newArg) throw Error('需要旧版本与候选版的本机目录');
const oldDir = path.resolve(oldArg), newDir = path.resolve(newArg), expanded = mode === 'expanded15';
const url = 'http://127.0.0.1/' + (expanded ? '?experiment=15' : '');
const mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2'};
async function surface(browser, dir, width) {
  const c = await browser.newContext({viewport:{width,height:width<600?844:1000},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
  await c.addInitScript(() => {localStorage.setItem('r2r.nick','迁移验收');localStorage.setItem('r2r.onboarded','1');localStorage.setItem('r2r.api', location.origin);});
  await c.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.origin !== 'http://127.0.0.1') return r.abort();
    if (u.pathname.startsWith('/api/')) return r.fulfill({json:{ok:true,top:[],records:[],entries:[]}});
    const f = path.resolve(dir, '.'+(u.pathname==='/'?'/index.html':u.pathname));
    if (!f.startsWith(dir+path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.fulfill({status:404,body:''});
    return r.fulfill({path:f,contentType:mime[path.extname(f)]});
  });
  const p = await c.newPage(), errors=[]; p.on('pageerror', e => errors.push(e.message)); p.setDefaultTimeout(15000);
  await p.goto(url); await p.waitForFunction(()=>!!window.APP);
  return {p,c,errors};
}
async function generate(p) {
  return p.evaluate(async expanded => {
    const S=await import('/js/state.js'), D=await import('/js/dynasty.js');
    const {ALL_PLAYERS}=await import('/js/data/player-editions.js'),{findTeam}=await import('/js/data/teams.js');
    const {selectGoal}=await import('/js/sim/season-goals.js'),{signPledge}=await import('/js/sim/dynasty-pledges.js');
    const {quickSim}=await import('/js/screens/season.js');
    const r=S.newRun({seed:63821,...expanded&&{seasonFormat:'expanded15'}});
    r.phase='draft';r.system='system';
    while(r.roster.length<8){
      S.dealHand(r,ALL_PLAYERS);const pick=r.draft.hand.map((c,i)=>({c,i})).filter(({c})=>r.cap-c.price>=(7-r.roster.length)*4).sort((a,b)=>b.c.price-a.c.price)[0];
      if (!pick || !S.pickCard(r,ALL_PLAYERS,pick.i).ok) throw Error('旧版盲选失败');
    }
    r.revealDone=true;r.phase='season';S.autoLineup(r);D.initLeague(r);D.seedContracts(r);S.buildSchedule(r);
    if (!selectGoal(r,'wins') || !signPledge(r,'founder',r.roster[0].id,15)) throw Error('旧版赛季准备失败');
    for (const f of r.season.games.slice(0,2)) if (!quickSim(r,findTeam(f.oppId),f).g) throw Error('旧版快模未结算');
    if (!S.reserveSaveSlot(r) || !S.saveState(r)) throw Error('旧版未落盘');
    return S.exportSaveData();
  },expanded);
}
async function restore(p, backup) {
  await p.locator('[data-act=slots]').click();
  const f=p.waitForEvent('filechooser');await p.getByRole('button',{name:'导入存档',exact:true}).click();
  await (await f).setFiles({name:'legacy-game.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await p.getByRole('button',{name:'确认导入',exact:true}).click();
  await p.waitForFunction(async()=>!!(await import('/js/state.js')).loadState()?.gameRecaps?.length);
  await p.reload();await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>APP.screen==='season');
}
async function dismissSeasonNotices(p) {
  for (const label of ['先不发了','知道了']) {
    const optional=p.locator('#modalRoot.is-open').getByRole('button',{name:label,exact:true});
    if(await optional.count()) await optional.click();
  }
}
async function read(p) { return await p.evaluate(async()=>JSON.parse(JSON.stringify((await import('/js/state.js')).loadState()))); }
function facts(r) {return {games:r.season.games,recaps:r.gameRecaps,record:r.season.record,stats:r.stats,players:r.roster,archive:r.jerseyGameArchive,pledges:r.pledges,receipts:r.draft.used};}
async function check() {
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
  try {
    const old=await surface(browser,oldDir,390);
    const backup=await generate(old.p), prior=backup.slots.find(s=>s.run).run;
    assert.equal(prior.gameRecaps.length,2);assert.equal(prior.draft.used.length,8);assert.equal(prior.pledges.length,1);
    assert.equal(prior.season.games.length,expanded?15:10);assert.equal(backup.formatVersion,expanded?3:2);
    await old.c.close();assert.deepEqual(old.errors,[]);
    for (const width of [390,1440]) {
      const test=await surface(browser,newDir,width),p=test.p;
      await restore(p,backup);assert.deepEqual(facts(await read(p)),facts(prior),'导入重写了旧账');
      // 真实临场入口生成开局，在不改玩家存档的副本上用与快模完全相同的指令算到终场。
      // 不要求人工换人、节间改部署后的比赛仍与无指令快模相同。
      await dismissSeasonNotices(p);
      await p.getByRole('button',{name:'临场指挥',exact:true}).click();await p.waitForFunction(()=>!!window.__GAME__);
      const oracle=await p.evaluate(async()=>{
        const g=structuredClone(window.__GAME__);if(g.q!==1||g.clock!==720)throw Error('未捕捉到开球');
        (await import('/js/sim/engine.js')).simulateFull(g);
        return {score:g.score,quarters:g.quarters,box:g.box};
      });
      await p.reload();await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>APP.screen==='season');
      await dismissSeasonNotices(p);
      await p.getByRole('button',{name:'快速模拟',exact:true}).click();
      const next=await read(p),third=next.gameRecaps[0];
      assert.equal(next.season.idx,3);assert.deepEqual(next.gameRecaps.slice(1),prior.gameRecaps);
      assert.deepEqual(next.season.games.slice(0,2),prior.season.games.slice(0,2));assert.deepEqual(next.draft.used,prior.draft.used);
      assert.deepEqual(next.pledges,prior.pledges);
      assert.deepEqual([third.us,third.them],[oracle.score.us,oracle.score.them]);assert.deepEqual(third.quarters,oracle.quarters.map(({us,them})=>({us,them})));
      for(const row of [...third.players.us,...third.players.them]){
        const b=oracle.box[row.id];assert.ok(b);
        for(const k of ['pts','ast','stl','blk','fgm','fga','tpm','tpa','ftm','fta','to','pf','sec'])assert.equal(row[k],b[k]);
        assert.equal(row.reb,b.orb+b.drb);
      }
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      await p.reload();assert.deepEqual((await read(p)).gameRecaps,next.gameRecaps,'终场刷新不重复结算');
      console.log(JSON.stringify({format:backup.formatVersion,width,oldScores:prior.season.games.slice(0,2).map(x=>[x.result.us,x.result.them]),next:[third.us,third.them],quarters:third.quarters,players:third.players.us.length+third.players.them.length}));
      await test.c.close();assert.deepEqual(test.errors,[]);
    }
  } finally {await browser.close();}
}
check().catch(e=>{console.error(e);process.exitCode=1;});
