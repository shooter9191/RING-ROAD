// 可选的真实浏览器验收，不给游戏加依赖。先在本机启动游戏的源码或 dist 静态预览，
// 把 TEST_ORIGIN 设为该回环地址；外部 Playwright/Chromium 可通过两个环境变量指定。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { marketFixture } from './pick-value-and-free-market-check.mjs';

const origin = new URL(process.env.TEST_ORIGIN || 'http://127.0.0.1:5178').origin;
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname), '只测本机预览');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.QA_SCREEN_DIR;
if (output) await mkdir(output, { recursive:true });
const browser = await chromium.launch({ headless:true, executablePath:process.env.CHROMIUM_BIN || undefined,
  args:['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
try {
  for (const [width,height] of [[390,844],[1440,1000]]) {
    const ctx = await browser.newContext({ viewport:{width,height}, isMobile:width<500, hasTouch:width<500, locale:'zh-CN' });
    await ctx.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const shot = async name => { if (output) await page.screenshot({ path:join(output,`${name}-${width}.png`) }); };
    const fits = async selector => {
      const sizes=await page.locator(selector).evaluate(n=>[innerWidth,document.documentElement.scrollWidth,n.clientWidth,n.scrollWidth]);
      assert.ok(sizes[1]<=sizes[0]+1 && sizes[3]<=sizes[2]+1,selector+' 横向溢出 '+sizes.join('/'));
    };
    const open = async (kind, revealed=4) => {
      const f = marketFixture(kind,revealed);
      await page.goto(origin);
      await page.evaluate(async run => {
        localStorage.clear(); localStorage.setItem('r2r.nick','经营验收'); localStorage.setItem('r2r.onboarded','1');
        const { saveState } = await import('/js/state.js');
        if (!saveState(run)) throw Error('验收存档未写入');
      }, f.run);
      await page.reload(); await page.locator('[data-act="resume"]').click(); await page.locator('#screen-offseason.is-active').waitFor();
      return f;
    };
    async function openSide(side) {
      const head = page.locator('.tr-side-toggle.'+side);
      if (await head.getAttribute('aria-expanded')==='false') await head.click();
    }
    const row = (side,team) => page.locator(`.tr-pick[data-kind="${side}"][data-id="2-R1-${team}"]`);
    const target = team => page.getByRole('combobox',{name:'交易对象'}).selectOption(team);
    const goTrade = () => page.locator('.off-step').filter({hasText:'交易'}).click();
    const readPrice = async (side,team) => { await openSide(side); return row(side,team).locator('em').innerText(); };
    const projected = () => page.locator('.tr-eval-copy b').innerText();
    const submitted = () => page.getByRole('button',{name:/提交报价 · 成交后还剩/}).click();

    const { hi, lo } = await open('trade',0);
    await target(lo);
    assert.equal(await readPrice('out',hi),'1.65'); assert.equal(await readPrice('in',lo),'0.85');
    await page.locator('.off-step').filter({hasText:'选秀'}).click();
    await page.getByRole('button',{name:'跳过，直接看结果'}).click();
    await goTrade(); await target(lo);
    assert.equal(await readPrice('out',hi),'1.77'); await row('out',hi).click();
    assert.equal(await readPrice('in',lo),'0.81'); await row('in',lo).click();
    assert.equal(await projected(),'1.77'); assert.match(await page.locator('.tr-eval-copy').innerText(),/对方要价 0.85/);
    await page.locator('.tr-eval-copy').scrollIntoViewIfNeeded(); await fits('.tr-eval'); await shot('pick-quote');
    await submitted(); await target(lo);
    assert.equal(await readPrice('out',lo),'0.81'); assert.equal(await readPrice('in',hi),'1.77');
    assert.equal(await page.evaluate(()=>window.APP.state.trades.count),1);
    await open('trade',4); await target(lo); await openSide('out'); await row('out',hi).click();
    await page.getByRole('button',{name:'AI 帮我找'}).click();
    await fits('.tr-ai-pos-row');
    await page.locator('.tr-ai-pos').filter({hasText:'PF'}).click(); await page.locator('#trAiMin').fill('80');
    await page.getByRole('button',{name:'生成方案'}).click();
    const plan=page.locator('.tr-ai-plan').first();
    const pair=await plan.locator('.tr-ai-metrics b').allTextContents();
    assert.ok(pair.length>=2); await plan.getByRole('button',{name:'套用方案'}).click();
    assert.equal(await projected(),pair[0]); assert.ok((await page.locator('.tr-eval-copy').innerText()).includes('对方要价 '+pair[1]));
    await submitted(); assert.equal(await page.evaluate(()=>window.APP.state.trades.count),1);

    const f=await open('fill');
    const list=page.locator('.market-list button.market-player');
    assert.equal(await list.count(),6);
    const start=await page.evaluate(()=>JSON.stringify([window.APP.state,localStorage.getItem('r2r.save.current')]));
    await page.getByRole('button',{name:'查看全部 8 人'}).click(); assert.equal(await list.count(),8);
    await page.getByRole('button',{name:'收回到推荐'}).click(); assert.equal(await list.count(),6);
    await page.getByRole('combobox',{name:'筛选位置'}).selectOption('PG'); assert.equal(await list.count(),2);
    await page.getByRole('checkbox',{name:'只看不超帽可签'}).check();
    assert.equal(await list.count(),0);
    const cuts=page.getByRole('combobox',{name:'拟换出队员'});
    const locked=cuts.locator(`option[value="${f.run.roster[1].id}"]`);
    assert.ok(await locked.evaluate(n=>n.disabled), await cuts.innerHTML());
    await cuts.selectOption(f.run.roster[0].id);
    assert.equal(await list.count(),1); assert.match(await list.innerText(),/双能卫七号/); assert.match(await list.innerText(),/换后剩 \$0.0M/);
    assert.equal(await page.evaluate(()=>JSON.stringify([window.APP.state,localStorage.getItem('r2r.save.current')])),start);
    await page.locator('.off-fa-filters').scrollIntoViewIfNeeded(); await fits('.off-fa-filters'); await shot('fa-filter');
    await list.click();
    const modal=page.getByRole('dialog',{name:'满员签约 · 选择裁员'});
    assert.ok(await modal.getByRole('radio',{name:'选择'+f.run.roster[0].cn+'离队'}).isChecked());
    await modal.getByRole('button',{name:'取消',exact:true}).click();
    assert.equal(await page.evaluate(()=>JSON.stringify([window.APP.state,localStorage.getItem('r2r.save.current')])),start);
    await list.click(); await modal.getByRole('button',{name:'确认裁员并签约'}).click();
    assert.deepEqual(await page.evaluate(()=>[window.APP.state.cap,window.APP.state.roster.length,window.APP.state.roster.some(p=>p.id==='ops-fa-6')]),[0,8,true]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);
    console.log(`✓ ${width}×${height} 实页：揭晓前 1.65/0.85 → #2/#14 1.77/0.81 → 成交易主不改价；助手 ${pair[0]}/要价 ${pair[1]} 与交易桌一致并成交；全池副位置、$2+$5 边界、预选裁员、取消、确认都通过`);
    await ctx.close();
  }
} finally { await browser.close(); }
