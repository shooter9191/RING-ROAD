// Local Chromium only. The fixture selects a real, winnable close game before opening its unplayed save.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
try{
for(const [width,height] of [[320,700],[390,844],[1440,1000]]){
  const ctx=await browser.newContext({viewport:{width,height},reducedMotion:width===320?'reduce':'no-preference',hasTouch:width<600,isMobile:width<600});
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==url.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{entries:[],top:[],records:[]}}):r.continue();});
  const p=await ctx.newPage();p.setDefaultTimeout(12000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(url.href);const b=name=>p.getByRole('button',{name,exact:true});
  await p.locator('[data-act=codex]').click();
  const state=()=>p.evaluate(()=>JSON.stringify(Object.entries(localStorage).sort(([a],[b])=>a.localeCompare(b))));
  const originalStore=await state();
  for(const who of ['Gary Payton','Dennis Rodman','Kareem Abdul-Jabbar']){
    await p.getByRole('searchbox',{name:'搜索球员姓名'}).fill(who);
    await p.locator('.cx-grid .cx-card').first().click();
    const tabs=p.locator('.pd-era-tab');
    if(await tabs.count()>1)await tabs.nth(1).click();
    await b('演示招牌动作').click();
    const classroom=p.locator('.pd-signature-lesson');
    await p.waitForFunction(()=>document.querySelector('.pd-signature-lesson [aria-live]')?.textContent.includes('训练演示，不计入比赛'));
    assert.match(await classroom.innerText(),/训练演示，不计入比赛/);
    if(width!==320) {await classroom.locator('canvas').waitFor();await p.waitForTimeout(350);}
    assert.ok(await classroom.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await p.keyboard.press('Escape');
    assert.ok(!await classroom.count());
  }
  assert.equal(await state(),originalStore);
  // 空存档也按 URL 空间隔离；不能只看 app.state 上的标记。
  if(width===320)for(const suffix of ['?experiment=15','?challenge=rescue']){
    const isolated=await ctx.newPage();
    await isolated.goto(url.origin+'/'+suffix);
    await isolated.evaluate(async()=>{
      const {render}=await import('/js/screens/codex.js'),host=document.createElement('section');
      document.body.replaceChildren(host);render(host,{state:null,go(){}});
    });
    await isolated.getByRole('searchbox',{name:'搜索球员姓名'}).fill('Gary Payton');
    await isolated.locator('.cx-grid .cx-card').first().click();
    assert.equal(await isolated.locator('.pd-signature-lesson').count(),0);await isolated.close();
  }

  const candidate=await p.evaluate(async()=>{
    const S=await import('/js/state.js'),D=await import('/js/dynasty.js'),{POOL}=await import('/js/data/players.js'),{findTeam}=await import('/js/data/teams.js'),
      E=await import('/js/sim/engine.js'),{teamProfile}=await import('/js/sim/ratings.js'),{archivePractice}=await import('/js/sim/practice-capture.js'),
      {rehearsePossession}=await import('/js/sim/practice-session.js'),{saveNick}=await import('/js/ui/player.js');
    const ids=['p106','p074','p099','p101','p075','p062','p133','p118'];saveNick('战术验收');
    for(let seed=40;seed<420;seed++){
      const r=S.newRun({seed});Object.assign(r,{phase:'season',system:'twin-towers',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(POOL.find(x=>x.id===id)),price:12,slotIndex:i})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
      D.initLeague(r);D.seedContracts(r);S.buildSchedule(r);r.season.goal={id:'wins'};
      const trial=structuredClone(r);D.prepareGameLineup(trial);const f=trial.season.games[0],team=findTeam(f.oppId);
      const g=E.createGame({run:trial,profile:teamProfile(trial),opponent:E.makeOpponent(team,D.activePool(trial,team.id),S.oppSeed(trial,0)),seed:trial.seed,home:f.home});
      E.simulateFull(g);const t=archivePractice(g);if(!t || g.score.us<=g.score.them)continue;
      for(const [i,play] of E.CLUTCH_PLAYS.entries())for(const id of t.state.onCourt.us){
        const alt=rehearsePossession(t,play.id,id);
        if(JSON.stringify(alt.events)===JSON.stringify(t.actual.events))continue;
        if(!S.saveState(r))throw Error('fixture save');
        return {seed:r.seed,score:g.score,who:id,play:play.name,ctrl:alt.events.map(x=>x.text).join('；')};
      }
    }
    throw Error('no qualifying fixture');
  });
  await p.reload();await p.locator('[data-act=resume]').first().click();
  await b('快速模拟').click();await b('直接结算').click();
  await b('社媒').click();await b('知道了').waitFor({timeout:3000}).then(()=>b('知道了').click(),()=>{});await b('比赛战报').click();await p.locator('details.soc-recap-card > summary').first().click();
  const report=p.locator('.soc-last-practice');
  await report.locator('summary').click();
  const output=report.locator('.practice-out');
  await p.waitForFunction(()=>document.querySelector('.practice-out')?.textContent.startsWith('原球复现'));
  const before=await p.evaluate(()=>JSON.stringify(APP.state));const local=await state();
  const old=await output.innerText();
  await report.getByLabel('练习主攻人').selectOption(candidate.who);await b(candidate.play).click();
  const fresh=await output.innerText();assert.ok(fresh.includes(candidate.ctrl));assert.notEqual(old,fresh);
  await b('照原打法').click();assert.equal(await output.innerText(),old);
  assert.equal(await p.evaluate(()=>JSON.stringify(APP.state)),before);assert.equal(await state(),local);
  assert.ok(await report.evaluate(n=>n.scrollWidth<=n.clientWidth+1));assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);console.log(width+'×'+height,candidate.seed,candidate.score,candidate.play,'图鉴三人时期卡，快速模拟→社媒→比赛战报→原球/换打法/原球；存档与APP状态未变');
  await ctx.close();
}
}finally{await browser.close();}
