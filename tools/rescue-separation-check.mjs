import assert from 'node:assert/strict';
import {newRun,loadState,migrateOldRescueSlots,listSaveSlots,exportSaveData,parseSaveExport,importSaveData,saveState,reserveSaveSlot,deleteSaveSlot,clearSave,pushRecord,loadRecords} from '../js/state.js';
import {EXPERIMENT_SAVE_KEY as F,RESCUE_SAVE_KEY as T,spaceURL} from '../js/save-space.js';
import {RESCUE_SCENARIO as id,RESCUE_FORMAT as fmt,allowsOnlineForFormat} from '../js/sim/season-format.js';
import * as online from '../js/ui/online.js';
const mem=new Map();let reject='',hook;
globalThis.localStorage={getItem:k=>mem.get(k)??null,setItem(k,v){if(reject===k){const e=Error();e.name='QuotaExceededError';throw e;}mem.set(k,String(v));hook?.(k);},removeItem:k=>mem.delete(k),get length(){return mem.size;},key:i=>[...mem.keys()][i]??null};
const go=q=>{globalThis.location=new URL('http://localhost/'+q);};
const exp=()=>go('?experiment=15'),res=()=>go('?challenge=rescue'),main=()=>go('');
const run=(slot,seed,rescue=false)=>({...newRun({seed,seasonFormat:'expanded15'}),slotId:slot,seasonNo:3,saveInstanceId:'instance'+seed,saveRevision:'revision:'+seed,...(rescue?{scenario:{id}}:{})});
const en=(r,t=100)=>({id:r.slotId,run:r,updatedAt:t}),put=(k,slots,act=slots[0]?.id)=>mem.set(k,JSON.stringify({v:2,activeId:act,slots}));
const snap=()=>JSON.stringify([...mem]);const read=k=>JSON.parse(mem.get(k));
main();const m=newRun({seed:8});reserveSaveSlot(m);saveState(m);const mainCopy=exportSaveData(),mainKey=[...mem.keys()][0],mainRaw=mem.get(mainKey);
const old=run('s1',101,true),other=run('s2',102),resident={...run('s1',450,true),seasonFormat:fmt};
exp();put(F,[en(other)]);let before=snap();assert.deepEqual(migrateOldRescueSlots(),{moved:0});assert.equal(snap(),before);
put(F,[en(old),en(other)],'s2');const oldBackup=exportSaveData();put(T,[en(resident)]);res();assert.equal(migrateOldRescueSlots().moved,1);assert.equal(mem.get(mainKey),mainRaw);
assert.deepEqual(read(F),{v:2,activeId:'s2',slots:[en(other)]});assert.deepEqual(read(T).slots[0],en(resident));assert.equal(read(T).activeId,'s1');
const copy={...old,slotId:'s2',seasonFormat:fmt};assert.deepEqual(read(T).slots[1],en(copy));before=snap();assert.equal(migrateOldRescueSlots().moved,0);assert.equal(snap(),before);assert(!allowsOnlineForFormat(copy));
const backup=exportSaveData();assert.equal(backup.formatVersion,5);assert.equal(backup.seasonFormat,fmt);assert.equal(parseSaveExport(JSON.stringify(mainCopy)).ok,false);
exp();assert.equal(parseSaveExport(JSON.stringify(backup)).ok,false);
let imp=parseSaveExport(JSON.stringify(oldBackup));assert(imp.ok);assert.equal(imp.imported,1);assert.equal(imp.skippedOtherSpace,1);assert.equal(imp.payload.slots[0].run.seed,102);
res();imp=parseSaveExport(JSON.stringify(oldBackup));assert(imp.ok);assert.equal(imp.imported,1);assert.equal(imp.skippedOtherSpace,1);assert.equal(imp.payload.slots[0].run.seasonFormat,fmt);
main();assert.equal(parseSaveExport(JSON.stringify(backup)).ok,false);res();clearSave();const restore=parseSaveExport(JSON.stringify(backup));assert(restore.ok);assert(importSaveData(restore.payload).ok);assert.deepEqual(listSaveSlots().map(x=>x.run.seed),[450,101]);
let calls=0;globalThis.fetch=()=>{calls++;throw Error('network');};for(const f of [online.submitScore,online.submitRecord,online.submitChallenge,online.submitDaily])assert.equal((await f({})).ok,false);assert(pushRecord({seasonFormat:fmt}));assert.deepEqual(loadRecords(),[]);assert.equal(calls,0);
// Interrupted migration: copy exists but slot cannot be retired. Preserve source; retry idempotently.
put(F,[en(old),en(other)]);mem.delete(T);reject=F;assert.match(migrateOldRescueSlots().warning,/空间不足/);assert.deepEqual(read(F).slots,[en(old),en(other)]);assert.equal(read(T).slots.length,1);reject='';assert.equal(migrateOldRescueSlots().moved,1);assert.equal(read(T).slots.length,1);
put(F,[en(old),en(other)]);mem.delete(T);reject=T;before=snap();assert(migrateOldRescueSlots().warning);assert.equal(snap(),before);reject='';
const full=Array.from({length:6},(_,i)=>en({...run('s'+(i+1),700+i,true),seasonFormat:fmt}));put(T,full);
before=snap();assert.match(migrateOldRescueSlots().warning,/已满/);assert.equal(snap(),before);exp();assert.deepEqual(listSaveSlots().map(e=>e.run.seed),[102]);assert.equal(loadState().seed,102);assert.equal(deleteSaveSlot('s1'),false);assert.equal(reserveSaveSlot(run('s1',910),{replaceSlot:'s1'}),null);clearSave();assert.equal(snap(),before);
res();assert(deleteSaveSlot('s4'));assert.equal(migrateOldRescueSlots().moved,1);assert.equal(read(T).slots.find(s=>s.id==='s4').run.seed,101);
// Older tab updates the source between copy and retirement. Retain both revisions in separate free slots.
put(F,[en(old),en(other)]);mem.delete(T);const branch={...old,saveRevision:'fork',seasonNo:4};hook=k=>{if(k===T){hook=null;put(F,[en(branch),en(other)]);}};assert.match(migrateOldRescueSlots().warning,/变化/);assert.deepEqual(read(F).slots[0],en(branch));assert.equal(read(T).slots[0].run.seasonNo,3);assert.equal(migrateOldRescueSlots().moved,1);assert.deepEqual(read(T).slots.map(x=>x.run.seasonNo),[3,4]);
// Real v3 pointer-backed slot next to unrelated inline slot. Do not change the ordinary inline entry.
const body=F+'.body.s1.abc';mem.set(F,JSON.stringify({v:3,activeId:'s1',slots:[{id:'s1',body:'abc',updatedAt:98},en(other)]}));mem.set(body,JSON.stringify({updatedAt:100,run:old}));mem.delete(T);assert.equal(migrateOldRescueSlots().moved,1);assert.deepEqual(read(F).slots,[en(other)]);assert.equal(read(F).activeId,'s2');assert.deepEqual(read(T).slots[0],en({...old,seasonFormat:fmt}));assert.equal(mem.get(mainKey),mainRaw);
assert.equal(new URL(spaceURL(true)).search,'?experiment=15');assert.equal(new URL(spaceURL(false)).search,'');
console.log('✓ 三个入口、六槽目录、游标、备份版本与榜单独立；无旧档零写入；旧v2/v3混合、同槽、满槽、配额、跨标签分支、复跑与恢复通过');
