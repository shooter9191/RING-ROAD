// 真正走 state.js 的公开存取、兼容迁移、修订、应急/导出；不拿单个索引大小代替整库。
// 内存 Web Storage 仅用于可靠注入配额与提交点失败；浏览器耗时另行实测。
import assert from 'node:assert/strict';
import { SAVE_KEY as key, LEGACY_SAVE_KEY, newRun, loadState, listSaveSlots, saveState, reserveSaveSlot,
  activateSaveSlot, deleteSaveSlot, clearSave, exportSaveData, parseSaveExport, importSaveData,
  pendingSaveFailure, recoverSaveToEmptySlot, exportUnsavedRun } from '../js/state.js';

const store = new Map(), reads = [], writes = [];
let capacity = Infinity, fault = null;
const quota = () => Object.assign(new Error('storage full'), {name:'QuotaExceededError'});
const size = () => [...store].reduce((n,[k,v])=>n+k.length+v.length, 0);
globalThis.localStorage = {
  get length() { return store.size; }, key(i) { return [...store.keys()][i] ?? null; },
  getItem(k) { reads.push(k); return store.get(k) ?? null; },
  setItem(k,v) {
    v = String(v); fault?.(k,v); const previous = store.get(k);
    if (size() + v.length - (previous?.length || 0) + (previous === undefined ? k.length : 0) > capacity) throw quota();
    writes.push(k); store.set(k,v);
  },
  removeItem(k) { store.delete(k); },
};
const head = () => JSON.parse(store.get(key));
const make = (i) => {
  const run = newRun({seed: 8100+i});
  run.slotId = 's'+i; run.saveInstanceId = 'inst-'+i; run.saveRevision = 'rev-'+i;
  run.team.name = '球队'+i; run.note = ('存档'+i).repeat(16000); return run;
};
const legacy = {v:2,activeId:'s1',slots:Array.from({length:6},(_,i)=>({id:'s'+(i+1),updatedAt:i+1,run:make(i+1)}))};
const expected = legacy.slots.map(s=>[s.id,s.run.seed,s.run.note]);
const verify = () => assert.deepEqual(listSaveSlots({strict:true}).map(e=>[e.id,e.run.seed,e.run.note]),expected);
store.set(key,JSON.stringify(legacy));
const before = new Map(store); let run=loadState();
run.team.name='本场以后';
fault=k=>{if(k===key)throw Error('directory write interrupted')};
assert.equal(saveState(run),false);assert.deepEqual(store,before,'目录发布失败：暂存必须清完，旧六槽字节不变');
assert.equal(loadState().team.name,'球队1');
fault=null;
capacity=size()+72000; // 可再容纳一份，放不下第二个整库
assert.ok(saveState(run));verify();
assert.equal(head().v,3);assert.ok(head().slots.some(e=>e.body)&&head().slots.some(e=>e.run),'应该是可用的混合迁移状态');
for(let i=0;i<12 && head().slots.some(e=>!e.body);i++){assert.ok(saveState(run));verify();}
assert.ok(head().slots.every(e=>e.body),'每次只多一槽余量也能完成六个旧档的迁移');
capacity=Infinity;
const k1=key+'.body.s1.'+head().slots[0].body;
const headerBefore=store.get(key);
const unaffected=[...store].filter(([k])=>k!==k1);
reads.length=writes.length=0; run.team.name='本槽热写';assert.ok(saveState(run));
assert.deepEqual(writes,[k1]);assert.ok(reads.every(k=>k===key||k===k1||k===LEGACY_SAVE_KEY),'热写不可读取其他五槽');
assert.equal(store.get(key),headerBefore);for(const [k,v] of unaffected)assert.equal(store.get(k),v);
reads.length=0;assert.equal(loadState().team.name,'本槽热写');assert.ok(reads.every(k=>k===key||k===k1||k===LEGACY_SAVE_KEY),'继续游戏只读活动槽');
const stale=loadState(), fresh=loadState();fresh.team.name='另一标签进度';assert.ok(saveState(fresh));
stale.team.name='不能覆盖';assert.equal(saveState(stale),false);assert.equal(pendingSaveFailure(stale).reason,'conflict');
const currentDisk=new Map(store),emergency=exportUnsavedRun(stale);assert.ok(parseSaveExport(JSON.stringify(emergency)).ok);
assert.equal(loadState().team.name,'另一标签进度');
run=loadState();run.team.name='配额重试';fault=k=>{if(k===k1)throw quota()};
assert.equal(saveState(run),false);assert.deepEqual(store,currentDisk);assert.equal(loadState().team.name,'另一标签进度');
fault=null;assert.ok(saveState(run));assert.equal(loadState().team.name,'配额重试');
const oldImport=exportSaveData();assert.equal(oldImport.formatVersion,2);
const confirmed=parseSaveExport(JSON.stringify(oldImport));assert.equal(confirmed.ok,true);
const other=listSaveSlots().find(s=>s.id==='s2').run, unchangedHead=store.get(key);
other.team.name='导入确认后被推进';assert.ok(saveState(other,{activate:false}));
assert.equal(store.get(key),unchangedHead,'背景槽推进不动目录');
assert.equal(importSaveData(confirmed.payload).ok,false,'其他槽探针要能看见不动目录的热写');
const reread=parseSaveExport(JSON.stringify(exportSaveData()));
const files=new Map(store);fault=k=>{if(k===key)throw Error('directory write interrupted')};
assert.equal(importSaveData(reread.payload).ok,false);assert.deepEqual(store,files,'批量导入失败不能改任一槽');
fault=null;
// 在导入已经暂存、但目录还未换的窗口注入另一个标签的同槽原子写；不能把它盖掉。
const racing=parseSaveExport(JSON.stringify(exportSaveData())), racingHead=store.get(key);
const bodyKey=key+'.body.s2.'+head().slots.find(e=>e.id==='s2').body;
const racingKeys=[...store.keys()].sort();
fault=k=>{if(!k.startsWith(key+'.body.'))return;fault=null;const body=JSON.parse(store.get(bodyKey));
  body.run.saveRevision='parallel-write';body.run.team.name='并发赢家';store.set(bodyKey,JSON.stringify(body));};
