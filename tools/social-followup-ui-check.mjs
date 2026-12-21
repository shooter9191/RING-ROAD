import assert from 'node:assert/strict';
class NodeDouble {
  constructor(tag) { this.tag=tag; this.children=[]; this.attrs={}; this.events={}; }
  append(...children) { this.children.push(...children); }
  setAttribute(key,value) { this.attrs[key]=String(value); }
  addEventListener(key,fn) { this.events[key]=fn; }
  get childElementCount() { return this.children.length; }
  get text() { return [this.textContent,...this.children.map(c=>c.text)].filter(Boolean).join(' '); }
  find(tag) { return [this,...this.children.flatMap(c=>c.find(tag))].filter(n=>n.tag===tag); }
}
globalThis.Node=NodeDouble;
globalThis.document={createElement:tag=>new NodeDouble(tag),createTextNode:text=>Object.assign(new NodeDouble('#text'),{textContent:text})};
const { draftFollowupPanel, socialStatTargets, openSocialStats } = await import('../js/ui/social-followups.js');
const { gameRecapsPanel } = await import('../js/ui/game-recap.js');
const run={seasonNo:3,team:{city:'西雅图',name:'猛犸'}, history:[{seasonNo:1,w:6,l:4}],roster:[{id:'a'}],stats:{team:{games:2},players:{a:{gp:2}},league:{l:{name:'对手乙',team:'纽约',gp:1,pts:25}}}};
assert.deepEqual(socialStatTargets({seasonNo:1}), []);
assert.deepEqual(socialStatTargets(run,{year:3}), [], '无可用队史就不链接');
assert.equal(socialStatTargets(run,{year:2})[0].anchor,'stats-history-1');
const recap={id:'g',seasonNo:3,oppName:'纽约',us:96,them:93,players:{us:[{id:'a',name:'球员甲',pts:18}],them:[{name:'对手乙',pts:25}]}};
assert.deepEqual(socialStatTargets(run,{recap}).map(x=>x.anchor),['stats-player-averages','stats-opponent-leaders']);
assert.deepEqual(socialStatTargets(run,{recap:{...recap,seasonNo:2}}),[],'过去赛季不能链本季场均');
const records=[{id:'p',kind:'prospect-drafted',year:2,ownerId:'me',name:'新秀甲',number:4,cue:'擅长控球'}, {id:'t',kind:'pick-number',year:2,ownerId:'me',originalTeamId:'纽约',sourceTeamId:'波士顿',number:3,direction:'acquired',tradeSeason:1}];
const visited=[]; const panel=draftFollowupPanel(run,records,t=>visited.push(t));
assert.match(panel.text,/新秀甲.*第 4 顺位.*擅长控球/);
assert.match(panel.text,/纽约.*第 3 顺位.*从 波士顿 换来/);
assert.equal(panel.find('button').length,2);
panel.find('button')[1].events.click();
assert.equal(visited[0].tab,'队史');
assert.equal(draftFollowupPanel({},[],()=>{}).find('button').length,0);
const route={tab:'game-recaps',year:2,recapId:'q',recapOpen:['g'],restoreScroll:360};
const app={state:run,go:(name,payload)=>visited.push({name,payload})};
openSocialStats(app,visited[0],route);
assert.equal(visited.at(-1).name,'stats');
visited.at(-1).payload.onBack();
assert.deepEqual(visited.at(-1),{name:'social',payload:route});
const second={...recap,id:'q'};
const view=gameRecapsPanel(run,[recap,second],'q',{openIds:['g']});
assert.equal(view.target,null,'恢复滚动不会跳到旧战报锚点');
assert.equal(view.node.find('details')[0].open,true);
assert.equal(Boolean(view.node.find('details')[1].open),false);
console.log('✓ 选秀后续与数据馆：真实文案、空数据隐藏、精确返回和展开位置');
