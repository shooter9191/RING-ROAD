import assert from 'node:assert/strict';
import { marketFixture } from './pick-value-and-free-market-check.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = new URL(process.env.TEST_ORIGIN || 'http://127.0.0.1:5178').origin;
assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname));
const args = process.env.CHROMIUM_ARGS_JSON ? JSON.parse(process.env.CHROMIUM_ARGS_JSON) : ['--no-sandbox','--disable-dev-shm-usage'];
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_BIN || undefined, args});
try {
  for (const [width,height] of [[390,844],[1440,1000]]) for (const mode of ['trade','offseason']) {
    const ctx=await browser.newContext({ viewport:{width,height}, hasTouch:width<500, isMobile:width<500, reducedMotion:'reduce' });
    await ctx.route('**/*',route=>new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page=await ctx.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(String(e))); page.setDefaultTimeout(15000); await page.goto(origin);
    const {run}=marketFixture('trade');
    if (mode==='trade') { run.phase='season'; run.offseason=null; }
    await page.evaluate(({run,mode})=>{ window.APP.state=run; window.APP.go(mode); },{run,mode});
    const desk=page.locator('#screen-'+mode+' .tr-desk');
    const side=desk.locator('.tr-side-toggle.in');
    if(await side.getAttribute('aria-expanded')==='false') await side.click();
    const groups=desk.locator('.tr-market-group'), pos=desk.locator('[data-trade-focus=market-pos]');
    assert.equal(await groups.count(),2,'没有可折叠的对方球员分组');
    assert.equal(await groups.first().getAttribute('aria-expanded'),'true'); assert.equal(await groups.last().getAttribute('aria-expanded'),'false');
    assert.equal(await desk.locator('#tr-market-first .tr-asset').count(),5);
    await groups.last().click();
    const reservePlayers=desk.locator('#tr-market-reserve .tr-asset');
    const count=await reservePlayers.count(); assert.ok(count>0);
    const player=reservePlayers.first(), id=await player.getAttribute('data-id'), natural=await player.locator('.tr-pos').innerText();
    await player.click(); await groups.last().click();
    const chips=page.locator('#screen-'+mode+' .tr-quote-chip');
    assert.equal(await chips.count(),1);
    await pos.selectOption(['PG','SG','SF','PF','C'].find(p=>!natural.split('/').includes(p)));
    assert.equal(await desk.locator('.tr-asset[data-id="'+id+'"]').count(),0);
    await desk.locator('[data-trade-focus=market-sort]').selectOption('salary');
    const ownPick=desk.locator('.tr-side.in .tr-pick').first();
    await ownPick.click(); assert.equal(await chips.count(),2);
    await desk.locator('[data-trade-focus=pick-sort-in]').selectOption('year');
    const years=await desk.locator('.tr-side.in .tr-pick .tr-pick-info b').allTextContents();
    assert.deepEqual(years.map(s=>Number(s.match(/第\s*(\d+)/)[1])),years.map(s=>Number(s.match(/第\s*(\d+)/)[1])).sort((a,b)=>a-b));
    await pos.scrollIntoViewIfNeeded();
    const bar=page.locator('#screen-'+mode+' .tr-quote-bar');
    const rect=await bar.boundingBox(); assert.ok(rect && rect.y>=0 && rect.y+rect.height<=height+1, JSON.stringify(rect));
    const minHit = await desk.locator('.tr-market-field select:visible,.tr-market-group:visible').evaluateAll(nodes=>Math.min(...nodes.map(n=>n.getBoundingClientRect().height)));
    const minChip = await chips.evaluateAll(nodes=>Math.min(...nodes.map(n=>n.getBoundingClientRect().height)));
    assert.ok(Math.min(minHit, minChip)>=36, '小触控区：'+minHit+'/'+minChip);
    const stress=await desk.locator('.tr-asset:visible').first().evaluate(row=>{
      const name=row.querySelector('.tr-asset-main b'),old=name.textContent;
      name.textContent='谢伊·吉尔杰斯-亚历山大（雷霆生涯巅峰时期）'.repeat(3);
      const ok=name.scrollWidth>name.clientWidth && getComputedStyle(name).textOverflow==='ellipsis';
      const meta=row.querySelector('.tr-asset-main small'),position=row.querySelector('.tr-pos');
      const main=meta.getBoundingClientRect(),pos=position.getBoundingClientRect(),outer=row.getBoundingClientRect();
      const facts=/综合.*岁.*M/.test(meta.textContent) && main.x>=pos.right && main.right<=outer.right && meta.scrollWidth<=meta.clientWidth+1;
      name.textContent=old;return {ok,facts};
    });
    assert.deepEqual(stress,{ok:true,facts:true});
    console.log('报价栏底边距视口 '+Math.round(height-rect.y-rect.height)+' px；最小筛选/组控件 '+minHit+' px，筹码 '+minChip+' px；长名省略且位置/综合/薪资可读');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(process.env.QA_SCREEN_DIR)await page.screenshot({timeout:60000, animations:'disabled', path:process.env.QA_SCREEN_DIR+'/rr-trade-roster-'+mode+'-'+width+'.png'});
    await chips.first().click(); assert.equal(await chips.count(),1);
    const team=desk.getByRole('combobox',{name:'交易对象'}), others=await team.locator('option').evaluateAll(opts=>opts.map(o=>o.value));
    await team.selectOption(others.find(t=>t!==run.season?.teamId && t!==others[0]));
    assert.equal(await pos.inputValue(),''); assert.equal(await desk.locator('[data-trade-focus=market-sort]').inputValue(),'ovr');
    assert.equal(await desk.locator('[data-trade-focus=pick-sort-in]').inputValue(),'value');
    assert.equal(await chips.count(),0); assert.deepEqual(errors,[]);
    await ctx.close(); console.log(width+'×'+height+' '+mode+'：5+'+count+'，折叠/筛选保留、剔除、年份排序、换队重置、吸底均通过');
  }
} finally { await browser.close(); }
