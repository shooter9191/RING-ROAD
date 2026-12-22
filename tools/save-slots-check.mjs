// 多存档槽回归：旧 v1 单档迁移、独立写回、游标切换、删除、满槽替换与写失败保护。
import assert from 'node:assert/strict';
import {
  SAVE_KEY, SAVE_SLOT_LIMIT, SAVE_SLOT_IDS, newRun, saveState, loadState,
  listSaveSlots, reserveSaveSlot, activateSaveSlot, deleteSaveSlot, clearSave,
  exportSaveData, parseSaveExport, importSaveData, exportUnsavedRun, recoverSaveToEmptySlot, afterDurableSave, pendingSaveFailure,
} from '../js/state.js';

const store = new Map();
let failWrites = false;
let failReads = 0;
let clock = 1000;
Date.now = () => ++clock;
globalThis.localStorage = {
  getItem: k => { if (k === SAVE_KEY && failReads > 0) { failReads--; throw new Error('read error'); } return store.has(k) ? store.get(k) : null; },
  setItem: (k, v) => { if (failWrites) throw new Error('quota'); store.set(k, String(v)); },
  removeItem: k => store.delete(k),
};
const raw = () => JSON.parse(store.get(SAVE_KEY));
const make = (seed, mode = 'blind') => { const r = newRun({ mode, seed }); r.phase = 'team'; return r; };

// 1. 空库 → 首个空槽 s1；新档独立写回。
assert.equal(SAVE_SLOT_LIMIT, 6);
assert.deepEqual(SAVE_SLOT_IDS, ['s1', 's2', 's3', 's4', 's5', 's6']);
assert.deepEqual(listSaveSlots(), []);
const a = make(101);
assert.equal(reserveSaveSlot(a), 's1');
assert.equal(a.slotId, 's1');
assert.equal(store.has(SAVE_KEY), false, '预留槽位不应提前写盘');
assert.equal(saveState(a), true);
assert.equal(loadState().seed, 101);
assert.equal(raw().v, 2);
assert.equal(raw().activeId, 's1');

const b = make(202);
assert.equal(reserveSaveSlot(b), 's2');
assert.equal(saveState(b), true);
assert.equal(loadState().seed, 202, '开新档后应激活新槽');
assert.deepEqual(listSaveSlots().map(e => [e.id, e.active, e.run.seed]), [['s1', false, 101], ['s2', true, 202]]);

// 2. 写回按 run.slotId 定位，不能串档；写入失败原存档原封不动。
a.team.name = '独立一号档';
assert.equal(saveState(a), true);
let slots = listSaveSlots();
assert.equal(slots.find(e => e.id === 's2').run.team.name !== '独立一号档', true);
assert.equal(slots.find(e => e.active).id, 's1');
const beforeFail = store.get(SAVE_KEY);
failWrites = true;
b.team.name = '不应写入';
assert.equal(saveState(b), false);
failWrites = false;
assert.equal(store.get(SAVE_KEY), beforeFail);
assert.equal(loadState().team.name, '独立一号档');

// 3. 后台更新不抢 activeId；激活槽位确能切回另一局。
assert.equal(activateSaveSlot('s2').seed, 202);
assert.equal(saveState(a, { activate: false }), true);
assert.equal(raw().activeId, 's2');
assert.equal(loadState().seed, 202);
assert.equal(activateSaveSlot('missing'), null);
assert.equal(activateSaveSlot('s1').seed, 101);

// 4. 删除：删当前槽自动切到最近保存的剩余槽；删非当前槽不动游标。
assert.equal(deleteSaveSlot('s2'), true);
assert.equal(raw().activeId, 's1');
assert.deepEqual(listSaveSlots().map(e => e.id), ['s1']);
assert.equal(deleteSaveSlot('s2'), false);
assert.equal(deleteSaveSlot('missing'), false);

