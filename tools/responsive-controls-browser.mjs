// Optional, real-browser regression. npm run build; install Playwright + its Chromium (or set CHROMIUM).
// node tools/responsive-controls-browser.mjs [candidate-dist] [baseline-dist]
// Only loopback is served. Every browser context and save is disposable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

async function serve(dir) {
  const root = path.resolve(dir);
  const types = { '.js':'text/javascript', '.html':'text/html', '.css':'text/css', '.png':'image/png', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.webp':'image/webp', '.jpg':'image/jpeg' };
  const server = http.createServer((req,res) => {
    const p = new URL(req.url,'http://localhost').pathname, file = path.resolve(root,'.'+(p==='/'?'/index.html':p));
    if (!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()) {res.writeHead(404).end();return;}
    res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {server,url:'http://127.0.0.1:'+server.address().port+'/'};
}

function instrument() {
  const t=window.rrTest={frames:0,polls:0,watchers:0,oneShots:0,writes:[],failAt:null,progress:[],enabled:false};
  const raf=window.requestAnimationFrame.bind(window), memo=new WeakMap();
  window.requestAnimationFrame=fn=>{
    if(!memo.has(fn))memo.set(fn,fn.name==='loop'&&new Error().stack.includes('court-pixel.js'));
    return memo.get(fn)?raf(now=>{t.frames++;return fn(now)}):raf(fn);
  };
  for(const [method,key] of [['setTimeout','polls'],['setInterval','watchers']]) {
    const original=window[method].bind(window);
    window[method]=(fn,ms,...args)=>{
      if((key==='polls'&&(ms===40||ms===32)||key==='watchers'&&ms===600)
        &&/screens\/game\.js|playback-wake\.js/.test(new Error().stack))
        return original((...xs)=>{t[key]++;return fn(...xs)},ms,...args);
      return original(fn,ms,...args);
    };
  }
  const put=Storage.prototype.setItem;
  Storage.prototype.setItem=function(k,v) {
    if(k==='r2r.save.current'&&t.enabled){
      const idx=JSON.parse(v).slots?.[0]?.run?.season?.idx;
      if(idx!=null){
        if(idx===t.failAt)throw new DOMException('fixture: full storage','QuotaExceededError');
        const result=put.call(this,k,v);t.writes.push(idx);if(t.sampling)t.writeFrames.push(t.heartbeats);return result;
      }
    }
    return put.call(this,k,v);
  };
  document.addEventListener('DOMContentLoaded',()=>{
    const root=document.querySelector('#modalRoot');
    new MutationObserver(()=>{
      const status=root.querySelector('progress')?.value;
      if(status!=null&&t.progress.at(-1)!==status)t.progress.push(status);
    }).observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['value']});
  });
}

async function modules(page) {
  await page.waitForFunction(()=>!!window.APP);
  await page.evaluate(async()=>{
    const src=file=>performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname.endsWith('/js/'+file))?.name||new URL('/js/'+file,location.href).href;
    const [state,{POOL},{selectGoal},{Sfx},{boxRows}]=await Promise.all(['state.js','data/players.js','sim/season-goals.js','ui/audio.js','sim/engine.js'].map(f=>import(src(f))));
    Object.assign(rrTest,{state,POOL,selectGoal,boxRows});
    for(const k of ['swish','crowd','buzzer','horn','whistle','backboard','dribble'])if(typeof Sfx[k]==='function'){
      const actual=Sfx[k];Sfx[k]=function(...a){rrTest.oneShots++;return actual.apply(this,a);};
    }
  });
}
async function fixture(page,options={}) {
  await page.evaluate(({seed=96653,year=1,stories=true})=>{
    const t=rrTest,S=t.state;t.enabled=false;t.failAt=null;S.clearSave();
    const r=S.newRun({seed});r.phase='season';r.system='twin-towers';r.seasonNo=year;r.roster=structuredClone(t.POOL.slice(0,8));
    r.social={...r.social,firstLossPrompted:true}; // isolate the batch, not the unrelated first-defeat tutorial
    S.autoLineup(r);S.buildSchedule(r);t.selectGoal(r,'attack');r.storyLog=stories?[1,4,7].map(idx=>({key:year+':'+idx,idx,seasonNo:year})):[];
    r.season.games[0].plan='pack-paint';r.season.games[2].plan='run-and-gun';
    if(!S.saveState(r))throw Error('fixture not saved');APP.state=r;APP.go('season');t.writes=[];t.progress=[];t.enabled=true;
  },options);
}
const advance=p=>p.getByRole('button',{name:'模拟到交易窗口',exact:true});
const disk=p=>p.evaluate(()=>rrTest.state.loadState().season.idx);
async function startBatch(page,repeat=false) {
  return advance(page).evaluate((b,repeat)=>{const start=performance.now();b.click();if(repeat)b.click();return {clickMs:+(performance.now()-start).toFixed(1),idxOnReturn:APP.state.season.idx}},repeat);
}

