/* 可选真实浏览器回归（不增加游戏依赖）：Node + Playwright。只读本地源码，拦截外网。
   CHROMIUM_EXECUTABLE=/path/to/chromium node tools/mobile-codex-navigation-check.cjs
   可选 EVIDENCE_DIR 保存截图和测量 JSON。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const out = process.env.EVIDENCE_DIR;
if (out) fs.mkdirSync(out, { recursive: true });
const mime = { '.js':'application/javascript', '.css':'text/css', '.html':'text/html', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.woff2':'font/woff2' };
const focused = (loc) => loc.evaluate(e => e === document.activeElement);

async function localPage(browser, width, height) {
  const context = await browser.newContext({ viewport:{width,height}, isMobile:width < 600, hasTouch:width < 600, deviceScaleFactor:1, locale:'zh-CN', reducedMotion:'reduce' });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    const file = path.join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({status:404, body:''});
    return route.fulfill({ path:file, contentType:mime[path.extname(file)] });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  return {context,page};
}
async function run(browser, width, height) {
  const {page:p, context} = await localPage(browser, width, height);
  try {
    const errors = []; p.on('pageerror', e => { errors.push(e.message); console.error('PAGE', e.stack); });
    const shot = async name => { if (out) await p.screenshot({path:path.join(out, width+'-'+name+'.png')}); };
    const noOverflow = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await p.goto('http://127.0.0.1/');
    await p.locator('[data-act="codex"]').click();
    const search = p.getByRole('searchbox', { name:'搜索球员姓名' });
    const clear = p.getByRole('button', { name:'清空姓名搜索' });
    const cards = p.locator('.cx-grid .cx-card');
    const positions = p.locator('.cx-row').nth(0), eras = p.locator('.cx-row').nth(1);
    await cards.first().waitFor(); assert.equal(await cards.count(), 202);
    const firstCount = await p.locator('.cx-grid .collection-face').count();
    // 从两个入口指向同一真人，大小写、中文名、筛选交集均可用。
    await positions.getByRole('button',{name:'PG',exact:true}).click();
    await eras.getByRole('button',{name:'00 年代',exact:true}).click();
    const filteredCount = await cards.count(); assert(filteredCount > 1 && filteredCount < 202);
    await search.fill('纳什'); assert.equal(await cards.count(), 1); const nash = await cards.first().getAttribute('data-player-id');
    await search.fill('nAsH'); assert.equal(await cards.count(), 1); assert.equal(await cards.first().getAttribute('data-player-id'), nash);
    await cards.first().scrollIntoViewIfNeeded();
    await cards.first().locator('.cx-name').waitFor({state:'visible'});
    await p.waitForFunction(() => /纳什/.test(document.querySelector('.cx-grid .cx-card')?.innerText || ''));
    assert.match(await cards.first().innerText(), /纳什/); await shot('search');
    await cards.first().focus(); await p.keyboard.press('Enter');
    const dialog = p.getByRole('dialog',{name:/球员详情/});
    assert.match(await dialog.locator('.pd-name').innerText(), /纳什/);
    const eraTabs = dialog.getByRole('tab');
    assert(await eraTabs.count() > 1);
    await eraTabs.first().focus(); await p.keyboard.press('ArrowRight');
    assert(await focused(eraTabs.nth(1))); assert.equal(await eraTabs.nth(1).getAttribute('aria-selected'),'true');
    const edition = await eraTabs.nth(1).innerText();
    assert(await dialog.locator('.pd-next').isDisabled()); // 只匹配一人，不能翻出当前筛选
    await p.keyboard.press('Escape'); assert(await focused(cards.first()));
    await search.fill('不存在的球员xq'); assert.equal(await cards.count(), 0); assert(await p.locator('.cx-empty').isVisible());
    await clear.click(); assert(await focused(search)); assert.equal(await cards.count(),filteredCount);
    assert.equal(await positions.getByRole('button',{name:'PG',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await eras.getByRole('button',{name:'00 年代',exact:true}).getAttribute('aria-pressed'),'true');
    // 打开当前结果的第二人；下一人、上一人、时期箭头、Esc 与 Tab 都不越过当前上下文。
    const ids = await cards.evaluateAll(ns => ns.map(n=>n.getAttribute('aria-label').split(' 球员详情')[0]));
    await cards.nth(1).focus(); await p.keyboard.press('Space');
    await dialog.locator('.pd-next').focus(); await p.keyboard.press('Enter');
    assert.equal(await dialog.locator('.pd-name').innerText(),ids[2%ids.length]);
    assert(await focused(dialog.locator('.pd-next'))); await p.keyboard.press('ArrowLeft');
    assert.equal(await dialog.locator('.pd-name').innerText(),ids[1]); assert(await focused(dialog.locator('.pd-prev')));
    await dialog.locator('.pd-close').focus(); await p.keyboard.press('Tab');
    assert(await dialog.evaluate(e=>e.contains(document.activeElement)));
    await p.keyboard.press('Escape'); assert(await focused(cards.nth(1))); assert(await noOverflow());
    await eras.getByRole('button',{name:'全部',exact:true}).click();
    await positions.getByRole('button',{name:'全部',exact:true}).click();
    await cards.last().scrollIntoViewIfNeeded();
    await cards.last().locator('.collection-face').waitFor(); // 深滚后最后一张的头像、标签也出现
    await p.getByRole('button',{name:/回标题/}).click();

    await p.locator('[data-act="mode-standard"]').click();
    await p.locator('.manager-field input').fill('本地验收'); await p.locator('.manager-field input').press('Enter');
    await p.getByRole('button',{name:/定下队名/}).click();
    await p.locator('.sp-card').first().click(); await p.getByRole('button',{name:/进入选秀/}).click();
    const hand = p.locator('.hand'), offers = hand.locator('[data-idx]'), guide = p.locator('.hand-scroll-guide');
    const n = await offers.count(); assert(n > 1);
    const dims = await hand.evaluate(e=>[e.clientWidth,e.scrollWidth]);
    if (dims[1] > dims[0] + 1) {
      await guide.waitFor(); assert.match(await guide.innerText(), new RegExp('共 '+n+' 张.*左右滑动'));
      const cdp = await context.newCDPSession(p);
      await hand.scrollIntoViewIfNeeded();
      // 真正通过 Chromium 触控输入横滑；不直接设置 scrollLeft，也不自动选人或换牌。
      for (let swipe=0;swipe<8;swipe++) {
        if ((await guide.innerText()).includes('最后一张')) break;
        const r = await hand.boundingBox(); const y=Math.round(r.y+Math.min(r.height/2,80)), x=Math.round(r.x+r.width-18);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        for(let j=1;j<=6;j++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.round(x-(r.width-34)*j/6),y}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); await p.waitForTimeout(170);
      }
      await p.waitForFunction(()=>document.querySelector('.hand-scroll-guide')?.textContent.includes('最后一张'));
      await offers.last().click(); assert.match(await p.locator('.pickbar-info strong').innerText(), new RegExp('候选 0?'+n));
      await shot('draft-end'); assert(await noOverflow());
    } else { assert(await guide.isHidden()); await shot('draft-all-visible'); }
    // 按公开报价从低到高签约八次，保证一手可签再前进，不依赖临时构造的存档。
    for(let i=0;i<8;i++){
      const order=await offers.evaluateAll(ns=>ns.map((e,j)=>[j,Number(e.querySelector('.price')?.textContent.replace(/[^0-9.]/g,''))||0]).sort((a,b)=>a[1]-b[1]).map(a=>a[0]));
      let signed=false;
      for(const j of order){await offers.nth(j).click();const b=p.getByRole('button',{name:/签下 ·/});if(await b.isEnabled()){await b.click();signed=true;break;}}
      assert(signed);
    }
    await p.getByRole('button',{name:'一键揭晓',exact:true}).click(); await p.getByRole('button',{name:'看看这支队'}).click();
    await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
    await p.getByRole('button',{name:/出征常规赛/}).click(); await p.getByRole('button',{name:'去分配'}).click();
    const training=p.locator('.lu-training'), plus=training.getByRole('button',{name:'增加进攻训练'});
    await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label') === '增加进攻训练');
    const trainingView=await training.evaluate(e=>{
      const title=e.querySelector('.sec-title').getBoundingClientRect(), first=e.querySelector('[data-training="off-plus"]').getBoundingClientRect();
      const top=document.querySelector('#screen-lineup .appbar').getBoundingClientRect().bottom, bot=document.querySelector('.lu-bar').getBoundingClientRect().top;
      return [Math.round(top),Math.round(title.top),Math.round(first.bottom),Math.round(bot)];
    });
    assert(trainingView[1]>=Math.max(0,trainingView[0])-1&&trainingView[2]<=trainingView[3]+1);
    assert.match(await training.innerText(),/还剩 6 点/); await p.keyboard.press('Enter'); assert.match(await training.innerText(),/还剩 5 点/);
    assert(await focused(plus)); assert(await noOverflow()); await shot('training');
    await p.getByRole('button',{name:/出征常规赛/}).click(); await p.getByRole('button',{name:'就这样开始'}).click();
    await p.locator('#screen-season.is-active').waitFor(); assert.deepEqual(errors,[]);
    return {width,height,initialCards:202,initialFaces:firstCount,filteredCount,nash,edition,offers:n,rail:dims,trainingView,overflow:false};
  } finally { await context.close(); }
}
(async()=>{
  const b=await chromium.launch({...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),headless:true,args:['--disable-dev-shm-usage']});
  try{const all=[]; for(const [w,h] of [[320,700],[390,844],[1440,1000]]){const r=await run(b,w,h);all.push(r);console.log('✓',JSON.stringify(r));}
    if(out)fs.writeFileSync(path.join(out,'metrics.json'),JSON.stringify(all,null,2));
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
