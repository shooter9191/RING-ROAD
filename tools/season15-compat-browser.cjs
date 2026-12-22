// 只拦截到本地静态文件及内存榜单；不连接任一真实服务。
// CHROMIUM_EXECUTABLE=/path/to/chromium node tools/season15-compat-browser.cjs [dist或源码目录]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const dir = path.resolve(process.argv[2] || 'dist');
const mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2'};
const origin = 'http://127.0.0.1';
const dims = (process.env.UI_SIZES || '390x844,1440x1000').split(',').map(s=>s.split('x').map(Number));
async function check(width,height) {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE || undefined,args:process.env.RR_SERVERLESS_CHROMIUM==='1'?['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader']:[]});
  try {
    const context = await browser.newContext({viewport:{width,height},hasTouch:width<500,isMobile:width<500,deviceScaleFactor:1,reducedMotion:'reduce'});
    await context.addInitScript(()=>{localStorage.setItem('r2r.onboarded','1');localStorage.setItem('r2r.nick','本机验收');localStorage.setItem('r2r.api',location.origin);});
    const posts=[],errors=[];
    const oldRoots={old32:process.env.RR_OLD_032,old29:process.env.RR_OLD_029};
    const oldPages=[];
    await context.route('**/*', async route=>{
      const req=route.request(),u=new URL(req.url());
      if(req.method()==='POST') posts.push(u.pathname);
      if(u.origin!==origin) return route.abort();
      if(u.pathname.startsWith('/api/')){

        return route.fulfill({json:{ok:true,rank:1,top:[],records:[],entries:[],id:'test-only'}});
      }
      const old=u.pathname.match(/^\/(old32|old29)(\/.*)$/),root=old?oldRoots[old[1]]:dir;
      if(!root)return route.abort();
      const pathname=old?old[2]:u.pathname;
      const f=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
      if(!f.startsWith(path.resolve(root)+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return route.fulfill({status:404,body:''});
      return route.fulfill({path:f,contentType:mime[path.extname(f)]});
    });
    for(const [name,root] of Object.entries(oldRoots))if(root){
      const old=await context.newPage();await old.goto(origin+'/'+name+'/');await old.waitForFunction(()=>!!window.APP);oldPages.push(old);
    }
    const page=await context.newPage();await page.bringToFront();page.setDefaultTimeout(35000);
    page.on('pageerror',e=>errors.push(e.message));
    const click=loc=>width<500?loc.tap():loc.click();
    await page.goto(origin);await page.waitForFunction(()=>!!window.APP);
    assert.equal(await page.locator('script[data-season15-offline]').count(),0,'本用例必须测试正式源；不可依赖私人站通用网络拦截器');
    // 普通10场王朝先存s1：从首页新开/刷新/实验重开都不得抢占它。
    const baseline=await page.evaluate(async()=>{
      const S=await import('/js/state.js');const o=S.newRun({seed:708});o.team.name='保留旧王朝';o.phase='offseason';
      S.buildSchedule(o);if(!S.saveState(o))throw Error('cannot seed an existing standard slot');
      return [o.slotId,o.seed,o.saveRevision,o.season.games.length];
    });
    const exp=page.locator('[data-act=mode-expanded15]');await exp.waitFor({state:'visible'});
    const bounds=await exp.boundingBox();assert.ok(bounds.width>=44 && bounds.height>=44);assert.match(await exp.innerText(),/不上正式榜/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await click(exp);await page.waitForURL('**/?experiment=15');
    assert.equal(await page.locator('[data-act=mode-standard]').count(),0);
    await click(page.locator('[data-act=mode-expanded15]'));await page.waitForFunction(()=>APP.screen==='team');
    const entry=await page.evaluate(async()=>{
      const S=await import('/js/state.js'),r=APP.state;return [r.slotId,r.seasonFormat,r.phase,r.season.games.length,S.listSaveSlots().length];
    });assert.deepEqual(entry,['s1','expanded15','team',0,1]);
    await page.reload();await page.waitForFunction(()=>!!window.APP);
    assert.match(await page.locator('#resumeMeta').innerText(),/15 场实验/);
    await click(page.locator('[data-act=slots]'));const slots=page.locator('#modalRoot .modal');
    await slots.waitFor({state:'visible'});assert.match(await slots.innerText(),/15 场 · 不上榜/);
    await page.keyboard.press('Escape');await click(page.locator('[data-act=resume]'));await page.waitForFunction(()=>APP.screen==='team');
    // 从同一个已建实验档做可重复的季后/王朝结算夹具；分别走真实 result / legacy / 展示赛弹窗。
    await page.evaluate(async()=>{
      const [S,D,E] = await Promise.all([import('/js/state.js'),import('/js/dynasty.js'),import('/js/data/player-editions.js')]);
      const r=APP.state;r.system='system';r.phase='result';r.revealDone=true;r.champion=true;
      r.roster=['p135','p132','p084','p101','p075','p106','p142','p118'].map(id=>({...structuredClone(E.ALL_BY_ID[id]),price:10,age:24,contract:3,teamSeasons:1,teamTitles:1}));
      D.initLeague(r);D.seedContracts(r);S.autoLineup(r);S.buildSchedule(r);for(const g of r.season.games)g.result={us:110,them:90,win:true};r.season.idx=r.season.games.length;r.season.record={w:r.season.games.length,l:0};S.finalizeRegular(r);r.phase='result';r.champion=true;r.stats.wins=r.season.games.length;
      if(!S.saveState(r)) throw Error('fixture save');APP.go('result');
    });
    await page.locator('.result .res-ach').waitFor({state:'visible'});
    if (process.env.RR15_REQUIRE_CORE === '1') assert.equal(await page.evaluate(()=>APP.state.season.games.length),15);
    const completed=await page.evaluate(async()=>{
      const S=await import('/js/state.js');const r=S.loadState();return [r.achievements.includes('champion'),S.loadRecords().length,localStorage.getItem('r2r.ach'),localStorage.getItem('r2r.kit-collection.v1'),localStorage.getItem('r2r.dex')];
    });
    assert.deepEqual(completed,[true,0,null,null,null]);
    await page.evaluate(()=>APP.go('stats',{from:'season',tab:'荣誉'}));
    await page.locator('#screen-stats .st-sec').first().waitFor();
    const localAch=page.locator('#screen-stats .st-sec').filter({has:page.getByRole('heading',{name:'本档实验成就',exact:true})});
    assert.equal(await localAch.count(),1,'实验档荣誉要能读回自己的成就，而不是显示正式存档的成绩');
    assert.ok(await localAch.locator('.ach.is-on').filter({has:page.getByText('冠军',{exact:true})}).count());

    await page.evaluate(async()=>{
      const D=await import('/js/dynasty.js');D.endDynasty(APP.state);APP.go('legacy');
    });
    await page.locator('.lg-hint').waitFor({state:'visible'});assert.match(await page.locator('.lg-hint').innerText(),/不进入正式榜/);
    const reupload=await page.evaluate(async()=>{
      const {pendingDynasties,reupload,uploadRow}=await import('/js/ui/recover.js');
      const {showExhibitionResult}=await import('/js/ui/exhibition-result.js');
      const r=APP.state;const denied=await reupload(uploadRow(r));
      showExhibitionResult({run:r,app:APP,game:{score:{us:112,them:105}},profile:{overall:81},exhibition:{id:'test-only',name:'本地对手'}},true);
      return [denied.ok,pendingDynasties().length];
    });
    assert.deepEqual(reupload,[false,0]);const dialog=page.locator('#modalRoot .modal');
    await dialog.waitFor({state:'visible'});assert.match(await dialog.innerText(),/不上传战绩/);assert.equal(await dialog.getByRole('button',{name:'重试上传'}).count(),0);
    await click(dialog.getByRole('button',{name:'回挑战殿堂'}));
    await page.waitForFunction(()=>APP.screen==='challenge');
    assert.match(await page.locator('.ch-nick-label').innerText(),/胜负都不上榜/);
    await page.evaluate(()=>APP.go('legacy'));await click(page.getByRole('button',{name:'回标题',exact:true}));
    await page.waitForFunction(()=>APP.screen==='title');
    const after=await page.evaluate(async()=>{
      const S=await import('/js/state.js'),e=S.listSaveSlots(),x=e[0].run;
      return [e.length,x.seasonFormat,x.achievements.includes('champion'),S.loadRecords().length,S.loadState().slotId];
    });
    assert.deepEqual(after,[1,'expanded15',true,0,'s1']);
    await click(page.locator('[data-act=resume]'));
    await page.waitForFunction(()=>APP.screen==='legacy');
    await click(page.getByRole('button',{name:'再开 15 场实验王朝',exact:true}));
    await page.waitForFunction(()=>APP.screen==='team');
    const allSlots=await page.evaluate(async()=>{
      const S=await import('/js/state.js');
      if(APP.state.seasonFormat!=='expanded15'||APP.state.slotId!=='s2')throw Error('实验重开标签或槽位不对');
      // 最后三格用普通新局填满；玩家若在实验入口选择取消，不得删除、覆盖或激活其他槽。
      for(let i=3;i<=6;i++){const r=S.newRun({seed:707+i,seasonFormat:'expanded15'});r.phase='team';if(!S.reserveSaveSlot(r)||!S.saveState(r))throw Error('无法填满六槽');}
      APP.state=null;APP.go('title');
      return JSON.stringify(S.listSaveSlots().map(e=>[e.id,e.active,e.run.saveRevision,e.run.seed,e.run.seasonFormat]));
    });
    await click(page.locator('[data-act=mode-expanded15]'));
    const replace=page.locator('#modalRoot .modal').filter({has:page.getByRole('heading',{name:'选择要覆盖的存档',exact:true})});await replace.waitFor({state:'visible'});
    await click(replace.getByRole('button',{name:'取消',exact:true}));
    assert.equal(await page.evaluate(async()=>{const S=await import('/js/state.js');return JSON.stringify(S.listSaveSlots().map(e=>[e.id,e.active,e.run.saveRevision,e.run.seed,e.run.seasonFormat]));}),allSlots);
    const keep=await page.evaluate(async()=>{const S=await import('/js/state.js');return JSON.stringify(S.listSaveSlots().map(e=>[e.id,e.active,e.run.seed,e.run.saveRevision]));});
    await click(page.locator('[data-act=return-standard]'));await page.waitForURL(origin+'/');
    assert.deepEqual(await page.evaluate(async()=>{const S=await import('/js/state.js'),o=S.loadState();return[o.slotId,o.seed,o.saveRevision,o.season.games.length];}),baseline);
    for(const old of oldPages){
      const proof=await old.evaluate(async()=>{
        const S=await import('./js/state.js'),D=await import('./js/dynasty.js'),R=await import('./js/ui/recover.js');
        const visible=S.listSaveSlots().map(e=>[e.run.seed,e.run.seasonFormat]); const pending=R.pendingDynasties().map(r=>r.seed);
        const r=S.loadState()||S.newRun({seed:29}); r.phase='offseason'; D.initLeague(r);
        const next=D.startNextSeason(r);if(S.saveState(next)===false)throw Error('旧页自己正常写盘失败');
        return [visible,pending,next.season.games.length];
      });
      assert.ok(proof[0].every(([seed,f])=>f!=='expanded15'));assert.equal(proof[1].length,0);assert.equal(proof[2],10);
    }
    await click(page.locator('[data-act=mode-expanded15]'));await page.waitForURL('**/?experiment=15');
    assert.equal(await page.evaluate(async()=>{const S=await import('/js/state.js');return JSON.stringify(S.listSaveSlots().map(e=>[e.id,e.active,e.run.seed,e.run.saveRevision]));}),keep);
    assert.deepEqual(posts,[]);assert.deepEqual(errors,[]);
    console.log(width+'×'+height+': 明示入口、旧槽/刷新、收官/实验重开、六槽满后取消、胜场表演赛与补传通过；实验 POST=0。');
  }finally {await browser.close();}
}
(async()=>{for(const [w,h] of dims)await check(w,h);})().catch(e=>{console.error(e);process.exitCode=1;});
