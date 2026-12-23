// 真实本地构建：赛前→临场→暂停/轮换→节间→终场→战报；只控制游戏按钮。
// QA_BASELINE=1 保留旧版测量。UI_SIZES 可选；默认两种极窄屏、常见手机、横屏、桌面。
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base=path.resolve(process.argv[2]||'dist'),out=process.env.EVIDENCE_DIR,before=process.env.QA_BASELINE==='1';
const sizes=(process.env.UI_SIZES||'320x700,360x800,390x844,412x915,844x390,1440x1000').split(',').map(x=>x.split('x').map(Number));
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2','.jpg':'image/jpeg'};
if(out)fs.mkdirSync(out,{recursive:true});
async function run(b,w,h){
  const touch=w<1000, ctx=await b.newContext({viewport:{width:w,height:h},isMobile:touch,hasTouch:touch,reducedMotion:'reduce',locale:'zh-CN'});
  try{
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!=='http://127.0.0.1')return r.abort();if(u.pathname.startsWith('/api/'))return r.fulfill({json:{entries:[],records:[]}});
      const f=path.resolve(base,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));return f.startsWith(base+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile()?r.fulfill({path:f,contentType:types[path.extname(f)]}):r.fulfill({status:404,body:''});});
    const p=await ctx.newPage();p.setDefaultTimeout(12000);const errs=[];p.on('pageerror',e=>errs.push(e.message));
    const hit=loc=>touch?loc.tap():loc.click(), btn=(name,scope=p)=>scope.getByRole('button',{name,exact:true}), shot=async key=>{if(out)await p.screenshot({path:path.join(out,w+'-'+key+'.png'),animations:'disabled'});};
    const panel=p.locator('#gamePanel .panel-card'),ctl=p.locator('.cp-ctl'),mod=p.locator('#modalRoot .modal');
    const inspect=loc=>loc.evaluate(el=>{
      const rect=e=>e.getBoundingClientRect(), round=n=>Math.round(n*10)/10;
      const buttons=[...el.querySelectorAll('button')].filter(x=>x.getClientRects().length);
      return buttons.map(x=>{const r=rect(x),rg=document.createRange();rg.selectNodeContents(x);
        const rects=[...rg.getClientRects()].filter(s=>s.width>0&&s.height>0);const t=rg.getBoundingClientRect();
        return {label:x.innerText.trim(),x:round(r.x),y:round(r.y),w:round(r.width),h:round(r.height),
          min:round(t.left-r.left),max:round(r.right-t.right),lines:[...new Set(rects.map(s=>Math.round(s.top)))].length,
          leftPad:getComputedStyle(x).paddingLeft,rightPad:getComputedStyle(x).paddingRight,clip:getComputedStyle(x).clipPath,
          hit:x.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};});});
    const overflow=()=>p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    const inspectFive=async(scope,live)=>{
      const opener=scope.locator('.five-ledger-open').first();
      await hit(opener);await mod.locator('.five-units').waitFor();
      const expected=await p.evaluate(isLive=>{
        const g=isLive?window.__GAME__:APP.state.gameRecaps[0], l=g.fiveLedger;
        const names=new Map((isLive?g.rosters.us:g.players.us).map(p=>[p.id,p.cn||p.name]));
        return {names:l.units.map(ids=>ids.map(id=>names.get(id)).join(' / ')), score:isLive?g.score:{us:g.us,them:g.them}, count:l.stints.length};
      },live);
      assert.deepEqual(await mod.locator('.five-units li b').allTextContents(),expected.names);
      assert((await mod.locator('.five-ledger > p').innerText()).includes(expected.score.us+':'+expected.score.them+'（我方在前）'));
      await hit(mod.locator('.five-ledger summary'));assert.equal(await mod.locator('.five-ledger details li').count(),expected.count);
      assert.equal(await mod.evaluate(el=>Math.max(0,el.scrollWidth-el.clientWidth)),0);
      await hit(btn('关闭',mod));assert(await opener.evaluate(e=>e===document.activeElement));
      return {score:expected.score,units:expected.names.length,stints:expected.count};
    };
    if(process.env.QA_INSETS==='1'){
      const session=await ctx.newCDPSession(p);
      await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:0,bottom:24,left:h<w?32:0,right:h<w?24:0}});
    }
    await p.goto('http://127.0.0.1/');await p.waitForFunction(()=>!!window.APP);
    await p.evaluate(async()=>{
      const m=f=>import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname.endsWith('/js/'+f+'.js')).name);
      const [s,{ALL_BY_ID},d,goals]=await Promise.all(['state','data/player-editions','dynasty','sim/season-goals'].map(m));
      const r=s.newRun({seed:871943}),ids=['p127-warriors22','p074-bulls96','p099-heat13','p101','p075','p134','p025-rookie','p118'];
      localStorage.setItem('r2r.nick','实战验收');localStorage.setItem('r2r.onboarded','1');
      Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map((id,i)=>({...structuredClone(ALL_BY_ID[id]),slotIndex:i,price:12})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)}});
      d.initLeague(r);d.seedContracts(r);s.buildSchedule(r);goals.selectGoal(r,'attack');s.saveState(r);APP.state=r;APP.go('season');
    });
    const report={w,h};if(process.env.QA_TEXT130==='1')await p.evaluate(()=>document.documentElement.style.webkitTextSizeAdjust='130%');
    await hit(btn('临场指挥'));await p.waitForFunction(()=>window.__COURT__?.state?.lastFrame);await hit(btn('暂停',ctl));
    report.paused=await inspect(ctl);await hit(btn('换人',ctl));const rows=mod.locator('.sub-row');
    await p.waitForTimeout(260);    report.rotation=await rows.first().evaluate(r=>({h:r.getBoundingClientRect().height,count:r.parentElement.parentElement.querySelectorAll('.sub-row').length}));
    await hit(mod.locator('.subs-col').first().locator('.sub-row').first());await hit(mod.locator('.subs-col').last().locator('.sub-row').first());await hit(btn('完成',mod));
    await hit(btn('继续',ctl));await hit(ctl.getByRole('button',{name:/叫暂停/}));await panel.locator('.pc-actions').waitFor();await p.waitForTimeout(370);
    report.timeout=await inspect(panel.locator('.pc-actions'));await hit(btn('继续比赛',panel));await hit(btn('跳过本节',ctl));
    await hit(btn('开始第 2 节',panel));await hit(btn('跳过本节',ctl));await btn('开始第 3 节',panel).waitFor();await p.waitForTimeout(380);
    report.interval=await inspect(panel.locator('.pc-actions'));await shot('halftime');
    const extra=panel.locator('.break-extra');if(!await extra.evaluate(e=>e.open))await hit(extra.locator(':scope>summary'));
    if(!before)report.halftimeLedger=await inspectFive(panel,true);
    await panel.locator('.break-scroll').evaluate(e=>e.scrollTop=e.scrollHeight);report.intervalScrolled=await inspect(panel.locator('.pc-actions'));
    await hit(btn('调整轮换',panel));await hit(btn('完成',mod));await hit(btn('开始第 3 节',panel));
    for(let step=0;step<18;step++){if(await p.locator('#gamePanel .panel-card.final').isVisible())break;const cont=panel.locator('.pc-actions .btn-primary,.clutch-actions .btn-primary').last();
      if(await cont.isVisible())await hit(cont);else if(await btn('跳过本节',ctl).isVisible()){
        const skip=btn('跳过本节',ctl);try{await (touch?skip.tap({timeout:1000}):skip.click({timeout:1000}));}
        catch(e){if(!await panel.isVisible())throw e;} // 季末可能已从实时推进切进终场/节间抽屉。
      }await p.waitForTimeout(120);}
    const final=p.locator('#gamePanel .panel-card.final');await final.waitFor();await p.waitForTimeout(380);
    report.finalActionsInitial=await inspect(final.locator('.pc-actions'));await final.evaluate(e=>{const b=e.querySelector('.final-scroll')||e;b.scrollTop=b.scrollHeight;});
    report.finalActions=await inspect(final.locator('.pc-actions'));
    report.headers=await final.locator('.game-recap-totals .bs-head,.game-recap-totals thead tr').evaluate(n=>[...n.children].map(e=>{const r=e.getBoundingClientRect(),t=document.createRange();t.selectNodeContents(e);const rects=[...t.getClientRects()];return {name:e.textContent,w:r.width,textX:rects[0].left-n.getBoundingClientRect().left,lines:rects.length};}));
    report.splits=await final.locator('.game-recap-splits').evaluate(e=>[...e.children].map(n=>({text:n.textContent,lines:n.getClientRects().length})));
    await shot('final');report.overflow=await overflow();assert.equal(report.overflow,0);
    if(!before){
      const check=await final.evaluate(e=>{
        const recap=APP.state.gameRecaps.at(-1), sums=(rows,k)=>rows.reduce((n,p)=>n+p[k],0);
        return ['us','them'].map((side,i)=>{const ps=recap.players[side];
          const expected=[i?'对手':'我们',sums(ps,'reb'),sums(ps,'ast'),sums(ps,'to'),sums(ps,'fgm')+'/'+sums(ps,'fga'),sums(ps,'tpm')+'/'+sums(ps,'tpa')].map(String);
          const shown=[...e.querySelectorAll('.game-recap-totals tbody tr')[i].children].map(n=>n.textContent);
          return {expected,shown};});
      });for(const row of check)assert.deepEqual(row.shown,row.expected);
      assert(report.headers.every(x=>x.lines===1),JSON.stringify(report.headers));assert(report.headers[0].textX<15);
      if(process.env.QA_INSETS==='1')assert(report.finalActions.every(x=>x.y+x.h<=h-24&&x.x>=(h<w?32:0)&&x.x+x.w<=w-(h<w?24:0)+1));
      for(const a of [report.finalActionsInitial,report.finalActions]){
        assert(a.every(x=>x.hit&&x.y>=0&&x.y+x.h<=h+1&&x.h>=44));assert(Math.max(...a.map(x=>x.y))-Math.min(...a.map(x=>x.y))<10,JSON.stringify(a));
      }
      if(w<=760||h<=520){for(const a of [report.interval,report.intervalScrolled,report.timeout]){
        assert(a.every(x=>x.hit&&x.min>=2&&x.max>=2&&x.h>=44),JSON.stringify(a));
        assert(Math.abs(a.at(-1).min-a.at(-1).max)<=2,JSON.stringify(a));
      }}
    }
    if(out)fs.writeFileSync(path.join(out,w+'.json'),JSON.stringify(report,null,2));
    await hit(btn('看完整战报',final));await p.locator('details.soc-recap-card[open]').first().waitFor();report.recapOverflow=await overflow();assert.equal(report.recapOverflow,0);await shot('recap');
    if(!before)report.finalLedger=await inspectFive(p.locator('.soc-recap-card[open]').first(),false);
    const saved=await p.evaluate(()=>({idx:APP.state.season.idx,recaps:APP.state.gameRecaps.length}));assert.deepEqual(saved,{idx:1,recaps:1});
    await hit(btn('回到赛季'));const flash=mod.filter({has:p.locator('.news-flash')}).getByRole('button',{name:'知道了',exact:true});if(await flash.isVisible())await hit(flash);const decline=btn('先不发了',mod);if(await decline.isVisible())await hit(decline);await hit(btn('快速模拟'));await p.getByRole('dialog',{name:'精彩集锦'}).waitFor();await hit(btn('直接结算'));
    await p.waitForFunction(()=>APP.state.season.idx===2&&APP.state.gameRecaps.length===2);
    report.quick='G2已结算；G1仍只有一份';assert.deepEqual(errs,[]);return report;
  }finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--disable-dev-shm-usage']});
  try{for(const [w,h] of sizes){const r=await run(b,w,h);if(out)fs.writeFileSync(path.join(out,w+'.json'),JSON.stringify(r,null,2));console.log(JSON.stringify({w,h,interval:r.interval,headers:r.headers,actions:r.finalActions}));}}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
