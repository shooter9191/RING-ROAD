// Optional real Chromium, local builds only. Usage:
// CHROMIUM=/path/to/chromium node tools/court-render-browser-check.mjs BASE_DIST NEW_DIST [--visual] [--idle] [--bench]
// BENCH_SECONDS=15 ROUNDS=3. The fixture/clock drives the real renderer; no modified module is served.
import assert from 'node:assert/strict';import fs from 'node:fs';import http from 'node:http';import path from 'node:path';import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright'),[base,updated,...flags]=process.argv.slice(2);
if(!base||!updated)throw Error('Usage: BASE_DIST NEW_DIST [--visual] [--idle] [--bench]');
const dest=process.env.RENDER_ARTIFACTS,rounds=Number(process.env.ROUNDS||3),seconds=Number(process.env.BENCH_SECONDS||15);
if(dest)fs.mkdirSync(dest,{recursive:true});const run=k=>!flags.length||flags.includes('--'+k);
const quant=(a,f)=>[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*f)]??0, round=n=>+n.toFixed(2);
async function serve(input){const dir=path.resolve(input),s=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost'),f=path.resolve(dir,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!f.startsWith(dir+path.sep)||!fs.statSync(f,{throwIfNoEntry:false})?.isFile()){res.writeHead(404).end();return;}res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2'})[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res)});await new Promise(r=>s.listen(0,'127.0.0.1',r));return [s,'http://127.0.0.1:'+s.address().port+'/'];}
function instrument(manual){const raf=requestAnimationFrame.bind(window),cancel=cancelAnimationFrame.bind(window),raw=performance.now.bind(performance),seen=new WeakMap();let seq=1;
 const m=window.rrRender={manual,state:'off',start:0,t:1000,frames:[],tasks:[],queue:new Map(),raw};
 if(manual)Object.defineProperty(performance,'now',{value:()=>m.state==='manual'?m.t:raw()});
 window.requestAnimationFrame=fn=>{if(!seen.has(fn))seen.set(fn,fn.name==='loop'&&new Error().stack.includes('court-pixel.js'));if(!seen.get(fn))return raf(fn);
   if(m.state==='manual'){const id=-(seq++);m.queue.set(id,fn);return id;}
   return raf(ts=>{if(m.state!=='record')return fn(ts);const t=raw();fn(ts);m.frames.push([ts,raw()-t]);});};
 window.cancelAnimationFrame=id=>{if(id<0)m.queue.delete(id);else cancel(id);};
 // A still refresh is deliberately not in the active RAF loop. Count real main-court
 // paints independently, including one-off frames; never confuse them with rotations of a tile.
 const proto=CanvasRenderingContext2D.prototype,startFrame=proto.setTransform;
 proto.setTransform=function(...v){if(m.state==='record'&&this.canvas===window.__COURT__?.node&&v.length===6&&v[0]===1&&v[3]===1&&!v[1]&&!v[2]&&!v[4]&&!v[5])m.fullPaints++;return startFrame.apply(this,v);};
 if(manual)for(const k of ['fillRect','drawImage','beginPath','moveTo','lineTo','bezierCurveTo','quadraticCurveTo','arc','ellipse','fill','stroke','fillText','strokeText','save','restore','rotate','translate','scale','createLinearGradient','clip','strokeRect','rect','closePath','arcTo']){
   const fn=proto[k];if(!fn)continue;proto[k]=function(...v){if(m.counting&&this.canvas===m.game?.node){const stack=new Error().stack;
     if(/\b(drawCrowd|crowdPeople)\b/.test(stack))m.counting.crowd++;
     else if(/\b(drawCourt|paintFloor)\b/.test(stack))m.counting.floor++;
     else if(/\b(drawSprite|drawUniform|frameBody|replayBody)\b/.test(stack))m.counting.actors++;
   }return fn.apply(this,v);};
 }
 if(PerformanceObserver.supportedEntryTypes.includes('longtask'))new PerformanceObserver(list=>{for(const t of list.getEntries())if(m.state==='record'&&t.startTime>=m.start)m.tasks.push(t.duration)}).observe({type:'longtask'});
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
const [a,b]=await Promise.all([serve(base),serve(updated)]),phones={phone:{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3},desktop:{viewport:{width:1280,height:800},deviceScaleFactor:1}};
async function context(url,which,manual=false){const c=await browser.newContext(phones[which]);await c.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());await c.addInitScript(instrument,manual);const p=await c.newPage();p.setDefaultTimeout(25000);if(which==='phone'&&!manual)await (await c.newCDPSession(p)).send('Emulation.setCPUThrottlingRate',{rate:4});await p.goto(url);await p.waitForFunction(()=>!!window.APP);return [c,p];}
async function fixture(p){await p.evaluate(async()=>{const module=f=>import(new URL('/js/'+f,location.href).href);const [S,{POOL},{selectGoal}]=await Promise.all(['state.js','data/players.js','sim/season-goals.js'].map(module));const r=S.newRun({seed:96653});r.phase='season';r.system='twin-towers';r.roster=structuredClone(POOL.slice(0,8));S.autoLineup(r);S.buildSchedule(r);selectGoal(r,'attack');r.season.games[0].plan='pack-paint';S.saveState(r);APP.state=r;APP.go('season');APP.go('game',{gameIndex:0});});await p.waitForFunction(()=>window.__GAME__?.posCount>0&&__COURT__.state.lastFrame!=null);}
async function recording(p,ms){await p.evaluate(()=>{const m=rrRender;m.frames=[];m.tasks=[];m.fullPaints=0;m.start=m.raw();m.state='record'});await p.waitForTimeout(ms);return p.evaluate(()=>{const m=rrRender;m.state='off';return {duration:m.raw()-m.start,frames:m.frames,tasks:m.tasks,fullPaints:m.fullPaints,canvas:[__COURT__.node.width,__COURT__.node.height],game:[__GAME__.q,__GAME__.clock,__GAME__.posCount,__GAME__.score.us,__GAME__.score.them]};});}
async function bench(url,which){const [c,p]=await context(url,which);try{await fixture(p);const r=await recording(p,seconds*1000),f=r.frames.slice(1).map((v,i)=>v[0]-r.frames[i][0]);assert.ok(f.length>10);return {n:f.length,sec:round(r.duration/1000),intervalP95:round(quant(f,.95)),callbackP95:round(quant(r.frames.map(a=>a[1]),.95)),longTasks:r.tasks.length,longTasksPerSec:round(r.tasks.length*1000/r.duration),longFrameCount:f.filter(x=>x>50.1).length,longFrameShare:round(f.filter(x=>x>50.1).length/f.length),longTaskMsPerSec:round(r.tasks.reduce((sum,x)=>sum+x,0)*1000/r.duration),...dest?{raw:r}:{} };}finally{await c.close()}}
async function visual(url,which,reference,label){const [c,p]=await context(url,which,true);try{
 await p.evaluate(async(wh)=>{const M=f=>import(new URL('/js/'+f,location.href).href);const [{createPixelCourt},{POOL},{findTeam},{matchUniforms}]=await Promise.all(['ui/court-pixel.js','data/players.js','data/teams.js','data/uniforms.js'].map(M));
 const m=rrRender;await document.fonts.ready;let rng=111;Math.random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/4294967296);m.state='manual';
 const host=document.createElement('div');host.style.cssText='position:absolute;top:0;left:0;width:'+((wh==='phone')?368:906)+'px';document.body.append(host);
 const game=createPixelCourt(host,{tall:wh==='phone'}),team={abbr:'RIV',name:'对手',color:'#356dab',color2:'#a6373c'},r=APP.state||{team:{id:'lake',abbr:'LAK',city:'洛城',name:'主队'}};const palette={primary:'#f3b73f',secondary:'#452b67',accent:'#452b67'};const un=matchUniforms(r,palette,team,true);
 const us=structuredClone(POOL.slice(0,5)),them=structuredClone(POOL.slice(5,10));[us,them].forEach(arr=>arr.forEach((p,i)=>{p.pos=['PG','SG','SF','PF','C'][i];p.num=p.num??(10+i)}));
 game.setColors(un.us.base,un.them.base,'LAK',team.color2,un);game.setCenter({home:true,us:{abbr:'LAK',name:'主队',color:un.us.base},them:{abbr:'RIV',name:'对手',color:un.them.base}});game.update({us,them});m.game=game;m.us=us;m.them=them;m.i=0;
 m.signatures=new Set();m.step=()=>{m.t+=1000/30;const f=[...m.queue.values()];m.queue.clear();f.forEach(fn=>fn(m.t));const s=m.game.state;if(m.i>=125){if(s.shot?.motion)m.signatures.add(s.shot.motion);if(s.director?.seq?.sig)m.signatures.add(s.director.seq.sig);}m.i++;};
 },which);
 await p.waitForLoadState('networkidle');await p.evaluate(()=>document.fonts.ready);
 const out=[];for(const [name,frame] of [['wide',10],['gather',40],['flight',72],['rim',105],['reset',124],['behind',125],['signatureSetup',126],['signatureRelease',-1]]){
   const sample=await p.evaluate(({frame})=>{const m=rrRender,g=m.game,s=g.state;while(frame<0 ? !(s.shot?.motion==='wilt_hundred'&&s.shot.from)&&m.i<700 : m.i<frame){if(m.i===12)g.shoot({side:'us',by:m.us[1].id,made:true,pts:3,quick:true,endPeriod:true});if(m.i===88){g.cancelPlay();g.setPossession('them');g.shoot({side:'them',by:m.them[3].id,made:false,blocked:true,blocker:m.us[4].id,pts:2,quick:true,endPeriod:true});}if(m.i===124){g.cancelPlay();g.setPossession('us');const holder=s.players.get('us:'+m.us[0].id);holder.move={id:'spin',from:0,bounces:2,hand0:1};holder.bounce=1;}
     if(m.i===125){g.cancelPlay();g.setPossession('us');const id=m.us[1].id;g.directSeq({side:'us',handler:id,shooter:id,sig:'百分先生',endPeriod:true,steps:[]},{side:'us',by:id,pts:2,made:true,sig:'百分先生',endPeriod:true},{quick:true});}
     if(m.i===frame-1 && frame===10)m.counting={crowd:0,floor:0,actors:0};
     m.step();if(m.counting){m.counted=m.counting;m.counting=null;}
   }
   const rnd=x=>Math.round(x*1000)/1000,points=[...s.players.values()].map(r=>[r.id,rnd(r.x),rnd(r.y),...r.headTop.map(rnd)]),v=s.view,px=(p)=>[Math.round((p[0]*v.z+v.ox)*2),Math.round((p[1]*v.z+v.oy)*2)];
   return {picture:g.node.toDataURL('image/png'),commands:frame===10?m.counted:null,behind:!!s.players.get('us:'+m.us[0].id)?.pose?.ballBehind,signature:s.shot?.motion||s.director?.seq?.sig||null,played:[...m.signatures],points,ball:s.ball?[rnd(s.ball.x),rnd(s.ball.y),rnd(s.ball.groundY)]:null,roi:[...s.players.values()].map(r=>px(r.headTop)).concat(s.ball?[px([s.ball.x,s.ball.y])]:[]),shape:[g.node.width,g.node.height],phase:s.shot?.kind||s.transition?.kind||s.loose&&'loose'||'idle'};},{frame});
   if(dest)fs.writeFileSync(path.join(dest,which+'-'+label+'-'+name+'.png'),Buffer.from(sample.picture.split(',')[1],'base64'));
   if(reference){const old=reference[out.length];
    if(name==='wide'){const staticTotal=x=>x.crowd+x.floor;assert.ok(staticTotal(sample.commands)<staticTotal(old.commands)*.5);console.log('static commands',which,JSON.stringify([old.commands,sample.commands]));}
    if(name==='behind')assert.ok(sample.behind&&old.behind,'behind-back is actually active');
    if(name.startsWith('signature'))assert.equal(sample.signature,old.signature);
    if(name==='signatureRelease'){assert.deepEqual(sample.played,old.played);assert.ok(sample.played.includes('wilt_hundred')&&sample.signature==='wilt_hundred','the real signature released, not just idle geometry');}
    assert.deepEqual(sample.shape,old.shape);assert.deepEqual(sample.points,old.points,'fixed-step actor/head positions: '+name);assert.deepEqual(sample.ball,old.ball,'fixed-step ball: '+name);assert.equal(sample.phase,old.phase);
    const visual=await p.evaluate(async({a,b,roi})=>{const decode=async url=>{const i=new Image();i.src=url;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);return g.getImageData(0,0,c.width,c.height)};const [x,y]=await Promise.all([decode(a),decode(b)]);let sum=0,large=0,n=x.width*x.height;const sums=roi.map(()=>[0,0]);
     for(let j=0;j<n;j++){const k=j*4,d=(Math.abs(x.data[k]-y.data[k])+Math.abs(x.data[k+1]-y.data[k+1])+Math.abs(x.data[k+2]-y.data[k+2]))/3;sum+=d;if(d>48)large++;}
     roi.forEach(([cx,cy],i)=>{for(let h=Math.max(0,cy-16);h<Math.min(x.height,cy+25);h++)for(let w=Math.max(0,cx-18);w<Math.min(x.width,cx+18);w++){const k=(h*x.width+w)*4;sums[i][0]+=(Math.abs(x.data[k]-y.data[k])+Math.abs(x.data[k+1]-y.data[k+1])+Math.abs(x.data[k+2]-y.data[k+2]))/3;sums[i][1]++;}});
     return {rgbMAE:sum/n,big:large/n,roiMax:Math.max(...sums.map(a=>a[1]?a[0]/a[1]:0))};},{a:old.picture,b:sample.picture,roi:sample.roi});
    console.log('visual',which,name,JSON.stringify(visual));assert.ok(visual.rgbMAE<3&&visual.big<.02&&visual.roiMax<12,'large image/face/ball difference: '+name);}
   out.push(sample);
 }return out;
}finally{await c.close()}}
async function idle(url,which){const [c,p]=await context(url,which);try{await fixture(p);await p.getByRole('button',{name:'跳过本节',exact:true}).click();await p.getByText('第 1 节结束',{exact:true}).waitFor();await p.waitForTimeout(200);const key=()=>[__GAME__.q,__GAME__.clock,__GAME__.posCount,__GAME__.score.us,__GAME__.score.them],before=await p.evaluate(key);
 const r=await recording(p,10000);assert.ok(r.frames.length<=2&&r.fullPaints<=2,'decision render budget');assert.deepEqual(r.game,before);const live=await p.evaluate(()=>{const g=__COURT__;const old=g.state.tagEls.size;return [g.node.isConnected,old]});assert.ok(live[0]&&live[1]>0);
 const plan=p.locator('#gamePanel .break-plan-row .focus-chip:not(.is-on)').first();
 await plan.evaluate(b=>{for(let n=b;n;n=n.parentElement)if(n.tagName==='DETAILS'&&!n.open)n.querySelector('summary')?.click();});
 const initial=await plan.innerText();const choice=p.locator('#gamePanel .break-plan-row button').filter({hasText:initial.split('\n')[0]}).first();
 const choose=async button=>{await p.evaluate(()=>{const m=rrRender;m.frames=[];m.fullPaints=0;m.start=m.raw();m.state='record'});await button.click();await p.waitForTimeout(180);return p.evaluate(()=>{rrRender.state='off';return rrRender.fullPaints})};
 const changed=await choose(choice),same=await choose(choice);assert.equal(changed,1,'one repaint on new choice');assert.equal(same,0,'same choice does not paint');
 assert.deepEqual(await p.evaluate(key),before,'redrawing a still must not affect the score or clock');
 await p.getByRole('button',{name:/开始第 ?2 ?节/}).click();await p.waitForFunction(()=>__GAME__.q===2&&__GAME__.posCount>0);await p.getByRole('button',{name:'暂停',exact:true}).click();
 await p.getByRole('button',{name:/^叫暂停/}).first().click();await p.locator('#gamePanel.is-open .panel-card').waitFor();const timeoutBefore=await p.evaluate(key);const t=await recording(p,10000);assert.ok(t.frames.length<=2&&t.fullPaints<=2,'coaching timeout render budget');assert.deepEqual(t.game,timeoutBefore,'coaching timeout score/clock stays fixed');
 await p.getByRole('button',{name:'继续比赛',exact:true}).click();await p.waitForFunction(()=>!document.querySelector('#gamePanel.is-open'));await p.evaluate(()=>APP.go('title'));console.log('decision',which,JSON.stringify({idleFrames:r.frames.length,idlePaints:r.fullPaints,choicePaints:[changed,same],confirmedGame:before,timeoutFrames:t.frames.length,timeoutPaints:t.fullPaints}));
}finally{await c.close()}}
try{if(run('visual'))for(const which of ['phone','desktop']){const ref=await visual(a[1],which,null,'base');await visual(b[1],which,ref,'new');}
 if(run('idle'))for(const which of ['phone','desktop'])await idle(b[1],which);
 if(run('bench'))for(const which of ['phone','desktop']){const rv={base:[],new:[]};for(let j=0;j<rounds;j++)for(const identity of (j%2?['new','base']:['base','new'])){const x=await bench(identity==='base'?a[1]:b[1],which);rv[identity].push(x);console.log('bench',which,identity,j+1,JSON.stringify({...x,raw:undefined}));}if(dest)fs.writeFileSync(path.join(dest,which+'-bench.json'),JSON.stringify(rv));}
}finally{a[0].close();b[0].close();await browser.close();}
