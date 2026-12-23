// LOCAL_GAME=http://127.0.0.1:7525 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/glass-plan-browser.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
  for (const [width,height] of [[390,844],[1440,1000]]) {
    const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<600,isMobile:width<600,reducedMotion:'reduce'});
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==base.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{entries:[],top:[],records:[]}}):r.continue();});
    const p=await ctx.newPage();p.setDefaultTimeout(20000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(base.href);await p.waitForFunction(()=>!!window.APP);
    await p.evaluate(async()=>{
      const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js'),{saveNick}=await import('/js/ui/player.js');
      const ids=['p106','p074','p077','p062','p075','p099','p133','p118'],r=st.newRun({seed:8991});
      Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
      initLeague(r);seedContracts(r);st.buildSchedule(r);(await import('/js/sim/season-goals.js')).selectGoal(r,'attack');
      saveNick('篮板职责测试');st.saveState(r);APP.state=r;APP.go('season');
    });
    const b=name=>p.getByRole('button',{name,exact:true});
    await b('临场指挥').click();
    await b('跳过本节').click();await b('开始第 2 节').waitFor();
    const details=p.locator('.break-extra');
    if(!await details.evaluate(d=>d.open))await details.locator('summary').first().click();
    await p.locator('.break-glass summary').click();
    await p.getByRole('combobox',{name:'丹尼斯·罗德曼的篮板职责'}).selectOption('crash');
    await p.getByRole('combobox',{name:'斯科蒂·皮蓬的篮板职责'}).selectOption('back');
    assert.deepEqual(await p.evaluate(()=>__GAME__.glassRoles.us),{p062:'crash',p077:'back'});
    const times=await p.evaluate(()=>__GAME__.timeouts.us);
    await b('开始第 2 节').click();await b('跳过本节').click();await b('开始第 3 节').waitFor();
    assert.equal(await p.evaluate(()=>__GAME__.timeouts.us),times);
    if(!await details.evaluate(d=>d.open))await details.locator('summary').first().click();
    await p.locator('.break-glass summary').click();
    assert.equal(await p.getByRole('combobox',{name:'丹尼斯·罗德曼的篮板职责'}).inputValue(),'crash');
    const stats=await p.evaluate(()=>__GAME__.glassStats);
    const note=await p.locator('.break-glass p').last().innerText();assert.ok(note.includes('本场前板 '+stats.us.boards+' 个'));
    await b('开始第 3 节').click();await b('跳过本节').click();await b('开始第 4 节').click();await b('跳过本节').click();
    // 若比分接近，跳节仍按正常规则交回关键球/加时。
    for(let i=0;i<20&&!await p.locator('.final-glass').isVisible();i++) {
      if(await b('执行关键战术').isVisible()){await b('执行关键战术').click();await b('跳过本节').click();}
      await p.waitForTimeout(200);
    }
    const line=await p.locator('.final-glass').innerText();
    await b('看完整战报').click();await p.getByText(line,{exact:true}).waitFor();
    const archived=await p.evaluate(()=>APP.state.gameRecaps[0].glass);
    assert.ok(line.includes('二次进攻 '+archived.second+' 分')&&line.includes('首攻得 '+archived.points+' 分'));
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    assert.deepEqual(errors,[]);console.log(width+'×'+height+' 临场→节间设置两人→下一节，'+note);await ctx.close();
  }
}finally{await browser.close();}
