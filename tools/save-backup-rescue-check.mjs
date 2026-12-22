// 目录依然能识别槽号时，只修坏槽/空槽；坏目录不做全库替换。真实浏览器点击见 save-entry-browser-check。
import assert from 'node:assert/strict';
import {SAVE_KEY as key,LEGACY_SAVE_KEY as old,newRun,reserveSaveSlot,saveState,loadState,listSaveSlots,exportSaveData,exportHealthySlots,recoveryOriginalFiles,readRecoveryOriginal,damagedSaveSummary,parseSaveExport,importSaveData,activateSaveSlot} from '../js/state.js';
const mem=new Map();let fail=null;globalThis.localStorage={get length(){return mem.size;},key:i=>[...mem.keys()][i],getItem:k=>mem.get(k)??null,removeItem:k=>mem.delete(k),setItem(k,v){if(fail?.(k,v))throw Object.assign(Error('full'),{name:'QuotaExceededError'});mem.set(k,String(v));}};
function data(){mem.clear();for(const [i,txt] of [[1,'要救的存档'],[2,'本机完好']]){const r=newRun({seed:i*333});r.team.name=txt;r.heavy='xx'.repeat(110000);reserveSaveSlot(r);assert.ok(saveState(r));}const backup=exportSaveData();const g=listSaveSlots().find(e=>e.id==='s2').run;g.team.name='比备份更新的健康进度';assert.ok(saveState(g));
const head=JSON.parse(mem.get(key)),k1=key+'.body.s1.'+head.slots.find(e=>e.id==='s1').body,k2=key+'.body.s2.'+head.slots.find(e=>e.id==='s2').body;mem.set(k1,'broken-body');return {backup,k1,k2};}
const storageCopy=()=>new Map(mem);
let {backup,k1,k2}=data();assert.throws(exportSaveData);assert.deepEqual(damagedSaveSummary(),{healthy:['s2'],damaged:['s1'],unknownLegacy:false});assert.deepEqual(exportHealthySlots().slots.filter(x=>x.run).map(x=>x.run.team.name),['比备份更新的健康进度']);
const untouched=mem.get(k2),hdr=mem.get(key),copy=storageCopy();let preview=parseSaveExport(JSON.stringify(backup));assert.equal(preview.ok,true);assert.equal(preview.rescue,true);assert.deepEqual(preview.targets,[{from:'s1',to:'s1'}]);assert.deepEqual(preview.protected,['s2']);assert.deepEqual(mem,copy);
let falsified=structuredClone(backup);falsified.slots[0].run.team.name='文件坏了';assert.equal(parseSaveExport(JSON.stringify(falsified)).ok,false);assert.deepEqual(mem,copy);
fail=k=>k===key;assert.equal(importSaveData(preview.payload).ok,false);assert.deepEqual(mem,copy);fail=null;
mem.set(k1,'changed-bad-body');assert.equal(importSaveData(preview.payload).ok,false);assert.equal(mem.get(k2),untouched);mem.set(k1,'broken-body');
preview=parseSaveExport(JSON.stringify(backup));let live=loadState();live.another='confirmed elsewhere';assert.ok(saveState(live));assert.equal(importSaveData(preview.payload).ok,false);const fresh=mem.get(k2);
preview=parseSaveExport(JSON.stringify(backup));preview.targets[0].to='s2'; // 显示副本不应影响私有确认计划
assert.ok(importSaveData(preview.payload).ok);assert.equal(mem.get(k2),fresh,'健康正文必须逐字节不动');assert.equal(loadState().slotId,'s2');assert.equal(readRecoveryOriginal(recoveryOriginalFiles()[0]).slots[0].raw,'broken-body','损坏原文字可下载还原');assert.equal(listSaveSlots().find(e=>e.id==='s1').run.team.name,'要救的存档');assert.equal(importSaveData(preview.payload).ok,false);
({backup,k1,k2}=data());mem.delete(k1);assert.ok(importSaveData(parseSaveExport(JSON.stringify(backup)).payload).ok);
({backup}=data());const v2=structuredClone(backup);mem.clear();mem.set(key,JSON.stringify({v:2,activeId:'s2',slots:[{id:'s1',updatedAt:2,run:{broken:true}},v2.slots[1]]}));const good=v2.slots[1].run.saveRevision;
assert.ok(importSaveData(parseSaveExport(JSON.stringify(backup)).payload).ok);assert.equal(listSaveSlots().find(e=>e.id==='s2').run.saveRevision,good);
for(const wrong of [null,'{bad-old-index', JSON.stringify({v:3,activeId:'s1',slots:[{id:'s1',body:'invalid token /'}]})]){
 ({backup}=data());mem.clear();const oldHead={v:2,activeId:'s1',slots:backup.slots.filter(x=>x.run)};mem.set(old,JSON.stringify(oldHead));
 const protectedRun=loadState();protectedRun.newMarker='owned1';assert.ok(saveState(protectedRun));const new3=newRun({seed:3333});reserveSaveSlot(new3);assert.ok(saveState(new3));
 if(wrong)mem.set(old,wrong);else mem.delete(old);
 assert.equal(loadState().slotId,'s3');new3.newMarker='still-writable';assert.ok(saveState(new3),'健康新槽不能被独立旧目录卡死');
 if(!wrong){assert.deepEqual(listSaveSlots({strict:true}).map(e=>e.id),['s1','s3']);assert.deepEqual(exportSaveData().slots.filter(e=>e.run).map(e=>e.id),['s1','s3']);}
 else{const status=damagedSaveSummary();assert.ok(status.unknownLegacy);assert.deepEqual(status.healthy,['s1','s3']);assert.deepEqual(exportHealthySlots().slots.filter(e=>e.run).map(e=>e.id),['s1','s3']);
 const plan=parseSaveExport(JSON.stringify(backup));assert.ok(plan.rescue);assert.deepEqual(plan.targets,[{from:'s2',to:'s2'}]);assert.ok(importSaveData(plan.payload).ok);assert.equal(mem.get(old),wrong);assert.ok(activateSaveSlot('s2'));}
}
console.log('✓ 坏/缺正文、旧源清除/损坏、健康槽部分导出、保护式备份修复、无确认/过期/配额失败均不覆盖完好内容；旧损坏原件保持原样');
