// 本地 Chromium：正式入口、历史实验导入继续和收尾、救火入口；所有外部网络拦截。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const origin='http://127.0.0.1:5591',browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try {
 for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:width===390?844:1000},isMobile:width===390,hasTouch:width===390,reducedMotion:'reduce'});
  const errors=[],posts=[];
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
   if(u.pathname.startsWith('/api/')){if(r.request().method()!=='GET')posts.push(u.pathname);return r.fulfill({json:{top:[],records:[],entries:[]}});}
   const path=u.pathname==='/'?'index.html':u.pathname.slice(1);if(path.includes('..'))return r.abort();
   const mime={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',jpg:'image/jpeg',png:'image/png',webp:'image/webp',woff2:'font/woff2'};
   try{return r.fulfill({body:await readFile(new URL('../'+path,import.meta.url)),contentType:mime[path.split('.').pop()]});}catch{return r.fulfill({status:404,body:''});}
  });
  const p=await ctx.newPage();p.setDefaultTimeout(25000);p.on('pageerror',e=>errors.push(e.message));
  const btn=name=>p.getByRole('button',{name,exact:true}),slots=()=>p.evaluate(async()=>JSON.stringify((await import('/js/state.js')).listSaveSlots())),count=()=>p.evaluate(async()=>(await import('/js/state.js')).listSaveSlots().length);
  await p.goto(origin,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>!!window.APP);
  assert.equal(await p.locator('[data-act=mode-expanded15]').count(),0);
  assert.match(await p.locator('[data-act=mode-standard]').innerText(),/每季 15 场/);
  await p.evaluate(async()=>{(await import('/js/ui/player.js')).saveNick('历史实验验证');});
  await p.locator('[data-act=mode-standard]').click();await p.waitForFunction(()=>APP.state?.phase==='team');
  assert.equal(await p.evaluate(()=>APP.state.seasonFormat),'unified15');assert.equal(await p.evaluate(()=>APP.state.rosterLedgerEnrollment),1);
  const formal=await slots();await p.evaluate(()=>APP.go('title'));
  await p.locator('#saveSlotsBtn').click();await btn('历史实验档案').click();await p.waitForURL('**/?experiment=15');await p.waitForFunction(()=>!!window.APP);
  assert.equal(await p.locator('.cover-modes button').count(),1);assert.equal(await p.locator('[data-act=mode-expanded15]').count(),0);
  assert.equal(await count(),0);assert.equal(await p.locator('[data-act=resume]').isVisible(),false);
  await p.goto(origin+'/?experiment=15&dev=1&fill=1',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>!!window.APP);
  assert.equal(await count(),0);
  await p.evaluate(()=>{const stale=document.createElement('button');stale.dataset.act='mode-expanded15';document.body.append(stale);stale.click();stale.remove();});
  assert.equal(await count(),0);assert.equal(await p.evaluate(()=>APP.screen),'title');
  // 真实历史赛制夹具导出后，只通过实际文件导入恢复。
  const pack=await p.evaluate(async()=>{
   const S=await import('/js/state.js'),{default:opening}=await import('/js/data/rescue-opening.js');
   const r=structuredClone(opening);delete r.scenario;delete r.slotId;delete r.saveInstanceId;delete r.saveRevision;
   r.seasonFormat='expanded15';r.phase='season';if(!S.reserveSaveSlot(r)||!S.saveState(r))throw Error('archive fixture');
   const data=S.exportSaveData();S.clearSave();APP.go('title');return data;
  });
  assert.equal(pack.seasonFormat,'expanded15');assert.equal(await count(),0);
  await p.locator('#saveSlotsBtn').click();assert.match(await p.locator('#modalRoot').innerText(),/不再新建实验/);
  const picker=p.waitForEvent('filechooser');await btn('导入存档').click();await (await picker).setFiles({name:'old-experiment.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pack))});
  await btn('确认导入').click();await p.waitForFunction(()=>document.querySelector('#modalRoot')?.textContent?.includes('1 / 6 已使用'));
  assert.equal(await count(),1);await btn('继续这局').click();await p.waitForFunction(()=>APP.screen==='season'&&APP.state.season.idx===7);
  const source=await p.evaluate(()=>[APP.state.seed,APP.state.saveInstanceId]);
  await p.evaluate(async()=>{
   const S=await import('/js/state.js'),season=await import('/js/screens/season.js'),bracket=await import('/js/screens/bracket.js'),{findTeam}=await import('/js/data/teams.js'),{teamProfile}=await import('/js/sim/ratings.js'),r=APP.state;
   while(r.season.idx<15){const f=r.season.games[r.season.idx];if(!season.quickSim(r,findTeam(f.oppId),f).g)throw Error('regular fixture');}
   for(let i=0;r.phase==='playoffs'&&i<20;i++){const info=bracket.currentSeries(r);if(!info)throw Error('series');const g=bracket.quickPlayoffGame(r,findTeam(info.oppId),info,teamProfile(r));if(!bracket.settlePlayoffFinal(r,g,info))throw Error('playoff settle');}
   if(r.phase!=='result'||!S.saveState(r))throw Error('result fixture');APP.go('result');
  });
  const report=p.locator('details.report-info').filter({has:p.getByText('本局信息',{exact:true})});await report.locator('summary').click();
  assert.match(await report.innerText(),/历史实验档仅可继续或归档，不再新开/);
  await btn('返回历史实验档案').click();await p.waitForFunction(()=>APP.screen==='title');
  assert.equal(await count(),1);assert.equal(await p.evaluate(async()=>(await import('/js/state.js')).loadState().phase),'result');
  await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>APP.screen==='result');
  await p.evaluate(async()=>{const {endDynasty}=await import('/js/dynasty.js'),S=await import('/js/state.js');endDynasty(APP.state);if(!S.saveState(APP.state))throw Error('legacy fixture');APP.go('legacy');});
  await btn('返回历史实验档案').click();await p.waitForFunction(()=>APP.screen==='title');
  assert.equal(await count(),1);assert.deepEqual(await p.evaluate(async()=>{const r=(await import('/js/state.js')).loadState();return [r.seed,r.saveInstanceId];}),source);assert.equal(await p.evaluate(async()=>(await import('/js/state.js')).loadState().phase),'legacy');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.locator('[data-act=return-standard]').click();await p.waitForURL(origin+'/');await p.waitForFunction(()=>!!window.APP);
  assert.equal(await slots(),formal,'正式档不得因实验导入/结束而改动');
  await p.locator('[data-act=mode-challenge]').click();await p.locator('[data-act=rescue-entry]').click();await p.waitForURL('**/?challenge=rescue');await p.waitForFunction(()=>!!window.APP);
  assert.equal(await p.locator('[data-act=rescue-start]').count(),1);
  await p.locator('[data-act=rescue-start]').click();await btn('先不接手').click();assert.equal(await count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(posts,[]);
  console.log(width+'px：标准15场入口、旧档导入继续、结算/王朝收尾均不新建实验、正式存档原样、救火入口正常；零页面错误/外部写入');await ctx.close();
 }
} finally {await browser.close();}
