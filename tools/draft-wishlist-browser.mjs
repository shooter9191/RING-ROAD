// 本机已有 Playwright 与 Chromium；不请求正式服务，不引入游戏依赖。
import assert from 'node:assert/strict';
import { wishlistFixture } from './draft-wishlist-check.mjs';
import { signingPrice } from '../js/dynasty.js';
import { positionsOf } from '../js/sim/ratings.js';
const base = new URL(process.env.TEST_ORIGIN || 'http://127.0.0.1:5178').origin;
assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname));
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN || undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
  for (const [width,height] of [[320,700],[390,844],[1440,1000]]) {
    const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<500,isMobile:width<500,locale:'zh-CN'});
    await ctx.route('**/*',r=>new URL(r.request().url()).origin!==base?r.abort():new URL(r.request().url()).pathname.startsWith('/api/')?r.fulfill({status:200,json:{ok:true,entries:[]}}):r.continue());
    const page=await ctx.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);
    const press=loc=>width<500?loc.tap():loc.click();
    const f=wishlistFixture(), off=f.offseason, ai=off.draft.log[0], remain=off.rookies;
    const target=remain.slice(7).find(p=>!p.scout&&!p.realRookie);
    const other=remain.find(p=>p.id!==target.id);
    const pre=f.draftClasses[2];
    const btn=s=>page.getByRole('button',{name:s,exact:true});
    await page.goto(base); await page.evaluate(async run=>{
      localStorage.setItem('r2r.nick','愿望单验收');localStorage.setItem('r2r.onboarded','1');
      const S=await import('/js/state.js'); if(!S.saveState(run))throw Error('fixture');
    },f);
    async function resume() {await page.reload();await press(page.locator('[data-act=resume]'));await page.locator('#screen-offseason.is-active').waitFor();}
    const prep=page.locator('.dra-draft-prep > summary'), add=id=>page.locator('[data-wish="'+id+'"]');
    const watched=page.locator('.dra-watched');
    await resume(); await press(prep);await page.locator('.dra-draft-prep[open] .dra-watched').waitFor(); assert.equal(await page.locator('[data-wish]').count(),pre.length);
    await press(add(ai.playerId)); await press(add(target.id)); await press(add(other.id));
    assert.equal(await page.locator('[data-wish]:disabled').count(),pre.length-3);
    assert.ok(!(await watched.innerText()).includes('选走'));
    await resume();await press(prep);await page.locator('.dra-draft-prep[open] .dra-watched').waitFor();assert.ok((await watched.innerText()).includes(ai.cn));
    await press(btn('揭晓第 4 顺位'));await press(prep);await page.locator('.dra-draft-prep[open] .dra-watched').waitFor();assert.equal(await page.locator('[data-wish]').count(),pre.length);
    assert.ok(!(await watched.innerText()).includes('选走'));
    await press(btn('跳过，直接看结果'));await press(prep);await page.locator('.dra-draft-prep[open] .dra-watched').waitFor();assert.equal(await page.locator('[data-wish]').count(),pre.length);
    assert.ok(!(await watched.innerText()).includes('选走'));
    await press(btn('进入选秀'));await watched.waitFor();
    assert.equal(await page.locator('[data-wish]').count(),remain.length);
    assert.match(await watched.innerText(),/选走/);assert.ok((await watched.innerText()).includes(target.cn));
    assert.equal(await add(ai.playerId).count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
    await press(add(other.id));assert.ok(!(await watched.innerText()).includes(other.cn));await press(add(other.id));
    const pos=positionsOf(target)[1], max=[3,5,8,10,15,20].find(m=>m>=signingPrice(f,target,true));
    await page.getByRole('combobox',{name:'能打的位置'}).selectOption(pos);
    await page.getByRole('combobox',{name:'新秀年薪上限'}).selectOption(String(max));
    assert.deepEqual(await page.locator('[data-wish]').evaluateAll(bs=>bs.map(b=>b.dataset.wish)),
      remain.filter(p=>positionsOf(p).includes(pos)&&signingPrice(f,p,true)<=max).map(p=>p.id));
    await page.getByRole('checkbox',{name:'只看收藏'}).check();
    const targetCard=page.locator('.dra-wish-row').filter({has:add(target.id)}).locator('.draft-card');
    const old=await page.evaluate(()=>APP.state.offseason.draft.log.length);
    await press(targetCard);
    const dialog=page.getByRole('dialog',{name:'满员签约 · 选择裁员'});
    assert.equal(await dialog.getByRole('button',{name:'确认裁员并签约'}).isEnabled(),false);
    await press(dialog.getByRole('button',{name:'取消'}));
    assert.equal(await page.evaluate(()=>APP.state.offseason.draft.log.length),old);
    await press(targetCard);
    const cut=f.roster.find(p=>!p.locked);
    await dialog.getByRole('radio').first().check();await press(dialog.getByRole('button',{name:'确认裁员并签约'}));
    await resume();
    const actual=await page.evaluate(({id,cut})=>({price:APP.state.roster.find(p=>p.id===id)?.price,
      dropped:!APP.state.roster.some(p=>p.id===cut), mine:APP.state.offseason.draft.log.filter(r=>r.owner==='me'&&r.playerId===id).length}),{id:target.id,cut:cut.id});
    assert.deepEqual(actual,{price:signingPrice(f,target,true),dropped:true,mine:1});assert.deepEqual(errors,[]);
    console.log(`✓ Chromium ${width}×${height}: ${pre.length} 名选前候选 → ${remain.length} 名剩余，三人收藏与刷新、签后揭晓、双位置/薪资、满员取消及实际签约剩余第 ${remain.indexOf(target)+1} 人`);
    await ctx.close();
  }
} finally {await browser.close();}