// 5. 六格全满：普通开局拒绝预留，指定覆盖只改新 run 目标，不提前破坏旧档。
clearSave();
const six = [];
for (let i = 0; i < SAVE_SLOT_LIMIT; i++) {
  const r = make(500 + i);
  assert.equal(reserveSaveSlot(r), `s${i + 1}`);
  assert.equal(saveState(r), true);
  six.push(r);
}
assert.equal(listSaveSlots().length, 6);
assert.equal(raw().activeId, 's6');
const extra = make(999);
assert.equal(reserveSaveSlot(extra), null);
assert.equal(extra.slotId, undefined);
assert.equal(reserveSaveSlot(extra, { replaceSlot: 's3' }), 's3');
assert.equal(extra.slotId, 's3');
assert.equal(raw().slots.find(e => e.id === 's3').run.seed, 502, '覆盖确认前旧档仍在');
assert.equal(raw().slots.length, 6);
assert.equal(reserveSaveSlot(make(998), { replaceSlot: 's99' }), null);
assert.equal(deleteSaveSlot('s2'), true);
assert.equal(raw().activeId, 's6', '删非当前槽不应切档');
assert.equal(reserveSaveSlot(make(997)), 's2');

// 6. 旧 v1 单档原地迁移到 s1，不丢进度，不重复迁移。
clearSave();
const legacyRun = make(4242, 'free');
legacyRun.team.name = '旧单档球队';
store.set(SAVE_KEY, JSON.stringify(legacyRun));
const migrated = listSaveSlots();
assert.equal(migrated.length, 1);
assert.equal(migrated[0].id, 's1');
assert.equal(migrated[0].active, true);
assert.equal(migrated[0].run.seed, 4242);
assert.equal(migrated[0].run.team.name, '旧单档球队');
assert.equal(raw().v, 2);
assert.equal(raw().slots[0].run.slotId, 's1');
assert.equal(loadState().seed, 4242);
assert.equal(listSaveSlots().length, 1);

// 7. 损坏槽 / 重复槽 / 失效 activeId 都可恢复；无效 v1 不迁移。
clearSave();
store.set(SAVE_KEY, JSON.stringify({
  v: 2, activeId: 's9', slots: [
    { id: 's2', updatedAt: 20, run: six[1] },
    { id: 's2', updatedAt: 30, run: six[2] },
    { id: 'bogus', updatedAt: 40, run: six[3] },
    { id: 's1', updatedAt: 50, run: { v: 2, roster: [] } },
    null,
  ],
}));
const repaired = listSaveSlots();
assert.deepEqual(repaired.map(e => [e.id, e.active]), [['s2', true]]);
assert.equal(loadState().seed, 501);
clearSave();
store.set(SAVE_KEY, JSON.stringify({ v: 1, seed: 'bad', roster: [] }));
assert.equal(loadState(), null);
assert.equal(listSaveSlots().length, 0);
assert.equal(saveState(null), false);

console.log('✓ 多存档槽：旧单档迁移、六槽独立读写、切换、删除、满槽覆盖与写失败保护');

