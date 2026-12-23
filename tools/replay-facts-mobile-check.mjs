// 两边的画面演员和已记录防守人分开；固化本规则版本的逐回合、技术统计和成就轨迹；回放不参与比赛结算。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { POOL } from '../js/data/players.js';
import { LEGEND_TEAMS } from '../js/data/league.js';
import { teamProfile } from '../js/sim/ratings.js';
import { configurePair } from '../js/sim/pair-play.js';
import { createGame, makeOpponent, simulate, simulateFull, nextQuarter } from '../js/sim/engine.js';
import { finalAttemptSnapshot } from '../js/sim/final-attempt.js';
import { gameMilestones } from '../js/sim/game-milestones.js';
import { showHighlights } from '../js/ui/highlight.js';
import { playClutchShot, createPixelCourt } from '../js/ui/court-pixel.js';
import { replayRecordedShot } from '../js/ui/final-shot.js';
import { readFile } from 'node:fs/promises';
import { newRun,saveState,loadState,clearSave,exportSaveData,parseSaveExport,importSaveData } from '../js/state.js';

const ids=['p106','p074','p099','p101','p075','p062','p133','p118'];
const run={team:{abbr:'TST'},roster:ids.map(id=>POOL.find(p=>p.id===id)),lineup:{starters:ids.slice(0,5),bench:ids.slice(5)},system:'system'};
const team=LEGEND_TEAMS[0];
const game=seed=>createGame({run,profile:teamProfile(run),opponent:makeOpponent(team,POOL,81),home:true,seed});
const fact=g=>finalAttemptSnapshot(g,run,team);

test('最后回合先前板、再被犯规罚球：不能播上一回合，也不能加上后续罚球',()=>{
  const g=game(2);
  Object.assign(g,{q:4,clock:1,score:{us:100,them:98},lastAttempt:{by:'p074',side:'us',clock:15,q:4,kind:'make',pts:2,score:{us:100,them:98}}});
  configurePair(g,ids[0],ids[4]);
  simulate(g,{stopAtClutch:false,maxPossessions:1});
  assert.deepEqual(g.courtEvents.map(e=>e.kind),['miss','ft']); assert.equal(g.score.us,101);
  const f=fact(g); assert.deepEqual([f.player.id,f.kind,f.clock,f.score],['p075','miss',g.courtEvents[0].clock,{us:100,them:98}]);
  assert.ok(f.clock>0 && g.clock===0 && g.stage==='final','前板发生在哨响前，最后两罚不被伪造为运动战出手');
  assert.ok(['C','PF'].includes(f.stagedDefender.pos)); // 同场内线，不凭惯例硬填一个中锋
  assert.ok(g.courtEvents[0].onCourt.them.includes(f.stagedDefender.id));
});

test('非招牌前板不会进入精选队列，也保留真实出手',()=>{
  const g=game(20);Object.assign(g,{q:4,clock:1,score:{us:100,them:98}});
  simulate(g,{stopAtClutch:false,maxPossessions:1});
  assert.deepEqual(g.courtEvents.map(e=>e.kind),['ft']);assert.ok(Object.values(g.box).some(b=>b.orb>0));
  const f=fact(g);assert.deepEqual([f.player.id,f.kind,f.score.us,g.score.us],['p099','miss',100,101]);
});

function makeShot(side){
  const g=game(11),opp=side==='us'?'them':'us';
  const by=g.onCourt[side][1],five=[...g.onCourt[opp]];
  g.lastAttempt={by,kind:'make',pts:2,q:4,clock:1,score:{us:4,them:6},side,onCourt:{[opp]:five}};
  g.score={us:4,them:6};g.q=4;
  return {g,side,opp,five};
}
for(const side of ['us','them'])test(side+'：真封盖/干扰优先；普通画面对位仅用该球当时名单',()=>{
  const {g,opp,five}=makeShot(side),s=g.lastAttempt;
  const shooter=g.rosters[side].find(p=>p.id===s.by);
  const onFloor=g.rosters[opp].find(p=>p.pos===shooter.pos && five.includes(p.id));
  const bench=g.rosters[opp].find(p=>!five.includes(p.id));bench.pos=shooter.pos;
  g.onCourt[opp]=[bench.id];
  const f=fact(g);assert.equal(f.defender,undefined);assert.equal(f.stagedDefender.id,onFloor.id);
  const saved=JSON.parse(JSON.stringify(f));onFloor.cn='交易后换名';
  assert.notEqual(saved.stagedDefender.cn,onFloor.cn);assert.deepEqual(f,saved);
  Object.assign(s,{kind:'miss',attempt:3,sigDefender:five[3]});
  assert.equal(fact(g).defender.id,five[3]);assert.equal(fact(g).stagedDefender,undefined);
  Object.assign(s,{blocked:true,blocker:five[4]});assert.equal(fact(g).defender.id,five[4]);
  delete s.blocker;s.sigDefender=undefined;assert.equal(fact(g).stagedDefender,undefined);
  delete s.blocked;delete s.onCourt;assert.equal(fact(g).stagedDefender,undefined);
});

