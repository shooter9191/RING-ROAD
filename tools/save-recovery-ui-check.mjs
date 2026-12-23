// UI 控制器回归：用 DOM 替身驱动真实弹窗按钮和页面导航入口。
// 存储层与恢复控制器都使用生产代码；浏览器布局另验。
import assert from 'node:assert/strict';
import { newRun, saveState, loadState, reserveSaveSlot, listSaveSlots, loadRecords } from '../js/state.js';
import { installSaveRecovery, deferSaveNavigation } from '../js/ui/save-recovery.js';

class NodeDouble {
  constructor(tag) {
    this.tag = tag; this.children = []; this.events = {}; this.attrs = {}; this.dataset = {}; this.style = {setProperty(){}};
    this.classList = { add() {}, remove() {} };
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  set innerHTML(value) { if (!value) this.children = []; }
  get text() { return [this.textContent, ...this.children.map(c=>c.text)].filter(Boolean).join(' '); }
  get isConnected() { return body.contains(this); }
  contains(node) { return this === node || this.children.some(c=>c.contains(node)); }
  find(tag) { return [this,...this.children.flatMap(c=>c.find(tag))].filter(n=>n.tag===tag); }
  setAttribute(key,value) { this.attrs[key] = String(value); }
  get tabIndex() { return this._tab ?? (this.tag==='button'?0:-1); }
  set tabIndex(v) { this._tab=v; }
  closest() { return null; }
  getClientRects() { return [1]; }
  querySelectorAll() { return this.find('button'); }
  querySelector(tag) { return this.find(tag)[0] || null; }
  addEventListener(type,fn) { this.events[type] = fn; }
  focus() {}
}
globalThis.Node = NodeDouble;
const body = new NodeDouble('body');
const modalRoot = new NodeDouble('modalRoot'), toastRoot = new NodeDouble('toastRoot');
body.append(modalRoot,toastRoot);
const listeners = new Map();
const winListeners = new Map();
globalThis.document = {
  body, querySelector: sel => sel === '#modalRoot' ? modalRoot : sel === '#toastRoot' ? toastRoot : null,
  createElement: tag=>new NodeDouble(tag), createTextNode: text=>Object.assign(new NodeDouble('#text'),{textContent:String(text)}),
  addEventListener: (name,fn,capture) => { if (capture) listeners.set(name,fn); },
  removeEventListener() {},
};
globalThis.window = {addEventListener:(name,fn)=>winListeners.set(name,fn)};
// 不等待 toast 自动隐去。
globalThis.setTimeout = () => 0;
const store = new Map();
let quota = false, recordQuota = false;
globalThis.localStorage = {
  getItem: k => store.get(k) ?? null,
  setItem: (k,v) => { if(quota || (recordQuota && k==='r2r.records')) throw Error('full'); store.set(k,v); },
  removeItem: k => store.delete(k),
};
const app = { state: newRun({seed:123}), visits:[], go(name) { if (!deferSaveNavigation(()=>this.go(name))) this.visits.push(name); } };
assert.equal(reserveSaveSlot(app.state),'s1');
assert.ok(saveState(app.state));
installSaveRecovery(app);
const click = text => {
  const button = modalRoot.find('button').find(b=>b.text===text);
  assert.ok(button, 'missing button '+text);
  button.events.click();
};
const event = target=>({target,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}});
quota = true;
app.state.season.idx = 1;
assert.equal(saveState(app.state),false);
app.go('bracket');
await Promise.resolve();
assert.match(modalRoot.text,/进度未保存 · 已暂停/);
assert.equal(loadState().season.idx,0);
assert.deepEqual(app.visits,[]);
const outside = event(body);
listeners.get('click')(outside);
assert.ok(outside.prevented && outside.stopped,'后台操作必须阻塞');
const unload = event(body);
winListeners.get('beforeunload')(unload);
assert.ok(unload.prevented,'没保存前刷新需要原生提醒');
click('重试保存');
assert.match(modalRoot.text,/仍然无法保存/);
assert.deepEqual(app.visits,[]);
quota = false;
click('重试保存');
assert.equal(loadState().season.idx,1);
assert.deepEqual(app.visits,['bracket']);
assert.equal(modalRoot.text,'');
const after = event(body);
winListeners.get('beforeunload')(after);
assert.equal(after.prevented,undefined);

// 同一槽另一标签先推进，旧内存只能另存空槽，不能覆盖。
const otherTab = loadState();
otherTab.season.idx = 3;
assert.ok(saveState(otherTab));
app.state.season.idx = 2;
assert.equal(saveState(app.state),false);
await Promise.resolve();
assert.match(modalRoot.text,/其他标签页更新/);
assert.equal(loadState().season.idx,3);
click('另存空槽');
assert.deepEqual(listSaveSlots().map(slot=>[slot.id, slot.run.season.idx]),[['s1',3],['s2',2]]);
assert.equal(modalRoot.text,'');

quota=true;
app.state.season.idx=4;
assert.equal(saveState(app.state),false);
await Promise.resolve();
click('放弃未存进度');
assert.match(modalRoot.text,/确定丢弃本页未存进度/);
click('返回保护页面');
assert.match(modalRoot.text,/进度未保存/);
click('放弃未存进度');
click('确认放弃并返回');
assert.equal(app.state,null);
assert.deepEqual(app.visits,['bracket','title']);
assert.equal(loadState().season.idx,2,'放弃未持久化操作不删除已有档');
console.log('✓ 真实恢复控制器：阻止背后点击/导航、刷新警示、失败重试、冲突另存、二次确认放弃');


// 满槽且历史战绩不能写入时，不允许直接重开覆盖刚完成的王朝。
quota=false; recordQuota=true; store.clear(); app.visits=[];
store.set('r2r.nick','测试经理');
globalThis.location=new URL('http://localhost:5178/?dev=1');
// 排行榜读取不涉及本地归档；不调用任何真实网络。
globalThis.fetch=()=>new Promise(()=>{});
const completed = newRun({seed:987});
completed.phase='legacy';
completed.legacy={score:123, seasons:15,titles:2,jerseys:0,best:0,rafters:[],wins:103,losses:47};
assert.ok(saveState(completed));
for(let i=0;i<5;i++) assert.ok(saveState(newRun({seed:100+i})));
app.state=completed;
const host=new NodeDouble('div');
body.append(host);
const {render: renderLegacy}=await import('../js/screens/legacy.js');
renderLegacy(host,app);
host.find('button').find(b=>b.text==='再开一段王朝').onclick();
const overwrite=modalRoot.find('article').find(n=>n.dataset.slotId===completed.slotId).find('button')[0];
overwrite.onclick();
assert.equal(app.state,completed,'历史归档失败不能重开并覆盖已结算的王朝');
assert.equal(listSaveSlots().find(e=>e.id===completed.slotId).run.legacy.score,123);
assert.equal(Boolean(completed.__archived2),false,'记录没写入，不能记为已归档');
assert.equal(loadRecords().length,0);
recordQuota=false;
overwrite.onclick();
assert.notEqual(app.state,completed,'释放空间后可重新归档和重开');
assert.equal(loadRecords()[0].legacy.score,123,'先写入历史记录再允许覆盖');
console.log('✓ 历史记录存储满时不会丢失王朝，重新保存后才允许覆盖');
