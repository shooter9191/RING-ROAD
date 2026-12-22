// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/audit-opponents-evidence-browser.mjs
// 只同环回地址通讯；真实 Chromium 的手机/桌面视口、真按钮、存档和比赛。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(root.hostname));
const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{for(const [width,height] of [[390,844],[1440,1000]]){
  const c=await b.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce'});
  await c.addInitScript(()=>localStorage.setItem('r2r.api',location.origin));
  const errors=[],writes=[];let board=[];
  await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==root.origin)return r.abort();
    if(u.pathname.startsWith('/api/')){if(r.request().method()!=='GET')writes.push(u.pathname);
      return r.fulfill({json:{ok:true,top:u.pathname==='/api/teams'?board:[],records:[],entries:[]}});}
    return r.continue();});
  const p=await c.newPage();p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(root.href);await p.waitForFunction(()=>!!window.APP);
  const fixture=await p.evaluate(async()=>{
    const st=await import('/js/state.js'),dy=await import('/js/dynasty.js'),ed=await import('/js/data/player-editions.js'),{POOL}=await import('/js/data/players.js');
    const {ALL_BY_ID,ALL_PLAYERS}=ed,{selectGoal}=await import('/js/sim/season-goals.js');
    const {saveNick}=await import('/js/ui/player.js');saveNick('本地阵容验收');
    const mk=(list)=>{const r=st.newRun({seed:42});r.system='twin-towers';r.phase='season';r.revealDone=true;
      r.roster=list.map(p=>({...structuredClone(p),age:23,contract:3,price:6}));dy.initLeague(r);dy.seedContracts(r);st.autoLineup(r);st.buildSchedule(r);
      for(const p of ALL_PLAYERS){r.league.debut[p.id]=1;r.league.until[p.id]=15;}
      selectGoal(r,'attack');r.phase='season';return r;};
    const past=mk([ALL_BY_ID['p074-bulls96'],...POOL.slice(0,7)]);
    past.lineup.starters=[5,0,6,2,4].map(i=>past.roster[i].id);past.lineup.bench=[7,1,3].map(i=>past.roster[i].id);
    dy.runOffseason(past);const previous=past.savedLineups[0];
    const r=mk(POOL.slice(12,20));r.savedLineups=[structuredClone(previous)];
    Object.assign(r.season.games[0],{oppId:'ch1996',oppName:'96 公牛'});if(!st.saveState(r))throw Error('fixture write');
    window.auditFixture={r,st,mk};APP.state=r;APP.go('season');
    const row={id:'local-era',name:'96 时期名册',paper:86,players:previous.players.map(({id,...remote})=>remote)};
    const old={id:'local-history',name:'老榜未记时期',paper:84,players:row.players.map(({cn,pos,r,num})=>({cn,pos,r,num}))};
    return {boards:[row,old],past:past.bestSeason.players.slice(0,5).map(p=>p.id),current:r.lineup.starters,jordan:ALL_BY_ID['p074-bulls96'].traits};
  });
  board=fixture.boards;
  const releaseModal=async()=>{const known=p.locator('#modalRoot button').filter({hasText:/知道了|收下/});if(await known.count()) await known.first().click();};
  await releaseModal();
  await p.locator('.match-scout > summary').click();const scout=p.locator('.match-scout');
  assert.ok((await scout.innerText()).includes('不是历史首发'));await scout.locator('.sf-source').first().waitFor();
  assert.ok((await scout.locator('.sf-row').filter({hasText:'公牛 96'}).innerText()).includes('同季效力有据'));
  assert.ok(await scout.locator('.sf-row').filter({hasText:/模拟选用|模拟轮换/}).count()>0);
  await scout.locator('.scout-reserves summary').click();const reserves=await scout.locator('.scout-reserves p').allInnerTexts();
  assert.equal(reserves.length,3);assert.ok(reserves.every(s=>s.includes('模拟轮换')));
  await p.evaluate(()=>APP.go('challenge'));await p.locator('.ch-row').first().waitFor();
  const row=p.locator('.ch-row').filter({hasText:'96 时期名册'}),old=p.locator('.ch-row').filter({hasText:'老榜未记时期'});
  assert.ok((await row.locator('.ch-five').innerText()).includes('公牛 96'));
  assert.ok(!(await old.locator('.ch-five').innerText()).includes('公牛 96'));
  const before=await p.evaluate(()=>JSON.stringify(auditFixture.st.loadState()));
  for(const [historic,op] of [[false,row],[true,row],[true,old]]){
    await p.locator('.cl-chip').filter({hasText:historic?'第 1 季':'当前阵容'}).click();
    await op.getByRole('button',{name:'挑战',exact:true}).click();await p.locator('.gamewrap canvas').first().waitFor();
    const players=await p.evaluate(()=>Object.fromEntries(['us','them'].map(s=>[s,__COURT__.state[s].map(p=>({id:p.id,source:p.sourceId,cn:p.cn,traits:p.traits}))])));
    assert.deepEqual(players.us.map(x=>x.id),historic?fixture.past:fixture.current);
    if(op===row){assert.deepEqual(players.them.map(x=>x.source),fixture.past);assert.deepEqual(players.them[1].traits,fixture.jordan);}
    else{assert.ok(!players.them[1].source);assert.ok(!players.them[1].cn.includes('公牛 96'));}
    await p.locator('.screen.is-active .appbar').getByRole('button',{name:'退出',exact:true}).click();
    await p.getByRole('button',{name:'退出表演赛',exact:true}).click();await p.waitForFunction(()=>APP.screen==='challenge');
  }
  assert.equal(await p.evaluate(()=>JSON.stringify(auditFixture.st.loadState())),before);
  // 新秀真实交易后的同一存档，连续三个实际快速模拟点击：两场轮到当前球队才扣伤停，再出现真实技术统计分钟。
  const rx=await p.evaluate(async()=>{
    const {ALL_BY_ID,ALL_PLAYERS,personIdOf}=await import('/js/data/player-editions.js'),{setRookieRights}=await import('/js/sim/real-rookie-draft.js');
    const {ensureLeagueRosters,evaluateTrade,executeTrade}=await import('/js/sim/trade-market.js');
    const src=ALL_BY_ID['p025-rookie'],pid=personIdOf(src),r=auditFixture.mk([src,...ALL_PLAYERS.filter(p=>p.id===personIdOf(p)&&personIdOf(p)!==pid).slice(0,7)]);
    const mine=r.roster[0];Object.assign(mine,{realRookie:true,rookie:true,age:22,injury:2,contract:3});r.cap=150;setRookieRights(r,mine,'me');
    let offer;for(const [teamId,players] of Object.entries(ensureLeagueRosters(r))){for(const pl of players){const x={teamId,outIds:[mine.id],inIds:[pl.id]};
      const chk=evaluateTrade(r,x);if(chk.ok&&chk.accepted){offer=x;break;}}if(offer)break;}
    if(!offer||!executeTrade(r,offer).done)throw Error('trade fixture');
    const {findTeam}=await import('/js/data/teams.js');for(let i=0;i<3;i++)Object.assign(r.season.games[i],{oppId:offer.teamId,oppName:findTeam(offer.teamId).name});
    if(!auditFixture.st.saveState(r))throw Error('trade save');auditFixture.r=r;APP.state=r;APP.go('season');
    return {pid,name:src.cn};
  });
  for(let i=0;i<3;i++){
    await releaseModal();await p.getByRole('button',{name:'快速模拟',exact:true}).click();
    await p.waitForFunction(next=>APP.state.season.idx===next,i+1);
    const item=await p.evaluate(({pid,name})=>{const r=auditFixture.st.loadState();return {hurt:r.league.rookieRights[pid].player.injury,
      seconds:r.gameRecaps[0].players.them.find(p=>p.name.startsWith(name))?.sec||0};},rx);
    assert.equal(item.hurt,Math.max(0,1-i));assert.equal(item.seconds>0,i===2);
    if(i<2){await p.reload();await p.locator('[data-act="resume"]').click();
      await p.evaluate(async()=>{const st=await import('/js/state.js');window.auditFixture={st,r:APP.state};});}
  }
  // 新闻从真实逐回合比赛来，不给 UI 手写「不是绝杀」。可复现搜出领先方末哨投进而只是扩差的一场。
  const n=await p.evaluate(async()=>{
    const {ALL_PLAYERS}=await import('/js/data/player-editions.js'),{POOL}=await import('/js/data/players.js'),{CHAMPION_TEAMS}=await import('/js/data/champions.js');
    const {makeOpponent,createGame,simulateFull}=await import('/js/sim/engine.js'),{teamProfile}=await import('/js/sim/ratings.js');
    const {recordAlmanacGame}=await import('/js/sim/almanac.js'),{buzzerEvidence}=await import('/js/sim/score-evidence.js');
    const st=await import('/js/state.js'),r=st.newRun({seed:42});r.roster=structuredClone(POOL.slice(0,8));r.system='twin-towers';st.autoLineup(r);st.buildSchedule(r);r.phase='season';
    const opp=makeOpponent(CHAMPION_TEAMS[30],ALL_PLAYERS,14),profile=teamProfile(r);let game;
    for(let seed=1;seed<=240;seed++){
      const g=simulateFull(createGame({run:r,profile,opponent:opp,seed})),e=buzzerEvidence(g);
      if(e?.side==='us'&&!e.decisive&&e.before.us>e.before.them){game=g;break;}}
    if(!game)throw Error('cannot find reproducible real final basket');
    const e=recordAlmanacGame(r,game,r.season.games[0],{won:true});APP.state=r;APP.go('season');return {us:e.us,them:e.them};
  });
  await releaseModal();const header=await p.locator('.post-news').innerText();assert.ok(!header.includes('绝杀'),header);assert.ok(header.includes(n.us+'-'+n.them),header);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);await c.close();
  console.log('✓ '+width+'px：赛前同季/模拟标签、实际首发/己方历史阵容/对手真实时期与旧榜、表演赛零写，交易后快模拟/刷新/复出箱分，首页不误报绝杀');
}}finally{await b.close();}
