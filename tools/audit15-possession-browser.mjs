// 真实临场入口。克隆临场状态选择「读秒后战平」的固定种子，比分由真正的一攻产生，不手动切入加时。
// LOCAL_GAME=http://127.0.0.1:5222 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/audit15-possession-browser.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
 for(const [width,height] of [[390,844],[1440,1000]]){
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<600,isMobile:width<600,reducedMotion:'reduce'});
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==base.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{entries:[],top:[],records:[]}}):r.continue();});
  const p=await ctx.newPage();p.setDefaultTimeout(20000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(new URL('/?clutch=1',base).href);await p.waitForFunction(()=>!!window.APP);
  await p.evaluate(async()=>{
   const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js'),{saveNick}=await import('/js/ui/player.js');
   const ids=['p106','p074','p099','p101','p075','p062','p133','p118'];
   const r=st.newRun({seed:871943});
   Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
   initLeague(r);seedContracts(r);st.buildSchedule(r);r.season.goal={id:'wins'};saveNick('加时测试');
   if(!st.saveState(r))throw new Error('存档失败');APP.state=r;APP.go('season');
  });
  const b=(name,scope=p)=>scope.getByRole('button',{name,exact:true});
  await b('临场指挥').click();const cards=p.locator('#gamePanel .clutch-card');await cards.first().waitFor();
  const plan=cards.filter({hasText:'抢三分'});await plan.click();
  const seed=await p.evaluate(async()=>{
   const {simulate,setClutchPlay}=await import('/js/sim/engine.js');const g=window.__GAME__,lead=document.querySelector('.cs-chip.is-on').dataset.id;
   Object.assign(g,{clock:1,score:{us:100,them:100}});
   for(let seed=1;seed<1000;seed++){
    const trial=structuredClone(g);trial.seed=seed;setClutchPlay(trial,'three',lead);
    simulate(trial,{stopAtClutch:false,maxPossessions:1});
    if(trial.q!==5)continue;g.seed=seed;return seed;
   }
   throw new Error('找不到平局');
  });
  await b('执行关键战术').click();await p.waitForFunction(()=>__GAME__.q===5);
  const controls=p.locator('#screen-game .cp-ctl');await controls.getByRole('button',{name:/叫暂停/}).click();
  const resume=b('继续比赛');await resume.waitFor();
  assert.deepEqual(await p.evaluate(()=>[__GAME__.clutch,__GAME__.clutchStarted,__GAME__.tactics.us.off]),[null,false,'balanced']);
  const details=p.locator('#gamePanel details').filter({has:p.locator('summary',{hasText:'更多安排'})}).first();
  if(!await details.evaluate(d=>d.open))await details.locator('summary').first().click();
  const pair=p.locator('#gamePanel .break-pair');await pair.locator('summary').click();
  const [handler,partner]=await p.evaluate(()=>[__GAME__.onCourt.us[0],__GAME__.onCourt.us[4]]);
  await pair.getByRole('combobox',{name:'持球发起'}).selectOption(handler);
  await pair.getByRole('combobox',{name:'掩护搭档'}).selectOption(partner);
  await p.evaluate(()=>{
   // 只收集已生成的回合，不替换模拟/随机数；可检验此次选择是否真的进入引擎。
   const g=__GAME__;let queue=g.courtEvents;window.queues=[];
   Object.defineProperty(g,'courtEvents',{configurable:true,get:()=>queue,set:q=>{queue=q;queues.push(q);}});
  });
  await resume.click();
  await p.waitForFunction(()=>queues.some(batch=>batch.some(e=>e.q===5&&e.pair&&e.kind!=='to')));
  const e=await p.evaluate(()=>queues.flat().find(e=>e.q===5&&e.pair&&e.kind!=='to'));
  assert.deepEqual([e.pair.handlerId,e.pair.partnerId,e.by],[handler,partner,partner]);
  assert.ok(e.seq.steps.some(s=>s.type==='screen'));
  assert.deepEqual(errors,[]);console.log(width+'×'+height+': seed='+seed+', 第四节抢三分 → 平局加时 → 叫暂停 → 指定挡拆 '+handler+'+'+partner+' → '+e.kind);
  await ctx.close();
 }
}finally{await browser.close();}
