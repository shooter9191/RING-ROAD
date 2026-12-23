// Real app entry: resume → coach live → tactical board → last defense → final game report.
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
async function check(width,height,mode){
 const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<600,isMobile:width<600,reducedMotion:'reduce'});
 const errors=[];ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
 try{
 const p=await seedPage(ctx);
 await b(p,'暂停').click();
 await b(p,'战术板').click();
 const panel=p.locator('#modalRoot .break-last-defense');
 await panel.locator('summary').click();const choice=panel.getByLabel('最后一防预案');
 await choice.selectOption(mode);
 assert.ok(await choice.evaluate(e=>e.getBoundingClientRect().height>=44 && e.getBoundingClientRect().right<=innerWidth));
 const before=await p.evaluate(()=>[__GAME__.clock,__GAME__.timeouts.us]);await choice.selectOption('off');await choice.selectOption(mode);
 assert.deepEqual(await p.evaluate(()=>[__GAME__.clock,__GAME__.timeouts.us]),before);
 await b(p,'关闭').click();
 await p.evaluate(async ({mode,width})=>{
   const g=__GAME__;Object.assign(g,{q:4,clock:8,score:{us:103,them:100},cur:{us:3,them:0},
    posCount:40,possession:{us:21,them:20},clutchStarted:true,endDefenseFouls:{q:4,all:width===390?4:0,late:0},seed:160});
   // Choose a reproducible fixture with the branch in question, never insert a synthetic result.
   if(mode==='foul'){
     const {simulate}=await import('/js/sim/engine.js'); let found=false;
     for(let seed=30;seed<1000;seed++){
       const sample=structuredClone(g);sample.seed=seed;simulate(sample,{maxPossessions:1,stopAtClutch:false});
       const e=sample.courtEvents.find(x=>x.beforeShotFoul);
       if(e && (width===390 ? e.ftShots?.[1]===false && e.offensiveBoard : e.kind==='commonFoul')
          && !(sample.q>4 || sample.score.us===sample.score.them)) {g.seed=seed;found=true;break;}
     }
     if(!found)throw Error('未能找到目标种子');
   }
 },{mode,width});
 await b(p,'跳过本节').click();await p.waitForFunction(()=>__GAME__.lastDefenseRecap?.length);
 let result=await p.evaluate(()=>({r:__GAME__.lastDefenseRecap,timeout:__GAME__.timeouts.us,mode:__GAME__.lastDefensePlan}));
 if(mode==='foul')assert.ok(result.r[0].text.includes(width===390?'抢下前板':'发边线球'));
 assert.equal(result.r.length,1);assert.equal(result.mode,mode);assert.equal(result.timeout,before[1]);
 await b(p,'看完整战报').click();await p.locator('.soc-recap-body').getByText(result.r[0].text,{exact:false}).first().waitFor();
 assert.deepEqual(errors,[]);console.log(width+'×'+height,mode,result.r[0].text,'战报核对，无双弹窗');
 }finally{await ctx.close();}
}
try {
 for(const [w,h,m] of [[320,700,'arc'],[390,844,'foul'],[1440,1000,'foul']])await check(w,h,m);
}finally{await browser.close();}
