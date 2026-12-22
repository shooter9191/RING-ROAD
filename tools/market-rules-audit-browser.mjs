// 只接受本机源码或 dist。--baseline 用于在原始版本运行相同的用户操作，记录修复前结果。
import assert from 'node:assert/strict';
import { rulesFixture } from './market-rules-audit-check.mjs';
const origin=new URL(process.env.TEST_ORIGIN || 'http://127.0.0.1:5178').origin;
assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN || undefined,
  args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const baseline=process.argv.includes('--baseline');
try {
  for(const [width,height] of [[390,844],[1440,1000]]){
    const mobile=width<500, ctx=await browser.newContext({viewport:{width,height},hasTouch:mobile,isMobile:mobile,locale:'zh-CN'});
    await ctx.route('**/*',q=>new URL(q.request().url()).origin===origin?q.continue():q.abort());
    const page=await ctx.newPage();page.setDefaultTimeout(5000);
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    const press=loc=>mobile?loc.tap():loc.click();
    const side=async k=>{const b=page.locator('.tr-side-toggle.'+k);if(await b.getAttribute('aria-expanded')==='false')await press(b);};
    const asset=(k,id)=>page.locator('.tr-asset[data-kind="'+k+'"][data-id="'+id+'"]');
    async function open(kind,opts){
      const f=rulesFixture(kind,opts);
      await page.goto(origin);await page.evaluate(async r=>{localStorage.clear();localStorage.setItem('r2r.nick','经营验收');
        localStorage.setItem('r2r.onboarded','1');const {saveState}=await import('/js/state.js');if(!saveState(r))throw Error('写入夹具失败');
      },f.run);await page.reload();await press(page.locator('[data-act=resume]'));
      if(kind==='draft')await page.locator('#screen-offseason.is-active[data-step=ready]').waitFor();
      else {await press(page.locator('.trade-window-entry button'));await page.locator('#screen-trade.is-active').waitFor();
        await page.getByRole('combobox',{name:'交易对象'}).selectOption(f.team);}
      return f;
    }
    const cards=page.locator('.tr-buyout .buyout-card'),old=cards.filter({hasText:/班凯罗.*暮年/});
    const natural=await open('natural-buyout',{seed:6640});
    assert.equal(natural.run.league.debut.p160,1);assert.equal(natural.run.league.debut['p160-veteran'],9);
    assert.equal(await old.count(),baseline?1:0);
    if(baseline){await press(old.getByRole('button',{name:'签下'}));assert.ok(await page.evaluate(()=>APP.state.roster.some(p=>p.id==='p160-veteran')));}
    console.log(width,'B11 原生种子6640、登场表未改，第一季能否买到第九季暮年卡:',baseline);
    await open('buyout',{seed:1});
    if(baseline)assert.equal(await old.count(),1);
    else {assert.equal(await old.count(),0);assert.equal(await cards.filter({hasText:/班凯罗.*新秀/}).count(),0);assert.equal(await cards.count(),1);}
    await press((baseline?old:cards.first()).getByRole('button',{name:'签下'}));
    const bought=await page.evaluate(()=>APP.state.roster.find(p=>p.bought)?.id);
    assert.equal(bought,baseline?'p160-veteran':'p160');assert.equal(await page.evaluate(()=>APP.state.trades.count),1);
    console.log(width,'B11 第1季买断实际入队:',bought);

    const f=await open('contract');
    await side('out');await press(asset('out',f.run.roster[0].id));await side('in');
    const rookie=asset('in','p160-rookie'),meta=await rookie.locator('.tr-asset-main small').innerText();
    assert.ok(meta.includes(baseline?'$10.0M':'$6.5M'),meta);
    if(!baseline)assert.match(meta,/2 年/);
    await press(rookie);const quote=page.locator('#trade-quote-evaluation');
    assert.match(await quote.locator('.tr-eval-money').innerText(),/换入薪资 \$6\.5M/);
    await press(quote.getByRole('button',{name:/提交报价 · 成交后还剩/}));
    const signed=await page.evaluate(()=>{const p=APP.state.roster.find(p=>p.id==='p160-rookie');return [p?.price,p?.contract,APP.state.trades.count];});
    assert.deepEqual(signed,[6.5,2,1]);console.log(width,'B14 卡面 '+meta+'；成交',signed);

    const ch=await open('challenge');await side('in');
    assert.equal(await asset('in','p025').count(),baseline?1:0);assert.equal(await asset('in','p196').count(),1);
    await side('out');
    for(const p of ch.run.roster.slice(0,baseline?3:1))await press(asset('out',p.id));
    const get=baseline?'p025':'p196';await side('in');await press(asset('in',get));
    await press(page.locator('#trade-quote-evaluation').getByRole('button',{name:/提交报价 · 成交后还剩/}));
    assert.ok(await page.evaluate(id=>APP.state.roster.some(p=>p.id===id),get));console.log(width,'B13 实际成交',get,baseline?'95.6分贾巴尔':'合法球员');
    await open('draft');await page.evaluate(()=>{window._draftProof=APP.state.offseason.draft;});
    await press(page.getByRole('button',{name:'开始第 2 季'}));
    const dlg=page.getByRole('dialog',{name:'本届还有 1 枚签未用'});
    await press(dlg.getByRole('button',{name:'放弃本届 1 签并开赛'}));await page.locator('#screen-season.is-active').waitFor();
    const draft=await page.evaluate(()=>[APP.state.seasonNo,_draftProof.log.filter(x=>x.pickNo>8).length,APP.state.draftFollowupReports?.length || 0]);
    assert.deepEqual(draft,baseline?[2,0,0]:[2,24,3]);console.log(width,'B12 新赛季/余下实际选人/关注后续',draft);
    const feed=await page.evaluate(()=>(APP.state.draftFollowupReports || []).map(x=>x.id));
    await page.reload();await press(page.locator('[data-act=resume]'));await page.locator('#screen-season.is-active').waitFor();
    assert.deepEqual(await page.evaluate(()=>(APP.state.draftFollowupReports || []).map(x=>x.id)),feed,'恢复新赛季不重发、不漏发');
    for(const season of [14,15]){await open('late',{season});await side('out');
      const years=await page.locator('.tr-pick[data-kind=out]').evaluateAll(ns=>[...new Set(ns.map(n=>+n.dataset.id.split('-')[0]))]);
      assert.deepEqual(years,baseline?[season+1,season+2]:season===14?[15]:[]);console.log(width,'A3 第'+season+'季可交易签',years);}
    assert.deepEqual(errors,[]);await ctx.close();
  }
} finally {await browser.close();}
