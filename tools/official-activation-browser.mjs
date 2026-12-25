import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const origin=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5499').origin;if(!['127.0.0.1','localhost'].includes(new URL(origin).hostname))throw Error('local test only');
const staticServer=process.env.LOCAL_GAME?null:(await import('node:http')).createServer(async(req,res)=>{
 const root=new URL('../',import.meta.url);try{const pathname=new URL(req.url,origin).pathname;const file=new URL('.'+(pathname==='/'?'/index.html':pathname),root);
 if(!file.href.startsWith(root.href))throw Error('path');const content=await (await import('node:fs/promises')).readFile(file);
 res.writeHead(200,{'Content-Type':file.pathname.endsWith('.js')?'text/javascript':file.pathname.endsWith('.css')?'text/css':file.pathname.endsWith('.html')?'text/html':'application/octet-stream'});res.end(content);
 }catch{res.writeHead(404);res.end();}});
if(staticServer)await new Promise((ok,no)=>staticServer.once('error',no).listen(Number(new URL(origin).port),'127.0.0.1',ok));
const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium'});
const {readFileSync}=await import('node:fs'), root=process.env.FIXTURE_DIR;
if(!root)throw Error('先用 FIXTURE_DIR=临时目录 运行 official-activation-career.mjs');
async function start(width){
 const ctx=await b.newContext({viewport:{width,height:width===390?844:1000},isMobile:width===390,hasTouch:width===390});const errors=[],writes=[];
 ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
 await ctx.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();if(u.pathname.startsWith('/api/')){
  if(route.request().method()!=='GET')writes.push(u.pathname);return route.fulfill({json:{top:[],records:[]}});}
 return route.continue();});
 await ctx.addInitScript(()=>{if(!['localhost','127.0.0.1'].includes(location.hostname))return;localStorage.setItem('r2r.nick','测试经理');localStorage.setItem('r2r.onboarded','1');});
 const p=await ctx.newPage();p.setDefaultTimeout(18000);await p.goto(origin);await p.waitForFunction(()=>!!window.APP);
 return {ctx,p,errors,writes};
}
const btn=(p,s)=>p.getByRole('button',{name:s,exact:true});
async function resume(p){await p.reload();await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>!!APP.state);}
async function ready(p,width){const over=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);assert.ok(!over,'viewport '+width);}
async function scene(p,y,legacy){
 const body=JSON.parse(readFileSync(root+'/result'+y+'.json'));if(legacy){
  delete body.officialDynasty;delete body.rosterLedgerEnrollment;for(const k of ['contractLedger','officialActivation','officialSummers','officialTransactions','officialCourtSeasons'])delete body.league[k];
  for(const q of body.roster)delete q.officialContract;
 }
 await p.evaluate(async r=>{const s=await import('/js/state.js');if(r.officialDynasty){localStorage.setItem('r2r.records',JSON.stringify(Array.from({length:80},(_,i)=>({title:'standard'+i,date:'2026-12-20',wins:1,losses:0}))));sessionStorage.setItem('expectedStandardRecords',localStorage.getItem('r2r.records'));}if(!s.saveState(r))throw Error('cannot save fixture: '+JSON.stringify(s.pendingSaveFailure(r)));APP.state=r;APP.go('result');},body);
}
try{
 for(const width of [390,1440]){const {p,ctx,errors,writes}=await start(width);
  await p.locator('[data-act=mode-standard]').click();await p.waitForFunction(()=>APP.state?.phase==='team'&&APP.state.rosterLedgerEnrollment===1);
  await p.evaluate(async()=>{
    const s=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),r=APP.state;
    r.system='twin-towers';r.roster=structuredClone(POOL.slice(-8)).map(p=>({...p,price:p.salary}));s.autoLineup(r);r.phase='lineup';r.revealDone=true;r.trainingPoints=6;r.training.off=6;
    if(!s.saveState(r))throw Error('fixture lineup');APP.go('lineup');
  });
  await p.getByRole('button',{name:/出征常规赛/}).click();await p.waitForFunction(()=>APP.state?.phase==='season'&&APP.state.officialDynasty);
  assert.equal(await p.evaluate(()=>APP.state.league.officialCourtSeasons[1].opening.teams.length),15);
  await resume(p);await ready(p,width);assert.ok(await p.evaluate(async()=>{const m=await import('/js/sim/official-trade.js');return m.usesOfficialTrade(APP.state);}));
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await ctx.close();console.log('✓ new standard opt-in → first tipoff → reload',width);
 }
 {const {p,ctx,errors,writes}=await start(390);await scene(p,1,true);await ready(p,390);
  const oldslot=await p.evaluate(async()=>{const s=await import('/js/state.js'),r=s.loadState();const raw=JSON.stringify(r);
    if(s.preserveRosterOriginal(JSON.stringify({...r,saveRevision:'obsolete'})))throw Error('stale backup');
    window.originalSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.includes('.roster-original.'))throw new DOMException('full','QuotaExceededError');return window.originalSet.call(this,k,v);};return raw;});
  await btn(p,'备份旧档，改用正式阵容').click();await btn(p,'备份并启用').click();
  assert.equal(await p.evaluate(async()=>{Storage.prototype.setItem=window.originalSet;const s=await import('/js/state.js');return JSON.stringify(s.loadState());}),oldslot);
  await btn(p,'备份旧档，改用正式阵容').click();await btn(p,'备份并启用').click();await p.waitForFunction(()=>APP.state?.phase==='offseason'&&APP.state.officialDynasty);
  await resume(p);
  await p.evaluate(async()=>{const {rosterOriginals,loadRosterOriginal}=await import('/js/state.js'),a=rosterOriginals();
    if(a.length!==1||loadRosterOriginal(a[0].key).officialDynasty)throw Error('missing original');
    window.backupKey=a[0].key;
  });console.log('verified migration backup bytes',await p.evaluate(()=>new TextEncoder().encode(localStorage.getItem(window.backupKey)).length));
  await p.locator('.off-steps button').filter({hasText:'补位'}).click();
  await p.evaluate(()=>{if(APP.state.offseason.step!=='fill')throw Error('actual fill tab');
  });
  const abandon=btn(p,'放弃剩余自有签，让 AI 完成本届选秀');if(await abandon.isVisible()){await abandon.click();await btn(p,'确认弃签').click();}
  await btn(p,'跳过我的本轮报价').click();await p.waitForFunction(()=>APP.state.offseason.publicRound===1);
  await resume(p);await ready(p,390);assert.equal(await p.evaluate(()=>APP.state.offseason.publicRound),1);
  const cut=p.getByLabel('拟换出队员');if(await cut.isVisible()){
   const id=await p.evaluate(()=>APP.state.roster.filter(x=>!x.locked).sort((a,b)=>b.price-a.price)[0]?.id);
   await cut.selectOption(id);
  }
  await p.getByLabel('只看不超帽可签').check();await p.locator('.market-list > button').first().click();
  const confirm=btn(p,'确认裁员并签约');if(await confirm.isVisible())await confirm.click();
  await p.waitForFunction(()=>APP.state.offseason.publicRound===2);await resume(p);
  assert.ok(await p.evaluate(()=>APP.state.league.officialTransactions[2].some(e=>e.to==='me'&&e.kind==='fa-sign'||e.to==='me'&&e.kind==='sign')));
  await p.evaluate(async()=>{const s=await import('/js/state.js');APP.state.officialDynasty.schema=99;if(!s.saveState(APP.state))throw Error('fixture');});
  await p.reload();await p.locator('[data-act=resume]').click();await p.getByText(/正式阵容存档损坏/).waitFor();
  assert.equal(await p.evaluate(()=>APP.screen),'title');
  await p.evaluate(()=>APP.go('title'));await p.locator('[data-act=slots]').click();
  await btn(p,'还原到空槽（保留当前进度）').click();const rows=await p.evaluate(async()=>(await import('/js/state.js')).listSaveSlots().map(x=>[x.run.phase,!!x.run.officialDynasty]));assert.deepEqual(rows,[['offseason',true],['result',false]]);
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await ctx.close();console.log('✓ migration + preserved original, public pass, restart, restore into empty slot');
 }
 if(process.env.TRADE_FIXTURE_DIR)for(const dir of [1,-1]){
  const {p,ctx,errors,writes}=await start(390),data=JSON.parse(readFileSync(process.env.TRADE_FIXTURE_DIR+'/summer'+dir+'.json'));
  await p.evaluate(async r=>{const s=await import('/js/state.js');if(!s.saveState(r))throw Error('save');APP.state=r;APP.go('offseason');},data);
  if(dir===1){
    const chose=p.getByRole('region',{name:'调整新季人数'}).getByRole('button',{name:/选择裁掉/}).first();await chose.click();await btn(p,'确认裁掉').click();
    await btn(p,'本季不再报价，推进到各队补齐').click();
  }else{
    await btn(p,'PG · 落选秀').click();await p.getByRole('button',{name:/处理超员球队/}).click();
  }
  await resume(p);assert.ok(await p.evaluate(async()=>{const s=await import('/js/sim/ai-contract-ledger.js');return APP.state.roster.length===8&&s.openingRosterIssues(APP.state,2).length===0;}));
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await ctx.close();console.log('✓ summer actual unequal trade → user-selected correction → eight on both sides after reload',dir);
 }
 {const r=JSON.parse(readFileSync(root+'/result15.json'));if(r.champion){
   const {p,ctx,errors,writes}=await start(390);delete r.bracket;
   const before=await p.evaluate(async x=>{const s=await import('/js/state.js');if(!s.saveState(x))throw Error('fixture not saved');return JSON.stringify(s.loadState());},r);
   await p.reload();await p.locator('[data-act=resume]').click();await p.getByText(/正式阵容存档损坏/).waitFor();
   assert.equal(await p.evaluate(()=>APP.screen),'title');
   assert.equal(await p.evaluate(async()=>JSON.stringify((await import('/js/state.js')).loadState())),before);
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await ctx.close();console.log('✓ actual champion missing playoff evidence blocked on mobile resume, original untouched');
 }}
 {const {p,ctx,errors,writes}=await start(390);await scene(p,15,false);await btn(p,'结算第 15 季，结束王朝').click();
  const skip=p.getByRole('button',{name:'放弃并进入休赛期',exact:true});if(await skip.isVisible())await skip.click();
  await p.waitForFunction(()=>APP.state?.phase==='legacy');await resume(p);
  const expected=JSON.parse(readFileSync(root+'/result15.json'));
  const ended=await p.evaluate(()=>({bracket:APP.state.bracket,standings:APP.state.season.standings,h:APP.state.history.at(-1),champion:APP.state.champion,awards:APP.state.awards}));
  assert.deepEqual(ended.bracket,expected.bracket);assert.deepEqual(ended.standings,expected.season.standings);assert.equal(ended.h.champion,!!expected.champion);assert.equal(ended.h.w,expected.season.record.w);assert.ok(Array.isArray(ended.h.awards));
  const result=await p.evaluate(async()=>{const {pendingDynasties}=await import('/js/ui/recover.js');
   return [APP.state.legacy.seasons,APP.state.career.seasons,APP.state.history.length,APP.state.league.officialTransactions[16],pendingDynasties().length];});
  assert.deepEqual(result,[15,15,15,undefined,0]);
  const info=await p.evaluate(async()=>{
    const s=await import('/js/state.js'),u=await import('/js/ui/recover.js'),r=s.loadState(),data=s.exportSaveData(),pr=s.parseSaveExport(JSON.stringify(data));if(!pr.ok||!s.importSaveData(pr.payload).ok)throw Error('backup roundtrip');
    if(localStorage.getItem('r2r.records')!==sessionStorage.getItem('expectedStandardRecords'))throw Error('evicted regular records');
    if(u.pendingDynasties().length||(await u.reupload(u.uploadRow(s.loadState()))).ok)throw Error('trial queued');
    const bytes=new TextEncoder().encode(JSON.stringify(r)).length;
    let spare=0;try{while(spare<32e6){localStorage.setItem('test-capacity','0'.repeat(spare+128*1024));spare+=128*1024;}}catch(e){if(e.name!=='QuotaExceededError')throw e;}finally{localStorage.removeItem('test-capacity');}
    return {actualS15Bytes:bytes,extraWritableChars:spare,playoffGames:r.bracket?.rounds.flatMap(x=>x.series).filter(x=>x.a==='me'||x.b==='me').reduce((v,x)=>v+x.w.a+x.w.b,0)||0,champion:r.champion};
  });console.log('actual post-S15 save/backup verified',info);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);await ctx.close();console.log('✓ S15 real result route → legacy → reload, no S16, ranking posts or pending retries');
 }
}finally{await b.close();if(staticServer)await new Promise(ok=>staticServer.close(ok));}
