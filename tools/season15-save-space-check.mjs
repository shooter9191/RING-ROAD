// 可选传入旧版的绝对源码目录，同一内存 storage 模拟未刷新的旧网页；所有网络均为本机模拟。
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const host='http://127.0.0.1/';
const route=exp=>{globalThis.location=new URL(exp?host+'?experiment=15':host);};
route(false);const m=new Map(),posts=[];
globalThis.localStorage={get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};
globalThis.fetch=async(u,o={})=>{if(o.method==='POST')posts.push(String(u));return new Response('{"ok":true,"id":"mock","rank":1}',{status:200});};
const S=await import('../js/state.js'),D=await import('../js/dynasty.js'),R=await import('../js/ui/recover.js');
function make(s,marker,d=S){const run=d.newRun({seed:s,...(marker?{seasonFormat:'expanded15'}:{})});run.phase='offseason';d.buildSchedule(run);return run;}
const snapshot=()=>JSON.stringify([...m]);const rows=()=>S.listSaveSlots().map(e=>e.run.seed);
const normal=make(110,false);assert.ok(S.saveState(normal));const standard=S.exportSaveData();const header=m.get(S.SAVE_KEY);
route(true);assert.deepEqual(rows(),[],'旧正式槽不可出现在实验区');
assert.equal(S.loadState(),null);const x=make(961,true);D.initLeague(x);assert.ok(S.reserveSaveSlot(x)&&S.saveState(x));
assert.equal(x.slotId,'s1');assert.equal(S.loadState().season.games.length,15);assert.deepEqual(rows(),[961]);assert.equal(m.get(S.SAVE_KEY),header);
const expedition=S.exportSaveData();assert.equal(expedition.formatVersion,3);assert.deepEqual(expedition.kits,[]);
assert.equal(S.parseSaveExport(JSON.stringify(standard)).ok,false);
route(false);assert.deepEqual(rows(),[110]);const before=snapshot();assert.equal(S.saveState(x),false);assert.equal(S.reserveSaveSlot(x),null);assert.equal(S.parseSaveExport(JSON.stringify(expedition)).ok,false);assert.equal(snapshot(),before);
route(true);const fromExp=S.parseSaveExport(JSON.stringify(expedition));assert.ok(fromExp.ok);route(false);assert.equal(S.importSaveData(fromExp.payload).ok,false);
route(true);
const net=await import('../js/ui/online.js');for(const submit of [net.submitScore,net.submitRecord,net.submitChallenge,net.submitDaily])assert.equal((await submit({})).ok,false);
let rr=S.loadState();const next=D.startNextSeason(rr);assert.equal(next.season.games.length,15);assert.ok(S.saveState(next));D.endDynasty(next);assert.ok(S.saveState(next));assert.deepEqual(R.pendingDynasties(),[]);
route(false);for(const dir of [process.env.RR_OLD_032,process.env.RR_OLD_029].filter(Boolean)){
 const get=p=>import(pathToFileURL(resolve(dir,p)).href);const old=await get('js/state.js'),oldRecovery=await get('js/ui/recover.js');
 assert.ok(!(old.listSaveSlots?.()||[]).some(e=>e.run.seed===961));assert.notEqual(old.loadState()?.seed,961);assert.ok(!oldRecovery.pendingDynasties().some(r=>r.seed===961));
 if(old.parseSaveExport){const unchanged=snapshot();assert.equal(old.parseSaveExport(JSON.stringify(expedition)).ok,false);assert.equal(old.parseSaveExport(JSON.stringify(standard)).ok,true);assert.equal(snapshot(),unchanged);}
 const oldRun=old.loadState()||make(29,false,old);if(oldRun.phase!=='offseason')oldRun.phase='offseason';const oldD=await get('js/dynasty.js');const newYear=oldD.startNextSeason(oldRun);assert.equal(newYear.season.games.length,10);assert.ok(old.saveState(newYear)!==false);
 const oldBackup=old.exportSaveData();const imported=S.parseSaveExport(JSON.stringify(oldBackup));assert.ok(imported.ok,imported.error);assert.ok(S.importSaveData(imported.payload).ok);assert.equal(S.loadState().season.games.length,10);
 route(true);assert.equal(S.loadState().seed,961);assert.equal(S.loadState().season.games.length,15);route(false);
}
function mixedBackup(){
 const copy=structuredClone(expedition);copy.kits=['crown'];const normalSlot=structuredClone(standard.slots.find(e=>e.run));normalSlot.id='s2';normalSlot.run.slotId='s2';copy.slots[1]=normalSlot;
 const txt=JSON.stringify({activeId:copy.activeId,slots:copy.slots,kits:copy.kits});let h=0x811c9dc5;for(let i=0;i<txt.length;i++)h=Math.imul(h^txt.charCodeAt(i),0x01000193)>>>0;copy.checksum=h.toString(16).padStart(8,'0');return copy;
}
const mixed=mixedBackup();for(const exp of [false,true]){
 route(exp);const prev=S.parseSaveExport(JSON.stringify(mixed));assert.ok(prev.ok,prev.error);assert.equal(prev.skippedOtherSpace,1);assert.equal(prev.imported,1);assert.ok(S.importSaveData(prev.payload).ok);assert.deepEqual(rows(),[exp?961:110]);assert.equal(m.get('r2r.kit-collection.v1'),undefined);
}
route(true);S.clearSave();assert.deepEqual(rows(),[]);route(false);assert.deepEqual(rows(),[110]);assert.deepEqual(posts,[]);console.log('✓ 正式/实验实际独立目录、游标、同源旧标签、换季、双向清空/分流备份、已收官实验不入旧版补传');
