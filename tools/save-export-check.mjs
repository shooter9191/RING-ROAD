// 存档导出/导入回归：往返一致、空槽往返、坏文件与格式不对时拒绝且不覆盖现有存档。
import assert from 'node:assert/strict';
import { KIT_KEY, collectKits, kitArchive, starKit } from '../js/data/kit-collection.js';
import {
  SAVE_KEY, SAVE_SLOT_IDS, SAVE_EXPORT_FORMAT, SAVE_EXPORT_FORMAT_VERSION,
  newRun, saveState, loadState, listSaveSlots, clearSave,
  exportSaveData, parseSaveExport, importSaveData,
} from '../js/state.js';

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => store.delete(k),
};
const make = (seed) => { const r = newRun({ mode: 'blind', seed }); r.phase = 'team'; return r; };
const snapshot = () => listSaveSlots().map(e => [e.id, e.active, e.run.seed, e.run.team.name]);

// 1. 两档 + 四空槽导出：格式标识、6 槽齐全、空槽如实记录。
clearSave();
const a = make(111); a.slotId = 's1'; a.team.name = '导出一号';
const designs = [{name:'深海',kit:{cut:'west',base:'#115577',chest:'深海'}}];
a.team.designs = designs;
collectKits([{champion:true}]);
starKit('2017-备用',true);
const b = make(222); b.slotId = 's4'; b.team.name = '导出四号';
assert.equal(saveState(a), true);
assert.equal(saveState(b), true); // 当前档 s4
const exported = exportSaveData();
assert.deepEqual(exported.kits,['crown','2017-备用']);
store.delete(KIT_KEY);
starKit('2017-客场',true);
assert.equal(exported.format, SAVE_EXPORT_FORMAT);
assert.equal(exported.formatVersion, SAVE_EXPORT_FORMAT_VERSION);
assert.equal(typeof exported.exportedAt, 'string');
assert.equal(exported.activeId, 's4');
assert.deepEqual(exported.slots.map(s => s.id), SAVE_SLOT_IDS);
assert.deepEqual(exported.slots.map(s => (s.run ? s.run.seed : null)), [111, null, null, 222, null, null]);
assert.equal(typeof exported.checksum, 'string');
const text = JSON.stringify(exported);

// 2. 清空后导入往返：槽位、当前档、队名一致；导入前 parse 只校验不写入。
clearSave();
assert.deepEqual(listSaveSlots(), []);
const parsed = parseSaveExport(text);
assert.equal(parsed.ok, true, parsed.error);
assert.equal(parsed.imported, 2);
assert.deepEqual([...kitArchive()],['2017-客场']);
assert.equal(parsed.overwritten, 0);
assert.deepEqual(listSaveSlots(), [], 'parse 阶段不应写入');
assert.equal(importSaveData(parsed.payload).ok, true);
assert.deepEqual(snapshot(), [['s1', false, 111, '导出一号'], ['s4', true, 222, '导出四号']]);
assert.equal(loadState().seed, 222);

// 3. 覆盖导入：现有档被整体替换，parse 报告将覆盖数量。
const c = make(333); c.slotId = 's2'; c.team.name = '将被覆盖';
assert.equal(saveState(c), true);
const parsed2 = parseSaveExport(text);
assert.equal(parsed2.ok, true);
assert.equal(parsed2.overwritten, 3);
assert.equal(importSaveData(parsed2.payload).ok, true);
assert.deepEqual(listSaveSlots()[0].run.team.designs,designs);
assert.deepEqual([...kitArchive()],['2017-客场','crown','2017-备用']);
assert.deepEqual(snapshot(), [['s1', false, 111, '导出一号'], ['s4', true, 222, '导出四号']]);

// 4. 空槽往返：全空导出再导入，清空现有档且不报错。
clearSave();
const emptyText = JSON.stringify(exportSaveData());
// 0.29.10 导出的六个空槽，旧格式没有 kits。
const old = JSON.parse(emptyText);
delete old.kits;
old.formatVersion = 1;
old.checksum = 'b881d395';
const legacy = parseSaveExport(JSON.stringify(old));
assert.equal(legacy.ok,true);
assert.equal(importSaveData(legacy.payload).ok,true);
assert.equal(kitArchive().size,3);
const oldSeason = make(123);
oldSeason.history = [{seasonNo:1,w:4,jerseys:[{num:23}]}];
assert.equal(importSaveData({slots:[{id:'s1',run:oldSeason}]}).ok,true);
assert.ok(kitArchive().has('orbit') && kitArchive().has('dawn'));
clearSave();
const emptyParsed = parseSaveExport(emptyText);
assert.equal(emptyParsed.ok, true, emptyParsed.error);
assert.equal(emptyParsed.imported, 0);
assert.equal(importSaveData(emptyParsed.payload).ok, true);
assert.deepEqual(listSaveSlots(), []);
assert.equal(loadState(), null);

// 5. 坏文件 / 格式不对 / 篡改：一律拒绝，现有存档逐字节不变。
assert.equal(saveState(make(444)), true);
const before = store.get(SAVE_KEY);
const reject = (badText, why) => {
  const res = parseSaveExport(badText);
  assert.equal(res.ok, false, why);
  assert.equal(store.get(SAVE_KEY), before, `${why}：不应覆盖现有存档`);
};
reject('这不是 JSON', '非 JSON');
reject(JSON.stringify({ format: 'other-game', formatVersion: 1, slots: [] }), '格式标识不对');
reject(JSON.stringify({ ...exported, formatVersion: 99 }), '格式版本不对');
reject(JSON.stringify({ ...exported, kits:['pine'] }), '收藏被篡改');
reject(JSON.stringify({ ...exported, kits:['unknown'] }), '无效球衣');
reject(JSON.stringify({ ...exported, slots: 'nope' }), 'slots 不是数组');
const tampered = JSON.parse(text);
tampered.slots[0].run.team.name = '被篡改的队名';
reject(JSON.stringify(tampered), '校验和对不上');
const brokenRun = JSON.parse(text);
brokenRun.slots[0].run = { v: 1, seed: 'bad', roster: [] };
reject(JSON.stringify(brokenRun), '槽内 run 结构损坏');
const dupSlot = JSON.parse(text);
dupSlot.slots[1] = { ...dupSlot.slots[0] };
reject(JSON.stringify(dupSlot), '槽位编号重复');
assert.equal(loadState().seed, 444, '拒绝导入后当前档仍在');

// 6. importSaveData 对未校验 payload 也兜底拒绝。
assert.equal(importSaveData(null).ok, false);
assert.equal(importSaveData({ slots:[],kits:['bad'] }).ok,false);
const setItem = localStorage.setItem;
const previous = store.get(KIT_KEY);
localStorage.setItem = (key,value) => {
  if (key === SAVE_KEY) throw new Error('full');
  setItem(key,value);
};
assert.equal(importSaveData({slots:[],kits:['tide']}).ok,false);
assert.equal(store.get(KIT_KEY),previous);
localStorage.setItem = setItem;
assert.equal(importSaveData({ activeId: 's1', slots: [{ id: 's1', run: { v: 2 } }] }).ok, false);
assert.equal(store.get(SAVE_KEY), before);

console.log('✓ 存档导出/导入：6 槽打包往返、空槽往返、坏文件/错格式/篡改拒绝且不覆盖');
