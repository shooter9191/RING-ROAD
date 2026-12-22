// 仅本机。npm run build 后将 dist 托管在 localhost；需环境自备 Playwright/Chromium。
// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/broadcast-clock-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try {for(const [width,height] of [[390,844],[1440,1000]]) {
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,deviceScaleFactor:width<500?2:1});
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==url.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{entries:[]}}):r.continue()});
  const p=await ctx.newPage(),errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(15000);
  await p.goto(url.href);await p.waitForFunction(()=>!!window.APP);
  await p.evaluate(async()=>{
    // 用页面加载的版本化模块，确保与临场视图共用状态。
    const src=f=>performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname.endsWith('/js/'+f))?.name || new URL('/js/'+f,location.href).href;
    const [state,dynasty,{POOL},{selectGoal},{findTeam},{teamProfile},sim,{simulateBroadcastSegment},{createPixelCourt},{Sfx},{saveNick}]=await Promise.all(
      ['state.js','dynasty.js','data/players.js','sim/season-goals.js','data/teams.js','sim/ratings.js','sim/engine.js','sim/broadcast-segment.js','ui/court-pixel.js','ui/audio.js','ui/player.js'].map(f=>import(src(f))));
    const ids=['p135','p132','p084','p101','p075','p106','p142','p118'];saveNick('场边测试');
    function fixture(seed=871943) {
      const r=state.newRun({seed});Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map(id=>({...structuredClone(POOL.find(x=>x.id===id)),price:12})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},coreRotation:{mode:'stagger',ids:ids.slice(0,2)}});
      dynasty.initLeague(r);state.buildSchedule(r);dynasty.recomputeCap(r);selectGoal(r,'attack');return r;
    }
    const r=fixture();dynasty.prepareGameLineup(r);const f=r.season.games[0],team=findTeam(f.oppId),profile=teamProfile(r),opponent=sim.makeOpponent(team,dynasty.activePool(r,team.id),state.oppSeed(r,0));
    const game=s=>{const g=sim.createGame({run:r,profile,opponent,home:f.home,seed:s,plan:null,fatigue:f.b2b?0.12:0});g.autoManageUs=true;return g;};
    window.clkTest={fixture,game,sim,Sfx,simulateBroadcastSegment,createPixelCourt,state,summary:g=>JSON.stringify([g.score,g.box,g.possession,g.coreRotation,g.sigCount,g.quarters,g.onCourt,g.state,g.tacticLedger,g.lastAttempt]),arm:false,resume:null,hits:0};
  });
  const replays=await p.evaluate(()=>{
    // 原生 Canvas、真实球员/动作。用受控 RAF 时间戳单独比较帧率；不假装这是实机帧率。
    const t=clkTest,full=t.sim.simulateFull(t.game(871943));const cues=[full.highlightEvents.find(e=>e.kind==='make'&&!e.sig&&e.trap?.decision==='pass'),full.highlightEvents.find(e=>e.kind==='make'&&e.sig==='后撤步'),full.highlightEvents.find(e=>e.kind==='make'&&e.seq?.play==='short_roll'),full.highlightEvents.find(e=>e.kind==='make'&&e.sig==='风之子')];
    const raf=window.requestAnimationFrame,cancel=window.cancelAnimationFrame,fx={};for(const k of ['swish','clank','dunk','backboard','crowd','squeak','dribble'])fx[k]=t.Sfx[k];
    const rows=[];
    try{for(const cue of cues){const spans=[];for(const hz of [60,30,24,20]){
      const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;pointer-events:none';document.body.append(host);
      let cb,n=0,now=performance.now();window.requestAnimationFrame=f=>{cb=f;return ++n};window.cancelAnimationFrame=()=>{};
      const sounds=[];for(const k in fx)t.Sfx[k]=()=>{if(['swish','clank','dunk','backboard'].includes(k))sounds.push(k)};
      const court=t.createPixelCourt(host,{tall:innerWidth<680});const five=side=>cue.onCourt[side].map(id=>full.rosters[side].find(x=>x.id===id));
      court.update({us:five('us'),them:five('them')});cb(now);court.setPlaybackRate(2.5);
      court.directSeq({...cue.seq,endPeriod:true},{side:cue.side,by:cue.by,pts:cue.pts,made:true,sig:cue.sig,passerId:cue.passerId,endPeriod:true},{quick:!!cue.sig});
      const pass=new Set(),shot=new Set();let frames=0;
      do{frames++;cb(now+=1000/hz);if(court.state.pass)pass.add(court.state.pass);if(court.state.shot)shot.add(court.state.shot)}while(frames<hz*18&&[court.state.director,court.state.shot,court.state.pass,court.state.transition,court.state.loose,court.state.queue.length].some(Boolean));
      if(frames>=hz*18||shot.size!==1||sounds.join(',')!==([...shot][0]?.kind==='dunk'?'dunk':'swish')||(cue.trap?.decision==='pass'&&pass.size!==1))throw Error(JSON.stringify({hz,frames,shot:shot.size,pass:pass.size,sounds}));
      spans.push(Math.round(frames*1000/hz));court.setPaused(true);host.remove();
    }rows.push(spans)}}finally{window.requestAnimationFrame=raf;window.cancelAnimationFrame=cancel;Object.assign(t.Sfx,fx)}
    return rows;
  });
  for(const row of replays)assert.ok(row.slice(1).every(n=>Math.abs(n/row[0]-1)<=0.10),JSON.stringify(replays));
  const cdp=await ctx.newCDPSession(p);await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  const perf=await p.evaluate(async()=>{
    const t=clkTest,whole=[],parts=[];let count=0;const yieldTurn=()=>globalThis.scheduler?.yield?globalThis.scheduler.yield():new Promise(r=>setTimeout(r,0));
    for(let i=-6;i<32;i++){
      const seed=871943+(Math.max(0,i)%20)*193,a=t.game(seed),b=t.game(seed),measure=i>=0;
      const full=()=>{const start=performance.now();const events=t.sim.simulate(a,{stopAtClutch:false});if(measure)whole.push(performance.now()-start);return events;};
      const sliced=()=>t.simulateBroadcastSegment(b,{advance:o=>t.sim.simulate(b,o),stopAtClutch:false,yieldTask:yieldTurn,onSlice:d=>{if(measure)parts.push(d)}});
      let evs,r;if(i%2){r=await sliced();evs=full()}else{evs=full();r=await sliced()}
      if(t.summary(a)!==t.summary(b)||JSON.stringify([evs,a.courtEvents])!==JSON.stringify([r.events,r.court]))throw Error('分批改变了该节');
      if(measure)count++;
    }
    const p95=a=>+a.sort((a,b)=>a-b)[Math.ceil(a.length*.95)-1].toFixed(2);return {count,slices:parts.length,before:p95(whole),after:p95(parts)};
  });
  assert.ok(perf.after<=4,`4× CPU 单批 P95 >4ms: ${JSON.stringify(perf)}`);
  await p.evaluate(()=>{
    const t=clkTest,r=t.fixture();t.state.saveState(r);APP.state=r;APP.go('season');
    const block=()=>new Promise(resolve=>{t.hits++;t.arm=false;t.resume=()=>{t.resume=null;resolve()};});
    if(globalThis.scheduler?.yield){const actual=scheduler.yield.bind(scheduler);Object.defineProperty(scheduler,'yield',{value:()=>t.arm?block():actual(),configurable:true});}
    else{const timer=window.setTimeout;window.setTimeout=(fn,ms,...rest)=>ms===0&&t.arm?block().then(fn):timer(fn,ms,...rest);}
  });
  const btn=name=>p.getByRole('button',{name,exact:true}),arm=()=>p.evaluate(()=>{clkTest.arm=true}),captured=()=>p.waitForFunction(()=>typeof clkTest.resume==='function');
  await arm();await btn('临场指挥').click();
  const fast=btn('快');if(!await fast.isVisible())await btn('更多').click();
  await fast.click();await btn('跳过本节').click();await captured();
  const first=await p.evaluate(()=>{const g=window.__GAME__;clkTest.oracle=structuredClone(g);return [g.posCount,g.clock,g.score]});
  assert.ok(first[0]>0&&first[0]<=16);
  await btn('暂停').click();await p.evaluate(()=>clkTest.resume());await p.waitForTimeout(180);
  assert.deepEqual(await p.evaluate(()=>[__GAME__.posCount,__GAME__.clock,__GAME__.score]),first);
  await btn('叫暂停 3').click();await p.getByRole('heading',{name:/暂停 · 第 1 节/}).waitFor();
  await p.evaluate(()=>{const {oracle,sim}=clkTest;sim.timeout(oracle,'us');sim.simulate(oracle,{stopAtClutch:true})});
  await arm();await btn('继续比赛').click();await btn('跳过本节').click();await captured();
  await btn('跳过本节').click();await p.evaluate(()=>clkTest.resume());
  await p.getByText('第 1 节结束',{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>clkTest.summary(__GAME__)===clkTest.summary(clkTest.oracle)),true,'双点跳节/中途叫暂停后仅扣一次暂停，每球真实结算一次');
  await arm();await btn('开始第 2 节').click();await btn('跳过本节').click();await captured();
  await p.locator('#screen-game .appbar').getByRole('button',{name:'退出',exact:true}).click();
  const panel=p.locator('#modalRoot');
  // v0.32 的 appBar 先给通用确认，然后才是该场「会重打」确认；兼容整合时简化为一层。
  if(await panel.getByRole('button',{name:'存下并回标题',exact:true}).isVisible()) await panel.getByRole('button',{name:'存下并回标题',exact:true}).click();
  await panel.getByRole('button',{name:/^(退出|离开比赛)$/}).click();
  const left=await p.evaluate(()=>{const g=__GAME__;const before=clkTest.summary(g);clkTest.resume();return before;});await p.waitForTimeout(150);
  assert.ok(await p.evaluate(s=>APP.screen==='season'&&APP.state.season.idx===0&&clkTest.summary(__GAME__)===s,left),'退出待推进的一批不会再走时、保存或复播');
  assert.deepEqual(errs,[]);
  console.log(`${width}×${height}: 快档60/30/24/20fps(ms) ${JSON.stringify(replays)}；4×CPU 整节P95 ${perf.before}ms / 分批P95 ${perf.after}ms（${perf.count}组,${perf.slices}批）；暂停/叫停/双击跳节/退出，0 pageerror`);
  await ctx.close();
}}finally{await browser.close()}
