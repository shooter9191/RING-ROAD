// 版本号校验：更新日志每条记录从 0.1.0 起连续递增，页面/包/日志当前版本一致。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { UPDATES } from '../js/data/changelog.js';
import { APP_VERSION } from '../js/data/version.js';

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const parse = (v, label = 'version') => {
  assert.match(String(v), SEMVER, `${label} 不是三段式版本号: ${v}`);
  return String(v).split('.').map(Number);
};

assert.ok(UPDATES.length > 0, '更新日志为空');
for (const u of UPDATES) {
  assert.ok(u.date, '更新记录缺日期');
  assert.ok(u.version, `更新记录缺版本号: ${u.date} ${u.title}`);
  parse(u.version, `更新记录版本号(${u.title})`);
}

// 日志展示顺序是新在上；按日期从旧到新排，同一天内按原记录倒序还原实际时间。
const byDate = new Map();
for (const u of UPDATES) {
  if (!byDate.has(u.date)) byDate.set(u.date, []);
  byDate.get(u.date).push(u);
}
const chronological = [...byDate.keys()].sort().flatMap((date) => [...byDate.get(date)].reverse());

let prev = parse(chronological[0].version);
assert.deepEqual(prev, [0, 1, 0], '第一条更新必须是 0.1.0');
for (let i = 1; i < chronological.length; i++) {
  const cur = parse(chronological[i].version);
  const minorBump = cur[0] === prev[0] && cur[1] === prev[1] + 1 && cur[2] === 0;
  const patchBump = cur[0] === prev[0] && cur[1] === prev[1] && cur[2] === prev[2] + 1;
  assert.ok(minorBump || patchBump,
    `版本号不连续: ${chronological[i - 1].version} → ${chronological[i].version} (${chronological[i].date} ${chronological[i].title})`);
  prev = cur;
}

const latest = chronological.at(-1);
assert.equal(latest.version, APP_VERSION, '最新更新记录的版本号必须等于 APP_VERSION');
assert.equal(UPDATES[0].version, APP_VERSION, '日志顶部最新一条必须等于 APP_VERSION');

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
assert.equal(pkg.version, APP_VERSION, 'package.json 的 version 必须等于 APP_VERSION');

console.log(`✓ 版本号：${UPDATES.length} 条更新，从 0.1.0 到 ${APP_VERSION}，无跳号/重号`);