// 8. 同种子重开、删档、其他标签覆盖 / 导入，旧对象不得夺回槽位。
clearSave();
const original = make(777);
assert.equal(reserveSaveSlot(original), 's1');
assert.equal(saveState(original), true);
const neighbor = make(888);
assert.equal(reserveSaveSlot(neighbor), 's2');
assert.equal(saveState(neighbor), true);
assert.equal(activateSaveSlot('s1').seed, 777);
const staleTab = loadState();
assert.equal(deleteSaveSlot('s1'), true);
const replacement = make(777);
replacement.createdAt = staleTab.createdAt;
replacement.team.name = '同种子新局';
assert.equal(reserveSaveSlot(replacement), 's1');
assert.equal(saveState(replacement), true);
staleTab.team.name = '旧标签';
assert.equal(saveState(staleTab), false, '同种子、同创建时间的新局不应被旧标签覆盖');
assert.equal(raw().slots[0].run.team.name, '同种子新局');
assert.equal(raw().slots[1].run.seed, 888);
const tabA = loadState(), tabB = loadState();
tabB.team.name = '另一标签已推进';
assert.equal(saveState(tabB), true);
tabA.team.name = '较早的内存版本';
assert.equal(saveState(tabA), false, '同一局另一个标签已存档后，旧版本不能回写');
const preImport = loadState();
const exportedAgain = parseSaveExport(JSON.stringify(exportSaveData()));
assert.equal(importSaveData(exportedAgain.payload).ok, true);
assert.equal(saveState(preImport, {activate:false}), false, '即使导入同一文件，也不得恢复旧标签写入资格');
const a1 = make(44), a2 = make(55);
assert.equal(reserveSaveSlot(a1), 's3');
assert.equal(reserveSaveSlot(a2), 's3');
assert.equal(saveState(a2), true);
assert.equal(saveState(a1), false, '两个标签同时预留同一空槽后，不得覆盖已成功开局的另一个标签');

// 9. 短暂读取失败绝不按空库写回；重试后原有档继续可用。
const pending = activateSaveSlot('s2');
const disk = store.get(SAVE_KEY);
pending.team.name = '待存盘的变化';
failReads = 1;
assert.equal(saveState(pending), false);
assert.equal(store.get(SAVE_KEY), disk);
assert.equal(raw().slots.length, 3);
assert.equal(raw().slots[1].run.team.name === '待存盘的变化', false);
assert.equal(saveState(pending), true, '读错误消失后能保存未丢失的内存进度');
assert.equal(raw().slots[1].run.team.name, '待存盘的变化');

const damaged = '{"v":2,';
store.set(SAVE_KEY, damaged);
assert.equal(saveState(make(22)), false, '损坏数据不能按空库覆盖');
assert.equal(store.get(SAVE_KEY), damaged);
assert.equal(reserveSaveSlot(make(11)), null);
assert.throws(()=>exportSaveData(), '读取失败不能导出假空档');
console.log('✓ 槽位并发/同种子替换/导入保护与短暂读失败回归');

// 10. 损坏信封虽然可只读找出完好槽，但禁止把被过滤的部分写没。
const malformed = JSON.stringify({v:2, activeId:'s1', slots:[{id:'s1', updatedAt:1, run:make(700)}, {id:'s2', updatedAt:2, run:{v:1}}]});
store.set(SAVE_KEY, malformed);
const goodPart = loadState();
assert.equal(goodPart.seed, 700);
goodPart.team.name = '尝试更新';
assert.equal(saveState(goodPart), false);
assert.equal(store.get(SAVE_KEY), malformed);

// 11. 写失败内存保留，回调必须在真正写入后执行；冲突只能安全另存新槽。
clearSave();
const repair = make(701);
assert.equal(saveState(repair), true);
const older = loadState();
repair.team.name = '新写入的进度';
assert.equal(saveState(repair), true);
older.team.name = '未写盘的进度';
assert.equal(saveState(older), false);
assert.equal(pendingSaveFailure(older).reason,'conflict');
const rescue = exportUnsavedRun(older);
assert.equal(parseSaveExport(JSON.stringify(rescue)).ok,true);
assert.equal(rescue.slots.filter(e=>e.run).length,1);
let resumed = false;
afterDurableSave(older,()=>{resumed=true;});
assert.equal(resumed,false);
assert.equal(recoverSaveToEmptySlot(older),true);
await Promise.resolve();
assert.equal(resumed,true);
assert.equal(raw().slots[0].run.team.name, '新写入的进度');
assert.equal(raw().slots[1].run.team.name, '未写盘的进度');
assert.notEqual(raw().slots[0].run.saveInstanceId,raw().slots[1].run.saveInstanceId);
console.log('✓ 残损存档写保护、失败后回调延迟、应急导出、冲突另存');
