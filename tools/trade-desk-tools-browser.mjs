import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin=new URL(process.env.TEST_ORIGIN||'http://127.0.0.1:5178').origin;
assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname));
const args=JSON.parse(process.env.CHROMIUM_ARGS_JSON||'["--disable-dev-shm-usage"]');
const browser=await chromium.launch({args,executablePath:process.env.CHROMIUM_BIN||undefined});
try {
for(const mode of ['trade','offseason']){
  const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  page.setDefaultTimeout(14000);await page.goto(origin);await page.waitForFunction(()=>!!window.APP);
  await page.evaluate(async mode=>{
    const {newRun,autoLineup,buildSchedule,saveState}=await import('/js/state.js');
    const {seedContracts,runOffseason}=await import('/js/dynasty.js');
    const {POOL}=await import('/js/data/players.js');
    const {ensureLeagueRosters,ownedPicks}=await import('/js/sim/trade-market.js');
    const r=newRun({seed:424242});r.phase='season';r.cap=140;
    r.roster=POOL.slice(0,8).map(p=>({...p,age:25,contract:3,price:5}));
    autoLineup(r);buildSchedule(r);r.season.idx=5;seedContracts(r);ensureLeagueRosters(r);ownedPicks(r,'me');
    if(mode==='offseason'){
      // 通过真实换季动作准备交易步骤；仅固定档内估值条件，与相同赛季对照组一致。
      const old={roster:structuredClone(r.roster),picks:structuredClone(r.league.picks),ai:structuredClone(r.league.aiRosters)};
      const off=runOffseason(r);off.step='trade';off.expiring=[];r.roster=old.roster;r.league.aiRosters=old.ai;r.league.picks=old.picks;
      r.cap=140;r.season.idx=5;
    }
    if(!saveState(r))throw Error('fixture save failed');window.APP.state=r;window.APP.go(mode);
  },mode);
  const root=page.locator('#screen-'+mode);
  const btn=(s)=>root.locator('[data-trade-focus="'+s+'"]'), chip=()=>root.locator('.tr-quote-chip');
  async function side(k){const h=root.locator('.tr-side-toggle.'+k);if(await h.getAttribute('aria-expanded')==='false')await h.click();}
  async function ensurePlayer(id){await side('in');if(!await btn('player:in:'+id).count())await btn('fold-reserve').click();}
  await btn('book:history').click();assert.match(await root.locator('.tr-book-panel').innerText(),/暂无成交凭证/);
  await btn('book:history').click();await btn('team').selectOption('ch2007');
  await side('out');await btn('player:out:p008').click();await ensurePlayer('p128');
  await btn('star:p128').click();assert.equal(await chip().count(),1,'点星星不能选人');
  await btn('team').selectOption('ch1985');await btn('book:watch').click();
  assert.match(await root.locator('.tr-book-panel').innerText(),/杜兰特/);
  assert.ok(await page.evaluate(async()=> (await import('/js/state.js')).loadState().tradeWatch.some(w=>w.id==='p128')));
  await btn('target:p128').click();assert.equal(await btn('team').inputValue(),'ch2007');assert.equal(await chip().count(),2);
  const expected=await page.evaluate(async()=>{
    const q=(await import('/js/sim/trade-market.js')).evaluateTrade(APP.state,{teamId:'ch2007',outIds:['p008'],inIds:['p128']});
    return {ask:q.ask,out:q.outValue,inn:q.inValue};
  });
  const signed=root.locator('.tr-signed-balance');
  assert.ok((await signed.innerText()).includes(Math.abs(expected.out-expected.inn).toFixed(2)));
  assert.ok((await signed.innerText()).includes(Math.abs(expected.out-expected.ask).toFixed(2)));
  const add=root.locator('.tr-sweet-add');
  await add.click();assert.equal(await chip().count(),3);assert.equal(await page.evaluate(()=>APP.state.tradeJournal?.length||0),0);
  await root.locator('.tr-sweet-undo').click();assert.equal(await chip().count(),2);
  await add.click();assert.equal(await chip().count(),3);
  // 选中的签与旧评估债务都可读，不能靠溢出隐藏。
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(process.env.QA_SCREEN_DIR){await signed.scrollIntoViewIfNeeded();await page.screenshot({timeout:60000,path:process.env.QA_SCREEN_DIR+'/rr-trade-tools-'+mode+'-390.png'});}
  await root.getByRole('button',{name:/提交报价 · 成交后/}).click();
  await btn('book:history').click();const details=root.locator('details.tr-receipt');assert.equal(await details.count(),1);
  await details.locator('summary').click();const text=await details.innerText();assert.match(text,/送出 →/);assert.match(text,/本次裁员：无/);
  const saved=await page.evaluate(async()=>(await import('/js/state.js')).loadState());assert.equal(saved.tradeJournal.length,1);
  assert.deepEqual(saved.tradeJournal[0].in.map(p=>p.id),['p128']);assert.ok(saved.tradeJournal[0].out.some(p=>p.kind==='pick'));
  await btn('book:watch').click();assert.match(await root.locator('.tr-book-panel').innerText(),/已加盟本队/);
  await btn('unwatch:p128').click();assert.equal(await root.locator('.tr-book-row').count(),0);assert.deepEqual(errors,[]);
  await ctx.close();console.log(mode+' 390×844：跨队时期星标、存档、净差/要价、添加/撤销/再添加、实际成交凭证、转为己方、取消关注通过');
}
}finally{await browser.close();}
