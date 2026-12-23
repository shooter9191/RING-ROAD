// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/final-whistle-browser.mjs
// 真浏览器 + 假联网榜单。只允许访问 localhost；不借页面私有方法补记比赛。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5178');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(root.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const checkScreen=(p,id)=>p.waitForFunction(s=>window.APP?.screen===s,id);
async function setup(width,height,{reduce=false,playoff=false}={}) {
  const c=await browser.newContext({viewport:{width,height},isMobile:width<700,hasTouch:width<700,reducedMotion:reduce?'reduce':'no-preference'});
  await c.addInitScript(()=>localStorage.setItem('r2r.api',location.origin));
  const errors=[],posts=[];let opponent={};
  await c.route('**/*',r=>{
    const u=new URL(r.request().url());if(u.origin!==root.origin)return r.abort();
    if(u.pathname.startsWith('/api/')){
      if(r.request().method()!=='GET')posts.push(u.pathname);
      return r.fulfill({json:{ok:true,top:u.pathname.endsWith('teams')?[opponent]:[],records:[],entries:[]}});
    }
    return r.continue();
  });
  const p=await c.newPage();p.setDefaultTimeout(12500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(new URL('/?clutch=1',root).href);await p.waitForFunction(()=>!!window.APP);
  opponent=await p.evaluate(async playoff=>{
    const st=await import('/js/state.js'),{POOL}=await import('/js/data/players.js'),{initLeague,seedContracts}=await import('/js/dynasty.js');
    const {saveNick}=await import('/js/ui/player.js'); saveNick('临场验收');
    const r=st.newRun({seed:96653});r.phase=playoff?'playoffs':'season';r.revealDone=true;r.system='twin-towers';
    r.roster=POOL.slice(0,8).map((v,i)=>({...structuredClone(v),age:23,price:12,slotIndex:i}));
    st.autoLineup(r);initLeague(r);seedContracts(r);st.buildSchedule(r);r.phase=playoff?'playoffs':'season';
    r.season.goal={id:'wins'};r.roster.at(-1).injury=2;
    r.savedLineups=[{seasonNo:7,paper:77,w:6,l:4,players:POOL.slice(0,8).map((v,i)=>({...structuredClone(v),cn:'典藏球员'+i,id:'archive'+i}))}];
    if(playoff){
      r.bracket={round:2,champion:null,rounds:[{series:[],bestOf:5},{series:[],bestOf:5},
        {name:'总决赛',bestOf:7,series:[{a:'me',b:r.season.games[0].oppId,seedA:1,seedB:2,w:{a:3,b:3},done:false}]}]};
    }
    if(!st.saveState(r))throw Error('fixture not saved');
    window.whistleWrites=[];
    const put=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(String(k).startsWith(st.SAVE_KEY) && window.__GAME__?.stage==='final'){
        if(window.denyWhistle)throw new DOMException('test quota','QuotaExceededError');
        const out=put.call(this,k,v);
        window.whistleWrites.push({replay:!!document.querySelector('.pc-card'),final:!!document.querySelector('.panel-card.final')});
        return out;
      }
      return put.call(this,k,v);
    };
    APP.state=r;APP.go(playoff?'bracket':'season');
    return {id:'local-opponent',name:'本地挑战队',paper:85,players:POOL.slice(10,18).map(p=>({cn:p.cn,pos:p.pos,num:p.num,r:p.r,overall:p.overall}))};
  },playoff);
  return {p,c,errors,posts, close:async()=>{assert.deepEqual(errors,[]);await c.close();}};
}
async function disk(p) {
  return p.evaluate(async()=>{
    const {loadState}=await import('/js/state.js');const r=loadState();
    return {id:r.slotId,name:r.team.name,rev:r.saveRevision,idx:r.season.idx,record:r.season.record,first:r.season.games[0].result,
      games:r.stats.team?.games??0,stats:[r.stats.wins,r.stats.losses],injury:r.roster.at(-1).injury,logs:r.season.gameLog?.length||0,
      recaps:r.gameRecaps||[],bracket:r.bracket,phase:r.phase,champion:r.champion,eliminated:r.eliminated};
  });
}
const bookOnly=({rev,...r})=>r;
async function live(p,{playoff=false,inspectExit=false}={}) {
  // 走公开的赛程按钮；固定的 ?clutch=1 只省去前三节，最终仍是实际出手和真正的结算器。
  const start=playoff?p.getByRole('button',{name:/打第 7 场/}):p.locator('.ng-actions .btn-primary').first();
  await start.click();
  if(inspectExit){
    await p.locator('.clutch-card').first().waitFor();
    await p.locator('.screen.is-active .appbar').getByRole('button',{name:'退出',exact:true}).click();
    assert.ok((await p.locator('#modalRoot').innerText()).includes('终场前退出，这场要重打'));
    assert.equal((await disk(p)).idx,0);await button(p,'继续观看').click();
  }
  await p.locator('.clutch-card').last().click();await button(p,'执行关键战术').click();await button(p,'跳过本节').click();
}
function assertSaved(a){
  assert.equal(a.idx,1);assert.equal(a.games,1);assert.equal(a.recaps.length,1);assert.equal(a.logs,1);
  assert.equal(a.injury,1);assert.equal(a.record.w+a.record.l,1);assert.equal(a.stats[0]+a.stats[1],1);
  assert.equal(a.recaps[0].us,a.first.us);assert.equal(a.recaps[0].them,a.first.them);assert.ok(a.recaps[0].finalAttempt?.player?.cn);
}
async function report(p,shot,{reduce=false}={}){
  const r=button(p,'重看最后一球');await r.waitFor();
  const before=await disk(p);
  for(let i=0;i<2;i++){
    await r.click();
    const card=p.locator(reduce?'#modalRoot .last-shot-still':'.pc-card');
    await card.waitFor();const words=await card.innerText();assert.ok(words.includes(shot.player.cn),words);
    const clock=Math.ceil(shot.clock);assert.ok(words.includes(Math.floor(clock/60)+':'+String(clock%60).padStart(2,'0')),words);
    if(reduce){
      assert.ok(words.includes(shot.kind==='make'?'命中':'未中'),words);
      assert.ok(words.includes(shot.score.us+'–'+shot.score.them),words);
      assert.equal(await card.locator('canvas').count(),0);
    } else assert.ok(words.includes(shot.kind==='make'?'命中':shot.blocked?'被盖':'不中'),words);
    const overflow=await card.evaluate(n=>n.scrollWidth-n.clientWidth);assert.ok(overflow<=1,'replay overflow '+overflow);
    await button(p,reduce?'看完了':'跳过').click();await card.waitFor({state:'detached'});
    assert.deepEqual(await disk(p),before,'单纯重看不能写盘、重掷、消耗任何赛季资源');
  }
}
async function resume(p){await p.reload();await p.locator('[data-act="resume"]').click();}
try {
  for(const [w,h,reduce] of [[390,844,false],[360,740,true],[1440,1000,false]]){
    const {p,c,close}=await setup(w,h,{reduce});
    await live(p,{inspectExit:w===1440});await p.waitForFunction(()=>window.__GAME__?.stage==='final');
    const a=await disk(p);assertSaved(a);
    const writes=await p.evaluate(()=>window.whistleWrites);
    assert.ok(writes.length && !writes[0].replay && !writes[0].final,'首个终场持久化早于动画与终场面板');
    if(w===390){
      await p.locator('.pc-card').waitFor({timeout:30000}).catch(async e=>{ console.error(await p.evaluate(()=>({stage:__GAME__.stage,panel:document.querySelector('#gamePanel')?.innerText,err:document.querySelector('#jsErr')?.innerText,modal:document.querySelector('#modalRoot')?.innerText,skip:document.querySelector('.cp-ctl')?.innerText}))); throw e; });
      const client=await c.newCDPSession(p);await client.send('Page.setWebLifecycleState',{state:'frozen'});
      await client.send('Page.setWebLifecycleState',{state:'active'});await client.detach();
      assert.deepEqual(await disk(p),a,'真实浏览器 freeze/restore 不丢已记场次');
      await resume(p);await checkScreen(p,'season');assert.deepEqual(bookOnly(await disk(p)),bookOnly(a),'动画内重载不重算');
      // 恢复赛季后可能有真实号外或首败提示。像玩家一样读完，再导航到战报。
      const flash=p.locator('#modalRoot .modal:has(.news-flash)').getByRole('button',{name:'知道了',exact:true});
      if(await flash.isVisible())await flash.click();
      const later=button(p,'先不发了');if(await later.isVisible())await later.click();
      await p.evaluate(id=>APP.go('social',{tab:'game-recaps',recapId:id}),a.recaps[0].id);
      await report(p,a.recaps[0].finalAttempt);
    }else{
      if(!reduce){await p.locator('.pc-card').waitFor();await button(p,'跳过').click();}
      const panel=p.locator('.panel-card.final');await panel.waitFor();
      assert.ok((await panel.innerText()).includes('本场比分与战报已保存'));
      if(reduce){
        assert.ok((await panel.locator('.last-shot-still').innerText()).includes(a.recaps[0].finalAttempt.player.cn));
        assert.equal(await p.locator('.pc-canvas').count(),0);
        await resume(p);await checkScreen(p,'season');assert.deepEqual(bookOnly(await disk(p)),bookOnly(a),'终场页刷新');
      }else{
        await p.locator('.screen.is-active .appbar').getByRole('button',{name:'退出',exact:true}).click();
        assert.ok((await p.locator('#modalRoot').innerText()).includes('本场比分与战报已保存，离开不会重打'));
        await button(p,'继续观看').click();
        await button(p,'看完整战报').click();await report(p,a.recaps[0].finalAttempt);
        await button(p,'回到赛季').click();await checkScreen(p,'season');
        assert.deepEqual(bookOnly(await disk(p)),bookOnly(a),'继续与回战报不重复结算');
      }
    }
    await close();console.log('✓ '+w+'×'+h+' 终场哨先于回放，真实刷新/后台或完整战报、重看不重复');
  }

  // 减少动态时「看最后一球」不可直接消失，比分指向该次出手而非终场罚球。
  {
    const {p,close}=await setup(360,740,{reduce:true});
    await button(p,'快速模拟').click();await p.locator('.hl').waitFor();
    const a=await disk(p);assertSaved(a);
    await button(p,'看最后一球').click();const still=p.locator('#modalRoot .last-shot-still');await still.waitFor();
    const s=a.recaps[0].finalAttempt;const text=await still.innerText();
    assert.ok(text.includes(s.player.cn)&&text.includes(s.kind==='make'?'命中':'未中'));
    assert.equal(await p.locator('.pc-canvas').count(),0);
    await button(p,'看完了').click();await checkScreen(p,'season');
    await p.evaluate(id=>APP.go('social',{tab:'game-recaps',recapId:id}),a.recaps[0].id);
    await report(p,s,{reduce:true});assert.deepEqual(bookOnly(await disk(p)),bookOnly(a));
    // 模拟真实旧格式：只剩原简讯，不从文字/POTG倒推出手。
    await p.evaluate(()=>{const id=APP.state.gameRecaps[0].id;delete APP.state.gameRecaps[0].finalAttempt;APP.go('social',{tab:'game-recaps',recapId:id});});
    assert.equal(await button(p,'重看最后一球').count(),0);
    assert.equal(await p.getByText('这场没有保留可重播的末次出手。').count(),1);
    await close();console.log('✓ 快模减少动态静态卡、两次战报回放读同一球、旧档不编造');
  }

  for(const conflict of [false,true]){
    const {p,c,close}=await setup(390,844,{reduce:true});
    let protectedSlot;
    if(conflict){
      const newer=await c.newPage();await newer.goto(root.href);
      await newer.evaluate(async()=>{const s=await import('/js/state.js'),r=s.loadState();r.team.name='另一标签的新版本';if(!s.saveState(r))throw Error('could not write newer tab');});
      await newer.close();protectedSlot=await disk(p);
    } else {await p.evaluate(()=>{window.denyWhistle=true;});protectedSlot=await disk(p);}
    await live(p);
    const modal=p.getByText('进度未保存 · 已暂停',{exact:true});await modal.waitFor();
    assert.deepEqual(await disk(p),protectedSlot,'失败不能把磁盘写一半');
    assert.equal(await p.locator('.pc-card,.panel-card.final').count(),0,'未保存不能播放已结算的成功态');
    assert.equal(await p.evaluate(()=>APP.state.season.idx),1,'完整终场待写，一次结算');
    if(conflict){
      assert.equal(await button(p,'重试保存').count(),0);
      await button(p,'另存空槽').click();
    }else{
      await button(p,'重试保存').click();await p.getByText('仍然无法保存，请检查浏览器存储空间或权限。').waitFor();
      await p.evaluate(()=>{window.denyWhistle=false;});await button(p,'重试保存').click();
    }
    await p.locator('.panel-card.final').waitFor();
    const recovered=await disk(p);assertSaved(recovered);
    if(conflict){
      assert.notEqual(recovered.id,protectedSlot.id);
      const old=await p.evaluate(async id=>{const {listSaveSlots}=await import('/js/state.js');const r=listSaveSlots().find(s=>s.id===id).run;return [r.team.name,r.season.idx,r.saveRevision];},protectedSlot.id);
      assert.deepEqual(old,[protectedSlot.name,0,protectedSlot.rev]);
    }
    await button(p,'继续').click();await checkScreen(p,'season');assert.deepEqual(bookOnly(await disk(p)),bookOnly(recovered));
    await close();console.log('✓ '+(conflict?'真实双标签冲突 → 另存空槽，原槽不变':'配额不足 → 再次失败 → 重试同份结果'));
  }
  {
    const {p,close}=await setup(390,844,{playoff:true});
    await live(p,{playoff:true});
    for(let i=0; i<8 && await p.evaluate(()=>__GAME__.stage!=='final'); i++){
      await button(p,'跳过本节').click();await p.waitForTimeout(150);
    }
    await p.locator('.pc-card').waitFor({timeout:25000}).catch(async e=>{
      console.error(await p.evaluate(()=>({stage:__GAME__.stage,q:__GAME__.q,clock:__GAME__.clock,panel:document.querySelector('#gamePanel')?.innerText,err:document.querySelector('#jsErr')?.innerText,modal:document.querySelector('#modalRoot')?.innerText})));throw e;
    });
    const s=await disk(p);assert.equal(s.phase,'result');assert.equal(s.games,1);assert.equal(s.recaps.length,1);
    const r=s.recaps[0];assert.equal(r.series.gameNo,7);assert.equal(r.series.finished,true);
    assert.equal(Math.max(r.series.us,r.series.them),4);assert.equal(s.champion,r.win);assert.equal(s.injury,1);
    await resume(p);await checkScreen(p,'result');
    assert.deepEqual((await disk(p)).bracket,s.bracket);assert.equal((await disk(p)).games,1);
    await close();console.log('✓ 总决赛 G7 回放内刷新，真实比分/伤病/系列赛与结果阶段同存');
  }
  {
    const {p,c,close}=await setup(360,740,{reduce:true});
    const other=await c.newPage();await other.goto(root.href);
    const otherSlot=await other.evaluate(async()=>{const st=await import('/js/state.js');const r=st.newRun({seed:321});r.team.name='别的王朝';
      if(!st.reserveSaveSlot(r)||!st.saveState(r))throw Error('cannot reserve second slot');return [r.slotId,r.saveRevision];});
    await other.close();await live(p);await p.locator('.panel-card.final').waitFor();
    const actual=await p.evaluate(async()=>{const st=await import('/js/state.js');return [st.loadState().slotId,...st.listSaveSlots().map(s=>[s.id,s.run.saveRevision,s.run.season.idx])];});
    assert.equal(actual[0],otherSlot[0]);assert.equal(actual[1][2],1);
    assert.deepEqual(actual[2],[...otherSlot,0],'本槽终场不抢占或改写另一个标签中当前活动的其他王朝');
    await close();console.log('✓ 两个活动王朝：本槽落盘、不抢回另一槽游标');
  }
  for(const [w,h] of [[390,844],[1440,1000]]){
    const {p,posts,errors,close}=await setup(w,h);await p.evaluate(()=>APP.go('challenge'));await button(p,'挑战').waitFor();
    const before=await disk(p);
    for(const historic of [false,true]){
      await p.locator('.cl-chip').filter({hasText:historic?'第 7 季':'当前阵容'}).click();
      await button(p,'挑战').click();await p.locator('.gamewrap canvas').first().waitFor();
      assert.ok((await p.locator('.screen.is-active .appbar').innerText()).includes('本地挑战队'));
      const players=await p.evaluate(()=>window.__COURT__.state.us.map(o=>o.p?.cn||o.cn||o.id));
      assert.equal(players.some(t=>/典藏球员|^archive/.test(t)),historic,'实际开赛使用最后选中的阵容: '+players);
      await p.locator('.screen.is-active .appbar').getByRole('button',{name:'退出',exact:true}).click();
      await button(p,'退出表演赛').click();await checkScreen(p,'challenge');
      assert.deepEqual(await disk(p),before,'表演入场/退出也不重写修订');
    }
    assert.deepEqual(posts,[],'退出不能提交挑战战绩');
    // 也从刚选的历史阵容完整打完一场；只有明确完成的表演赛胜局可以写模拟榜单。
    if(w===390){
      await button(p,'挑战').click();await p.locator('.gamewrap canvas').first().waitFor();
      for(let i=0; i<16 && !await p.locator('.panel-card.final').count(); i++){
        if(await p.locator('.pc-card').count()) await button(p,'跳过').click();
        else if(await button(p,'执行关键战术').isVisible()) await button(p,'执行关键战术').click();
        else if(await p.getByRole('button',{name:/开始第.*节/}).isVisible()) await p.getByRole('button',{name:/开始第.*节/}).click();
        else await button(p,'跳过本节').click();
        await p.waitForTimeout(130);
      }
      await p.locator('.panel-card.final').waitFor();assert.deepEqual(await disk(p),before);
      await p.locator('.panel-card.final').getByRole('button',{name:'继续',exact:true}).click();
      await button(p,'回挑战殿堂').click();await checkScreen(p,'challenge');assert.deepEqual(await disk(p),before);
    }
    // 独立验证错误提示自身可显示，不触发递归异常。
    await p.evaluate(()=>window.dispatchEvent(new ErrorEvent('error',{message:'受控诊断'})));
    assert.equal(await p.locator('#jsErr').count(),1);assert.ok((await p.locator('#jsErr').innerText()).includes('受控诊断'));
    assert.deepEqual(errors,[]);await close();console.log('✓ '+w+'px 当前/历史挑战可进可退、无王朝写盘及网络提交；错误框正常显示');
  }
}finally{await browser.close();}
