// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/pledge-receipt-browser.mjs
// 可选本地 Playwright 验收；不安装游戏依赖，不连接生产站/榜单。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const shots = process.env.PLEDGE_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, headless: true });
try {
  for (const [width,height] of [[1440,1000],[390,844]]) {
    const ctx = await browser.newContext({ viewport:{width,height}, isMobile:width<500, hasTouch:width<500, reducedMotion:'reduce' });
    const errors=[], posts=[];
    await ctx.route('**/*', r => {
      const u=new URL(r.request().url());
      if (u.origin !== url.origin) return r.abort();
      if (u.pathname.startsWith('/api/')) {
        if (r.request().method() !== 'GET') posts.push(u.pathname);
        return r.fulfill({status:200,json:{ok:true,entries:[],top:[],id:'test',rank:1}});
      }
      return r.continue();
    });
    const pg=await ctx.newPage(); pg.on('pageerror',e=>errors.push(String(e))); pg.setDefaultTimeout(9000);
    const button=name=>pg.getByRole('button',{name,exact:true});
    const active=sel=>pg.locator('.screen.is-active '+sel);
    const resume=async()=>{ await pg.reload(); await pg.locator('[data-act="resume"]').click(); };
    const screenshot=async name=>{ if (shots) await pg.screenshot({path:resolve(shots,`${width}-${name}.png`)}); };
    const layout=async loc=>{
      const dims=await loc.evaluate(n=>[document.documentElement.scrollWidth-innerWidth,n.scrollWidth-n.clientWidth,
        [...n.querySelectorAll('select,summary,button,dd')].filter(e=>e.getBoundingClientRect().height>0).some(e=>{
          const r=e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth+1;
        })]);
      assert.ok(dims[0]<=1 && dims[1]<=1 && !dims[2],`${width}px 横溢: ${dims}`);
    };
    const openBook=async loc=>{ if (!(await loc.evaluate(n=>n.open))) await loc.locator(':scope > summary').click(); };
    const fullTickets=async loc=>{
      await openBook(loc);
      const tickets=loc.locator('.signing-ticket'); assert.equal(await tickets.count(),8);
      const text=[];
      for (const ticket of await tickets.all()) { await openBook(ticket); text.push(await ticket.innerText()); }
      await layout(loc); return text;
    };
    await pg.goto(url.href); await pg.waitForFunction(()=>!!window.APP);
    await pg.evaluate(async()=>{
      const {newRun,dealHand,saveState}=await import('/js/state.js');
      const {ALL_PLAYERS}=await import('/js/data/player-editions.js');
      const {saveNick}=await import('/js/ui/player.js'); saveNick('建队验收');
      const r=newRun({seed:3}); r.phase='draft'; r.system='twin-towers'; dealHand(r,ALL_PLAYERS); if(!saveState(r)) throw Error('种子档保存失败');
    });
    await resume(); const idx=3;
    await active('.hand .bcard').nth(idx).click();
    const before=await pg.evaluate(()=>structuredClone(APP.state.draft.hand[3]));
    assert.equal(before.clue,'60 年代'); assert.equal(before.clueTruth,'#12');
    assert.equal(await active('.signing-book').count(),0);
    await pg.getByRole('button',{name:/核实线索.*消耗/}).click();
    assert.match(await active('.clue-result').innerText(),/识破烟雾弹/);
    const expected=[], otherIds=new Set();
    for(let i=0;i<8;i++){
      const k=i ? 0 : idx;
      if(i===3) { await resume(); assert.equal(await pg.evaluate(()=>APP.state.draft.idx),3); }
      await active('.hand .bcard').nth(k).click();
      const data=await pg.evaluate(async k=>{
        const {playerName,ALL_PLAYERS}=await import('/js/data/player-editions.js');
        const r=APP.state,c=r.draft.hand[k],p=ALL_PLAYERS.find(p=>p.id===c.pid);
        return {id:p.id,name:playerName(p),cn:p.cn,scout:c.scout,after:r.cap-c.price,price:c.price,others:r.draft.hand.filter((_,i)=>i!==k).map(x=>x.pid)};
      },k); expected.push(data); data.others.forEach(x=>otherIds.add(x));
      assert.equal(await active('.signing-ticket').count(),0);
      assert.equal(await active('.hand .name').filter({hasText:data.cn}).count(),0);
      await pg.getByRole('button',{name:/^签下 · /}).click();
    }
    const reveal=active('.reveal'), book=reveal.locator('.signing-book');
    await reveal.waitFor(); assert.equal(await reveal.locator('.signing-ticket').count(),0);
    assert.equal(await reveal.locator('.rc-face').count(),0);
    const signedIds=await pg.evaluate(()=>APP.state.draft.used.map(c=>c.pid));
    const show=async round=>reveal.locator('.rc').nth(round-1).click();
    await show(3); assert.deepEqual(await reveal.locator('.signing-ticket').evaluateAll(ns=>ns.map(n=>n.dataset.round)), ['3']);
    await button('揭晓下一张').click(); assert.equal(await reveal.locator('.rc-face').count(),2);
    for(let i=0;i<6;i++) await button('揭晓下一张').click();
    const one=await fullTickets(book); assert.match(one[0],/60 年代/); assert.match(one[0],/识破烟雾弹/);
    assert.match(one[0],/#12/); assert.match(one[0],/组织 95–99/); assert.match(one[0],/签约价\n\$22.5M/); assert.match(one[0],/签后预算\n\$117.5M/);
    for(let i=0;i<8;i++) {
      assert.ok(one[i].includes(expected[i].name)); assert.ok(one[i].includes(`$${expected[i].after.toFixed(1)}M`));
      assert.equal(signedIds[i],expected[i].id);
    }
    const actualTicketIds=await pg.evaluate(async()=>{const {signedReceipts}=await import('/js/sim/signing-receipts.js');return signedReceipts(APP.state).map(t=>t.pid)});
    for(const id of otherIds) if(!signedIds.includes(id)) assert.ok(!actualTicketIds.includes(id));
    await book.locator('.signing-ticket').first().scrollIntoViewIfNeeded(); await screenshot('signed-ticket');
    await resume(); await active('.reveal').waitFor(); await button('一键揭晓').click();
    assert.deepEqual(await fullTickets(book),one);
    await button('看看这支队').click(); const archiveBook=active('.lu-side .signing-book'); assert.deepEqual(await fullTickets(archiveBook),one);
    // 保留正常存档的快照，后面另造旧档验证降级，不写本机其它档。
    const legacy=await pg.evaluate(()=>structuredClone(APP.state));
    await button('出征常规赛').click(); await button('就这样开始').click();
    const form=active('.pledge-form'); await form.locator('summary').click();
    assert.match(await form.innerText(),/截止第 3 季（含）/);
    await layout(active('.pledge-book')); await screenshot('sign-pledge');
    await button('签下这份承诺').click(); assert.match(await active('.pledge-book').innerText(),/履行中/);
    await resume(); assert.match(await active('.pledge-book').innerText(),/截止第 3 季/);
    assert.equal(await active('.pledge-form').count(),0);
    assert.equal(await pg.evaluate(()=>APP.state.pledges.length),1);
    assert.deepEqual(posts,[]);
    // 常规赛手记→进入真实休赛期→实际点击开第二季；固定年轻名单防退役干扰此用例。
    await pg.evaluate(async()=>{
      const {runOffseason}=await import('/js/dynasty.js');const {simulateStandings,saveState}=await import('/js/state.js');
      const r=APP.state; for(const p of r.roster){p.age=22;p.contract=4;}
      r.season.standings=simulateStandings(r); runOffseason(r);r.offseason.step='ready';saveState(r);APP.go('offseason');
    });
    await button('开始第 2 季').click(); assert.equal(await pg.evaluate(()=>APP.state.seasonNo),2);
    assert.match(await active('.pledge-book').innerText(),/履行中/);
    await pg.evaluate(async()=>{const {saveState}=await import('/js/state.js');const r=APP.state;r.champion=true;r.phase='result';saveState(r);APP.go('result')});
    assert.match(await active('.pledge-book').innerText(),/第 2 季 · 在队随队夺冠/);
    await resume(); assert.match(await active('.pledge-book').innerText(),/已兑现/);

    // 独立新秀存档：本队在真正的选秀签上选人，S2 签约，期限应为 S3。
    await pg.evaluate(async()=>{
      const {newRun,autoLineup,buildSchedule,simulateStandings,saveState}=await import('/js/state.js');
      const {initLeague,runOffseason,signPlayer,startNextSeason}=await import('/js/dynasty.js');
      const {POOL}=await import('/js/data/players.js');const r=newRun({seed:424242});r.system='twin-towers';r.phase='season';
      r.roster=POOL.slice(0,8).map((p,i)=>({...structuredClone(p),slotIndex:i,pickRound:i+1,age:22,price:9,contract:4}));
      autoLineup(r);initLeague(r);buildSchedule(r);r.season.standings=simulateStandings(r);
      for(const a of r.league.picks) if(a.year===2) a.owner='me';
      const off=runOffseason(r);const got=signPlayer(r,off.rookies[0],{rookie:true,cutId:r.roster.at(-1).id,overCap:true});
      if(!got.ok)throw Error(got.msg);startNextSeason(r);if(!saveState(r))throw Error('新秀档未保存');APP.state=r;APP.go('season');
    });
    await form.locator('summary').click(); await pg.getByLabel('承诺类型').selectOption('rookie');
    assert.equal(await pg.getByLabel('承诺球员').locator('option').count(),1);
    assert.match(await form.innerText(),/截止第 3 季（含）/); await button('签下这份承诺').click();
    await resume();assert.match(await active('.pledge-book').innerText(),/把新秀练成得分手/);
    // 四位队友得分更高；季后赛补 300 分不洗成前三。再实际点「提前结束」查未完成手记。
    await pg.evaluate(async()=>{
      const {freezeRegularAwards,runOffseason}=await import('/js/dynasty.js');const {simulateStandings,saveState}=await import('/js/state.js');
      const r=APP.state,n=r.season.games.length;const pts=[100,90,80,1,2,3,4,79,88];const total=pts.reduce((a,b)=>a+b);
      r.season.games.forEach((g,i)=>{const us=Math.floor(total/n)+(i<total%n);g.result={us,them:us+1,win:false}});
      r.season.idx=n;r.season.record={w:0,l:n};r.stats.team={games:n,pts:total,opp:total+n};
      r.stats.players=Object.fromEntries(pts.map((pts,i)=>[r.roster[i]?.id||'departed-teammate',{pts,gp:n}]));
      freezeRegularAwards(r);r.stats.team.games++;r.stats.players[r.pledges[0].pid].pts+=300;
      r.season.standings=simulateStandings(r);runOffseason(r);r.offseason.step='ready';saveState(r);APP.go('offseason');
    });
    assert.match(await active('.pledge-book').innerText(),/79 分 · 队内第 5 名/);
    await button('提前结束王朝').click(); await button('确认收官').click();
    assert.match(await active('.pledge-book').innerText(),/王朝收官，承诺未完成/);await layout(active('.pledge-book'));
    await active('.pledge-book').scrollIntoViewIfNeeded();await screenshot('end-pledge');

    await pg.evaluate(async r=>{
      const {saveState}=await import('/js/state.js');
      delete r.slotId;delete r.saveInstanceId;delete r.saveRevision;
      for(const c of r.draft.used){delete c.receipt;delete c.clueBeforeCheck;}
      delete r.draft.used[0].scout;r.revealDone=false;r.phase='lineup';
      if(!saveState(r))throw Error('旧档准备失败');APP.state=r;APP.go('lineup');
    },legacy);
    await button('一键揭晓').click(); const oldTexts=await fullTickets(book);
    assert.match(oldTexts[0],/球探区间\n未留档/);assert.match(oldTexts[0],/原消息\n未留档/);
    assert.ok(!oldTexts[0].includes('60 年代'));assert.match(oldTexts[0],/签后预算\n未留档/);
    assert.match(oldTexts[0],/签字时线索\n#12/);
    await pg.evaluate(()=>{APP.state.draft.used=[];APP.go('lineup');});
    await button('一键揭晓').click(); await openBook(book);
    assert.match(await book.innerText(),/签约小票 · 未留档/);
    assert.equal(await book.locator('.signing-ticket').count(),0);
    assert.deepEqual(errors,[]);
    console.log(`✓ Chromium ${width}×${height}：真实八签/纠假/中途读档，逐张=一键=阵容归档、旧档不编；双承诺签字、换季兑现/提前收官、季后赛隔离、无横溢`);
    await ctx.close();
  }
} finally { await browser.close(); }
