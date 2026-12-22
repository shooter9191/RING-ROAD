// 本地两个 dist，都走真实球场、同一种子 871943 的真实包夹/后撤步回合；人工喂 RAF 时间戳，不是实机帧率测试。
// CHROMIUM=/path/to/chrome node tools/low-frame-court-browser.mjs BASE_DIST NEW_DIST
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {createRequire} from 'node:module';
const [base,next]=process.argv.slice(2);
if(!base||!next)throw Error('Provide two local dist directories');
const {chromium}=createRequire(import.meta.url)('playwright');
async function serve(dir) {
  const root=path.resolve(dir);assert.ok(fs.statSync(path.join(root,'index.html')).isFile());
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost'),file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
    if(!file.startsWith(root+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){res.writeHead(404).end();return;}
    const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
    res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  return {server,url:'http://127.0.0.1:'+server.address().port};
}
async function trace(p) {
  return p.evaluate(async()=>{
    const mod=f=>import(new URL('/js/'+f,location.href).href);
    const [S,D,E,{POOL},{selectGoal},{findTeam},{teamProfile},{createPixelCourt,ballBehind},{Sfx}]=await Promise.all(
      ['state.js','dynasty.js','sim/engine.js','data/players.js','sim/season-goals.js','data/teams.js','sim/ratings.js','ui/court-pixel.js','ui/audio.js'].map(mod));
    const ids=['p135','p132','p084','p101','p075','p106','p142','p118'],r=S.newRun({seed:871943});
    Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map(id=>({...structuredClone(POOL.find(x=>x.id===id)),price:12})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},coreRotation:{mode:'stagger',ids:ids.slice(0,2)}});
    D.initLeague(r);S.buildSchedule(r);D.recomputeCap(r);selectGoal(r,'attack');D.prepareGameLineup(r);
    const f=r.season.games[0],opp=findTeam(f.oppId);
    const game=E.createGame({run:r,profile:teamProfile(r),opponent:E.makeOpponent(opp,D.activePool(r,opp.id),S.oppSeed(r,0)),home:f.home,seed:871943,fatigue:f.b2b ? 0.12 : 0});
    game.autoManageUs=true;const source=E.simulateFull(game);
    const cues=[source.highlightEvents.find(e=>e.kind==='make'&&!e.sig&&e.trap?.decision==='pass'),source.highlightEvents.find(e=>e.kind==='make'&&e.sig==='后撤步')];
    const records=[];let now=performance.now();
    Object.defineProperty(performance,'now',{configurable:true,value:()=>now});
    const mark=document.createElement('canvas').getContext('2d');mark.fillStyle='rgba(255,214,170,.9)';const shine=mark.fillStyle;
    for(const cue of cues) for(const rate of [1,2.5]) for(const gap of [1000/60,100,400/3,150]){
      let cb,req=0,events=[],depth=0,pausedNoJump=true,pauseDiff=null,stop=false;
      now+=2000;let seed=1234;Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
      window.requestAnimationFrame=fn=>{cb=fn;return ++req};window.cancelAnimationFrame=()=>{};
      for(const k of ['crowd','squeak','dribble','swish','dunk','clank','backboard'])Sfx[k]=()=>{
        if(['swish','dunk','clank','backboard'].includes(k))events.push('sound:'+k);
      };
      const host=document.createElement('div');host.style.cssText='position:fixed;top:0;left:0;width:368px;pointer-events:none';document.body.append(host);
      const court=createPixelCourt(host,{tall:true}),st=court.state,ctx=court.node.getContext('2d');
      let checkPaint=false,ballWasDrawn=false,bodyAfter=false;
      for(const name of ['fill','drawImage']){const native=ctx[name];ctx[name]=function(...a){
        if(checkPaint){if(name==='fill'&&this.fillStyle===shine)ballWasDrawn=true;
          else if(ballWasDrawn&&!bodyAfter&&/drawSprite|paintBody|replayBody|frameBody/.test(new Error().stack))bodyAfter=true;}
        return native.apply(this,a);
      };}
      const seen=new WeakSet();for(const key of ['pass','shot']){
        let value=st[key];Object.defineProperty(st,key,{configurable:true,get:()=>value,set:v=>{
          if(v&&typeof v==='object'&&!seen.has(v)){seen.add(v);events.push(key==='pass'?'pass':'shot');
            if(key==='shot'){let origin=v.from;if(origin)events.push('release');Object.defineProperty(v,'from',{configurable:true,get:()=>origin,set:p=>{if(p&&!origin)events.push('release');origin=p;}});}}
          value=v;
        }});
      }
      const five=side=>cue.onCourt[side].map(id=>source.rosters[side].find(x=>x.id===id));
      court.update({us:five('us'),them:five('them')});cb(now);court.setPlaybackRate(rate);
      if(!court.directSeq({...cue.seq,endPeriod:true},{side:cue.side,by:cue.by,pts:cue.pts,made:true,sig:cue.sig,passerId:cue.passerId,endPeriod:true},{quick:!!cue.sig}))throw Error('No broadcast cue');
      const snap=()=>JSON.stringify([st.lastFrame,st.ball,[...st.players.values()].map(x=>[x.x,x.y,x.headTop]),events]);
      let frames=0;do{
        if(frames===3){
          const before=snap(),stale=cb;court.setPaused(true);now+=1800;stale(now);const held=snap();pausedNoJump=before===held;
          court.setPaused(false);cb(now);const resumed=snap();pausedNoJump&&=before===resumed;
          if(!pausedNoJump){const a=JSON.parse(before),b=JSON.parse(resumed);pauseDiff={held:before===held,last:[a[0],b[0]],ball:[a[1],b[1]],actors:a[2].map((v,i)=>[i,v,b[2][i]]).filter(([,v,w])=>JSON.stringify(v)!==JSON.stringify(w)),events:[a[3],b[3]]};}
        }
        checkPaint=depth<2&&(!!st.pass||!!st.shot?.from);ballWasDrawn=bodyAfter=false;cb(now+=gap);frames++;
        if(st.players.size!==10||[...st.players.values()].some(x=>!Number.isFinite(x.x)||!Number.isFinite(x.y)))throw Error('Missing player');
        const b=st.ball,air=st.pass||st.shot?.from;if(b&&![b.x,b.y,b.groundY].every(Number.isFinite))throw Error('Invalid ball');
        if(air&&b&&ballWasDrawn&&bodyAfter&&[...st.players.values()].some(x=>ballBehind(x,b)&&Math.abs(x.x-b.x)<55&&b.y>=x.y-125&&b.y<=x.y+8))depth++;
        stop=!(st.director||st.shot||st.pass||st.transition||st.loose||st.queue.length);
      }while(!stop&&frames*gap<65000);
      court.setPaused(true);host.remove();
      records.push({kind:cue.sig||'包夹分球',q:cue.q,clock:cue.clock,rate,gap:+gap.toFixed(2),frames,wallMs:Math.round(frames*gap),pausedNoJump,pauseDiff,depth,stop,events});
    }
    const fromBox=Object.fromEntries(['us','them'].map(side=>[side,source.rosters[side].reduce((sum,p)=>sum+(source.box[p.id]?.pts||0),0)]));
    return {score:source.score,quarters:source.quarters,fromBox,records};
  });
}
const A=await serve(base),B=await serve(next);let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--disable-background-networking','--disable-sync']});
  const all={};
  for(const [label,s] of [['base',A],['candidate',B]]){
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
    await context.route('**/*',r=>new URL(r.request().url()).origin!==s.url?r.abort():r.continue());
    const p=await context.newPage();await p.goto(s.url);await p.waitForFunction(()=>window.APP);await p.evaluate(()=>document.fonts.ready);
    const data=await trace(p);all[label]=data;
    // 名单/时期变化会改变未打过的比赛；事件时间轴及同一动作仍逐项比较，比分由两份实际记录独立核对。
    assert.ok(data.quarters.length>=4);assert.deepEqual(data.score,data.quarters.reduce((s,q)=>({us:s.us+q.us,them:s.them+q.them}),{us:0,them:0}));
    assert.deepEqual(data.score,data.fromBox);
    for(const x of data.records){
      assert.ok(x.stop&&x.pausedNoJump,JSON.stringify(x));const shot=x.events.indexOf('shot'),release=x.events.indexOf('release'),impact=x.events.findIndex(e=>e.startsWith('sound:'));
      assert.ok(shot>=0&&release>shot&&impact>release,JSON.stringify(x));
      assert.equal(x.events.filter(e=>e==='release').length,1);assert.equal(x.events.filter(e=>e.startsWith('sound:')).length,1);
      if(x.kind==='包夹分球')assert.ok(x.events.indexOf('pass')>=0&&x.events.indexOf('pass')<shot);
    }
    for(const rate of [1,2.5]) {
      assert.ok(data.records.some(x=>x.kind==='包夹分球'&&x.rate===rate&&x.gap>=100&&x.depth>0),'No real air-ball overlap with a foreground player drawn after the ball');
      if(label==='candidate')for(const kind of ['包夹分球','后撤步']) {
        const clips=data.records.filter(x=>x.rate===rate&&x.kind===kind);
        assert.ok(clips.slice(1).every(x=>Math.abs(x.wallMs/clips[0].wallMs-1)<=0.10),'Slow foreground distorted the real clip: '+JSON.stringify(clips));
      }
    }
    await context.close();
  }
  for(let i=0;i<all.base.records.length;i++){
    const a=all.base.records[i],b=all.candidate.records[i];assert.deepEqual([a.q,a.clock,a.kind,a.rate,a.gap,a.events],[b.q,b.clock,b.kind,b.rate,b.gap,b.events]);
    console.log(a.kind,a.rate+'×',a.gap+'ms RAF:',a.wallMs+' → '+b.wallMs+'ms clip', 'occlusions '+a.depth+'/'+b.depth);
  }
  if(process.env.SLOW_FRAME_JSON)fs.writeFileSync(process.env.SLOW_FRAME_JSON,JSON.stringify(all,null,2));
} finally {if(browser)await browser.close();A.server.close();B.server.close();}