assert.equal(importSaveData(racing.payload).ok,false);assert.equal(store.get(key),racingHead);
assert.deepEqual([...store.keys()].sort(),racingKeys,'并发失败的暂存不能留在库里');
assert.equal(listSaveSlots().find(e=>e.id==='s2').run.team.name,'并发赢家');
assert.ok(importSaveData(parseSaveExport(JSON.stringify(exportSaveData())).payload).ok);verify();
assert.equal(saveState(other),false,'同档导入也须使旧标签失效');
const target=activateSaveSlot('s2');assert.ok(target);
const bg=activateSaveSlot('s3');assert.ok(bg);const bgHead=store.get(key);
target.team.name='后台更新';assert.ok(saveState(target,{activate:false}));assert.equal(store.get(key),bgHead);
assert.equal(loadState().seed,8103);
assert.ok(deleteSaveSlot('s5'));assert.ok(recoverSaveToEmptySlot(stale));assert.equal(loadState().team.name,'不能覆盖');
const corrupt=head().slots.find(e=>e.id==='s5'),corruptKey=key+'.body.s5.'+corrupt.body;
const prevBody=store.get(corruptKey);store.set(corruptKey,'{bad');
assert.throws(()=>exportSaveData());assert.notEqual(loadState()?.slotId,'s5','活动槽损坏时可只读另一个好槽');
assert.equal(store.get(corruptKey),'{bad');store.set(corruptKey,prevBody);
clearSave();assert.equal(store.has(key),false);assert.equal([...store.keys()].filter(k=>k.startsWith(key+'.body.')).length,0);
console.log('✓ 大多槽：v2 分步迁移/混合续读/只触及本槽/原子配额回滚/旧标签/导入回滚/损坏只读恢复均通过');
