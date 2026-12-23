// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/edition-compare-browser.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const url=new URL(process.env.LOCAL_GAME||'http://127.0.0.1:5178');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
  for (const [width,height] of [[320,700],[390,844],[1440,1000]]) {
    const ctx=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin!==url.origin?r.abort():u.pathname.startsWith('/api/')?r.fulfill({json:{entries:[],top:[],records:[]}}):r.continue();});
    const p=await ctx.newPage();p.setDefaultTimeout(10000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(url.href);await p.locator('[data-act=codex]').click();
    const box=p.getByRole('searchbox',{name:'搜索球员姓名'});
    const open=async(en)=>{await box.fill(en);const c=p.locator('.cx-grid .cx-card').first();await c.click();
      const d=p.locator('.pd-compare');await d.locator('summary').click();await d.getByRole('table').waitFor();return d;};
    const draw=async(d,label)=>d.locator('tr').filter({has:p.getByRole('rowheader',{name:label,exact:true})}).locator('td').allInnerTexts();
    let d=await open('LeBron James');
    // 资料与标价有史实/游戏语义区别。首开比较默认在当前选定版本与另一时期之间。
    assert.deepEqual(await draw(d,'场均得分'),['28.4','26.8']);
    assert.deepEqual(await draw(d,'卡面身价'),['$34M','$34.5M']);
    const left=d.getByLabel('时期 A'),right=d.getByLabel('时期 B');
    await right.selectOption({label:'湖人 20'});assert.deepEqual(await draw(d,'场均助攻'),['7.2','10.2']);
    await left.selectOption({label:'湖人 20'});assert.equal(await right.inputValue(),'0');
    await right.focus();await p.keyboard.press('ArrowDown');assert.match(await p.locator('.pd-name').innerText(),/詹姆斯/);
    assert.deepEqual(await draw(d,'场均得分'),['25.3','26.8']);
    for(const e of [p.locator('.pd-panel'),d,d.locator('table')])assert.ok(await e.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await p.keyboard.press('Escape');await p.waitForFunction(()=>!document.querySelector('.pd-panel'));
    d=await open('Kevin Durant');await d.getByLabel('时期 B').selectOption({label:'暮年（推演）'});
    assert.deepEqual((await draw(d,'场均得分')).slice(1),['无记录']);assert.equal((await draw(d,'资料'))[1],'无可核实来源');assert.equal((await draw(d,'卡片类型'))[1],'推演卡');await p.keyboard.press('Escape');
    d=await open('Bill Russell');assert.equal((await draw(d,'场均抢断'))[0],'未统计');assert.equal((await draw(d,'场均盖帽'))[0],'未统计');
    await p.keyboard.press('Escape');assert.deepEqual(errors,[]);await ctx.close();
    console.log(width+'×'+height+'：从图鉴搜索并比较骑士09、热火13及湖人20；切换/交换，杜兰特未核实、拉塞尔未统计显示正确。');
  }
}finally {await browser.close();}
