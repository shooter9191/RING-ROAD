// 通过首页继续、赛程页“临场指挥”和真实比赛播放。只固定时间/节数、阵容及对手实际防守，
// 不直接打开决策，不伪造一球，首次紧逼提醒必须由完整回合后自然触发。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const root=fileURLToPath(new URL('../',import.meta.url));
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'};
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
const b=(p,n)=>p.getByRole('button',{name:n,exact:true});
const seedPage=async ctx=>{
 await ctx.addInitScript(()=>{if(location.protocol==='http:')localStorage.setItem('r2r.api',location.origin);});
 await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==base.origin)return r.abort();
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{entries:[],top:[],records:[]}});
   const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
   if(!f.startsWith(root))return r.fulfill({status:404,body:''});
   try{return await r.fulfill({body:await readFile(f),contentType:mime[path.extname(f)]});}
   catch{return r.fulfill({status:404,body:''});}
 });
 const p=await ctx.newPage();p.setDefaultTimeout(25000);await p.goto(base.href);await p.waitForFunction(()=>!!window.APP);
 await p.evaluate(async()=>{
   const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js'),{saveNick}=await import('/js/ui/player.js');
   const ids=['p106','p074','p077','p062','p075','p099','p133','p118'],r=st.newRun({seed:18711});
   Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
   initLeague(r);seedContracts(r);st.buildSchedule(r);r.season.goal={id:'wins'};saveNick('临场验收');if(!st.saveState(r))throw Error('存档失败');
 });
 await p.reload();await p.locator('[data-act=resume]').first().click();await b(p,'临场指挥').click();await p.waitForFunction(()=>!!window.__GAME__);
 return p;
};
async function check(width,height,kind){
 const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<600,isMobile:width<600,reducedMotion:'reduce'});
 const errors=[];ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
 try{
 const p=await seedPage(ctx);
 await p.evaluate(which=>{
   const g=window.__GAME__;g.q=2;g.clock=which==='clock'?38:300;g.posCount=26;g.possession={us:13,them:13};g.seed=6119;
   g.tactics.them.def=which==='press'?'press':'man';
   let qs=g.courtEvents;window.observed=[];
   Object.defineProperty(g,'courtEvents',{configurable:true,get:()=>qs,set:next=>{qs=next;observed.push(next);}});
 },kind);
 const title=kind==='clock'?'节末怎么打？':'遇到全场紧逼';const dlg=p.getByRole('dialog',{name:title});
 await dlg.waitFor();
 const before=await p.evaluate(()=>({time:__GAME__.clock,pos:__GAME__.posCount,score:__GAME__.score,tos:__GAME__.timeouts.us,seen:__GAME__.seenPressQ}));
 if(kind==='clock'){assert.equal(before.time,38);assert.equal(before.pos,26);}
 else {assert.equal(before.seen,2);assert.ok(before.pos>=28,'至少一轮攻防真实完成');}
 await p.keyboard.press('Shift+Tab');assert.ok(await dlg.evaluate(x=>x.contains(document.activeElement)));
 const choice=kind==='clock'?(width===320?'照常找机会':'抢两攻'):'继续比赛';
 if(kind==='press')await dlg.getByRole('combobox',{name:'破全场紧逼方案'}).selectOption(width===320?'support':'long');
 assert.ok(await dlg.evaluate(x=>x.scrollWidth<=x.clientWidth+2));
 await b(p,choice).click();
 await p.waitForFunction(min=>__GAME__.posCount>min || __GAME__.stage==='break',before.pos);
 const result=await p.evaluate(({which,pos})=>({
   tos:__GAME__.timeouts.us,press:__GAME__.pressResponse,
   clockAsked:__GAME__.clockAskedQ,pressAsked:__GAME__.pressAskedQ,
   first:observed.flat().find(e=>which==='press'?e.pressBreak:e.side==='us'&&['ft','to','make','miss'].includes(e.kind))
 }),{which:kind,pos:before.pos});
 assert.equal(result.tos,before.tos);assert.ok(result.first);
 if(kind==='clock'){assert.equal(result.clockAsked,2);assert.equal(!!result.first.twoForOne,width!==320);}
 else {assert.equal(result.pressAsked,2);assert.equal(result.first.pressBreak.mode,width===320?'support':'long');}
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 assert.deepEqual(errors,[]);
 console.log(width+'×'+height,kind,choice,'球权 '+before.pos+'；不扣暂停，回合实际 '+result.first.kind);
 }finally{await ctx.close();}
}
// 开球前从现有战术板约定；节末保存之后应在同一场的布置页读回，不跨场带到新比赛。
async function presetAndRestore(){
 const c=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
 try {
   const p=await seedPage(c);
   await b(p,'暂停').click();const timeouts=await p.evaluate(()=>__GAME__.timeouts.us);
   await b(p,'战术板').click();const box=p.locator('#modalRoot .break-press-response');
   await box.locator('summary').click();await box.getByLabel('破全场紧逼方案').selectOption('long');
   await b(p,'关闭').click();
   assert.equal(await p.evaluate(()=>__GAME__.pressResponse),'long');assert.equal(await p.evaluate(()=>__GAME__.timeouts.us),timeouts);
   await b(p,'跳过本节').click();await b(p,'开始第 2 节').waitFor();
   await b(p,'存下节间并离开').click();await p.reload();await p.locator('[data-act=resume]').first().click();await b(p,'回到节间布置').click();
   const extra=p.locator('#gamePanel .break-extra');
   if(!await extra.evaluate(x=>x.open))await extra.locator(':scope > summary').click();
   const field=extra.locator('.break-press-response');await field.locator('summary').click();
   assert.equal(await field.getByLabel('破全场紧逼方案').inputValue(),'long');
   await field.getByLabel('破全场紧逼方案').selectOption('support');
   await b(p,'开始第 2 节').click();assert.equal(await p.evaluate(()=>__GAME__.pressResponse),'support');
   assert.equal(await p.evaluate(()=>__GAME__.timeouts.us),timeouts);
   console.log('390×844 战术板预设，节间存下/离开/刷新读回，节间换方案，不扣球队暂停');
 }finally{await c.close();}
}
// 决策刚由真实引擎产生、还在等上一段镜头的时候，点一次跳节必须仍然到达节间。
async function skipWhileDecisionPending(){
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
 try{
  const p=await seedPage(ctx);
  await p.evaluate(()=>{
    const g=window.__GAME__;g.q=2;g.clock=38;g.posCount=30;g.possession={us:15,them:15};
    g.tactics.them.def='man';let stage=g.stage;window.skipAtBoundary=0;
    Object.defineProperty(g,'stage',{configurable:true,enumerable:true,get:()=>stage,set:v=>{
      stage=v;
      if(v==='sideline'&&!window.skipAtBoundary){
        window.skipAtBoundary++;queueMicrotask(()=>Array.from(document.querySelectorAll('.cp-ctl button')).find(b=>b.textContent==='跳过本节').click());
      }
    }});
  });
  await b(p,'开始第 3 节').waitFor();assert.equal(await p.evaluate(()=>window.skipAtBoundary),1);
  assert.equal(await p.getByRole('dialog',{name:'节末怎么打？'}).count(),0);
  console.log('390×844 决策即将展示时跳过本节：一次点击到达节间，不弹多余询问');
 }finally{await ctx.close();}
}
try{
 await skipWhileDecisionPending();await presetAndRestore();
 for(const [w,h] of [[320,700],[390,844],[1440,1000]]) await Promise.all([check(w,h,'clock'),check(w,h,'press')]);
}finally{await browser.close();}
