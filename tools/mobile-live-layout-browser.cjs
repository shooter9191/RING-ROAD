/* 离线真实浏览器：先 npm run build，再 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/mobile-live-layout-browser.cjs [dist]
   可设 EVIDENCE_DIR 保存截图/测量；UI_SIZES=320x700,390x844,1440x1000。非线上，不使用真实存档。 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(process.argv[2] || 'dist'), evidence = process.env.EVIDENCE_DIR;
const sizes=(process.env.UI_SIZES || '320x700,390x844,1440x1000').split(',').map(s=>s.split('x').map(Number));
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2','.mp3':'audio/mpeg','.ogg':'audio/ogg'};
if(evidence)fs.mkdirSync(evidence,{recursive:true});
async function run(browser,width,height){
  const phone=width<=760;
  const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,deviceScaleFactor:1,locale:'zh-CN'});
  try {
    await ctx.route('**/*',route=>{
      const u=new URL(route.request().url()); if(u.hostname!=='127.0.0.1')return route.abort();
      if(u.pathname.startsWith('/api/'))return route.fulfill({json:{entries:[]}});
      const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
      if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return route.fulfill({status:404,body:''});
      return route.fulfill({path:f,contentType:mime[path.extname(f)]});
    });
    const p=await ctx.newPage();p.setDefaultTimeout(14000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
    const tap=loc=>phone?loc.tap():loc.click(), button=(name,scope=p)=>scope.getByRole('button',{name,exact:true});
    const shot=async n=>{if(evidence)await p.screenshot({path:path.join(evidence,width+'-'+n+'.png')});};
    const modal=p.locator('#modalRoot .modal'),card=p.locator('#gamePanel .panel-card');
    const coords=()=>p.locator('.court-pixel').evaluate(e=>{const r=e.getBoundingClientRect();return {top:Math.round(r.top+scrollY),height:Math.round(r.height),width:Math.round(r.width)};});
    const over=()=>p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    const start=async(injuries=false)=>{
      await p.goto('http://127.0.0.1/');await p.waitForFunction(()=>!!window.APP);
      await p.evaluate(async(injuries)=>{
        const src=f=>performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname.endsWith('/js/'+f))?.name||new URL('/js/'+f,location.href).href;
        const [S,{POOL},{initLeague,recomputeCap},{selectGoal},{saveNick}]=await Promise.all(['state.js','data/players.js','dynasty.js','sim/season-goals.js','ui/player.js'].map(f=>import(src(f))));
        saveNick('手机临场');const r=S.newRun({seed:870001});r.phase='season';r.system='system';r.revealDone=true;
        const ids=['p135','p132','p084','p101','p075','p106','p142','p118'];r.roster=ids.map(id=>({...structuredClone(POOL.find(z=>z.id===id)),price:12}));
        if(injuries){r.roster[6].injury=2;r.roster[6].playHurt=false;r.roster[7].injury=2;r.roster[7].playHurt=true;}
        r.lineup={starters:ids.slice(0,5),bench:ids.slice(5)};initLeague(r);S.buildSchedule(r);recomputeCap(r);selectGoal(r,'attack');r.social={...r.social,firstLossPrompted:true};S.saveState(r);APP.state=r;APP.go('season');
      },injuries);
      await tap(button('临场指挥'));await p.locator('#screen-game.is-active .court-pixel').waitFor();await p.evaluate(async()=>{await document.fonts.ready;scrollTo({top:0,behavior:'instant'});});
    };
    const report={width,height};
    await start();report.court=await coords();
    const ctl=p.locator('.cp-ctl'),more=button('更多',ctl),fast=button('快',ctl),pause=button('暂停',ctl);
    if(phone){
      assert(!(await fast.isVisible())); await more.focus();await p.keyboard.press('Enter');assert.equal(await more.getAttribute('aria-expanded'),'true');
      await fast.focus();await p.keyboard.press('Escape');assert.equal(await more.getAttribute('aria-expanded'),'false');assert(await more.evaluate(e=>document.activeElement===e));
      await tap(more);
    } else {assert(!(await more.isVisible()));}
    await tap(fast);if(phone)assert.equal(await more.getAttribute('aria-expanded'),'false');
    report.bar=await ctl.evaluate(e=>{const r=e.getBoundingClientRect();return {height:Math.round(r.height),buttons:[...e.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>{const s=b.getBoundingClientRect();return [b.innerText.trim(),Math.round(s.width),Math.round(s.height),Math.round(s.top)];})};});
    if(phone){assert(report.bar.height<=64);assert(report.bar.buttons.every(b=>b[1]>=44&&b[2]>=44));assert.equal(new Set(report.bar.buttons.map(b=>b[3])).size,1);}
    await p.locator('#feed .feed-line').nth(2).waitFor({state:'attached',timeout:50000});await tap(pause);
    const tick=()=>p.evaluate(()=>[__GAME__.q,__GAME__.posCount,__GAME__.clock,__GAME__.score.us,__GAME__.score.them]); const frozen=await tick();await p.waitForTimeout(240);assert.deepEqual(await tick(),frozen);
    await shot('live');assert((await over())<=1);
    const toggle=p.locator('.feed-toggle');
    if(phone){
      const hit=await toggle.evaluate(e=>{const r=e.getBoundingClientRect(),v=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {top:r.top,bottom:r.bottom,dock:document.querySelector('.cp-ctl').getBoundingClientRect().top,hit:e.contains(v)};});
      assert(hit.hit&&hit.bottom<=hit.dock+1,JSON.stringify(hit));
      await p.evaluate(()=>scrollTo({top:36,behavior:'instant'}));const before=await p.evaluate(()=>scrollY);
      await tap(toggle);assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      report.feed=await p.locator('#feed').evaluate(e=>{const r=e.getBoundingClientRect(),dock=document.querySelector('.cp-ctl').getBoundingClientRect().top,bar=document.querySelector('#screen-game .appbar').getBoundingClientRect().bottom;
        const top=Math.max(r.top,bar),end=Math.min(r.bottom,dock,innerHeight);return {preDock:Math.round(dock),top:Math.round(top),bottom:Math.round(end),visible:[...e.querySelectorAll('.feed-line')].filter(n=>{const b=n.getBoundingClientRect();return b.top>=top-1&&b.bottom<=end+1;}).length};});
      assert(report.feed.visible>=3,JSON.stringify(report.feed));await shot('feed');await tap(toggle);assert(Math.abs(await p.evaluate(()=>scrollY)-before)<=2);
    }
    await tap(button('换人',ctl));const subs=modal.locator('.subs-col'),subName=await subs.nth(1).locator('.sub-row b').first().innerText();
    await tap(subs.first().locator('.sub-row').first());await tap(subs.nth(1).locator('.sub-row').first());assert((await subs.first().innerText()).includes(subName));
    await tap(button('完成',modal));await button('继续',ctl).waitFor();
    await tap(button('战术板'));const pick=modal.locator('.tb-pick-row').first().locator('.tb-pick:not(.is-on)').first();
    const name=await pick.locator('b').innerText();await tap(pick);assert.equal(await modal.locator('.tb-pick-row').first().locator('.is-on b').innerText(),name);
    report.tacticFont=await modal.locator('.tb-pick').first().evaluate(e=>[e.querySelector('b'),e.querySelector('.tb-edge')].map(n=>parseFloat(getComputedStyle(n).fontSize)));
    assert(report.tacticFont.every(n=>n>=12));await shot('tactics');await tap(button('关闭',modal));
    await tap(button('继续',ctl));await tap(ctl.getByRole('button',{name:/^叫暂停 \d/}));
    async function drawer(label){
      await card.locator('.break-extra').waitFor({state:'attached'});await p.waitForTimeout(390);const moreSettings=card.locator('.break-extra');
      const check=async()=>{const result=await card.locator('.pc-actions .btn-primary').evaluate(e=>{const r=e.getBoundingClientRect(),h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {y:Math.round(r.top),bottom:Math.round(r.bottom),w:Math.round(r.width),h:Math.round(r.height),hit:e.contains(h)};});
        assert(result.y>=0&&result.bottom<=height&&result.w>=44&&result.h>=44&&result.hit,JSON.stringify(result));return result;};
      const a=await check();if(phone){
        assert(!(await moreSettings.evaluate(e=>e.open)));await tap(moreSettings.locator(':scope > summary'));await moreSettings.locator('.break-plan-row').waitFor();
        await card.locator('.break-scroll').evaluate(e=>e.scrollTop=e.scrollHeight);const b=await check();assert(Math.abs(a.y-b.y)<=2);
        await card.locator('.break-scroll').evaluate(e=>e.scrollTop=0);await tap(moreSettings.locator(':scope > summary'));
        const fonts=await card.locator('.tp').first().evaluate(e=>[e.querySelector('b'),e.querySelector('.tp-edge')].map(x=>parseFloat(getComputedStyle(x).fontSize)));assert(fonts.every(n=>n>=12));
      }
      await shot(label);assert((await over())<=1);return a;
    }
    report.timeout=await drawer('timeout');await tap(button('继续比赛',card));await tap(button('跳过本节',ctl));
    report.qend=await drawer('qend');
    for(let i=0;i<15&&!await p.locator('#gamePanel .panel-card.final').isVisible();i++){
      const next=card.locator('.pc-actions .btn-primary,.clutch-actions .btn-primary');if(await next.first().isVisible())await tap(next.first());
      await p.waitForTimeout(340);
      if(!await card.isVisible()&&await button('跳过本节',ctl).isVisible())await tap(button('跳过本节',ctl)).catch(()=>{});
      await p.waitForTimeout(420);
    }
    await p.locator('#gamePanel .panel-card.final').waitFor({timeout:30000});await shot('final');await tap(button('看完整战报',card));
    await p.locator('details.soc-recap-card[open]').first().waitFor();assert((await over())<=1);await shot('recap');
    // 第二场沿用同一未消费夹具，不改体力值：前三节真实跳节、下一节，验证自然出现的疲劳和完整名单。
    {
      await start(true);const before=await coords();
      for(let q=1;q<=3;q++){
        await tap(button('跳过本节',ctl));await button('开始第 '+(q+1)+' 节',card).waitFor();await tap(button('开始第 '+(q+1)+' 节',card));
        await p.waitForFunction(()=>__GAME__.stage==='playing');
      }
      const note=p.locator('#cpNote');await note.waitFor();await tap(button('暂停',ctl));
      report.fatigue={before,after:await coords(),text:await note.innerText()};
      assert(Math.abs(report.fatigue.after.top-before.top)<=2);assert(Math.abs(report.fatigue.after.height-before.height)<=1);
      await tap(note);const names=await modal.locator('.cp-fatigue-detail li').allTextContents(),expected=await p.evaluate(()=>__GAME__.onCourt.us.map(id=>__GAME__.rosters.us.find(p=>p.id===id)).filter(p=>__GAME__.state[p.id].stamina<.55).map(p=>p.cn));
      assert.deepEqual(names.map(x=>x.split(' · ')[0]).sort(),expected.sort());assert(names.length>0);report.fatigue.names=names;await shot('fatigue');await tap(button('关闭',modal));assert((await over())<=1);
      const snap=()=>p.evaluate(()=>({ids:[...__GAME__.onCourt.us],timeouts:__GAME__.timeouts.us,clock:__GAME__.clock,poss:__GAME__.possession}));
      const s0=await snap();
      await tap(note);await tap(modal.locator('.cp-fatigue-detail li button').first());await modal.locator('.subs-quick').waitFor();
      assert.equal(await modal.locator('.subs-quick .sub-row:disabled').count(),2);
      await tap(button('取消',modal));assert.deepEqual(await snap(),s0);await button('继续',ctl).waitFor();
      await tap(note);const outName=(await modal.locator('.cp-fatigue-detail li button').first().innerText()).split(' · ')[0];
      await tap(modal.locator('.cp-fatigue-detail li button').first());const fresh=modal.locator('.subs-quick .sub-row:enabled').first();
      const inName=await fresh.locator('b').innerText();await tap(fresh);
      const s1=await snap();assert.equal(s1.clock,s0.clock);assert.equal(s1.timeouts,s0.timeouts);assert.deepEqual(s1.poss,s0.poss);
      const changed=s1.ids.flatMap((id,i)=>id===s0.ids[i]?[]:[[s0.ids[i],id]]);
      assert.equal(changed.length,1);const actual=await p.evaluate(ids=>ids.map(id=>__GAME__.rosters.us.find(x=>x.id===id).cn),changed[0]);assert.deepEqual(actual,[outName,inName]);
      await button('继续',ctl).waitFor();report.fatigue.swap=actual;assert((await over())<=1);
    }
    assert.deepEqual(errors,[]);if(evidence)fs.writeFileSync(path.join(evidence,width+'.json'),JSON.stringify(report,null,2));console.log('✓ '+JSON.stringify(report));
  }finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--disable-dev-shm-usage','--disable-background-networking']});
  try{for(const [w,h] of sizes)await run(b,w,h);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
