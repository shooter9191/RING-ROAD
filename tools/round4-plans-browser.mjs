// 三个新控件同场，特别验证小屏节间两个大抽屉同时打开时，下一节的主按键仍可点。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
 for(const [width,height] of [[320,700],[390,844],[1440,1000]]){
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'}),errors=[];
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==url.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{top:[],records:[],entries:[]}}):r.continue();});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
  const click=l=>width<600?l.tap():l.click(),b=name=>p.getByRole('button',{name,exact:true});
  await p.goto(url.href);await p.waitForFunction(()=>!!window.APP);
  await p.evaluate(async()=>{
   const st=await import('/js/state.js'),{ALL_BY_ID}=await import('/js/data/player-editions.js'),{seedContracts,initLeague}=await import('/js/dynasty.js');
   const ids=['p106','p109','p128','p117','p129','p103','p047','p048'],r=st.newRun({seed:8991});
   Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(ALL_BY_ID[id]),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
   initLeague(r);seedContracts(r);st.buildSchedule(r);(await import('/js/sim/season-goals.js')).selectGoal(r,'attack');r.roster[0].injury=2;
   (await import('/js/ui/player.js')).saveNick('两套布置联测');if(!st.saveState(r))throw Error('fixture');
  });
  const resume=async()=>{await p.reload();await click(p.locator('[data-act=resume]').first());};
  await resume();await click(b('末节待命'));await click(b('临场指挥'));await click(b('跳过本节'));
  const panel=p.locator('.break-card'),outer=panel.locator('.break-extra'),zone=p.getByLabel('高位策应者'),def=panel.getByLabel('最后一防预案'),go=b('开始第 2 节');
  const open=async()=>{for(const loc of [outer,panel.locator('.break-zone'),panel.locator('.break-last-defense')])if(!await loc.evaluate(n=>n.open))await click(loc.locator(':scope > summary'));};
  const hit=()=>go.evaluate(n=>{const r=n.getBoundingClientRect(),p=document.elementFromPoint(r.x+r.width*.45,r.y+r.height*.5);
   return {target:p && n.contains(p),width:r.width,height:r.height,inView:r.left>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5&&r.top>=0,overflow:document.documentElement.scrollWidth>innerWidth+1};});
  await go.waitFor();await open();await zone.selectOption('p129');await def.selectOption('foul');assert(!await zone.locator('option[value="p106"]').count());
  const pos=await hit();assert(pos.inView&&pos.target&&!pos.overflow,'节间主按键被遮挡：'+JSON.stringify(pos));if(width<600)assert(pos.width>=44&&pos.height>=44);
  await click(b('存下节间并离开'));await resume();await click(b('回到节间布置'));await go.waitFor();await open();
  assert.equal(await zone.inputValue(),'p129');assert.equal(await def.inputValue(),'foul');assert.equal(await p.evaluate(()=>__GAME__.box.p106.sec),0);
  await click(go);await p.waitForFunction(()=>__GAME__.q===2 && __GAME__.zoneCall?.hubId==='p129' && __GAME__.lastDefensePlan==='foul');
  assert.deepEqual(errors,[]);console.log(width+'×'+height+' 两种战术和末节待命刷新后共存，下一节操作区命中 '+Math.round(pos.width)+'×'+Math.round(pos.height));await ctx.close();
 }
}finally{await browser.close();}
