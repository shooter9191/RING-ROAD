// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/usr/bin/chromium node tools/franchise-books-browser.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5178');assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
try {
  for(const [width,height] of [[320,700],[390,844],[1440,1000]]) {
    const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<600,isMobile:width<600,reducedMotion:'reduce'});
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==url.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{top:[],entries:[],records:[]}}):r.continue()});
    const p=await ctx.newPage();p.setDefaultTimeout(11000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(url.href);
    const base=await p.evaluate(async()=>{
      const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts,prepareGameLineup,activePool}=await import('/js/dynasty.js');
      const {findTeam}=await import('/js/data/teams.js'),{makeOpponent,createGame,simulateFull}=await import('/js/sim/engine.js'),{teamProfile}=await import('/js/sim/ratings.js');
      const {settleGame}=await import('/js/sim/settle-game.js'),{regularGameSeed}=await import('/js/sim/regular-game-seed.js');
      const ids=['p106','p074','p099','p101','p075','p062','p133','p118'];const r=st.newRun({seed:871943});
      Object.assign(r,{phase:'season',system:'twin-towers',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
      initLeague(r);seedContracts(r);st.buildSchedule(r);r.season.goal={id:'wins'};
      for(let i=0;i<8;i++) {
        const f=r.season.games[i],t=findTeam(f.oppId);
        prepareGameLineup(r);const o=makeOpponent(t,activePool(r,t.id),st.oppSeed(r,i));
        const g=createGame({run:r,profile:teamProfile(r),opponent:o,home:f.home,seed:regularGameSeed(r,i),fatigue:f.b2b?.12:0});
        simulateFull(g);settleGame(r,g,f);
      }
      localStorage.setItem('r2r.nick','队史验收');localStorage.setItem('r2r.onboarded','1');
      if(!st.saveState(r)) throw Error('fixture save');return JSON.stringify(r);
    });
    const click=loc=>width<600?loc.tap():loc.click(),b=name=>p.getByRole('button',{name,exact:true});
    const open=async(selector)=>{const x=p.locator(selector).first();await click(x.locator(':scope > summary'));return x};
    const resume=async()=>{await p.reload();await click(p.locator('[data-act=resume]').first())};
    await resume();
    const stable=()=>p.evaluate(()=>JSON.stringify([APP.state.stats,APP.state.jerseyGameArchive,APP.state.career,APP.state.season.record,APP.state.gameRecaps]));
    const initial=await stable();
    let race=await open('#screen-season .franchise-race');assert.match(await race.innerText(),/还剩 2 场/);
    await click(race.locator('.franchise-source summary'));assert.equal(await race.locator('h4').count(),2);
    let records=await open('#screen-season .franchise-records');
    assert.match(await records.innerText(),/常规赛 · 已记录 8 场/);
    assert.equal(await records.locator('.franchise-stat').count(),5);
    await click(records.locator('.franchise-source summary').first());
    await click(records.getByRole('button',{name:'看这场完整战报'}).first());
    const article=p.locator('#screen-social .soc-recap-card[open]').first();await article.waitFor();
    await click(article.locator('.franchise-records > summary'));assert.match(await article.innerText(),/本场结算后的队史纪录/);
    assert.equal(await stable(),initial);
    await click(b('回到赛程'));await click(b('快速模拟'));await click(b('直接结算'));
    race=await open('#screen-season .franchise-race');assert.match(await race.innerText(),/还剩 1 场/);
    records=await open('#screen-season .franchise-records');assert.match(await records.innerText(),/已记录 9 场/);
    const quickRecord=await p.evaluate(async()=>{const r=APP.state, rec=r.gameRecaps[0];const {franchiseRecords}=await import('/js/sim/franchise-records.js');return {id:rec.id,total:franchiseRecords(r,false,rec.id).results.map(v=>v.high),us:rec.us,them:rec.them};});
    assert.equal(quickRecord.id,'s1-r9');await resume();records=await open('#screen-season .franchise-records');assert.match(await records.innerText(),/已记录 9 场/);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    // 独立的相同第9场快照，走临场的真实比赛入口与战报（不要求不同教练选择也同比分）。
    await p.evaluate(async raw=>{const r=JSON.parse(raw),st=await import('/js/state.js');r.saveRevision=st.loadState().saveRevision;if(!st.saveState(r))throw Error('live fixture save');},base);
    await resume();await click(b('临场指挥'));
    for(let q=1;q<=3;q++){await click(b('跳过本节'));await click(b('开始第 '+(q+1)+' 节'));}
    for(let i=0;i<20&&!await b('看完整战报').isVisible();i++){
      if(await b('执行关键战术').isVisible())await click(b('执行关键战术'));
      if(await b('看完整战报').isVisible()) break;
      const dismiss=p.locator('#gamePanel.is-open').getByRole('button',{name:'继续',exact:true});
      if(await dismiss.isVisible()) { await click(dismiss); continue; }
      if(await b('跳过本节').isVisible()){
        try { await b('跳过本节').click({timeout:900}); }
        catch(e) { if(!await p.locator('#gamePanel.is-open').count()) throw e; }
      }
      await p.waitForTimeout(125);
    }
    await click(b('看完整战报'));const liveReport=p.locator('#screen-social [data-recap-id="s1-r9"]');
    await click(liveReport.locator('.franchise-records > summary'));
    const live=await p.evaluate(async()=>{const r=APP.state,rec=r.gameRecaps[0];const {franchiseRecords}=await import('/js/sim/franchise-records.js');
      const a=franchiseRecords(r,false,rec.id);const keys=['pts','reb','ast','stl','blk'];
      const totals={};for(const g of r.gameRecaps.filter(x=>!x.playoff))for(const p of g.players.us.filter(x=>x.sec>0)){const v=totals[p.id] ||= [0,0,0,0,0];keys.forEach((k,i)=>v[i]+=p[k]);}
      return {count:a.count,high:a.results.map(x=>x.high),oracle:keys.map((_,i)=>Math.max(...Object.values(totals).map(v=>v[i]))),score:[rec.us,rec.them]};
    });assert.equal(live.count,9);assert.deepEqual(live.high,live.oracle);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    // 用同一批真实赛果打完标准赛季，季后赛追赶榜从零起步，不混入10场常规赛。
    if(width===390){
      await resume();await click(b('快速模拟'));await click(b('直接结算'));
      const po=p.locator('#screen-bracket .franchise-records');await po.waitFor();
      assert.match(await po.locator(':scope > summary').innerText(),/季后赛 · 已记录 0 场/);
      await click(b('模拟这一场'));await click(b('直接结算'));
      await click(po.locator(':scope > summary'));assert.match(await po.innerText(),/季后赛 · 已记录 1 场/);
      await click(po.locator('.franchise-source > summary').first());await click(po.getByRole('button',{name:'看这场完整战报'}).first());
      const first=p.locator('#screen-social [data-recap-id="s1-p1-g1"] .franchise-records');
      await click(first.locator(':scope > summary'));assert.match(await first.innerText(),/季后赛 · 已记录 1 场/);
      const many=await p.evaluate(async()=>{const {franchiseRecords}=await import('/js/sim/franchise-records.js');return [false,true].map(po=>franchiseRecords(APP.state,po).count)});
      assert.deepEqual(many,[10,1]);
    }
    assert.deepEqual(errors,[]);console.log(width,height,'首页→赛程→队史→锚定战报→返回→快模收官/刷新；从相同快照临场实打→完整战报核对五项累计',quickRecord,live.score);
    await ctx.close();
  }
} finally {await browser.close();}
