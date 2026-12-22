// 只测本机；LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/audit-gameplay-browser.mjs
// AUDIT_BASE=1 时记录旧行为，而非把错误当验收通过。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const baseline=process.env.AUDIT_BASE==='1', browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{for(const [width,height] of [[390,844],[1440,1000]]){
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,deviceScaleFactor:width<600?2:1,reducedMotion:'reduce'}),errors=[];
  await ctx.route('**/*',rk=>{const u=new URL(rk.request().url());return u.origin!==url.origin?rk.abort():u.pathname.startsWith('/api/')?rk.fulfill({json:{ok:true,top:[],records:[],entries:[]}}):rk.continue()});
  const p=await ctx.newPage();p.setDefaultTimeout(16000);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(new URL('/?clutch=1',url).href);await p.waitForFunction(()=>!!window.APP);
  await p.evaluate(async()=>{
    const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js'),{saveNick}=await import('/js/ui/player.js');saveNick('场边测试');
    const ids=['p135','p132','p084','p101','p075','p106','p142','p118'];
    const r=st.newRun({seed:871943});Object.assign(r,{phase:'playoffs',system:'system',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(p=>p.id===id)),age:25,price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
    initLeague(r);seedContracts(r);st.buildSchedule(r);r.season.goal={id:'wins'};r.phase='playoffs';r.roster[0].injury=3;
    r.bracket={round:2,champion:null,rounds:[{name:'首轮',series:[],bestOf:5},{name:'半决赛',series:[],bestOf:5},{name:'总决赛',bestOf:7,series:[{a:'me',b:r.season.games[0].oppId,seedA:1,seedB:2,w:{a:0,b:0},done:false}]}]};
    if(!st.saveState(r))throw Error('fixture save');APP.state=r;APP.go('bracket');window.auditRead=()=>st.loadState();
  });
  const btn=(name,s=p)=>s.getByRole('button',{name,exact:true}), screen=key=>p.waitForFunction(k=>APP.screen===k,key);
  const prep=p.getByRole('combobox',{name:'本场赛前部署'}),hurt=p.locator('.sh-row').filter({hasText:'东契奇'}),g1=!!(await prep.count());
  if(!baseline){await prep.selectOption('lock-star');assert.equal(await p.evaluate(()=>auditRead().playoffPrep.planId),'lock-star');}
  await btn('休养',hurt).click();await btn('打第 1 场').click();await screen('game');await p.locator('.clutch-card').first().waitFor();
  if(!baseline)assert.equal(await p.evaluate(()=>__GAME__.plan.id),'lock-star');assert.equal(await p.evaluate(()=>__GAME__.onCourt.us.includes('p135')),false);
  await p.locator('.clutch-card').last().click();await btn('执行关键战术').click();
  const final=p.locator('#gamePanel .panel-card.final');
  // 跳节、加时和终场可在两次 Playwright 查询之间换面板。只点仍在台面的动作，绝不重算比赛。
  for(let beat=0;beat<30&&!await final.count();beat++){
    const action=await p.evaluate(()=>{
      const shown=x=>x&&!x.disabled&&x.getClientRects().length>0;
      const scope=document.querySelector('.pc-card')||document.querySelector('#screen-game');
      const choices=scope?.matches('.pc-card')?['看完了','跳过']:['执行关键战术','打完最后十二分钟','跳过本节'];
      const buttons=[...scope?.querySelectorAll('button')||[]].filter(shown);
      for(const name of choices){const found=buttons.find(x=>x.textContent.trim()===name);if(found){found.click();return name;}}
      return '';
    });
    await p.waitForTimeout(action?350:120);
  }
  await final.waitFor({timeout:7000}).catch(async err=>{console.error(await p.evaluate(()=>({s:APP.screen,q:__GAME__.q,clock:__GAME__.clock,stage:__GAME__.stage,score:__GAME__.score,panel:document.querySelector('#gamePanel').innerText,modal:document.querySelector('#modalRoot').innerText})));throw err;});await btn('继续',p.locator('#gamePanel .panel-card.final')).click();
  await p.waitForFunction(()=>APP.screen!=='game'||__GAME__.stage!=='final');
  const route=await p.evaluate(()=>APP.screen);
  if(!baseline){
    assert.equal(route,'bracket');await btn('打第 2 场').waitFor();
    assert.equal(await p.evaluate(()=>auditRead().gameRecaps.filter(x=>x.id==='s1-p3-g1').length),1);
    assert.equal(await prep.inputValue(),'');await prep.selectOption('pack-paint');
    await btn('带伤上',hurt).click();const saved=await p.evaluate(()=>{const r=auditRead();return [r.roster[0].injury,r.roster[0].playHurt,r.playoffPrep.game,r.playoffPrep.planId]});assert.deepEqual(saved,[2,true,2,'pack-paint']);
    await btn('打第 2 场').click();await screen('game');assert.deepEqual(await p.evaluate(()=>[__GAME__.plan.id,__GAME__.onCourt.us.includes('p135'),__GAME__.rosters.us.find(x=>x.id==='p135').injured]),['pack-paint',true,true]);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  }
  assert.deepEqual(errors,[]);
  console.log(width+'×'+height+' G1可部署='+g1+' / G1临场终场继续→'+route+(baseline?'':' / G2调整部署与伤员再出场 ✓')+' / 0页面错误');
  // 独立回到正常赛季（不用关键时刻夹具），从赛前侦察和节间的真实按钮观测接下来的球权。
  await p.goto(url.href);await p.waitForFunction(()=>!!window.APP);
  await p.evaluate(async()=>{
    const st=await import('/js/state.js'),r=st.loadState();r.phase='season';delete r.bracket;
    r.roster[0].injury=0;r.roster[0].playHurt=false;r.season.idx=0;delete r.season.games[0].plan;
    st.saveState(r);APP.state=r;APP.go('season');
  });
  const scouting=p.locator('details').filter({has:p.locator('summary',{hasText:'赛前侦察与部署'})}).first();
  if(!await scouting.evaluate(x=>x.open))await scouting.locator('summary').first().click();
  await scouting.locator('button.plan').filter({has:p.getByText('夹击核心',{exact:true})}).click();
  await btn('临场指挥').click();await screen('game');
  assert.equal(await p.evaluate(()=>__GAME__.plan.id),'lock-star');
  const facts=[];
  for(const q of [1,2,3]){
    await btn('跳过本节').click();await p.getByRole('heading',{name:'第 '+q+' 节结束',exact:true}).waitFor();
    const fact=await p.evaluate(()=>{const g=__GAME__,events=(g.courtEvents||[]).filter(e=>e.side==='them'&&e.trap);
      return {base:g.tactics.us.def,n:events.length,mismatch:events.filter(e=>(e.attempt||e.pts)===3&&e.trap.decision==='pass'&&(e.trap.lane==='cut'||/弱侧空切/.test(e.text))).length};});
    facts.push(fact);if(q===3)break;
    const extra=p.locator('#gamePanel details').filter({has:p.locator('summary',{hasText:'更多安排'})}).first();
    if(!await extra.evaluate(x=>x.open))await extra.locator('summary').first().click();
    const picks=p.locator('#gamePanel .break-plan-row');await picks.getByRole('button',{name:q===1?'不部署':/夹击核心/}).click();
    await btn('开始第 '+(q+1)+' 节').click();
  }
  if(!baseline){assert.ok(facts[0].n>0&&facts[1].n===0&&facts[2].n>0);assert.ok(facts.every(x=>x.mismatch===0&&x.base==='man'));}
  assert.deepEqual(errors,[]);console.log(width+'×'+height+' 赛前夹击→节间撤销→再启用，下一节真实夹击 '+facts.map(v=>v.n).join('/')+'；常规防守 '+facts.map(v=>v.base).join('/'));
  await ctx.close();
}}finally{await browser.close()}
