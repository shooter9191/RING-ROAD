// 本地预置合法首发和赛程，所有临场布置、取消、退出、读档、赛后战报均从真实按钮进入。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
  for(const [width,height] of [[320,700],[390,844],[1440,1000]]){
    const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<800,isMobile:width<800,reducedMotion:'reduce'});
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==base.origin ? r.abort() : u.pathname.startsWith('/api/') ? r.fulfill({json:{entries:[],top:[],records:[]}}) : r.continue();});
    const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));
    await p.goto(base.href);await p.waitForFunction(()=>!!window.APP);
    await p.evaluate(async()=>{
      const s=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js');
      const ids=['p106','p109','p128','p117','p129','p103','p047','p048'],r=s.newRun({seed:8991});
      Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
      initLeague(r);seedContracts(r);s.buildSchedule(r);(await import('/js/sim/season-goals.js')).selectGoal(r,'attack');
      (await import('/js/ui/player.js')).saveNick('联防验收');s.saveState(r);
    });
    await p.reload();await p.locator('[data-act=resume]').first().click();
    const b=n=>p.getByRole('button',{name:n,exact:true});await b('临场指挥').click();
    const panel=p.locator('.break-card'),drawer=panel.locator('.break-extra'),zone=panel.locator('.break-zone'),select=zone.getByLabel('高位策应者');
    const open=async()=>{if(!await drawer.evaluate(d=>d.open))await drawer.locator(':scope > summary').click();if(!await zone.evaluate(d=>d.open))await zone.locator(':scope > summary').click();};
    await b('叫暂停 3').click();await b('继续比赛').waitFor();await open();
    await select.selectOption('p129');await select.selectOption('');
    await b('继续比赛').click();await b('跳过本节').click();await b('开始第 2 节').waitFor();
    assert.equal(await p.evaluate(()=>__GAME__.timeouts.us),2);assert.ok(!await p.evaluate(()=>__GAME__.lastZoneRead));
    await open();await select.selectOption('p129');
    assert.ok(await select.evaluate(e=>e.getBoundingClientRect().height>=44));
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await b('存下节间并离开').click();await p.reload();await p.locator('[data-act=resume]').first().click();await b('回到节间布置').click();
    await open();assert.equal(await select.inputValue(),'p129');
    await b('开始第 2 节').click();await b('跳过本节').click();await b('开始第 3 节').waitFor();
    const fact=await p.evaluate(()=>__GAME__.lastZoneRead);assert.equal(fact?.q,2);
    await open();assert.equal(await select.inputValue(),'');assert.ok((await zone.innerText()).includes(fact.text));
    await b('开始第 3 节').click();await b('跳过本节').click();await b('开始第 4 节').click();await b('跳过本节').click();
    for(let i=0;i<120 && !await p.locator('.panel-card.final').isVisible();i++){
      if(await b('执行关键战术').isVisible()){await b('执行关键战术').click();await b('跳过本节').click();}
      await p.waitForTimeout(150);
    }
    await b('看完整战报').click();await p.getByText('高位破联防：'+fact.text,{exact:false}).first().waitFor();
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);
    // 单独的真画布逐帧播放三个真实球权，检查快镜头和招牌也不抢走指定传球或把中投演成扣篮。
    const filmed=await p.evaluate(async()=>{
      const {createPixelCourt}=await import('/js/ui/court-pixel.js');
      const {createGame,makeOpponent,simulate,onCourtOf}=await import('/js/sim/engine.js');
      const {configureZone}=await import('/js/sim/zone-read.js');
      const {ALL_BY_ID,ALL_PLAYERS}=await import('/js/data/player-editions.js');
      const {findTeam}=await import('/js/data/teams.js'),{teamProfile}=await import('/js/sim/ratings.js');
      const {newRun}=await import('/js/state.js');
      const prevR=window.requestAnimationFrame,prevC=window.cancelAnimationFrame;
      const ids=['p106','p109','p128','p117','p129','p103','p047','p048'];
      let frame,ms=performance.now(),processed=[];
      try{
        window.requestAnimationFrame=cb=>(frame=cb,1);window.cancelAnimationFrame=()=>{};
        for(const seed of [1,4,8]){
          const run=newRun({seed});Object.assign(run,{system:'system',roster:ids.map(id=>ALL_BY_ID[id]),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
          const opp=makeOpponent(findTeam('bos86'),ALL_PLAYERS.filter(p=>!ids.includes(p.id)),seed+47);
          const g=createGame({run,profile:teamProfile(run),opponent:opp,seed});g.tactics.them.def='zone';
          configureZone(g,run,'p129');simulate(g,{maxPossessions:1,stopAtClutch:false});
          const ev=g.courtEvents.find(e=>e.zoneRead);
          const host=document.createElement('div');document.body.append(host);
          const c=createPixelCourt(host,{tall:innerWidth<800}),st=c.state;
          try{
            c.update({us:onCourtOf(g,'us'),them:onCourtOf(g,'them')});frame(ms+=32);
            c.directSeq({...ev.seq,sig:ev.sig,endPeriod:true},{side:'us',by:ev.by,pts:ev.pts,made:true,
              sig:ev.sig,passerId:ev.passerId,endPeriod:true},{quick:true});
            let previous=null, observed=null;const passes=[];
            for(let i=0;i<1200;i++){
              frame(ms+=32);
              if(st.pass && st.pass!==previous){previous=st.pass;passes.push([st.pass.from.id,st.pass.to.id]);}
              if(st.shot?.from){observed={by:st.shot.by,kind:st.shot.kind,cover:st.shot.def?.id};break;}
            }
            processed.push({read:ev.zoneRead.read,passes,wanted:ev.seq.steps.filter(s=>s.type==='pass').map(s=>[s.from,s.to]),
              found:observed,shooter:ev.by,cover:ev.zoneRead.coverId});
          }finally{c.dispose();host.remove();}
        }
        return processed;
      }finally{window.requestAnimationFrame=prevR;window.cancelAnimationFrame=prevC;}
    });
    assert.deepEqual(filmed.map(x=>x.read),['big-up','stay','wing-in']);
    for(const shot of filmed){
      assert.deepEqual(shot.passes,shot.wanted);assert.equal(shot.found?.by,shot.shooter);
      assert.equal(shot.found.cover,shot.cover);if(shot.read!=='big-up')assert.equal(shot.found.kind,'jump');
    }
    assert.deepEqual(errors,[]);
    console.log(width+'×'+height+' 真入口和三条像素实拍：'+fact.text);await ctx.close();
  }
}finally{await browser.close();}