test('新规则下每个球权生成回放与整场快模：比分、轨迹、逐人统计（含分钟）、里程碑都相同',()=>{
  // v0.33.3 全事件旧指纹 b1a23659e67df2734cceee57e528d2608c3ebe0d31d384f82538ba992ebb326a。
  // 逐项与旧引擎对照：6个无人罚下样本除PF及其文字/归属外，节分、所有其他箱分和动作不变。
  // seed 23、9383 第155/162条(零起算)发生真实六犯换人，从下一条开始十人/出手才不同。
  // 硬性保留整场快模/逐回合播放/每球取回放的一致断言；已存终场不重算。
  const sig=[];
  for(const seed of [2,18,23,104,8801,870001,9383,81290]){
    const g=simulateFull(game(seed));
    const live=game(seed);live.autoManageUs=true;
    const seen=[];while(live.stage!=='final'){
      if(live.stage==='break')nextQuarter(live);
      simulate(live,{stopAtClutch:false,maxPossessions:1});seen.push(...live.courtEvents);
      fact(live); // 临场取出快照，快模不取。
    }
    assert.deepEqual([live.score,live.quarters,live.box,seen,gameMilestones(live)],
      [g.score,g.quarters,g.box,g.highlightEvents,gameMilestones(g)]);
    sig.push(createHash('sha256').update(JSON.stringify([g.score,g.quarters,g.box,g.highlightEvents,gameMilestones(g)])).digest('hex'));
  }
  assert.equal(createHash('sha256').update(sig.join(':')).digest('hex'),'bf207b3aff97c7b54ee0688711cb08f9c630cf39ab961ab6b259e91f45674520');
});

test('真实存档导出/导入：旧档不造人，新档保留当时的姓名、号码和对位证据',()=>{
  const store=new Map();
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k),
    key:i=>[...store.keys()][i]??null,get length(){return store.size}};
  const r=newRun({seed:111});r.slotId='s1';r.phase='team';
  const s=fact(makeShot('us').g),old=structuredClone(s);delete old.stagedDefender;
  r.gameRecaps=[{id:'old',finalAttempt:old},{id:'new',finalAttempt:s}];assert.ok(saveState(r));
  const text=JSON.stringify(exportSaveData());clearSave();
  const parsed=parseSaveExport(text);assert.equal(parsed.ok,true);assert.ok(importSaveData(parsed.payload).ok);
  assert.deepEqual(loadState().gameRecaps,r.gameRecaps);
});

function fakeDom({nullCanvas=false,throwCanvas=false}={}){
  const raf=new Map();let rid=0;
  class Elem extends EventTarget {
    constructor(t){super();this.tag=t;this.children=[];this.style={setProperty(){}};this.classes=new Set();this.classList={add:c=>this.classes.add(c),remove:c=>this.classes.delete(c),toggle(){}};}
    append(...nodes){for(const n of nodes){this.children.push(n);n.parent=this;}}
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
    setAttribute(k,v){this[k]=v} focus(){} getContext(){if(throwCanvas)throw Error('context unavailable');return nullCanvas?null:{fillRect(){}}}
    get tabIndex(){return this._tab ?? (this.tag==='button'?0:-1)} set tabIndex(v){this._tab=v}
    closest(){return null} getClientRects(){return [1]}
    querySelectorAll(){return this.children.flatMap(n=>[...(n.tag==='button'?[n]:[]),...n.querySelectorAll()])}
    querySelector(s){return this.children.flatMap(n=>[n,n.querySelector?.(s)]).filter(Boolean).find(n=>(n.className||'').split(' ').includes(s.slice(1)))||null}
    get isConnected(){return !!this.parent||this===document.body}
  }
  const doc=new EventTarget();doc.createElement=t=>new Elem(t);doc.body=new Elem('body');doc.querySelector=()=>null;doc.getElementById=()=>new Elem('panel');
  globalThis.document=doc;globalThis.Node=Elem;globalThis.window={matchMedia:()=>({matches:false})};
  globalThis.requestAnimationFrame=f=>{raf.set(++rid,f);return rid};globalThis.cancelAnimationFrame=id=>raf.delete(id);
  return {doc,raf,Elem};
}
for(const mode of ['nullCanvas','throwCanvas'])test('集锦 '+mode+'：失败回滚，两种快模调用方均只走一次无集锦分支',()=>{
  const {doc}=fakeDom({[mode]:true});
  let settle=0;const fallback=()=>settle++;
  const handle=showHighlights({events:[{side:'us',kind:'make'}]},run,team,{onFinish:fallback,onClose:fallback});
  if(!handle)fallback();
  assert.equal(handle,null);assert.equal(settle,1);assert.equal(doc.body.children.length,0);assert.ok(!doc.body.classes.has('hl-open'));
});

