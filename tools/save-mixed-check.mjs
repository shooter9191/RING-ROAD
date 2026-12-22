// 真正调用公开存取API；旧目录只作输入，注入失败后逐字节比对全部原件。
import assert from 'node:assert/strict';
import {SAVE_KEY as key,LEGACY_SAVE_KEY as old,newRun,saveState,loadState,exportSaveData,reserveSaveSlot,listSaveSlots,activateSaveSlot,deleteSaveSlot,legacySaveBranches,recoverLegacyBranch,pendingSaveFailure} from '../js/state.js';
const map=new Map();let block=null;
globalThis.localStorage={getItem:k=>map.get(k)??null,setItem(k,v){if(block?.(k,v))throw Object.assign(Error('quota'),{name:'QuotaExceededError'});map.set(k,String(v));},removeItem:k=>map.delete(k),get length(){return map.size;},key:i=>[...map.keys()][i]};
function sample(id,seed){const r=newRun({seed});return {...r,slotId:id,saveInstanceId:'instance-'+id,saveRevision:'rev-'+id,pad:'x'.repeat(200000)};}
const first=sample('s1',12345),second=sample('s2',42345);
const data={v:2,activeId:'s1',slots:[{id:'s1',updatedAt:12,run:first}]};map.set(old,JSON.stringify(data));
const before=new Map(map);assert.equal(loadState().saveRevision,first.saveRevision);assert.deepEqual(map,before,'只读旧槽不隐式迁移或改写');
let r=newRun({seed:5632});assert.equal(reserveSaveSlot(r),'s2');block=k=>k===key;assert.equal(saveState(r),false);assert.deepEqual(map,before,'目录提交失败应撤销全部暂存，保留原件');
block=null;assert.ok(saveState(r));assert.equal(map.get(old),before.get(old));assert.ok(map.get(key).length<600,'大旧槽不整库双写，仅有继承引用');
const untouched=new Map(map);r=loadState();assert.equal(r.slotId,'s2');assert.ok(saveState(r));assert.equal(map.get(old),before.get(old));assert.equal(map.get(key),untouched.get(key));
const a=activateSaveSlot('s1');a.team.name='新版';assert.ok(saveState(a));data.slots[0].run={...first,saveRevision:'old-newer',team:{...first.team,name:'旧版后续'}};map.set(old,JSON.stringify(data));
assert.equal(saveState(a),false);assert.equal(pendingSaveFailure(a).reason,'conflict');assert.deepEqual(legacySaveBranches().map(x=>x.id),['s1']);assert.equal(recoverLegacyBranch('s1','wrong'),false);
assert.ok(recoverLegacyBranch('s1','old-newer'));assert.deepEqual(legacySaveBranches(),[]);assert.equal(listSaveSlots().length,3);assert.ok(saveState(a));
const saved=exportSaveData();assert.deepEqual(saved.slots.slice(0,3).map(s=>s.run.team.name),['新版',r.team.name,'旧版后续']);
assert.ok(deleteSaveSlot('s1',a.saveRevision));assert.deepEqual(listSaveSlots().map(x=>x.id),['s2','s3']);assert.equal(JSON.parse(map.get(old)).slots[0].run.team.name,'旧版后续');
map.clear();map.set(old,JSON.stringify(first));assert.equal(loadState().slotId,'s1');assert.equal(map.get(key),undefined,'v1 只读不动旧原件');
map.clear();const disk=old+'.body.s2.old-token',rawBody=JSON.stringify({updatedAt:9,run:second});
map.set(old,JSON.stringify({v:3,activeId:'s2',slots:[{id:'s2',updatedAt:9,body:'old-token'}]}));map.set(disk,rawBody);
const inherited=loadState();assert.equal(inherited.seed,second.seed);inherited.team.name='新版接手';assert.ok(saveState(inherited));assert.equal(map.get(disk),rawBody);
console.log('✓ 隔离的旧v1/v2/v3目录、分槽正文和旧原件按需借用；热点不双写，失败回滚；同槽分叉有记录且只另存到空槽。');
