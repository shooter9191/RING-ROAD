// LOCAL_GAME=http://127.0.0.1:5396 CHROMIUM_EXECUTABLE=/usr/bin/chromium node tools/regular-break-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5396');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(base.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
const b=(p,n)=>p.getByRole('button',{name:n,exact:true}), next=(p,q)=>b(p,`开始第 ${q} 节`);
const snap=p=>p.evaluate(async()=>{const r=(await import('/js/state.js')).loadState();return {cp:r.regularBreak,idx:r.season.idx,record:r.season.record,recaps:r.gameRecaps,fixture:r.season.games[0].result,stats:r.stats,rev:r.saveRevision};});
async function reload(p){await p.reload();await p.locator('[data-act=resume]').first().click();await b(p,'回到节间布置').click();await p.locator('.break-card').waitFor();}
async function openExtra(p){const e=p.locator('#gamePanel .break-extra');if(!await e.evaluate(x=>x.open)) await e.locator(':scope > summary').click();}
async function setup(width=390){const c=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce',hasTouch:width<800,isMobile:width<800});
  const errors=[]; c.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  await c.addInitScript(()=>{if(location.protocol==='http:')localStorage.setItem('r2r.api',location.origin);});
  await c.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==base.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{top:[],records:[],entries:[]}}):r.continue();});
  const p=await c.newPage();p.setDefaultTimeout(15000);await p.goto(base.href);
  await p.evaluate(async()=>{const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js'),{saveNick}=await import('/js/ui/player.js');
    const ids=['p106','p074','p099','p101','p075','p062','p133','p118'];
    const r=st.newRun({seed:871943});Object.assign(r,{phase:'season',system:'twin-towers',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
    initLeague(r);seedContracts(r);st.buildSchedule(r);r.season.goal={id:'wins'};saveNick('节间验收');if(!st.saveState(r))throw Error('setup');APP.state=r;APP.go('season');
  });await b(p,'临场指挥').click();return {c,p,errors};}
async function skip(p,q) {await b(p,'跳过本节').click();await next(p,q+1).waitFor();}
async function finish(p) {
  for(let i=0;i<12 && !await p.locator('.panel-card.final').count();i++){
    if(await b(p,'执行关键战术').isVisible()) await b(p,'执行关键战术').click();
    else if(await p.locator('.pc-card').count())await b(p,'跳过').click();
    else if(await p.locator('.break-card').count())await p.locator('.break-card .pc-actions .btn-primary').click();
    else await b(p,'跳过本节').click();
    await p.waitForTimeout(220);
  }
  await p.locator('.panel-card.final').waitFor();
}
async function game(resume,width){const {p,c,errors}=await setup(width);
  await skip(p,1);await next(p,2).click();await skip(p,2);const halftime=await snap(p);assert.equal(halftime.cp.game.q,2);
  assert.deepEqual(halftime.record,{w:0,l:0});assert.equal(halftime.idx,0);
  const panel=p.locator('.break-card');
  await panel.getByRole('button',{name:/三分轰炸/}).click();await openExtra(p);
  await panel.locator('.break-plan-row .focus-chip').nth(2).click();
  const focus=panel.locator('.focus-row').filter({hasText:'这一节主打'}).locator('button').nth(1);await focus.click();
  const pair=panel.locator('details.break-pair').filter({has:panel.page().locator('summary',{hasText:'双人挡拆'})});await pair.locator('summary').click();
  const ids=await p.evaluate(()=>__GAME__.onCourt.us.slice());
  await pair.getByLabel('持球发起').selectOption(ids[1]);await pair.getByLabel('掩护搭档').selectOption(ids[4]);
  const glass=panel.locator('details.break-glass');await glass.locator('summary').click();
  await glass.locator('select').nth(2).selectOption('back');await glass.locator('select').nth(3).selectOption('crash');
  await panel.getByRole('button',{name:/叫暂停/}).click();
  await panel.getByRole('button',{name:'调整轮换'}).click();const dialog=p.locator('#modalRoot');
  await dialog.locator('.subs-col').first().locator('button').first().click();await dialog.locator('.subs-col').last().locator('button').first().click();await b(p,'完成').click();
  const arranged=await snap(p);assert.ok(arranged.cp.choices.focus);assert.equal(arranged.cp.choices.pair.partnerId,ids[4]);assert.equal(arranged.cp.choices.usedTimeout,true);
  assert.equal(arranged.cp.game.glassRoles.us[ids[2]],'back');assert.equal(arranged.cp.game.glassRoles.us[ids[3]],'crash');
  assert.ok(arranged.cp.game.fiveLedger.stints.length>=2);
  if(resume){
    await b(p,'存下节间并离开').click();const resumeButton=b(p,'回到节间布置');await resumeButton.waitFor();assert.equal(await b(p,'快速模拟').count(),0);
    await b(p,'放弃并重打').click();await b(p,'保留记录').click();await resumeButton.click();
    await reload(p);await reload(p);await p.waitForTimeout(350);await openExtra(p);
    assert.deepEqual((await snap(p)).cp,arranged.cp);
    const live=await p.evaluate(()=>({q:__GAME__.q,stage:__GAME__.stage,score:__GAME__.score,box:__GAME__.box,onCourt:__GAME__.onCourt}));
    assert.deepEqual(live,{q:2,stage:'break',score:arranged.cp.game.score,box:arranged.cp.game.box,onCourt:arranged.cp.game.onCourt});
    assert.equal(await pair.getByLabel('持球发起').inputValue(),ids[1]);assert.equal(await pair.getByLabel('掩护搭档').inputValue(),ids[4]);
    assert.equal(await panel.getByRole('button',{name:/叫暂停/}).isDisabled(),true);
    assert.deepEqual(await p.evaluate(()=>__GAME__.fiveLedger),arranged.cp.game.fiveLedger);
    assert.deepEqual(await p.evaluate(()=>__GAME__.glassRoles),arranged.cp.game.glassRoles);
    await next(p,3).click();await p.waitForFunction(()=>__GAME__.q===3 && __GAME__.stage==='playing');
    await reload(p);assert.equal(await p.evaluate(()=>__GAME__.q),2); // 未打完第三节，不能恢复飞行中的球
  }
  await next(p,3).click();await skip(p,3);await next(p,4).click();await finish(p);
  const r=await snap(p),box=await p.evaluate(()=>__GAME__.box);assert.equal(r.idx,1);assert.equal(r.recaps.length,1);assert.equal(r.cp,undefined);assert.equal(Object.keys(box).length,16);
  await p.reload();await p.locator('[data-act=resume]').first().click();const after=await snap(p);assert.equal(after.idx,1);assert.equal(after.recaps.length,1);
  assert.deepEqual(errors,[]);await c.close();return {score:r.fixture,box,record:r.record};}
try {
  const ref=await game(false,1440), replay=await game(true,390);
  assert.deepEqual(replay,ref);
  console.log('原赛与真实节间离开、两次刷新、第三节中刷新均一致：',ref.score,'16人完整技术统计相同');
  for(const conflict of [false,true]){
    const {p,c,errors}=await setup();
    if(conflict){const p2=await c.newPage();await p2.goto(base.href);await p2.evaluate(async()=>{const s=await import('/js/state.js'),r=s.loadState();r.team.name='另一标签保留';if(!s.saveState(r))throw Error('stale');});await p2.close();}
    else await p.evaluate(()=>{const put=Storage.prototype.setItem;window.denyBreak=true;Storage.prototype.setItem=function(k,v){if(window.denyBreak && String(k).startsWith('r2r.')&&window.__GAME__?.stage==='break')throw new DOMException('quota','QuotaExceededError');return put.call(this,k,v);};});
    const before=await snap(p);await b(p,'跳过本节').click();await p.getByText('进度未保存 · 已暂停',{exact:true}).waitFor();assert.deepEqual(await snap(p),before);
    if(conflict){assert.equal(await b(p,'重试保存').count(),0);await b(p,'另存空槽').click();
      const slots=await p.evaluate(async()=> (await import('/js/state.js')).listSaveSlots().map(s=>({id:s.id,name:s.run.team.name,cp:!!s.run.regularBreak,idx:s.run.season.idx})));
      assert.deepEqual(slots.map(s=>[s.cp,s.idx]),[[false,0],[true,0]]);assert.equal(slots[0].name,'另一标签保留');
    }else {await p.evaluate(()=>window.denyBreak=false);await b(p,'重试保存').click();}
    await next(p,2).waitFor();const after=await snap(p);assert.equal(after.cp.game.q,1);assert.equal(after.idx,0);assert.deepEqual(errors,[]);await c.close();
    console.log(conflict?'双标签冲突：旧槽不覆盖、未完场次另存空槽':'配额不足：保留原档、重试节末一次，胜负未结算');
  }
}finally{await browser.close();}
