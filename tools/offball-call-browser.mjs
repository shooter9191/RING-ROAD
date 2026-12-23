// 运行本地服务器后：LOCAL_GAME=http://127.0.0.1:7614 CHROMIUM_EXECUTABLE=/usr/bin/chromium node tools/offball-call-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try {
  for (const [width,height] of [[320,700],[390,844],[1440,1000]]) {
    const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<800,isMobile:width<800,reducedMotion:'reduce'});
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==base.origin ? r.abort() : u.pathname.startsWith('/api/') ? r.fulfill({json:{entries:[],top:[],records:[]}}) : r.continue();});
    const p=await ctx.newPage();p.setDefaultTimeout(20000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(base.href);await p.waitForFunction(()=>!!window.APP);
    await p.evaluate(async()=>{
      const s=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js');
      const ids=['p106','p109','p128','p117','p075','p103','p047','p048'],r=s.newRun({seed:8991});
      Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
      initLeague(r);seedContracts(r);s.buildSchedule(r);(await import('/js/sim/season-goals.js')).selectGoal(r,'attack');
      (await import('/js/ui/player.js')).saveNick('无球验收');s.saveState(r);
    });
    await p.reload();await p.locator('[data-act=resume]').first().click();
    const b=n=>p.getByRole('button',{name:n,exact:true});await b('临场指挥').click();
    const panel=p.locator('.break-card'),drawer=panel.locator('.break-extra'),off=panel.locator('.break-offball');
    const open=async()=>{if(!await drawer.evaluate(d=>d.open)) await drawer.locator(':scope > summary').click();if(!await off.evaluate(d=>d.open))await off.locator(':scope > summary').click();};
    // 从比赛控制栏真叫暂停，选中、取消，无球不再额外扣暂停。
    await b('叫暂停 3').click();await b('继续比赛').waitFor();await open();
    await off.getByLabel('无球射手').selectOption('p109');await off.getByRole('button',{name:'取消无球布置'}).click();
    await b('继续比赛').click();await b('跳过本节').click();await b('开始第 2 节').waitFor();
    assert.equal(await p.evaluate(()=>__GAME__.timeouts.us),2);
    assert.ok(!await p.evaluate(()=>__GAME__.lastOffball));await open();
    await off.getByLabel('无球射手').selectOption('p109');
    const values=()=>off.locator('select').evaluateAll(ss=>ss.map(s=>s.value));
    const saved=await values();assert.equal(saved[0],'p109');assert.equal(new Set(saved).size,4);assert.ok(saved.every(Boolean));
    assert.ok(await off.locator('select').evaluateAll(ss=>ss.every(s=>s.getBoundingClientRect().height>=44)));
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await b('存下节间并离开').click();await p.reload();await p.locator('[data-act=resume]').first().click();
    await b('回到节间布置').click();await open();assert.deepEqual(await values(),saved);
    await b('开始第 2 节').click();await b('跳过本节').click();await b('开始第 3 节').waitFor();
    const fact=await p.evaluate(()=>__GAME__.lastOffball);
    assert.equal(fact?.q,2,'本节的一次阵地球真的执行');await open();
    assert.ok((await off.innerText()).includes(fact.text));assert.equal((await values())[0],'');
    await b('开始第 3 节').click();await b('跳过本节').click();await b('开始第 4 节').click();await b('跳过本节').click();
    for(let i=0;i<55 && !await p.locator('.panel-card.final').isVisible();i++){
      if(await b('执行关键战术').isVisible()){await b('执行关键战术').click();await b('跳过本节').click();}
      await p.waitForTimeout(150);
    }
    await b('看完整战报').click();await p.getByText('点名无球：'+fact.text,{exact:false}).first().waitFor();
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);
    console.log(width+'×'+height+' 首页→暂停取消→节间布置→离开/刷新→执行→完整战报：'+fact.text);await ctx.close();
  }
}finally{await browser.close();}
