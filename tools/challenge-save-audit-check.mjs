// #11、#12 存档专项；只用本地存储/离线赛果。#13 的异步确认见 challenge-save-audit-browser.cjs。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../js/state.js';
import * as C from '../js/data/chain-rewards.js';
import { loadCleared } from '../js/data/challenges.js';
import { loadBadges } from '../js/data/badges.js';
import { pendingDynasties, markUploaded, dynastyUploadKey } from '../js/ui/recover.js';
import { playChallenge } from './challenge-winner-fixture.mjs';

globalThis.document = { querySelector: () => null };
const m = new Map(); let block;
globalThis.localStorage = {
  get length() { return m.size; }, key: i => [...m.keys()][i],
  getItem: k => m.get(k) ?? null, removeItem: k => m.delete(k),
  setItem: (k,v) => { if (k===block) throw Error('quota'); m.set(k,String(v)); },
};
const parsed = b => { const p=S.parseSaveExport(JSON.stringify(b)); assert.ok(p.ok,p.error);return p.payload; };
const restore = b => assert.ok(S.importSaveData(parsed(b)).ok);
const checksummedV2 = b => {
  const {activeId,slots,kits} = b;
  const text=JSON.stringify({activeId,slots,kits}); let h=0x811c9dc5;
  for(let i=0; i<text.length;i++) h=Math.imul(h^text.charCodeAt(i),0x01000193)>>>0;
  return {format:b.format,formatVersion:2,activeId,slots,kits,checksum:h.toString(16).padStart(8,'0')};
};
let run;
for (const seed of [36,...Array.from({length:100},(_,i)=>i+1).filter(x=>x!==36)]) {
  m.clear(); run=playChallenge(seed); if (run?.champion) break;
}
assert.ok(run?.champion && run.bracket.champion==='me' && run.phase==='result');
assert.equal(run.season.idx,10);assert.equal(run.roster.length,8);
if (process.env.CHALLENGE_WINNER_FILE) fs.writeFileSync(process.env.CHALLENGE_WINNER_FILE,JSON.stringify(run));
console.log('真实挑战冠军：seed', run.seed, run.season.record, '总场数',run.stats.team.games);
m.clear();delete run.slotId;delete run.saveInstanceId;delete run.saveRevision;
assert.ok(S.saveState(run));
block=C.CHAIN_KEY;
const failure=C.recordChainResult(run,true);
assert.equal(failure.stored,false);assert.deepEqual(C.clearedStages(C.loadChain()),[]);
assert.ok(!run.chainResultLogged);
block=undefined;
const stored=C.recordChainResult(run,true);
assert.ok(stored.firstClear && stored.stored);run.chainEvents=stored;assert.ok(S.saveState(run));
const first=C.loadChain().stages['chain-cap'];
assert.equal(first.clearCount,1);
assert.ok(C.setActiveTitle(C.loadChain(),null)); // 尊重玩家手动卸下，不在迁移时自动戴回
const backup=S.exportSaveData();
assert.equal(backup.formatVersion,4);
assert.ok(backup.chain.stages['chain-cap']);assert.equal(backup.chain.activeTitle,null);
const old=checksummedV2(backup);
const bogus=structuredClone(backup);bogus.chain.stages['chain-cap'].clearCount++;
assert.equal(S.parseSaveExport(JSON.stringify(bogus)).ok,false);
const noProof=structuredClone(backup);noProof.chain.stages['chain-cap']={};
assert.equal(S.parseSaveExport(JSON.stringify(noProof)).ok,false);
m.clear(); restore(backup); restore(backup);
assert.deepEqual(C.loadChain().stages['chain-cap'],first);assert.equal(C.loadChain().activeTitle,null);
assert.ok(loadCleared().has('chain-cap') && loadBadges().includes('chain-cap'));
const c=S.loadState();assert.ok(C.recordChainResult(c,true).firstClear);assert.equal(C.loadChain().stages['chain-cap'].clearCount,1);
m.clear();restore(old);let st=C.loadChain().stages['chain-cap'];assert.ok(st.recovered);
assert.deepEqual(st.roster,first.roster);assert.equal(st.clearedAt,'');assert.equal(st.manager,'未记录');
const recovered=JSON.stringify(st); restore(old); assert.equal(JSON.stringify(C.loadChain().stages['chain-cap']),recovered);
m.clear();restore({...old,...checksummedV2({...old,slots:old.slots.map(s=>s.run?{...s,run:{...s.run,champion:false,chainEvents:undefined}}:s)})});
assert.deepEqual(C.clearedStages(C.loadChain()),[],'无冠军不能仅按关卡名字发环');
m.clear(); const local=S.newRun({seed:42});assert.ok(S.saveState(local));const untouched=m.get(S.SAVE_KEY);
const incoming=parsed(backup);block=C.CHAIN_KEY;assert.equal(S.importSaveData(incoming).ok,false);
assert.equal(m.get(S.SAVE_KEY),untouched);assert.ok(!m.has(C.CHAIN_KEY));assert.ok(!m.has('r2r.kit-collection.v1'));
block=S.SAVE_KEY;assert.equal(S.importSaveData(incoming).ok,false);
assert.equal(m.get(S.SAVE_KEY),untouched);assert.ok(!m.has(C.CHAIN_KEY));assert.ok(!m.has('r2r.kit-collection.v1'));block=undefined;
m.clear();
restore(backup);S.clearSave(); // 陈列柜已独立于所有已删除槽位
const noSlots=S.exportSaveData(); assert.equal(noSlots.slots.filter(s=>s.run).length,0); m.clear(); restore(noSlots);
assert.deepEqual(C.loadChain().stages['chain-cap'],first);
globalThis.location=new URL('http://localhost/?experiment=15');
assert.equal(S.exportSaveData().formatVersion,3);assert.ok(!S.exportSaveData().chain);assert.equal(S.parseSaveExport(JSON.stringify(backup)).ok,false);
globalThis.location=new URL('http://localhost/');assert.deepEqual(C.loadChain().stages['chain-cap'],first);
// 已从槽删除的完整铁链/回响/手选全迁；两份各自拥有不同链环的柜不能互相覆盖。
const remoteShelf=C.loadChain();const sourceFirst=structuredClone(remoteShelf.stages['chain-cap']);
for(const id of C.CHAIN_ORDER.slice(1)) {
  const fixture=S.newRun({seed:432}), candidate=structuredClone(run);
  candidate.onlineKeyId=fixture.onlineKeyId;candidate.challenge={id};delete candidate.chainEvents;
  assert.ok(C.recordChainResult(candidate,true).stored);
}
const gauntlet=C.loadChain();assert.equal(C.startGauntlet(gauntlet),'chain-cap');
for(const [index,id] of C.CHAIN_ORDER.entries()){
  const challenger=S.newRun({seed:123});challenger.challenge={id};challenger.chainGauntlet={index};
  assert.ok(C.recordChainResult(challenger,true).stored);
}
for (const [i,id] of C.CHAIN_ORDER.slice(0,2).entries()) {
  const challenger=S.newRun({seed:702+i});challenger.challenge={id};challenger.chainCode=C.chainCodeOf(id,challenger.seed);
  assert.ok(C.recordChainResult(challenger,true).stored);
}
assert.ok(C.setActiveTitle(C.loadChain(),'iron'));
const cabinetOnly=S.exportSaveData(), rawCabinet=C.loadChain();
assert.equal(cabinetOnly.slots.filter(s=>s.run).length,0);
assert.equal(C.echoWins(rawCabinet),2);assert.equal(rawCabinet.gauntlet.wins,1);
m.clear();restore(cabinetOnly);restore(cabinetOnly);assert.deepEqual(C.loadChain(),rawCabinet);
const unrelated=S.newRun({seed:992});assert.equal(S.exportUnsavedRun(unrelated).chain,undefined,'单局文件不附其他球队陈列柜');
m.clear();restore(noSlots);assert.ok(C.setActiveTitle(C.loadChain(),null));restore(cabinetOnly);
const combined=C.loadChain();assert.equal(combined.activeTitle,null);assert.equal(combined.gauntlet.wins,1);
assert.equal(combined.stages['chain-cap'].seed,sourceFirst.seed);
console.log('✓ #11 拒绝写入不假报；真实回执、手选外观、无存档的陈列柜可迁；v2 只复原在档冠军，重复导入、失败双向回滚与实验区隔离');

