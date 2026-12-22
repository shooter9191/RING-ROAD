import { SAVE_KEY } from '../js/state.js';
// 真实客户端、签名和 Pages handler，存储只在内存里。禁止发外部请求。
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { activateSaveSlot, listSaveSlots, reserveSaveSlot, loadState, newRun, saveState } from '../js/state.js';
import { maybeSubmitPeriod } from '../js/screens/result.js';
import * as board from '../functions/api/leaderboard.js';
import * as daily from '../functions/api/daily.js';
import * as teams from '../functions/api/teams.js';
import * as records from '../functions/api/records.js';
import { fetchTop, submitScore, fetchDaily, submitDaily, fetchChallenges, submitChallenge, fetchRecords, submitRecord } from '../js/ui/online.js';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const local = new Map();
globalThis.localStorage = { getItem: k => local.get(k), setItem: (k, v) => local.set(k, v) };
globalThis.location = new URL('http://127.0.0.1:5178/');
const data = new Map();
const env = { LB: {
  get: async (key, type) => type === 'json' ? JSON.parse(data.get(key) ?? 'null') : data.get(key),
  put: async (key, value) => data.set(key, value),
} };
const serve = async (url, init) => {
  const request = new Request(url, init);
  const api = { leaderboard: board, daily, teams, records }[new URL(url).pathname.split('/').at(-1)];
  const run = request.method === 'POST' ? api.onRequestPost : api.onRequestGet;
  return run({ request, env });
};
globalThis.fetch = serve;
assert.equal((await fetchTop()).online, true, '空榜也是联网成功');
const row = { key: 'test', name: '回归测试', score: 740, seasons: 15, titles: 1, jerseys: 4, best: 230 };
assert.equal((await submitScore(row)).rank, 1);
assert.equal((await submitScore(row)).dup, true);
assert.equal((await fetchTop()).top[0].name, row.name);
for (const [period, key, seasons] of [['daily', '2026-12-15', 1], ['weekly', '2026-W51', 5]]) {
  const res = await submitDaily({ ...row, period, key, seasons, wins: 7, losses: 3, team: '主队' });
  assert.equal(res.rank, 1, res.msg);
  assert.equal((await fetchDaily(period, key)).top[0].score, row.score);
}
const players = ['PG', 'SG', 'SF', 'PF', 'C'].map(pos => ({ cn: pos, pos }));
const team = await submitChallenge({ ...row, seasonNo: 1, paper: 90, w: 7, l: 3, players });
assert.equal(team.ok, true);
assert.equal((await fetchChallenges()).top[0].id, team.id);
const record = await submitRecord({ teamId: team.id, by: row.name, margin: 105, us: 144, them: 39 });
assert.equal(record.ok, true);
assert.equal((await fetchRecords(team.id)).records[0].margin, 105);
console.log('✓ 王朝榜、日榜、周榜、挑战殿堂和战绩签名提交及读回，空榜和重复提交');

const get = env.LB.get;
env.LB.get = async () => { throw Error('unavailable'); };
const down = await fetchTop();
assert.equal(down.online, false, '存储故障不可伪装成在线空榜');
assert.equal(down.top[0].score, row.score, '读失败保留缓存');
assert.equal((await submitScore(row)).ok, false, '读取失败禁止覆盖原榜');
assert.equal((await fetchDaily('daily', '2026-12-15')).online, false);
assert.equal((await fetchChallenges()).online, false);
assert.equal((await fetchRecords()).online, false);
env.LB.get = get;
let attempts = 0;
globalThis.fetch = async (...args) => {
  if (++attempts === 1) throw TypeError('failed to fetch');
  return serve(...args);
};
assert.equal((await fetchTop()).online, true, '短暂断网自动重试');
globalThis.fetch = async () => new Response('<html>首页</html>', { headers: { 'content-type': 'text/html' } });
assert.match((await fetchDaily('daily', '2026-12-15')).msg, /网页/);
let posts = 0;
globalThis.fetch = async () => { posts++; throw TypeError('failed to fetch'); };
assert.equal((await submitScore(row)).ok, false);
assert.equal(posts, 1, '写请求不自动重放');
const duplicate = await submitScore(row);
assert.equal(duplicate.rank, 1, '重复补传失败仍显示同一条本地排名');
assert.equal(duplicate.top[0].id, duplicate.id);
console.log('✓ 存储故障保留原榜、读取重试、网页误响应、写入不重放');

