import assert from 'node:assert/strict';

class NodeDouble {
  constructor(tag) { this.tag = tag; this.children = []; this.attributes = {}; this.events = {}; }
  append(...children) { this.children.push(...children); }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  addEventListener(key, fn) { this.events[key] = fn; }
  read() { return [this.textContent, ...this.children.map(child => child.read())].filter(Boolean).join(' '); }
  matches(tag) { return [this, ...this.children.flatMap(c => c.matches(tag))].filter(c => c.tag === tag); }
}
globalThis.Node = NodeDouble;
globalThis.document = {
  createElement: tag => new NodeDouble(tag),
  createTextNode: text => Object.assign(new NodeDouble('#text'), { textContent: text }),
};
const { gameRecapsPanel } = await import('../js/ui/game-recap.js').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {};
});
assert.equal(typeof gameRecapsPanel, 'function', '球队社媒缺少可定位到比赛的展开战报');
const run = { team: { city: '西雅图', name: '猛犸' } };
const selected = {
  id:'next', title:'九十比八十八险胜', us:90, them:88, oppName:'费城', seasonNo:2, win:true,
  quarters:[{us:20,them:28},{us:25,them:13}],
  players:{us:[{name:'球员甲',pts:0,reb:9,fgm:0,fga:4}],them:[{name:'球员乙',pts:25,ast:3}]},
  moments:[{q:4,clock:1.1,text:'最后时刻打进一球'}],
  planImpact:{planId:'lock-star',oppStarName:'球员乙',oppStarPts:25,totalPts:178},
};
const old = {id:'other', title:'当晚简讯', us:88, them:90, oppName:'纽约', seasonNo:1, win:false};
const { node, target } = gameRecapsPanel(run, [selected, old], selected.id);
assert.equal(node.matches('details').length, 2);
assert.equal(target.open,true);
assert.match(target.read(),/90\s*[-–]\s*88/);
assert.match(target.read(),/半场|累计/);
assert.match(target.read(),/球员甲.*0.*9/);
assert.match(target.read(),/球员乙.*25/);
assert.match(target.read(),/最后时刻打进一球/);
assert.match(target.read(),/球员乙.*25 分/);
assert.doesNotMatch(target.read(),/全队 178 分/);
const other = node.matches('details').find(x => x !== target);
other.open = true;
other.events.toggle();
assert.match(other.read(),/当晚简讯/);
assert.doesNotMatch(other.read(),/分节走势|全员数据|赛前部署|关键回合|缺失.*0/);
const empty = gameRecapsPanel(run, [], 'missing');
assert.match(empty.node.read(),/还没有/);
assert.equal(empty.target,null);
const stale = gameRecapsPanel(run, [old], 'missing');
assert.match(stale.node.read(),/这场战报不在保留范围/);
assert.equal(stale.target,null);
const finale = { ...selected, id:'s2-p1-g3', playoff:true,
  series:{ roundIndex:0,gameNo:3,us:3,them:0,finished:true },
  players:{ us:[{ name:'邓肯',sec:2000,pts:30,reb:12 }], them:[{ name:'卡尔',sec:1750,pts:8,fga:18,fgm:4 }] },
};
const po = gameRecapsPanel(run,[finale],null,{seriesId:finale.id});
assert.match(po.seriesTarget.read(),/首轮总结 · 晋级 · 3–0/);
assert.match(po.node.read(),/首轮总结 · 晋级 · 3–0/);
assert.match(po.node.read(),/G2 · 战报未保留/);
assert.doesNotMatch(po.node.read(),/系列赛最佳/);
const link = po.node.matches('button').find(button => /查看战报/.test(button.read()));
link.events.click();
const opened = po.node.matches('details')[0];
assert.ok(opened.open);
assert.match(opened.read(),/赛后大比分 3–0/);
assert.match(opened.read(),/本场最佳：邓肯/);
assert.match(opened.read(),/手感不佳：卡尔.*18 投 4 中/);
console.log('game recap UI: deep link, evidence, empty and missing data OK');