test('集锦按钮仍有不同语义；重复关闭不重复结算，且释放定时器和球场 RAF',()=>{
  for(const skip of [false,true]){
    const {doc,raf}=fakeDom();let closed=0,finished=0;
    const handle=showHighlights({events:[{side:'us',kind:'make'}],score:{us:2,them:0}},run,team,{
      onFinish(skipped){assert.equal(skipped,true);finished++;handle.close()},onClose(){closed++}
    });
    assert.equal(raf.size,1);
    doc.body.querySelector(skip?'.btn-outline':'.btn-primary').onclick();handle.close();
    assert.deepEqual([closed,finished],skip?[0,1]:[1,0]);assert.equal(raf.size,0);assert.equal(doc.body.children.length,0);
  }
});

test('无对位证据的旧档尝试走静态；普通画面对位须标为演绎',async()=>{
  const {doc,raf,Elem}=fakeDom(),s=fact(makeShot('us').g);
  let pending=replayRecordedShot(s);
  const head=doc.body.querySelector('.pc-kicker');assert.match(head?.textContent||'',/对位演绎/);
  doc.body.querySelector('.btn-sm').onclick();await pending;assert.equal(raf.size,0);
  const root=new Elem('div');doc.body.append(root);doc.querySelector=sel=>sel==='#modalRoot'?root:null;
  const old=structuredClone(s),ctrl=new AbortController();delete old.stagedDefender;
  pending=replayRecordedShot(old,{signal:ctrl.signal});
  assert.equal(doc.body.querySelector('.pc-canvas'),null);assert.equal(raf.size,0);
  assert.ok(root.querySelector('.last-shot-still'));assert.ok(doc.body.classes.has('modal-open'));ctrl.abort();await pending;
  assert.ok(!doc.body.classes.has('modal-open'));
});

test('前景回放中止/提前中止/主动跳过不会遗留 RAF 或遮罩',async()=>{
  const {doc,raf}=fakeDom(),already=new AbortController();already.abort();
  const base={player:{id:'p074',cn:'乔丹',num:23}};
  const a=playClutchShot({...base,signal:already.signal});assert.equal(raf.size,0);await a;
  for(const skip of [false,true]){
    const ctrl=new AbortController(),p=playClutchShot({...base,signal:ctrl.signal});
    assert.equal(raf.size,1);
    if(skip)doc.body.querySelector('.btn-sm').onclick();
    ctrl.abort();assert.equal(await p,true);assert.equal(raf.size,0);assert.equal(doc.body.children.length,0);
  }
});

// 用同一比赛模块的闭包走真实 showFinal / leaveGame，不额外暴露测试 API。
test('终场开镜时停掉 5v5 RAF；离场同时清镜头',async()=>{
  const {doc,raf,Elem}=fakeDom();
  const url=new URL('../js/screens/game.js',import.meta.url);
  const code=(await readFile(url,'utf8')).replace(/from '([^']+)'/g,(_,s)=>"from '"+new URL(s,url).href+"'");
  const api=await import('data:text/javascript;base64,'+Buffer.from(code+'\nexport function enter(c){ctx=c;return showFinal(c)}').toString('base64'));
  const host=new Elem('div');doc.body.append(host);const court=createPixelCourt(host);
  assert.equal(raf.size,1);const g=makeShot('us').g;
  const pending=api.enter({exhibition:true,game:g,run,team,court,host,app:{state:run}});
  assert.equal(raf.size,1,'只剩前景回放 RAF');assert.ok(doc.body.querySelector('.pc-canvas'));
  api.leaveGame();await pending;assert.equal(raf.size,0);assert.equal(doc.body.querySelector('.pc-canvas'),null);
});
