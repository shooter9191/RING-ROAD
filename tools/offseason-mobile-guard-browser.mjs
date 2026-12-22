// 仅测试本机的源码或 dist（不依赖正式站，不给游戏增加 Playwright 依赖）。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { marketFixture } from './pick-value-and-free-market-check.mjs';

const base=new URL(process.env.TEST_ORIGIN || 'http://127.0.0.1:5178').origin;
assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname));
const { chromium }=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output=process.env.QA_SCREEN_DIR;
if(output) await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN || undefined,
  args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
try {
  for(const [width,height] of [[320,568],[390,844],[1440,1000]]){
    const mobile=width<500;
    const ctx=await browser.newContext({viewport:{width,height},hasTouch:mobile,isMobile:mobile,locale:'zh-CN'});
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    const page=await ctx.newPage();page.setDefaultTimeout(7000);
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    const press=target=>mobile ? target.tap() : target.click();
    const shot=async name=>{if(output) await page.screenshot({path:join(output,name+'-'+width+'.png'),animations:'disabled'});};
    const snap=()=>page.evaluate(()=>JSON.stringify([APP.state,Object.keys(localStorage).filter(k=>k.startsWith('r2r.save')).sort().map(k=>[k,localStorage.getItem(k)])]));
    async function open(step,revealed=4,holdings='all'){
      const f=marketFixture('trade',revealed), r=f.run;
      r.offseason.step=step;
      if(holdings!=='all'){
        for(const p of r.league.picks) if(p.year===2 && p.owner==='me' && (holdings==='future' || p.id!=='2-R1-me')) p.owner=f.lo;
        r.offseason.picksLeft=8; // 旧缓存不能让「已经卖出本届签」的球队多确认一次。
      }
      await page.goto(base);
      await page.evaluate(async data=>{
        localStorage.clear();localStorage.setItem('r2r.nick','经营验收');localStorage.setItem('r2r.onboarded','1');
        const {saveState}=await import('/js/state.js');if(!saveState(data))throw Error('本地夹具写入失败');
      },r);
      await page.reload();await press(page.locator('[data-act=resume]'));
      await page.locator('#screen-offseason.is-active[data-step="'+step+'"]').waitFor();return f;
    }
    const centerHit=loc=>loc.evaluate(n=>{const r=n.getBoundingClientRect();
      return r.width>=44 && r.height>=44 && n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
    const side=async kind=>{const key=page.locator('.tr-side-toggle.'+kind); if(await key.getAttribute('aria-expanded')==='false') await press(key);};
    const f=await open('trade');
    const quote=page.locator('.off-trade-dock .tr-quote-bar'), look=quote.getByRole('button',{name:'看报价'});
    const next=page.locator('.off-bar').getByRole('button',{name:'下一步'});
    const evalBox=page.locator('#trade-quote-evaluation');
    assert.equal(await page.locator('#screen-offseason .tr-quote-bar').count(),1);
    assert.equal(await quote.isVisible(),mobile);
    if(mobile) assert.match(await quote.innerText(),/先选双方筹码/);
    await page.getByRole('combobox',{name:'交易对象'}).selectOption(f.lo);
    const row=(kind,orig)=>page.locator(`.tr-pick[data-kind="${kind}"][data-id="2-R1-${orig}"]`);
    await side('out');await press(row('out',f.hi));await side('in');await press(row('in',f.lo));
    if(mobile){
      assert.ok(await centerHit(look) && await centerHit(next),'报价及下一步必须各自命中，且触控区至少 44px');
      const rect=await look.boundingBox(), other=await next.boundingBox();
      assert.ok(rect.x+rect.width<=other.x || other.x+other.width<=rect.x,'两个底栏按钮不能重叠');
      assert.match(await quote.innerText(),/报价可成交，尚未提交/);
      await shot('trade-dock');const initial=await snap();
      // 指定这些屏幕坐标，而非 JS click，真正让浏览器选择最上层的触控目标。
      await page.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
      await page.waitForFunction(()=>document.activeElement?.id==='trade-quote-evaluation');
      assert.equal(await snap(),initial,'仅定位不扣次数或改存档');
      const geometry=await evalBox.evaluate(n=>[n.getBoundingClientRect().top,document.querySelector('#screen-offseason .appbar').getBoundingClientRect().bottom,innerHeight]);
      assert.ok(geometry[0]>=geometry[1]-1 && geometry[0]<geometry[2]*.6,'报价定位不得被页头挡住 '+geometry);
      assert.equal(await page.locator('.off-step.is-now').innerText(),'交易');
      assert.equal(await row('in',f.lo).getAttribute('aria-pressed'),'true');
      assert.equal(await row('out',f.hi).getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.tr-side-toggle.in').getAttribute('aria-expanded'),'true');
    }
    await press(evalBox.getByRole('button',{name:/提交报价 · 成交后还剩/}));
    assert.equal(await page.evaluate(()=>APP.state.trades.count),1);
    await press(next); await page.locator('#screen-offseason[data-step=ready]').waitFor();
    assert.match(await page.locator('.off-bar-info').innerText(),/3 枚选秀签未用/);

    await open('ready',0);
    const before=await snap(), start=page.getByRole('button',{name:'开始第 2 季'});
    const dialog=page.getByRole('dialog',{name:'本届还有 3 枚签未用'});
    await press(start);await dialog.waitFor();
    assert.ok(!(await dialog.innerText()).match(/顺位|状元|原属/),'确认不提前泄露抽签顺位');
    assert.equal(await snap(),before);
    await shot('unused-picks');await press(dialog.getByRole('button',{name:'取消'}));assert.equal(await snap(),before);
    await press(start);await press(dialog.getByRole('button',{name:'返回选秀'}));
    await page.locator('#screen-offseason[data-step=draft] .lotto-actions').waitFor();
    assert.equal(await snap(),before,'返回选秀也不写档、不推进选秀、不动资产');
    // 回去确实可以继续选；主动跳过乐透属于用户接下来的独立选择。
    await press(page.getByRole('button',{name:'跳过，直接看结果'}));
    assert.equal(await page.evaluate(()=>APP.state.offseason.draft.lotteryNight.revealed),4);
    await press(page.getByRole('button',{name:'进入选秀'}));await page.locator('button.draft-card').first().waitFor();
    await press(page.locator('.off-step').filter({hasText:'开赛'}));
    await press(start);
    const confirm=dialog.getByRole('button',{name:'放弃本届 3 签并开赛'});
    const live=await confirm.elementHandle();
    const future=await page.evaluate(()=>APP.state.league.picks.filter(p=>p.year===3&&p.owner==='me').map(p=>p.id).sort());
    await press(confirm);await page.locator('#screen-season.is-active').waitFor();
    await live.evaluate(n=>n.click()); // 模拟已排队的迟到第二次回调，不能再开一季。
    const result=await page.evaluate(()=>[APP.state.seasonNo,APP.state.roster.length,APP.state.league.picks.some(p=>p.year===2),
      APP.state.league.picks.filter(p=>p.year===3&&p.owner==='me').map(p=>p.id).sort()]);
    assert.deepEqual(result,[2,8,false,future]);
    const one=await open('ready',4,'last'), earlier=await snap();
    await press(start);await press(page.getByRole('dialog',{name:'本届还有 1 枚签未用'}).getByRole('button',{name:'返回选秀'}));
    await page.locator('#screen-offseason[data-step=draft] button.draft-card').first().waitFor();
    assert.equal(await snap(),earlier,'已揭晓的返回页面也不能修改持签、工资或保存正文');
    await press(page.locator('button.draft-card .dc-top').first());
    const cut=page.getByRole('dialog',{name:'满员签约 · 选择裁员'});
    await cut.getByRole('radio',{name:'选择'+one.run.roster[0].cn+'离队'}).check();
    await press(cut.getByRole('button',{name:'确认裁员并签约'}));
    assert.equal(await page.evaluate(()=>APP.state.offseason.draft.log.filter(x=>x.owner==='me').length),1);
    await press(page.locator('.off-step').filter({hasText:'开赛'}));await press(start);
    await page.locator('#screen-season.is-active').waitFor();
    assert.equal(await page.getByRole('dialog').count(),0,'选完最后一签，直接开季');
    await open('ready',4,'future');assert.doesNotMatch(await page.locator('.off-bar-info').innerText(),/签未用/);
    await press(start);await page.locator('#screen-season.is-active').waitFor();
    assert.equal(await page.getByRole('dialog').count(),0);assert.equal(await page.evaluate(()=>APP.state.seasonNo),2);
    assert.deepEqual(errors,[]);console.log('✓ '+width+'×'+height+
      (mobile?' 真实触控：看报价与下一步独立，聚焦、筹码/页签不丢；':' 桌面：不额外出现报价底栏；')+
      '实际成交一次；取消/返回选秀不改内存或存档，主动弃3签只开一季并保留远签，无本届签直接开赛');
    await ctx.close();
  }
}finally{await browser.close();}
