// 真 Chromium：标题继续 → 常规赛 G1 快模/保存恢复；不访问联网服务或正式站。
// npm run build && CHROMIUM_EXECUTABLE=/usr/bin/chromium node tools/match-keyboard-browser.cjs [dist]
// QA_BASELINE=1 记录修前行为，EVIDENCE_DIR 可保留输出，UI_SIZES 可单独复验尺寸。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(process.argv[2] || 'dist');
const before = process.env.QA_BASELINE === '1', out = process.env.EVIDENCE_DIR;
const dims = (process.env.UI_SIZES || '320x700,390x844,1440x1000').split(',').map(s => s.split('x').map(Number));
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.jpg':'image/jpeg'};
const origin = 'http://127.0.0.1';
const button = (p, name) => p.getByRole('button', {name,exact:true});
const focusText = p => p.evaluate(() => document.activeElement === document.body ? 'body' : document.activeElement?.textContent || document.activeElement?.tagName);
const dialogTitle = p => p.locator('#modalRoot h3').innerText();
async function setup(browser, width, height, mode = 'standard', playoffs = false, reduce = false) {
  const c = await browser.newContext({viewport:{width,height},hasTouch:width < 700,isMobile:width < 700,reducedMotion:reduce?'reduce':'no-preference'});
  await c.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.origin !== origin) return r.abort();
    if (u.pathname.startsWith('/api/')) return r.fulfill({json:{ok:true,entries:[],records:[],top:[]}});
    const file = path.resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
    if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return r.fulfill({status:404,body:''});
    return r.fulfill({path:file,contentType:types[path.extname(file)]});
  });
  const page = await c.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message)); page.setDefaultTimeout(12000);
  const url=origin+(mode==='expanded15'?'/?experiment=15':'/');
  await page.goto(url); await page.waitForFunction(()=>!!window.APP);
  // 用当前页面实际载入的模块实例，适用于源码及带版本参数的构建。
  await page.evaluate(async({playoffs,mode})=>{
    const mod = tail => import(performance.getEntriesByType('resource').find(x=>new URL(x.name).pathname.endsWith('/'+tail+'.js')).name);
    const st=await mod('state'),{POOL}=await mod('data/players'),{initLeague,seedContracts}=await mod('dynasty');
    localStorage.setItem('r2r.nick','键盘验收'); localStorage.setItem('r2r.onboarded','1');
    const r=st.newRun({seed:871943,...(mode==='expanded15'?{seasonFormat:mode}:{})});
    r.roster=POOL.slice(0,8).map((x,i)=>({...structuredClone(x),age:23,price:12,slotIndex:i}));r.system='twin-towers';r.revealDone=true;
    st.autoLineup(r);initLeague(r);seedContracts(r);st.buildSchedule(r);r.phase=playoffs?'playoffs':'season';r.season.goal={id:'wins'};
    if(playoffs)r.bracket={round:0,champion:null,rounds:[{name:'首轮',bestOf:5,series:[{a:'me',b:r.season.games[0].oppId,seedA:1,seedB:8,w:{a:0,b:0},done:false}]},{bestOf:5,series:[]},{bestOf:7,series:[]}]};
    if(!st.saveState(r))throw Error('初始存档写入失败');
  },{playoffs,mode});
  if(mode==='expanded15')assert.equal(await page.evaluate(()=>localStorage.getItem('r2r.expanded15.saves')!=null && localStorage.getItem('r2r.saves')==null),true);
  await page.reload();await page.locator('[data-act=resume]').click();
  if(playoffs){await page.getByLabel('本场赛前部署').selectOption('pack-paint');}
  else{
    const scout=page.locator('details.match-scout').filter({has:page.locator('.plan-row')});
    if(!await scout.evaluate(el=>el.open))await scout.locator(':scope > summary').click();
    await scout.locator('button.plan').filter({hasText:'放投守篮下'}).click();
  }
  return {p:page,c,url,errors,done:async()=>{assert.deepEqual(errors,[]);await c.close();}};
}
const disk = p => p.evaluate(async()=>{
  const url=performance.getEntriesByType('resource').find(x=>new URL(x.name).pathname.endsWith('/js/state.js')).name;
  const s=await import(url),r=s.loadState();return {name:r.team.name,idx:r.season.idx,game:r.season.games[0],prep:r.playoffPrep,score:r.gameRecaps?.[0]?.us+':'+r.gameRecaps?.[0]?.them,recaps:r.gameRecaps?.length||0,revision:r.saveRevision,slot:r.slotId};
});
async function recovery(browser,w,h,conflict) {
  const {p,c,url,done}=await setup(browser,w,h);
  try{
    if(conflict){
      const other=await c.newPage();await other.goto(url);await other.waitForFunction(()=>!!window.APP);await other.locator('[data-act=resume]').click();
      const scout=other.locator('details.match-scout').filter({has:other.locator('.plan-row')});
      if(!await scout.evaluate(e=>e.open))await scout.locator(':scope > summary').click();
      await scout.locator('button.plan').filter({hasText:'放慢节奏'}).click();await other.close();
    }else await p.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.startsWith('r2r.save'))throw new DOMException('quota','QuotaExceededError');return original.call(this,k,v);};});
    const kept=await disk(p);assert.equal(kept.idx,0);assert.equal(kept.game.plan,conflict?'slow-down':'pack-paint');
    await button(p,'快速模拟').click();await p.getByRole('heading',{name:'进度未保存 · 已暂停'}).waitFor();
    const first=await focusText(p);assert.equal(first,conflict?'另存空槽':'重试保存');
    // 从默认安全按钮开始，仅用键盘抵达二次确认。不要用定位器代替 Tab。
    for(let i=0;i<(conflict?2:3);i++)await p.keyboard.press('Tab');assert.equal(await focusText(p),'放弃未存进度');
    await p.keyboard.press('Enter');assert.match(await dialogTitle(p),/确定丢弃/);
    const initial=await focusText(p);await p.keyboard.press('Tab');const afterTab=await dialogTitle(p);
    if(before){assert.equal(initial,'body');assert.match(afterTab,/进度未保存/);assert.deepEqual(await disk(p),kept);return {first,initial,afterTab};}
    assert.equal(initial,'返回保护页面');assert.match(afterTab,/确定丢弃/);assert.equal(await focusText(p),'确认放弃并返回');
    // 背景事件不能把仍在显示的二级框换回一级；也不能直接触发确认。
    await p.evaluate(()=>document.body.click());assert.match(await dialogTitle(p),/确定丢弃/);assert.equal(await focusText(p),'返回保护页面');
    await p.keyboard.press('Tab');assert.equal(await focusText(p),'确认放弃并返回');
    await p.keyboard.press('Tab');assert.equal(await focusText(p),'返回保护页面');await p.keyboard.press('Shift+Tab');assert.equal(await focusText(p),'确认放弃并返回');
    await p.keyboard.press('Escape');assert.match(await dialogTitle(p),/确定丢弃/);await p.keyboard.press('Shift+Tab');await p.keyboard.press('Space');
    assert.match(await dialogTitle(p),/进度未保存/);assert.deepEqual(await disk(p),kept);
    // 一级、二级都反向循环；确认放弃只放弃内存中未存的场次，不能覆盖已保存档。
    await p.keyboard.press('Shift+Tab');assert.equal(await focusText(p),'放弃未存进度');await p.keyboard.press('Space');
    assert.equal(await focusText(p),'返回保护页面');await p.keyboard.press('Tab');await p.keyboard.press('Enter');
    await p.waitForFunction(()=>APP.screen==='title'&&APP.state===null);assert.deepEqual(await disk(p),kept);
    await p.locator('[data-act=resume]').click();await p.waitForFunction(()=>APP.screen==='season');assert.equal(await p.evaluate(()=>APP.state.season.idx),0);
    return {first,initial,afterTab,kept:kept.game.plan,restored:'season/G1'};
  }finally{await done();}
}
async function highlights(browser,w,h,{playoffs=false,reduce=false,mode='standard',last=false}={}) {
  const {p,done}=await setup(browser,w,h,mode,playoffs);
  if(reduce)await p.emulateMedia({reducedMotion:'reduce'});
  try{
    // 留下旧控件引用以模拟已经排队的陈旧事件，不能只靠遮罩或 disabled 防写。
    const selector=playoffs?'.poa-deployment select':'button.plan';
    await p.evaluate(({selector,playoffs})=>{const n=playoffs?document.querySelector(selector):[...document.querySelectorAll(selector)].find(n=>n.querySelector('b')?.textContent==='放慢节奏');window.oldPlan=n;},{selector,playoffs});
    await button(p,playoffs?'模拟这一场':'快速模拟').click();const overlay=p.getByRole('dialog',{name:'精彩集锦'});await overlay.waitFor();
    const a=await disk(p);assert.equal(a.recaps,1);assert.equal(playoffs?a.prep?.planId:a.game.plan,'pack-paint');
    if(before){
      await p.keyboard.press('Shift+Tab');await p.keyboard.press('Shift+Tab');const target=await focusText(p);assert.match(target,/放慢节奏/);
      await p.keyboard.press('Enter');const b=await disk(p);assert.equal(b.game.plan,'slow-down');assert.equal(a.score,b.score);
      return {target:target.slice(0,12),before:a.game.plan,after:b.game.plan,score:b.score};
    }
    assert(await overlay.evaluate(e=>e.contains(document.activeElement)));
    for(const k of ['Shift+Tab','Tab','Tab','Tab','Shift+Tab','Shift+Tab']){await p.keyboard.press(k);assert(await overlay.evaluate(e=>e.contains(document.activeElement)));}
    await p.evaluate(playoffs=>{oldPlan.focus();if(playoffs){oldPlan.value='slow-down';oldPlan.dispatchEvent(new Event('change',{bubbles:true}));}else oldPlan.click();},playoffs);
    assert(await overlay.evaluate(e=>e.contains(document.activeElement)));assert.deepEqual(await disk(p),a);
    const wanted=last?'看最后一球':'直接结算';for(let i=0;i<3&&await focusText(p)!==wanted;i++)await p.keyboard.press('Tab');assert.equal(await focusText(p),wanted);
    await p.keyboard.press('Enter');
    if(last){
      const end=p.getByRole('dialog',{name:'最后一球'});await end.waitFor();
      for(const k of ['Tab','Shift+Tab','Tab']){await p.keyboard.press(k);assert(await end.evaluate(e=>e.contains(document.activeElement)));}
      await p.keyboard.press('Space');await end.waitFor({state:'hidden'});
    }
    await overlay.waitFor({state:'hidden'});await p.waitForFunction(playoffs=>playoffs?document.querySelector('.poa-round')?.textContent?.includes('2 场'):document.querySelector('.ng-round')?.textContent?.includes('第 2 /'),playoffs);
    const b=await disk(p);assert.equal(b.score,a.score);assert.equal(b.recaps,1);assert.deepEqual(b.game,a.game);assert.deepEqual(b.prep,a.prep);
    // 两场隔离：新场仍可正常部署，G1 仍与结算证据一致。
    if(playoffs)await p.getByLabel('本场赛前部署').selectOption('lock-star');
    else {const scout=p.locator('details.match-scout').filter({has:p.locator('.plan-row')});if(!await scout.evaluate(e=>e.open))await scout.locator(':scope > summary').click();await scout.locator('button.plan').filter({hasText:'放慢节奏'}).click();}
    assert.equal(await p.evaluate(playoffs=>playoffs?APP.state.playoffPrep.game:APP.state.season.games[1].plan,playoffs),playoffs?2:'slow-down');
    await p.reload();await p.locator('[data-act=resume]').click();const reloaded=await disk(p);assert.equal(reloaded.score,a.score);assert.equal(reloaded.recaps,1);
    if(!playoffs)assert.equal(reloaded.game.plan,'pack-paint');return {mode,playoffs,reduced:reduce,action:wanted,score:a.score,recaps:1};
  }finally{await done();}
}
(async()=>{
  if(out)fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--disable-dev-shm-usage']});
  try{for(const [w,h] of dims){const r={width:w,height:h};r.quota=await recovery(browser,w,h,false);r.conflict=await recovery(browser,w,h,true);r.regular=await highlights(browser,w,h);
    if(!before){r.playoff=await highlights(browser,w,h,{playoffs:true,last:true,reduce:w===320});if(w===390)r.expanded=await highlights(browser,w,h,{mode:'expanded15',last:true});}
    console.log(JSON.stringify(r));if(out)fs.writeFileSync(path.join(out,w+'.json'),JSON.stringify(r,null,2));}}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