async function batchCases(p,ctx,url,candidate) {
  await fixture(p);
  await p.evaluate(()=>new Promise(ready=>requestAnimationFrame(start=>{
    const t=rrTest;Object.assign(t,{sampling:true,heartbeats:0,writeFrames:[],largestGap:0});let last=start;
    const sample=now=>{t.largestGap=Math.max(t.largestGap,now-last);last=now;if(t.sampling){t.heartbeats++;requestAnimationFrame(sample)}};
    requestAnimationFrame(sample);ready();
  })));
  const measured=await startBatch(p,true);
  await p.waitForFunction(()=>rrTest.state.loadState().season.idx===5);
  const normal=await p.evaluate(()=>({writes:rrTest.writes,progress:rrTest.progress,record:APP.state.season.record,stats:APP.state.stats,results:APP.state.season.games.map(g=>g.result)}));
  assert.deepEqual(normal.writes,[1,2,3,4,5]);assert.equal(measured.idxOnReturn,candidate?0:5);
  await p.evaluate(()=>new Promise(ready=>requestAnimationFrame(()=>{rrTest.sampling=false;requestAnimationFrame(ready)})));
  Object.assign(measured,await p.evaluate(()=>({largestFrameGapMs:Math.round(rrTest.largestGap),paintTicksAtWrite:rrTest.writeFrames})));
  assert.equal(new Set(measured.paintTicksAtWrite).size,candidate?5:1,'the browser may paint between every committed fixture');
  if(!candidate)return {measured,normal};
  assert.deepEqual(normal.progress,[0,1,2,3,4]);
  for(const mode of ['stop','title','route','pagehide']){
    await fixture(p);await p.evaluate(mode=>{
      const root=document.querySelector('#modalRoot');rrTest.interruptAt=null;
      const watcher=new MutationObserver(()=>{
        if(root.querySelector('progress')?.value!==1)return;
        watcher.disconnect();rrTest.interruptAt=rrTest.state.loadState().season.idx;
        const find=t=>[...root.querySelectorAll('button')].find(b=>b.textContent===t);
        if(mode==='stop')find('停止快进').click();
        if(mode==='title')find('停止并回标题').click();
        if(mode==='route')APP.go('title');
        if(mode==='pagehide')window.dispatchEvent(new PageTransitionEvent('pagehide'));
      });watcher.observe(root,{childList:true,subtree:true,attributes:true});
    },mode);await startBatch(p);await p.waitForFunction(()=>rrTest.interruptAt!==null);const at=await p.evaluate(()=>rrTest.interruptAt);
    await p.waitForFunction(()=>!document.querySelector('#modalRoot progress'));await p.waitForTimeout(140);
    assert.ok(at>=1&&at<5);assert.equal(await disk(p),at);assert.equal(await p.evaluate(()=>APP.state.season.games[APP.state.season.idx].result),null);
    assert.equal(await p.evaluate(()=>APP.screen),mode==='route'||mode==='title'?'title':'season');
    assert.equal(await p.evaluate(()=>document.querySelector('#screen-season').inert),false);
    if(mode==='stop')assert.equal(await p.evaluate(()=>document.activeElement.hasAttribute('data-fast-forward')),true);
  }
  for(const opt of [{stories:false},{seed:5,year:2}]){
    await fixture(p,opt);await startBatch(p);await p.waitForFunction(()=>!document.querySelector('#modalRoot progress'));
    const stop=await p.evaluate(()=>{const r=APP.state,i=r.season.idx;return {i,story:!!r.storyPending,injury:!!r.season.games[i-1]?.injuryNote,next:r.season.games[i]?.result}});
    assert.ok(stop.i>0);assert.equal(stop.next,null);assert.equal(await disk(p),stop.i);if(opt.stories===false){assert.equal(stop.i,1);assert.ok(stop.story)}else assert.ok(stop.injury);
  }
  await fixture(p);await p.evaluate(()=>{rrTest.failAt=2});await startBatch(p);
  await p.getByText('进度未保存 · 已暂停',{exact:true}).waitFor();assert.equal(await disk(p),1);
  assert.equal(await p.evaluate(()=>APP.state.season.idx),2);assert.equal(await p.evaluate(()=>APP.state.season.games[2].result),null);
  await p.evaluate(()=>{rrTest.failAt=null});await p.getByRole('button',{name:'重试保存'}).click();
  await p.waitForTimeout(150);assert.equal(await disk(p),2);assert.deepEqual(await p.evaluate(()=>rrTest.writes),[1,2]);
  await fixture(p);const other=await ctx.newPage();
  try{
    await other.goto(url);await modules(other);await p.bringToFront();await startBatch(p);
    await p.waitForFunction(()=>document.querySelector('#modalRoot progress')?.value===1,undefined,{polling:'raf'});
    const winner=await other.evaluate(()=>{const S=rrTest.state,r=S.loadState();r.team.name='较新标签';if(!S.saveState(r))throw Error('other write failed');return r.season.idx});
    await p.getByText('进度未保存 · 已暂停',{exact:true}).waitFor();assert.equal(await disk(p),winner);
    assert.equal(await p.evaluate(()=>rrTest.state.loadState().team.name),'较新标签');
    assert.equal(await p.getByRole('button',{name:'重试保存'}).count(),0);
    await p.getByRole('button',{name:'放弃未存进度'}).click();await p.getByRole('button',{name:'确认放弃并返回'}).click();
    await p.waitForFunction(()=>APP.screen==='title');assert.equal(await disk(p),winner);
  }finally{await other.close()}
  return {measured,normal};
}
async function pauseCase(p,candidate){
  await fixture(p);await p.evaluate(()=>APP.go('game',{gameIndex:0}));
  await p.waitForFunction(()=>window.__COURT__?.state?.lastFrame!=null&&rrTest.frames>=3);
  const fast=p.getByRole('button',{name:'快',exact:true});
  if(!await fast.isVisible()){
    const more=p.getByRole('button',{name:'更多',exact:true});
    await more.click();assert.equal(await more.getAttribute('aria-expanded'),'true');
  }
  await fast.click();
  await p.waitForFunction(()=>{const s=__COURT__.state;return __GAME__.posCount>0&&!!(s.director||s.transition||s.shot||s.pass||s.loose||s.queue.length)});
  await p.getByRole('button',{name:'暂停',exact:true}).click();await p.waitForTimeout(100);
  function snapshot(){const t=rrTest,g=__GAME__;return {counts:[t.frames,t.polls,t.watchers,t.oneShots],game:[g.q,g.clock,g.posCount,g.score.us,g.score.them,__COURT__.state.lastFrame]}}
  const a=await p.evaluate(snapshot);await p.waitForTimeout(10000);const b=await p.evaluate(snapshot);
  const delta=b.counts.map((v,i)=>v-a.counts[i]);assert.deepEqual(b.game,a.game,'pause must freeze game, scoreboard and visual clock');
  if(candidate)assert.deepEqual(delta,[0,0,0,0]);else assert.ok(delta[0]>0&&delta[1]>0);
  await p.getByRole('button',{name:'继续',exact:true}).click();
  await p.waitForFunction(f=>__COURT__.state.lastFrame!==f,a.game[5]);
  await p.getByRole('button',{name:'暂停',exact:true}).click();
  await p.getByRole('button',{name:'跳过本节',exact:true}).click();
  await p.getByText('第 1 节结束',{exact:true}).waitFor();
  const end=await p.evaluate(()=>{const g=__GAME__;return {q:g.q,clock:g.clock,pos:g.posCount,score:g.score,points:['us','them'].map(s=>rrTest.boxRows(g,s).reduce((n,r)=>n+r.b.pts,0))}});
  assert.equal(end.q,1);assert.ok(end.clock<=0);assert.ok(end.pos>0);assert.deepEqual(end.points,[end.score.us,end.score.them]);
  await p.evaluate(()=>APP.go('title'));await p.waitForTimeout(100);const left=await p.evaluate(snapshot);await p.waitForTimeout(180);
  if(candidate)assert.deepEqual(await p.evaluate(snapshot),left,'leaving the game must release all owners');
  if(candidate){
    await fixture(p);await p.evaluate(()=>APP.go('game',{gameIndex:0}));
    await p.getByRole('button',{name:'暂停',exact:true}).click();const timeouts=await p.evaluate(()=>__GAME__.timeouts.us);
    await p.getByRole('button',{name:/^叫暂停 \d/}).click();await p.locator('#gamePanel .panel-card').waitFor();
    assert.equal(await p.evaluate(()=>__GAME__.timeouts.us),timeouts-1);assert.equal(await p.evaluate(()=>__GAME__.q),1);
    await p.evaluate(()=>APP.go('title'));
  }
  return {paused10s:delta,end};
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
try{
const prev={};
for(const [label,dir] of [['baseline',process.argv[3]],['candidate',process.argv[2]||'dist']]){
  if(!dir)continue;const {server,url}=await serve(dir);
  try{
    for(const [device,options] of [['desktop',{viewport:{width:1280,height:800}}],['phone',{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}]]){
      const ctx=await browser.newContext(options);await ctx.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());await ctx.addInitScript(instrument);
      try{
        const p=await ctx.newPage();p.setDefaultTimeout(18000);const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
        await p.goto(url);await modules(p);
        const batch=await batchCases(p,ctx,url,label==='candidate');
        const sig=JSON.stringify([batch.normal.record,batch.normal.results,batch.normal.stats]);
        if(prev[device])assert.equal(sig,prev[device],'same seed: box/season totals');else prev[device]=sig;
        const game=await pauseCase(p,label==='candidate');assert.deepEqual(errors,[]);
        console.log(label,device,JSON.stringify({...batch.measured,writes:batch.normal.writes,progress:batch.normal.progress,...game}));
      }catch(error){const page=ctx.pages()[0];console.error(label,device,await page?.evaluate(()=>({screen:APP?.screen,modal:document.querySelector('#modalRoot')?.innerText,idx:APP.state?.season?.idx,progress:rrTest.progress,writes:rrTest.writes,interrupt:rrTest.interruptAt,error:document.querySelector('#jsErr')?.innerText})).catch(()=>null));throw error;}finally{await ctx.close()}
    }
  }finally{server.close()}
}
}finally{await browser.close()}
