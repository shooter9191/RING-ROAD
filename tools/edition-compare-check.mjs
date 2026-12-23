// 无浏览器依赖：逐张卡展开真实展示组件，直接和项目的赛季档案源、卡面字段逐项核对。
import assert from 'node:assert/strict';
import { PERSON_EDITIONS } from '../js/data/player-editions.js';
import { EDITION_HISTORY } from '../js/data/edition-history.js';
import { editionComparison } from '../js/ui/edition-compare.js';
class TestNode {
  constructor(tag){this.tag=tag;this.childNodes=[];this.listeners={};this.attributes={};}
  append(...n){this.childNodes.push(...n);}
  replaceChildren(...n){this.childNodes=n;}
  setAttribute(k,v){this.attributes[k]=String(v);}
  addEventListener(k,fn){this.listeners[k]=fn;}
  find(tag){return [this,...this.childNodes.flatMap(n=>n.find(tag))].filter(n=>n.tag===tag);}
  read(){return this.textContent??this.childNodes.map(n=>n.read()).join('');}
}
globalThis.Node=TestNode;
globalThis.document={createElement:k=>new Node(k),createTextNode:text=>Object.assign(new Node('#text'),{textContent:text})};
let all=0,real=0,noSource=0,untracked=0;
for(const cards of Object.values(PERSON_EDITIONS)){
  const frozen=JSON.stringify(cards);
  for(const [i,p] of cards.entries()){
    all++;const panel=editionComparison(cards,i);panel.open=true;panel.listeners.toggle();
    const columns=()=>new Map(panel.find('tr').filter(tr=>tr.childNodes.length===3).map(tr=>[tr.childNodes[0].read(),tr.childNodes.slice(1).map(td=>td.read())]));
    const cells=columns(),record=EDITION_HISTORY[p.id];
    if(record)real++;else noSource++;
    assert.equal(cells.get('赛季 / 球队')[0],record?[record[1],record[2],record[4].join(' / ')].join(' · '):'未核实赛季');
    ['场均得分','场均篮板','场均助攻','场均抢断','场均盖帽'].forEach((label,k)=>{
      const val=record?.[5]?.[k];if(record&&val==null)untracked++;
      assert.equal(cells.get(label)[0],!record?'无记录':val==null?'未统计':String(val));
    });
    assert.equal(cells.get('卡面身价')[0],'$'+p.salary+'M');
    assert.equal(cells.get('卡片类型')[0],p.edition?.estimated?'推演卡':'经典时期卡');
    for (const [k,l] of [['off','进攻'],['def','防守'],['play','组织'],['reb','篮板'],['phys','身体'],['clutch','关键']]) assert.equal(cells.get(l)[0],String(p.r[k]));
    const [a,b]=panel.find('select');assert.notEqual(a.value,b.value);
    const oldB=b.value;a.value=oldB;a.onchange();assert.equal(b.value,String(i));assert.equal(a.value,oldB);assert.equal(columns().get('卡面身价')[1],cells.get('卡面身价')[0]);
  }
  assert.equal(JSON.stringify(cards),frozen,'比较不能改写球员卡');
}
assert.ok(real&&noSource&&untracked);console.log('球星时期比较：', {all,real,noSource,untracked},'历史/卡面分开；无来源、不统计与0不混淆；相同项自动交换。');
