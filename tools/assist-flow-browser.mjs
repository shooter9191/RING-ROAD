// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/usr/bin/chromium node tools/assist-flow-browser.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const {chromium} = createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
  for (const [width,height] of [[320,700],[390,844],[1440,1000]]) {
    const ctx=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',hasTouch:width<600,isMobile:width<600});
    await ctx.addInitScript(()=>localStorage.setItem('r2r.api',location.origin));
    await ctx.route('**/*',r=>{const a=new URL(r.request().url());return a.origin!==url.origin?r.abort():a.pathname.startsWith('/api/')?r.fulfill({json:{entries:[],top:[],records:[]}}):r.continue();});
    const p=await ctx.newPage();p.setDefaultTimeout(15000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(url.href);await p.evaluate(async()=>{
      const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js'),{saveNick}=await import('/js/ui/player.js');
      const ids=['p106','p074','p099','p101','p075','p062','p133','p118'];
      const r=st.newRun({seed:871943});Object.assign(r,{phase:'season',system:'twin-towers',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
      initLeague(r);seedContracts(r);st.buildSchedule(r);r.season.goal={id:'wins'};saveNick('流向验收');if(!st.saveState(r))throw Error('setup');
    });await p.reload();await p.locator('[data-act=resume]').first().click();
    const b=s=>p.getByRole('button',{name:s,exact:true});
    await b('临场指挥').click();
    for(let q=1;q<=3;q++){
      await b('跳过本节').click();await b('开始第 '+(q+1)+' 节').waitFor();
      if(q===2 && width===390){
        await b('存下节间并离开').click();await p.reload();await p.locator('[data-act=resume]').first().click();await b('回到节间布置').click();
      }
      await b('开始第 '+(q+1)+' 节').click();
    }
    for(let i=0;i<15&&!await b('看完整战报').isVisible();i++){
      if(await b('执行关键战术').isVisible())await b('执行关键战术').click();
      if(await b('跳过本节').isVisible())await b('跳过本节').click();await p.waitForTimeout(180);
    }
    await b('看完整战报').click();
    const ledger=p.locator('details.soc-assist-flow');await ledger.locator(':scope > summary').click();
    const snapshot=await p.evaluate(()=>structuredClone(APP.state.gameRecaps[0]));
    for(const side of ['us','them']){
      for(const player of snapshot.players[side].filter(x=>x.ast)){
        const loc=ledger.locator('details[data-side="'+side+'"][data-passer="'+player.id+'"]');
        await loc.locator('summary').click();
        assert.equal(await loc.locator('summary').innerText(),player.name+' · '+player.ast+' 次助攻');
        const list=await loc.locator('li').allInnerTexts();
        const totals=list.reduce((sum,s)=>{const m=s.match(/：(\d+) 次，(\d+) 分（两分 (\d+) 球 · 三分 (\d+) 球）/u);assert(m);assert.equal(+m[1],+m[3]+ +m[4]);assert.equal(+m[2],2*m[3]+3*m[4]);return sum+(+m[1]);},0);
        assert.equal(totals,player.ast);await loc.locator('summary').click();
      }
    }
    const prior=JSON.stringify(snapshot.assistFlow);await b('重看最后一球').click();await b('看完了').click();assert.equal(await p.evaluate(()=>JSON.stringify(APP.state.gameRecaps[0].assistFlow)),prior);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);
    console.log(width,'首页继续→临场→完整战报，逐人实看AST并核对传球流向，重看末球不改账本',snapshot.us,snapshot.them);
    await ctx.close();
  }
}finally{await browser.close();}
