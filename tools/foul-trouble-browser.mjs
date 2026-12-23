// 真实赛季入口。只预置犯规数/比分与固定种子；判罚、罚球、换人、弹窗均由同一实况逻辑产生。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
  for(const [width,height] of [[390,844],[1440,1000]])for(const threshold of [4,6]){
    const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<600,isMobile:width<600,reducedMotion:'reduce'});
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==base.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{entries:[],top:[],records:[]}}):r.continue();});
    const p=await ctx.newPage();p.setDefaultTimeout(30000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
    const btn=name=>p.getByRole('button',{name,exact:true});
    await p.goto(new URL('/?clutch=1',base).href);await p.waitForFunction(()=>!!window.APP);
    await p.evaluate(async()=>{
      const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js'),{saveNick}=await import('/js/ui/player.js');
      const ids=['p106','p074','p077','p062','p075','p099','p133','p118'],r=st.newRun({seed:18711});
      Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
      initLeague(r);seedContracts(r);st.buildSchedule(r);(await import('/js/sim/season-goals.js')).selectGoal(r,'attack');saveNick('犯规测试');st.saveState(r);APP.state=r;APP.go('season');
    });
    await btn('临场指挥').click();await p.locator('.clutch-card').filter({hasText:'抢三分'}).click();
    const fixture=await p.evaluate(async n=>{
      const {simulate,setClutchPlay}=await import('/js/sim/engine.js');
      const g=__GAME__,lead=document.querySelector('.cs-chip.is-on').dataset.id;
      Object.assign(g,{clock:155,score:{us:80,them:80},possession:{us:1,them:0}});
      for(const id of g.onCourt.us){g.box[id].pf=n-1;if(n===6)g.state[id].stamina=.50;} // 六犯夹具同时有疲劳提醒。
      for(let seed=10;seed<500;seed++){
        const trial=structuredClone(g);trial.seed=seed;trial.stage='playing';setClutchPlay(trial,'three',lead);
        simulate(trial,{stopAtClutch:false,maxPossessions:1,stopAtFoul:true});const ev=trial.courtEvents.at(-1);
        if(!ev?.foulerId)continue;
        g.seed=seed;const id=ev.foulerId;
        return {id,name:g.rosters.us.find(p=>p.id===id).cn,clock:trial.clock,score:trial.score,timeouts:g.timeouts.us,sub:ev.foulSub};
      }
      throw Error('没有真实判罚');
    },threshold);
    await btn('执行关键战术').click();
    if(threshold===4){
      const dlg=p.getByRole('dialog',{name:'四犯提醒'});await dlg.waitFor();
      assert.ok((await dlg.innerText()).includes(fixture.name));
      assert.deepEqual(await p.evaluate(()=>[__GAME__.score,__GAME__.clock,__GAME__.timeouts.us]),[fixture.score,fixture.clock,fixture.timeouts]);
      await p.keyboard.press('Shift+Tab');assert.ok(await dlg.evaluate(d=>d.contains(document.activeElement)));
      const swap=width===390;
      const chosen=await dlg.getByRole('combobox').inputValue();
      await btn(swap?'换上所选替补':'继续留场').click();
      const result=await p.evaluate(()=>({five:__GAME__.onCourt.us,stage:__GAME__.stage,tos:__GAME__.timeouts.us}));
      assert.notEqual(result.stage,'foul');assert.equal(result.tos,fixture.timeouts);
      assert.equal(result.five.includes(fixture.id),!swap);assert.equal(result.five.includes(chosen),swap);
      console.log(width+'×'+height+' 实际四犯：'+fixture.name+'；'+(swap?'换上替补':'留场')+'，不扣暂停');
    }else{
      await p.waitForFunction(id=>!__GAME__.onCourt.us.includes(id),fixture.id);
      await btn('换人').click();const dlg=p.locator('#modalRoot .modal');await dlg.waitFor();
      const out=dlg.locator('button').filter({hasText:fixture.name});assert.ok(await out.isDisabled());
      assert.ok((await out.innerText()).includes('六犯离场'));assert.ok(await p.evaluate(()=>new Set(__GAME__.onCourt.us).size===5));
      await btn('完成').click();await p.locator('#cpNote').click();
      await p.locator('.cp-fatigue-detail li button').first().click();await dlg.locator('.subs-quick').waitFor();
      const unavailable=dlg.locator('.subs-quick .sub-row').filter({hasText:fixture.name});
      assert(await unavailable.isDisabled());assert((await unavailable.innerText()).includes('六犯离场'));
      await btn('取消').click();assert(!await p.evaluate(id=>__GAME__.onCourt.us.includes(id),fixture.id));
      console.log(width+'×'+height+' 实际六犯：'+fixture.name+'已替换，普通与疲劳直换都不能召回');
    }
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    assert.deepEqual(errors,[]);await ctx.close();
  }
}finally{await browser.close();}
