// 低负载，真实导演 + 虚拟 RAF。不启动浏览器；时间是从开演到末尾收球的前台墙钟，不是帧间隔。
// 默认验证当前修复；可把任意原版 checkout 作为解析根，仅报告其测量结果：
// node tools/broadcast-jank-check.mjs /path/to/RING-ROAD --report-only
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const root=process.argv[2]&&!process.argv[2].startsWith('--')?path.resolve(process.argv[2]):fileURLToPath(new URL('../',import.meta.url));
const mod=p=>import(pathToFileURL(path.join(root,'js',p)).href);
const [{createPixelCourt},{Sfx},{newRun,buildSchedule},{initLeague,recomputeCap},{selectGoal},{quickSim},{POOL},{findTeam}]=await Promise.all(['ui/court-pixel.js','ui/audio.js','state.js','dynasty.js','sim/season-goals.js','screens/season.js','data/players.js','data/teams.js'].map(mod));
const ids=['p135','p132','p084','p101','p075','p106','p142','p118'],r=newRun({seed:871943});
Object.assign(r,{phase:'season',system:'system',revealDone:true,roster:ids.map(id=>({...structuredClone(POOL.find(p=>p.id===id)),price:12})),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},coreRotation:{mode:'stagger',ids:ids.slice(0,2)}});
initLeague(r);buildSchedule(r);recomputeCap(r);selectGoal(r,'attack');const schedule=r.season.games[0],g=quickSim(r,findTeam(schedule.oppId),schedule).g;
assert.deepEqual(g.score,g.quarters.reduce((s,q)=>({us:s.us+q.us,them:s.them+q.them}),{us:0,them:0}),'实际对手随王朝阵容变化，终场必须等于所有节次的真实累计');const before=JSON.stringify([g.score,g.box,g.highlightEvents]);
const cues=[g.highlightEvents.find(e=>e.kind==='make'&&!e.sig&&e.trap?.decision==='pass'),g.highlightEvents.find(e=>e.kind==='make'&&e.sig==='后撤步')];
const nope=()=>{},ink=new Proxy({createLinearGradient:()=>({addColorStop:nope}),createPattern:()=>({})},{get:(o,k)=>o[k]??nope});
function el(){return {append:nope,remove:nope,setAttribute:nope,getContext:()=>ink,isConnected:true,style:{},dataset:{},querySelector:el,classList:{toggle:nope}}}
const doc=new EventTarget();doc.createElement=el;doc.hidden=false;globalThis.document=doc;
let wall,callback,rafId=0;globalThis.requestAnimationFrame=f=>{callback=f;return ++rafId};globalThis.cancelAnimationFrame=nope;Object.defineProperty(globalThis,'performance',{value:{now:()=>wall}});
function track(obj,key,fn){let val=obj[key];Object.defineProperty(obj,key,{get:()=>val,set:v=>{if(v!==val&&v)fn(v);val=v},configurable:true});}
function measure(e,dt,rate,hold){
  wall=100;const c=createPixelCourt(el()),s=c.state,seq=[];const five=side=>e.onCourt[side].map(id=>g.rosters[side].find(p=>p.id===id));
  c.update({us:five('us'),them:five('them')});callback(wall);c.setPlaybackRate(rate);
  track(s,'pass',p=>seq.push('pass:'+p.from?.id+'>'+p.to?.id));
  track(s,'shot',v=>{seq.push('shot:'+v.by);track(v,'from',src=>{assert.ok(src.every(Number.isFinite));seq.push('release')})});
  track(s,'loose',()=>seq.push('rim'));for(const k of ['swish','dunk','clank','backboard'])Sfx[k]=()=>seq.push(k);
  assert.ok(c.directSeq({...e.seq,endPeriod:true},{side:e.side,by:e.by,pts:e.pts,made:true,sig:e.sig,passerId:e.passerId,endPeriod:true},{quick:!!e.sig}));
  let active=0,held=false,flightFrames=0;
  for(let i=0;i<2500;i++){
    wall+=dt;active+=dt;callback(wall);
    if(hold&&!held&&active>350&&(s.director||s.shot||s.pass)){
      const pose=()=>JSON.stringify([s.ball,[...s.players.values()].map(r=>[r.x,r.y,r.tx,r.ty,r.headTop])]);
      const f=callback,t=s.lastFrame,trace=seq.slice(),before=pose();c.setPaused(true);wall+=2300;f(wall);
      assert.equal(s.lastFrame,t);assert.deepEqual(seq,trace);assert.equal(pose(),before,'过期回调不动十人和球');
      c.setPaused(false);callback(wall);assert.equal(s.lastFrame,t);assert.deepEqual(seq,trace);
      if(!process.argv.includes('--report-only'))assert.equal(pose(),before,'首个零时长恢复回调不重跑碰撞/寻位');
      held=true;
    }
    if(s.ball)assert.ok([s.ball.x,s.ball.y].every(Number.isFinite));
    if(s.shot?.from&&s.ball&&s.lastFrame>=s.shot.releaseAt){
      assert.ok(s.shot.arc>=0&&s.shot.to.every(Number.isFinite));
      flightFrames++; // 即便150ms快档也能采到真实空中球，不是跳到入筐合成结果。
    }
    if(s.loose?.floorY!=null)assert.ok(s.loose.y<=s.loose.floorY+1e-6,'弹球不穿地面');
    if(![s.director,s.shot,s.pass,s.transition,s.loose,s.queue.length].some(Boolean)){seq.push('end');break;}
  }
  c.setPaused(true);assert.equal(seq.at(-1),'end');assert.ok(flightFrames>=1,'保持空中球路');if(hold)assert.ok(held);
  return {ms:Math.round(active),seq};
}
for(const e of cues){
  const expected=e.trap?.decision==='pass'?['pass:'+e.passerId+'>'+e.by,'shot:'+e.by,'release','rim','swish','end']:['shot:'+e.by,'release','rim','swish','end'];
  console.log(e.sig||'包夹分球',e.q,e.clock,expected.join(' / '));
  for(const rate of [1,2.5]){
    const rows=[];
    for(const dt of [1000/60,100,400/3,150]){
      const normal=measure(e,dt,rate,false),pause=measure(e,dt,rate,true);
      assert.deepEqual(normal.seq,expected);assert.deepEqual(pause.seq,expected);
      assert.ok(Math.abs(normal.ms-pause.ms)<=Math.ceil(dt),'暂停2300ms后不补播，墙钟采样最多相差一帧');rows.push(normal.ms);
    }
    console.log(rate+'× wall(ms), 60Hz/100/133.333/150ms:',rows.join(' / '));
    if(!process.argv.includes('--report-only'))assert.ok(rows.slice(1).every(x=>Math.abs(x/rows[0]-1)<=.10),'镜头墙钟偏差不超过10%（不另加取样宽限）');
  }
}
assert.equal(JSON.stringify([g.score,g.box,g.highlightEvents]),before);console.log('✓ 引擎与事件完全不变；暂停没有补算或重复声音');

if(!process.argv.includes('--report-only')){
  const {createReplayClock}=await mod('ui/replay-clock.js'),step=createReplayClock(doc);
  assert.equal(step(0,150,2.5),375);assert.equal(step(0,600,2.5),0);
  doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(step(0,150,2.5),null);
  doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(step(150,280,2.5),0);
  assert.equal(step(280,380,2.5),250);
}