globalThis.document = { querySelector: () => null };
globalThis.fetch = serve;
const run = newRun({ seed: 17 });
run.period = { type: 'daily', key: '2026-12-15' };
run.periodPosted = { daily: 'posting' };
saveState(run);
const pending = maybeSubmitPeriod(run, false);
saveState(newRun({ seed: 18 }));
await pending;
assert.equal(run.periodPosted.daily, true, '刷新后旧的上传中标记不能永久拦住提交');
assert.equal(loadState().seed, 18, '旧请求返回不能覆盖新王朝');
console.log('✓ 日榜中断恢复及新存档保护');
const { startDaily, dailyStatus } = await import('../js/ui/daily.js');
const key = '2026-12-16';
localStorage.setItem('r2r.nick', '小麦');
for (const wins of [4, 8, 6]) {
  const game = newRun({ seed: 123 });
  game.period = { type: 'daily', key };
  assert.ok(startDaily(game));
  game.season.record = { w: wins, l: 10 - wins };
  await maybeSubmitPeriod(game, false);
}
const saved = loadState();
// 客户端 maybeSubmitPeriod 现在把经理名拼进提交名（小麦的<队名>），重试同一条要发同样的 name
const repeated = await submitDaily({ period:'daily', key, name: '小麦的' + saved.team.city + saved.team.name,
  team: saved.team.abbr || '', manager:'小麦', score:880, seasons:1, wins:8, losses:2 });
assert.ok(repeated.ok && repeated.dup, '同一成绩重试不占次数');
const setItem = localStorage.setItem;
localStorage.setItem = (k,v) => { if (k === SAVE_KEY) throw Error('full'); setItem(k,v); };
assert.equal(startDaily({ ...saved, period: { type:'daily', key:'2026-12-18' } }), false);
localStorage.setItem = setItem;
assert.equal(dailyStatus('2026-12-18').remaining, 3, '存档失败退回次数');
assert.equal(dailyStatus(key).remaining, 0);
assert.equal(dailyStatus('2026-12-17').remaining, 3);
assert.equal(startDaily({ ...saved, seed: 321 }), false);
assert.equal(loadState().seed, 123);
const best = (await fetchDaily('daily', key)).top[0];
assert.equal(best.manager, '小麦');
assert.equal(best.score, 880);
assert.equal(dailyStatus(key).best, 880);
const fourth = await submitDaily({ ...row, period:'daily', key, score:1111, seasons:1, wins:10, losses:0, team:'主队' });
assert.equal(fourth.status, 429);
assert.equal((await fetchDaily('daily', key)).top[0].score, 880);
console.log('✓ 每日三次、本机最高分、经理名、隔日重置及第四次拦截');

// 同标签收回执后，内存对象与存档修订号仍一致；不会误报并发冲突。
local.clear();
const sameTab = newRun({seed:222});
sameTab.period = {type:'daily',key:'2026-12-19'};
sameTab.season.record = {w:7,l:3};
assert.ok(saveState(sameTab));
await maybeSubmitPeriod(sameTab,false);
assert.equal(loadState().periodPosted.daily,true);
assert.equal(sameTab.saveRevision,loadState().saveRevision,'回执不能单独升级当前内存对象的磁盘修订号');
assert.ok(saveState(sameTab),'同标签继续存盘不能误报冲突');

// 回执返回前切去另一档，按独立身份确认原档，不改变当前激活槽。
const inactive = newRun({seed:222});
inactive.period = {type:'daily',key:'2026-12-20'};
inactive.season.record = {w:7,l:3};
assert.ok(saveState(inactive));
let finishReceive;
globalThis.fetch = async (...args) => {
  await new Promise(resolve=>{finishReceive=resolve;});
  return serve(...args);
};
const sending = maybeSubmitPeriod(inactive,false);
while (!finishReceive) await new Promise(resolve=>setTimeout(resolve,5));
assert.ok(activateSaveSlot(sameTab.slotId));
finishReceive();
await sending;
const original = listSaveSlots().find(e=>e.id===inactive.slotId);
assert.equal(original.run.periodPosted.daily,true,'迟到的回执仍写入原来保存的王朝');
assert.equal(loadState().saveInstanceId,sameTab.saveInstanceId,'回执不能抢回激活槽');
globalThis.fetch=serve;

// 比种子/创建时间相同还严格：同一槽被同种子、同毫秒的新局替换，旧回执不可认领。
const stale = newRun({seed:333});
stale.period={type:'daily',key:'2026-12-21'};
stale.season.record={w:7,l:3};
assert.ok(saveState(stale));
finishReceive=null;
globalThis.fetch=async (...args)=>{
  await new Promise(resolve=>{finishReceive=resolve;});
  return serve(...args);
};
const delayed=maybeSubmitPeriod(stale,false);
while(!finishReceive) await new Promise(resolve=>setTimeout(resolve,5));
const newer=newRun({seed:stale.seed});
newer.createdAt=stale.createdAt;
newer.period={...stale.period};
assert.equal(reserveSaveSlot(newer,{replaceSlot:stale.slotId}),stale.slotId);
assert.ok(saveState(newer));
finishReceive();
await delayed;
assert.equal(loadState().saveInstanceId,newer.saveInstanceId);
assert.notEqual(loadState().periodPosted?.daily,true,'相同种子与创建时间的不同局仍不可认领对方回执');
globalThis.fetch=serve;
console.log('✓ 同标签种子榜回执不触发自冲突，切档后回执仍确认独立原档，同种子同毫秒也不误认');

// 独立检查部分上传、表演赛回执和真实 handler 去重，全部使用本机模拟网络/存储。
await import('./online-repair-check.mjs');
