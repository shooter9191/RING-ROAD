// 本地游戏根目录服务；不访问外部预览、排行或账号。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5646');
assert(['127.0.0.1','localhost','[::1]'].includes(base.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
const button=(p,n)=>p.getByRole('button',{name:n,exact:true});
async function setup(w,h,kind){
  const c=await browser.newContext({viewport:{width:w,height:h},isMobile:w<600,hasTouch:w<600,reducedMotion:'reduce'});
  const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(14000);
  await c.route('**/*',route=>{const u=new URL(route.request().url());return u.origin!==base.origin?route.abort():u.pathname.startsWith('/api/')?route.fulfill({json:{top:[],entries:[],records:[]}}):route.continue();});
  await p.goto(base.href);await p.waitForFunction(()=>!!window.APP);
  const name=await p.evaluate(async kind=>{
    const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),dy=await import('/js/dynasty.js'),{saveNick}=await import('/js/ui/player.js');
    const ids=['p106','p074','p099','p101','p075','p062','p133','p118'],r=st.newRun({seed:871943});
    Object.assign(r,{phase:'season',seasonNo:2,system:'twin-towers',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),slotIndex:i,price:12})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
    dy.initLeague(r);dy.seedContracts(r);st.buildSchedule(r);r.season.goal={id:'wins'};
    if(kind==='playoff'){r.phase='playoffs';r.season.idx=10;r.bracket={round:0,rounds:[{bestOf:5,name:'首轮',series:[{a:'me',b:'ch2017',seedA:1,seedB:8,w:{a:1,b:1},done:false}]}]};}
    r.roster[0].injury=2;saveNick('末节待命验收');if(!st.saveState(r))throw Error('未能保存夹具');APP.state=r;APP.go(kind==='playoff'?'bracket':'season');
    return (await import('/js/data/player-editions.js')).playerName(r.roster[0]);
  },kind);
  return {c,p,name,errors};
}
async function pick(p){
  const choice=button(p,'末节待命');await choice.click();assert.equal(await choice.getAttribute('aria-pressed'),'true');
  assert.deepEqual(await p.evaluate(async()=> (await import('/js/state.js')).loadState().fourthReserveIds),['p106']);
  const bounds=await choice.evaluate(b=>{const r=b.getBoundingClientRect();const row=b.closest('.sh-row');return [r.width,r.height,row.scrollWidth<=row.clientWidth+1,document.documentElement.scrollWidth<=innerWidth+1];});
  assert(bounds[2]&&bounds[3]);return bounds;
}
try{
  for(const [width,height] of [[320,700],[390,844],[1440,1000]]){
    const {c,p,name,errors}=await setup(width,height,'season');
    const bounds=await pick(p);if(width<600)assert(bounds[1]>=44 && bounds[0]>=44);
    await p.reload();await p.locator('[data-act=resume]').first().click();assert.equal(await button(p,'末节待命').getAttribute('aria-pressed'),'true');
    await button(p,'临场指挥').click();assert(!await p.evaluate(()=>__GAME__.onCourt.us.includes('p106')));
    for (let q=1;q<=3;q++){
      await button(p,'跳过本节').click();const next=button(p,'开始第 '+(q+1)+' 节');await next.waitFor();
      assert.equal(await p.evaluate(()=>__GAME__.box.p106.sec),0);
      if(q===2){
        await p.reload();await p.locator('[data-act=resume]').first().click();await button(p,'回到节间布置').click();
        assert.equal(await p.evaluate(()=>__GAME__.q),2);
      }
      await button(p,'调整轮换').click();
      const dlg=p.locator('#modalRoot .modal'),row=dlg.locator('.subs-col').last().locator('button').filter({hasText:name});
      if(q<3){assert(await row.isDisabled());assert((await row.innerText()).includes('末节待命'));}
      else {assert(await row.isEnabled());await dlg.locator('.subs-col').first().locator('button').first().click();await row.click();}
      await button(p,'完成').click();await next.click();
    }
    await p.waitForFunction(()=>__GAME__.q===4 && __GAME__.box.p106.sec>0);
    assert.deepEqual(errors,[]);await c.close();
    console.log(width+'×'+height+' 手机/桌面实际伤兵按钮 '+Math.round(bounds[0])+'×'+Math.round(bounds[1])+'；读档保留，前三节DNP，第三节打完布置，第四节真实出场。');
  }
  for(const kind of ['season','playoff']){
    const {c,p,errors}=await setup(390,844,kind);await pick(p);
    const quick=kind==='season'?button(p,'快速模拟'):button(p,'模拟这一场');
    await quick.click();
    await p.waitForFunction(async()=>{const r=(await import('/js/state.js')).loadState();return !r.fourthReserveIds&&r.gameRecaps?.length===1;});
    const result=await p.evaluate(async()=>{const r=(await import('/js/state.js')).loadState();const b=r.gameRecaps[0];return {injury:r.roster[0].injury,score:[b.us,b.them],sec:b.players.us.find(x=>x.id==='p106')?.sec||0,idx:r.season.idx};});
    assert.equal(result.injury,result.sec>0 ? 3 : 1);assert(result.score.every(Number.isInteger));assert.deepEqual(errors,[]);console.log(kind+' 实际快模已写战报：',result);await c.close();
  }
}finally{await browser.close();}
