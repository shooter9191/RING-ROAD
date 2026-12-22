// 更新日志按天合并：不丢任何一条，日期不重复，最新一天排在最前。
import assert from 'node:assert/strict';
import { UPDATES } from '../js/data/changelog.js';
import { groupUpdatesByDay } from '../js/screens/changelog.js';

const groups = groupUpdatesByDay(UPDATES);
assert.equal(new Set(groups.map((g) => g.date)).size, groups.length, '一天只能有一张卡');
assert.equal(groups.reduce((n, g) => n + g.items.length, 0), UPDATES.length, '所有更新都要保留');
for (const g of groups) {
  assert.deepEqual(g.items.map((u) => u.title), UPDATES.filter((u) => u.date === g.date).map((u) => u.title), '同一天内保持原顺序，内容不丢');
}
for (const g of groups) assert.ok(g.items.every((u) => u.date === g.date && u.title && u.summary && Array.isArray(u.details)), g.date + ' 当天字段完整');
const today = groups[0];
assert.equal(today.date, UPDATES.map(u => u.date).sort().at(-1), '最新一天排在最前');
assert.ok(today.items.length >= 1);
const later = { ...UPDATES[0], title: '插到后面仍归今天' };
const otherDay = { ...UPDATES[0], date: '2000-01-01', title: '另一天' };
const split = groupUpdatesByDay([UPDATES[0], otherDay, later]);
assert.equal(split.length, 2, '同日更新即使不相邻也归到同一张卡');
assert.deepEqual(split[0].items.map((u) => u.title), [UPDATES[0].title, later.title]);
console.log(`✓ 更新日志按天合并：${groups.length} 天 / ${UPDATES.length} 条；${today.date} 当天 ${today.items.length} 条`);
