// 本地游戏入口；不访问线上 API 或生产存档。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {summerFixture} from './summer-bids-check.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.TEST_ORIGIN || 'http://127.0.0.1:5473');
assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
  for(const [width,height] of [[320,700],[390,844],[1440,1000]]) {
    const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<500,isMobile:width<500,locale:'zh-CN',reducedMotion:'reduce'});
    await ctx.route('**/*',route=>new URL(route.request().url()).origin!==url.origin?route.abort():new URL(route.request().url()).pathname.startsWith('/api/')?route.fulfill({json:{ok:true,top:[],entries:[]}}):route.continue());
    const page=await ctx.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
    const press=async loc=>{await loc.scrollIntoViewIfNeeded();return width<500?loc.tap():loc.click();};
    const b=s=>page.getByRole('button',{name:s,exact:true});
    await page.goto(url.href);
    const run=summerFixture(10); const cut=run.roster[0].id;
    await page.evaluate(async r=>{
      localStorage.setItem('r2r.nick','夏日经理');localStorage.setItem('r2r.onboarded','1');
      if(!(await import('/js/state.js')).saveState(r))throw Error('fixture save');
    },run);
    const resume=async()=>{await page.reload();await press(page.locator('[data-act=resume]'));await page.locator('#screen-offseason.is-active').waitFor();};
    await resume();await press(b('参加本季两轮报价'));await press(b('先不参加'));
    assert.equal(await page.locator('[data-bid-player]').count(),0);
    await press(b('参加本季两轮报价'));await press(b('确认参加'));
    const card=page.locator('[data-bid-player="fa1-6"]');
    await card.waitFor(); assert.match(await card.innerText(),/三分射手/);
    assert.match(await card.innerText(),/6队竞争/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await press(card);await press(b('取消'));await press(card);
    assert.ok(!await b('锁定本轮报价').isEnabled());
    await page.getByRole('combobox',{name:'签成后离队球员'}).selectOption(cut);
    await press(b('锁定本轮报价'));
    assert.ok(await page.evaluate(id=>APP.state.roster.some(p=>p.id===id),cut));
    await resume();await b('揭晓本轮报价').waitFor();assert.ok(!await b('下一步').isEnabled());
    const pending=await page.evaluate(async()=>{const st=await import('/js/state.js');return st.exportSaveData();});
    // 实际备份校验 + 导入；随后从游戏首页续局，不靠测试对象手拼快照。
    await page.evaluate(async data=>{const st=await import('/js/state.js'),p=st.parseSaveExport(JSON.stringify(data));
      if(!p.ok||!st.importSaveData(p.payload).ok)throw Error('backup import');},pending);
    await resume();await press(b('揭晓本轮报价'));await page.locator('.summer-receipt').waitFor();
    assert.match(await page.locator('.summer-receipt').innerText(),/布鲁克斯被其他队签走/);
    assert.equal(await page.locator('[data-bid-player="fa1-0"]').count(),0);
    await press(b('本轮不报价'));await press(b('跳过并揭晓'));
    await resume();assert.equal(await page.locator('.summer-receipt').count(),2);
    assert.match(await page.locator('.summer-bids').innerText(),/本季竞争市场已结束/);
    assert.ok(await page.evaluate(id=>APP.state.roster.some(p=>p.id===id),cut));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);console.log('✓ Chromium '+width+'×'+height+': 首页继续→报价与取消→锁定→刷新、备份导入→落选未裁员且错失保底→第二轮跳过→普通补位恢复。');
    await ctx.close();
  }
} finally {await browser.close();}
