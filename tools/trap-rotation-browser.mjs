// 可选本机 E2E；先 npm run build 并在 localhost 托管 dist。
// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/usr/bin/chromium node tools/trap-rotation-browser.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5178');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'只允许本机测试');
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
try {
for(const [width,height] of [[390,844],[1440,1000]]) {
  const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:width<500,isMobile:width<500,reducedMotion:'reduce'});
  const page=await ctx.newPage(); page.setDefaultTimeout(14000);
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',r=>{const u=new URL(r.request().url()); if(u.origin!==url.origin)return r.abort();
    return u.pathname.startsWith('/api/') ? r.fulfill({status:200,json:{entries:[]}}) : r.continue();});
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const ready=()=>page.waitForFunction(()=>!!window.APP);
  const resume=async()=>{await page.reload();await ready();await page.locator('[data-act="resume"]').click();};
  const checkBounds=async panel=>{
    await panel.scrollIntoViewIfNeeded();
    const info=await panel.evaluate(n=>({doc:document.documentElement.scrollWidth,client:innerWidth,over:n.scrollWidth-n.clientWidth,
      spill:[...n.querySelectorAll('button,select')].some(c=>{const b=c.getBoundingClientRect();return b.left<0 || b.right>innerWidth+1;})}));
    assert.ok(info.doc<=info.client+1 && info.over<=1 && !info.spill,JSON.stringify(info));
  };
  await page.goto(url.href); await ready();
  await page.evaluate(async()=>{
    const {newRun,buildSchedule,saveState}=await import('/js/state.js');
    const {selectGoal}=await import('/js/sim/season-goals.js'); const {saveNick}=await import('/js/ui/player.js');
    const {initLeague,recomputeCap}=await import('/js/dynasty.js'); const {POOL}=await import('/js/data/players.js');
    saveNick('场边测试');const r=newRun({seed:870001});r.phase='season';r.system='system';r.revealDone=true;
    const ids=['p135','p132','p084','p101','p075','p106','p142','p118'];
    r.roster=ids.map(id=>({...structuredClone(POOL.find(p=>p.id===id)),price:12}));
    r.roster.find(p=>p.id==='p084').cn='这是一个非常非常长的球员名用来验证选择框不会顶出窄屏';
    r.lineup={starters:ids.slice(0,5),bench:ids.slice(5)};initLeague(r);buildSchedule(r);recomputeCap(r);selectGoal(r,'attack');saveState(r);
  });
  await resume();await button('阵容').click();
  const panel=page.locator('#screen-lineup .core-rotation');
  assert.equal(await button('常规轮换',panel).getAttribute('aria-pressed'),'true','旧档不启用新轮换');
  await button('轮流带替补',panel).click();
  await panel.getByRole('combobox',{name:'第一核心'}).selectOption('p084'); await checkBounds(panel);
  await panel.getByRole('combobox',{name:'第一核心'}).selectOption('p135');
  await panel.getByRole('combobox',{name:'第二核心'}).selectOption('p132');
  assert.match(await panel.innerText(),/同场时间更短/);await checkBounds(panel);
  const plan={mode:'stagger',ids:['p135','p132']};
  assert.deepEqual(await page.evaluate(()=>APP.state.coreRotation),plan);
  await button('回到常规赛').click();await resume();
  await button('临场指挥').click(); await button('换人').click();
  const modalPanel=page.locator('#modalRoot .core-rotation');
  assert.equal(await button('轮流带替补',modalPanel).getAttribute('aria-pressed'),'true','保存后重进临场仍按原方案');
  await button('一起抢开局',modalPanel).click();await checkBounds(modalPanel);
  assert.deepEqual(await page.evaluate(()=>[__GAME__.coreRotation.plan.mode,APP.state.coreRotation.mode]),['together','stagger'],'本场覆盖不改存档');
  await button('完成',page.locator('#modalRoot')).click();await button('跳过本节').click();
  const defensive=page.locator('#gamePanel .tac-picker').nth(1);
  await defensive.getByRole('button',{name:/包夹核心/}).click();
  assert.equal(await page.evaluate(()=>__GAME__.tactics.us.def),'double');
  await button('开始第 2 节').click();await button('跳过本节').click();
  await button('开始第 3 节').waitFor();
  const live=await page.evaluate(()=>({both:__GAME__.coreRotation.both,solo:__GAME__.coreRotation.solo,none:__GAME__.coreRotation.none,
    shots:__GAME__.courtEvents.filter(e=>e.q===2&&e.side==='them'&&e.trap).map(e=>[e.trap.decision,e.by,e.trap.outletId,e.text]),
    errors:document.documentElement.scrollWidth-innerWidth}));
  assert.ok(live.both>0 && live.none>0 && live.shots.length && live.shots.every(([d,id,to])=>d!=='pass'||id===to));
  assert.ok(live.errors<=1);
  // 同一个像素导演的极端签名镜头：平常斯托克顿发起；真正的包夹分球不能换掉实际传者。
  const directed = await page.evaluate(async () => {
    const {createPixelCourt} = await import('/js/ui/court-pixel.js');
    const {SIGNATURES} = await import('/js/data/signatures.js');
    const {POOL} = await import('/js/data/players.js');
    const host=document.createElement('div');document.body.append(host);
    const court=createPixelCourt(host);
    const us=['p053','p142','p099','p101','p075'].map(id=>POOL.find(p=>p.id===id));
    const them=window.__GAME__.rosters.them.slice(0,5);court.update({us,them});
    const actual=[];
    for(const trapped of [false,true]){
      court.cancelPlay();
      const seq={side:'us',handler:'p099',shooter:'p142',off:'balanced',def:'double',
        steps:[{type:'pass',from:'p099',to:'p142'}]};
      if(trapped)seq.trap={coreId:'p099',primaryId:them[2].id,helperId:them[1].id,outletId:'p142',lane:'space',decision:'pass'};
      const shot={by:'p142',side:'us',pts:3,made:true,sig:SIGNATURES.p053.name,passerId:'p099'};
      if(!court.directSeq(seq,shot,{quick:true}))throw Error('签名导演未启动');
      actual.push({handler:court.state.director.seq.handler,passes:court.state.director.steps.filter(x=>x.type==='pass').map(x=>[x.from,x.to])});
    }
    court.setPaused(true);host.remove();return actual;
  });
  assert.equal(directed[0].handler,'p053');assert.deepEqual(directed[1],{handler:'p099',passes:[['p099','p142']]});
  await button('调整轮换').click();assert.match(await modalPanel.innerText(),/双核同场 \d+ 回合/);
  await button('完成',page.locator('#modalRoot')).click();
  // 未结算的临场可以退出重打；用同一存档实际从赛季首页点击快模结算。
  await resume();await button('快速模拟').click();await page.waitForFunction(()=>APP.state.season.idx===1 && !!APP.state.season.games[0].result);
  const quick=await page.evaluate(()=>({result:APP.state.season.games[0].result,plan:APP.state.coreRotation}));
  assert.deepEqual(quick.plan,plan);assert.ok(Number.isFinite(quick.result.us)&&Number.isFinite(quick.result.them));
  // 健康名单不足时不可选择；超长姓名不会撑破按钮或者选择框。
  await page.evaluate(async()=>{const r=APP.state;r.storyPending=null;r.phase='lineup'; r.revealDone=true;
    r.roster.filter(p=>r.lineup.bench.includes(p.id)).forEach(p=>{p.injury=2;p.playHurt=false;});
    r.roster[0].cn='这是一个非常非常长的球员名用来验证选择框不会顶出窄屏';
    const {saveState}=await import('/js/state.js');saveState(r);});
  await resume(); await panel.waitFor(); assert.equal(await button('轮流带替补',panel).isDisabled(),true);await checkBounds(panel);
  assert.match(await panel.innerText(),/健康替补/);assert.deepEqual(errors,[]);
  console.log(`${width}×${height}: 阵容设定/读档、临场换人覆盖/实际Q2包夹${live.shots.length}球、快模${quick.result.us}–${quick.result.them}、伤停禁用和宽度通过；0 pageerror`);
  await ctx.close();
}
} finally {await browser.close();}
