// 真实 Chromium，所有页面只从传入目录读取；榜单仅拦截本地响应。先跑 Node 专项生成真实冠军档。
// CHALLENGE_WINNER_FILE=/tmp/winner.json node tools/challenge-save-audit-check.mjs
// CHALLENGE_WINNER_FILE=/tmp/winner.json CHROMIUM_EXECUTABLE=/path/to/chromium node tools/challenge-save-audit-browser.cjs dist [--before]
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const winner=JSON.parse(fs.readFileSync(process.env.CHALLENGE_WINNER_FILE,'utf8'));
const dir=path.resolve(process.argv[2]||'dist'),before=process.argv.includes('--before');
const origin='http://127.0.0.1',mime={'.js':'application/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const sizes=(process.env.UI_SIZES||'390x844,1440x1000').split(',').map(s=>s.split('x').map(Number));
(async()=>{for(const [width,height] of sizes){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:process.env.RR_SERVERLESS_CHROMIUM==='1'?['--no-sandbox','--single-process','--no-zygote','--disable-dev-shm-usage','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader']:[]});
 try{
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,acceptDownloads:true,timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  await ctx.route('**/*',route=>{const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(u.pathname.startsWith('/api/'))return route.fulfill({status:route.request().method()==='POST'?503:200,json:{ok:route.request().method()!=='POST',top:[],entries:[],msg:'offline fixture'}});
    const f=path.resolve(dir,'.'+(u.pathname==='/'?'/index.html':u.pathname));
    if(!f.startsWith(dir+path.sep)||!fs.statSync(f,{throwIfNoEntry:false})?.isFile())return route.fulfill({status:404,body:''});
    return route.fulfill({path:f,contentType:mime[path.extname(f)]||'application/octet-stream'});});
  const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
  await p.addInitScript(()=>{
    localStorage.setItem('r2r.nick','本地验收');localStorage.setItem('r2r.onboarded','1');localStorage.setItem('r2r.api',location.origin);
    const Original=Date;window.auditTime=+new Original('2026-12-27T23:59:00+08:00');
    window.Date=class extends Original {constructor(...args){super(...(args.length?args:[window.auditTime]));}static now(){return window.auditTime;}};
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(window.denyShelf && k==='r2r.chain.v1')throw new DOMException('quota','QuotaExceededError');return set.call(this,k,v);};
    window.imp=s=>{const u=performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/js/'+s)?.name;return import(u||'/js/'+s);};
  });
  const ready=()=>p.waitForFunction(()=>window.APP);
  const click=loc=>width<500?loc.tap():loc.click();
  const button=name=>p.getByRole('button',{name,exact:true}).last();
  const reset=async()=>{await p.evaluate(()=>localStorage.clear());await p.reload();await ready();};
  const exportFile=async()=>{await click(p.locator('#saveSlotsBtn'));const wait=p.waitForEvent('download');await click(button('导出存档'));return fs.readFileSync(await (await wait).path());};
  const chooseFile=async(bytes,open=true)=>{if(open)await click(p.locator('#saveSlotsBtn'));const wait=p.waitForEvent('filechooser');await click(button('导入存档'));
    await(await wait).setFiles({name:'actual-backup.json',mimeType:'application/json',buffer:bytes});await click(button('确认导入'));
    await button('导出存档').waitFor();await click(button('回到标题'));};
  const installWinner=async()=>{await p.evaluate(async run=>{
    const S=await imp('state.js');delete run.slotId;delete run.saveInstanceId;delete run.saveRevision;S.reserveSaveSlot(run);if(!S.saveState(run))throw Error('fixture');APP.go('title');
  },structuredClone(winner));};
  await p.goto(origin);await ready();await installWinner();await p.evaluate(()=>{window.denyShelf=true;});
  await click(p.locator('[data-act=resume]').first());await p.locator('.res-chain-h').waitFor();
  const denied=await p.locator('.res-chain-h').innerText();assert.match(denied,before?/入柜/:/尚未保存/);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('r2r.chain.v1'))?.stages?.['chain-cap']??null),null);
  await p.evaluate(()=>{window.denyShelf=false;});
  if(before){await reset();await installWinner();await click(p.locator('[data-act=resume]').first());}
  else await click(button('重试保存挑战奖励'));
  assert.match(await p.locator('.res-chain-h').innerText(),/入柜/);await click(button('打开链上陈列柜'));await p.locator('.chain-room[data-chain-count="1"]').waitFor();
  await click(button('← 返回'));await p.locator('.res-chain-h').waitFor();await click(p.locator('#screen-result').getByRole('button',{name:'回标题',exact:true}));
  const collection=await exportFile();assert.equal(JSON.parse(collection).formatVersion,before?2:4);await reset();await chooseFile(collection);
  const restored=await p.evaluate(async()=>{const c=(await imp('data/chain-rewards.js')).loadChain();return [Object.keys(c.stages).length,c.stages['chain-cap']?.clearCount||0];});
  assert.deepEqual(restored,before?[0,0]:[1,1]);
  console.log(width+'×'+height+' #11: 拒写时 '+denied.replaceAll('\n',' ')+'；真实下载→清空本机→文件选择导入：陈列柜 '+restored.join('/')+'。');
  await reset();await p.evaluate(async()=>{const S=await imp('state.js'),r=S.newRun({seed:771});r.team.name='海星王朝';r.phase='legacy';S.reserveSaveSlot(r);S.saveState(r);APP.state=r;APP.go('legacy');});
  await click(p.locator('#screen-legacy').getByRole('button',{name:'回标题',exact:true}));
  const pending=async()=>p.locator('#recoverBar b').innerText();
  assert.match(await pending(),/1 个王朝/);const dynasty=await exportFile();
  await chooseFile(dynasty,false);await p.reload();await ready();const after=await pending();assert.match(after,before?/2 个王朝/:/1 个王朝/);
  console.log(width+'×'+height+' #12: 相同备份还原，首页待补传 1 → '+(before?2:1)+'（未连接真实榜）。');
  const old='2026-12-27T23:59:00+08:00',fresh='2026-12-28T00:01:00+08:00';
  const clock=t=>p.evaluate(t=>{window.auditTime=Date.parse(t);},t);
  const quota=k=>p.evaluate(k=>JSON.parse(localStorage.getItem('r2r.daily.'+k))?.used||0,k);
  const openPeriods=()=>click(p.locator('[data-act=mode-period]').first());
  const testPeriod=async kind=>{
    await reset();await clock(old);await openPeriods();
    const oldRule=await p.locator('.period-card.is-'+kind+' .period-rule b').innerText();
    // 模拟后台冻结计时器，直接跨零点再操作旧卡。
    await clock(fresh);await click(p.locator('button[data-act='+kind+']'));
    if(!before){
      await p.getByText(/挑战已经换期。尚未开局/).waitFor();assert.equal(await quota('2026-12-28'),0);
      assert.equal(await p.evaluate(async()=>(await imp('state.js')).listSaveSlots().length),0);
      const updated=await p.locator('.period-card.is-'+kind+' .period-rule b').innerText();assert.notEqual(oldRule,updated);
      await click(p.locator('button[data-act='+kind+']'));await p.getByRole('heading',{name:'按新一期规则开始？'}).waitFor();
      await click(button('先不开始'));assert.equal(await quota('2026-12-28'),0);
      await click(p.locator('button[data-act='+kind+']'));await click(button('确认新规则，开始挑战'));
    }
    await p.waitForFunction(()=>APP.screen==='team');const [key,newRule]=await p.evaluate(()=>[APP.state.period.key,APP.state.challenge.dailyLabel||APP.state.challenge.weeklyLabel]);assert.notEqual(newRule,oldRule);
    if(kind==='daily'){
      assert.equal(key,'2026-12-28');assert.equal(await quota(key),1);
      await p.evaluate(()=>APP.go('title'));await openPeriods();await click(p.locator('[data-act=resume-daily]'));await p.waitForFunction(()=>APP.screen==='team');assert.equal(await quota(key),1);
    }else assert.equal(key,'2026-W53');
    console.log(width+'×'+height+' #13 '+kind+'：'+oldRule+' → '+newRule+(before?'，未经确认开局。':'，未确认时零写入；明确确认后正确开局。'));
  };
  await testPeriod('daily');await testPeriod('weekly');
  if(!before){
    await reset();await clock(old);await openPeriods();await clock(fresh);await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await p.getByText(/挑战已经换期。尚未开局/).waitFor();assert.equal(await quota('2026-12-28'),0);
    // 经理名弹窗期间也可换期；它的确认不能代替对新赛制的同意。
    await reset();await p.evaluate(()=>localStorage.removeItem('r2r.nick'));await clock(old);await openPeriods();await click(p.locator('button[data-act=daily]'));
    const input=p.locator('#modalRoot input');await input.fill('跨日验收');await clock(fresh);await input.press('Enter');
    await p.getByText(/挑战已经换期。尚未开局/).waitFor();assert.equal(await quota('2026-12-28'),0);
  }
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}})().catch(e=>{console.error(e);process.exitCode=1;});
