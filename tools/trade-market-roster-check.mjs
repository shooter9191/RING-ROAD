// Dependency-free interaction probe, drives actual tradeWorkspace events. For layout see browser companion.
import assert from 'node:assert/strict';
import { marketFixture } from './pick-value-and-free-market-check.mjs';
import { tradeWorkspace } from '../js/screens/trade.js';
import { tradeDraft } from '../js/ui/trade-workspace-state.js';
class N {
  constructor(tag) {
    this.tag=tag; this.children=[]; this.dataset={}; this.attrs={}; this.style={setProperty(){}};
    this.className=''; this.classList={add:(...s)=>{this.className+=' '+s.join(' ');},contains:s=>this.className.split(' ').includes(s)};
  }
  append(...nodes){ this.children.push(...nodes.map(n=>n instanceof N?n:Object.assign(new N('#text'),{textContent:String(n)}))); }
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
  get childElementCount(){return this.children.length;}
  set innerHTML(v){this.children=[];}
  get all(){return [this,...this.children.flatMap(c=>c.all)];}
  setAttribute(k,v){this.attrs[k]=String(v);if(k==='id'||k==='value')this[k]=String(v);}
  addEventListener(k,fn){this['on'+k]=fn;}
  contains(n){return n && this.all.includes(n);}
  matches(s){return s.startsWith('.')?this.className.split(' ').includes(s.slice(1)):s==='#'+this.id;}
  querySelectorAll(s){return this.all.filter(n=>n.matches(s));}
  querySelector(s){return this.querySelectorAll(s)[0];}
  focus(){} scrollIntoView(){}
}
globalThis.Node=N;
globalThis.document={createElement:t=>new N(t),createTextNode:t=>Object.assign(new N('#text'),{textContent:t}),addEventListener(){},querySelector(){return null;}};
globalThis.matchMedia=()=>({matches:true});
for(const route of ['season','offseason']){
  const {run}=marketFixture('trade'); run.phase=route;
  const dock=route==='offseason'?new N('div'):undefined;
  const desk=tradeWorkspace(run,()=>{},null,{quoteDock:dock});
  const state=tradeDraft(run);
  const getFocus=key=>desk.all.find(n=>n.dataset.tradeFocus===key);
  const change=(key,val)=>{const n=getFocus(key);assert.ok(n,key);n.value=val;n.onchange();};
  const click=key=>{const n=getFocus(key);assert.ok(n,key);n.onclick();};
  const chips=()=>(dock||desk).querySelectorAll('.tr-quote-chip');
  const count=key=>desk.querySelector('#tr-market-'+key)?.querySelectorAll('.tr-asset').length;
  assert.ok(getFocus('fold-first'),'没有预计首发展开组');
  assert.equal(count('first'),5);assert.equal(count('reserve'),0);
  click('fold-reserve');const reserve=count('reserve');assert.ok(reserve>0);
  const p=desk.querySelector('#tr-market-reserve').querySelector('.tr-asset'),id=p.dataset.id;
  p.onclick();click('fold-reserve');assert.deepEqual(state.inIds,[id]);
  const mine=desk.querySelector('#trade-side-out').querySelector('.tr-asset');mine.onclick();
  change('market-pos','PG');change('market-sort','salary');assert.equal(chips().length,2);
  const inPick=desk.querySelector('#trade-side-in').querySelector('.tr-pick');
  inPick.onclick();change('pick-sort-in','year');assert.equal(chips().length,3);
  const years=desk.querySelector('#trade-side-in').querySelectorAll('.tr-pick').map(n=>Number(n.dataset.id.split('-')[0]));
  assert.deepEqual(years,[...years].sort((a,b)=>a-b));
  assert.equal(state.inIds[0],id); chips().find(x=>x.attrs['aria-label'].startsWith('移除换入')).onclick();
  assert.equal(state.inIds.length,0); assert.equal(state.inPickIds.length,1);
  const next=getFocus('team').children.find(o=>o.value!==state.teamId).value;
  change('team',next);assert.deepEqual(state.outIds,[mine.dataset.id]);assert.equal(chips().length,1);
  assert.equal(getFocus('market-pos').value,'');assert.equal(getFocus('market-sort').value,'ovr');assert.equal(getFocus('pick-sort-in').value,'value');
  if (route === 'offseason') {
    // 先从不同队设置位置和排序，再套用助手跨队方案；与手动换队走同一重置入口。
    chips()[0].onclick();
    change('market-pos','C'); change('market-sort','salary'); change('pick-sort-in','year');
    desk.querySelectorAll('.tr-ai-pos')[3].onclick(); desk.querySelector('.tr-ai-go').onclick();
    let applied=false;
    for (const plan of desk.querySelectorAll('.tr-ai-apply')) {
      const old=state.teamId; plan.onclick(); if (state.teamId===old) continue;
      assert.equal(state.marketView.position,'');assert.equal(state.marketView.sort,'ovr');assert.equal(state.marketView.pickSort.in,'value');
      assert.ok(state.inIds.length>0);applied=true;break;
    }
    assert.ok(applied,'需要跨球队的真实助手方案');
  }
  console.log(route+': 实际交易桌默认 5+'+reserve+'、储备默认收起，跨筛选/收折/排序保留三筹码、吸底按钮直接移除、换队留我方并重置通过。');
}

// 同样显示 2.47 ：原估值器一个判低价，另一个其实价格足够、仅仅超帽。
const {balanceText}=await import('../js/ui/trade-desk-books.js');
const {evaluateTrade}=await import('../js/sim/trade-market.js');
const {run:rounding}=marketFixture();
const below=evaluateTrade(rounding,{teamId:'ch1985',outIds:['p202'],inIds:['p131-veteran']});
assert.deepEqual([below.outValue,below.ask,below.gap,below.accepted],[2.47,2.47,0,false]);
assert.equal(balanceText(below).ask,'显示精度下持平，实际略低于要价');
rounding.cap=-1000;
const capped=evaluateTrade(rounding,{teamId:'ch2009',outIds:['p202'],inIds:['p076-veteran']});
assert.deepEqual([capped.outValue,capped.ask,capped.gap,capped.ok,capped.accepted],[2.47,2.47,0,false,true]);
assert.deepEqual(capped.reasons,['换完后会超过工资帽']);
assert.equal(balanceText(capped).precisionGap,false);
assert.equal(balanceText(capped).ask,'与要价持平');
console.log('相同两位小数下：低于要价与单纯超帽准确区分。');