for (const legacyId of [false,true]) {
  m.clear();
  const a=S.newRun({seed:317}), b=S.newRun({seed:317});
  if(legacyId) {delete a.onlineKeyId;delete b.onlineKeyId;}
  for(const r of [a,b]){
    r.legacy={seasons:2,score:314,titles:1,jerseys:2,best:230};
    r.bestSeason={seasonNo:2,w:8,l:2,players:[]};
    assert.ok(S.reserveSaveSlot(r));assert.ok(S.saveState(r));
  }
  m.set(S.RECORD_KEY,JSON.stringify([{...a,ranked:true,ts:100,legacyScoreSubmitted:true}]));
  const base=S.exportSaveData();let pending=pendingDynasties();assert.equal(pending.length,2,'同种子同分独立局不合');
  const key=dynastyUploadKey(pending[0],2,pending[0].name);
  for(let i=0;i<3;i++){
    restore(base);pending=pendingDynasties();
    assert.equal(pending.length,2);assert.ok(pending[0].scoreSubmitted && !pending[0].challengeSubmitted);
    assert.equal(dynastyUploadKey(pending[0],2,pending[0].name),key);
    assert.notEqual(S.loadState().saveInstanceId,b.saveInstanceId);
  }
  markUploaded(pending[0],{scoreSubmitted:true,challengeSubmitted:true});
  assert.equal(pendingDynasties().length,1,'另一独立王朝不能被首个回执标记');
  restore(base);assert.equal(pendingDynasties().length,1,'同一备份还原不复活已传的王朝');
}
console.log('✓ #12 连续三次重导正式备份、现代/旧身份各一组：同一份王朝不分裂，独立同种子不误合，成绩与阵容的部分回执各自保留；未连真实榜。');
