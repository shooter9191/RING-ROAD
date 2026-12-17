// 挑战链奖励：链环、称号、皮肤、篮球、挑战码回响、铁链四连。全部纯逻辑，不碰比赛/经营数值。
import assert from 'node:assert/strict';
import { newRun } from '../js/state.js';
import { applyChallenge, CHALLENGE_BY_ID } from '../js/data/challenges.js';
import { POOL } from '../js/data/players.js';
import * as chain from '../js/data/chain-rewards.js';

const store = new Map();
const realLocalStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};
globalThis.localStorage = realLocalStorage;
localStorage.setItem('r2r.nick', '小麦');

function makeRun(stageId, over = {}) {
  const run = newRun({ mode: 'blind', seed: 123456 });
  applyChallenge(run, CHALLENGE_BY_ID[stageId]);
  run.phase = 'season';
  run.team = { city: '西雅图', name: '猛犸', abbr: 'MAM', palette: { primary: '#6b3fa0', secondary: '#d9b25f' } };
  run.roster = POOL.slice(0, 8);
  run.season = { ...run.season, record: { w: 8, l: 2 } };
  return Object.assign(run, over);
}

function unlockAll() {
  for (const id of chain.CHAIN_ORDER) chain.recordChainResult(makeRun(id), true);
}

function walkKeys(obj, hit, path = '') {
  if (!obj || typeof obj !== 'object') return;
  for (const [k, v] of Object.entries(obj)) {
    const p = path ? `${path}.${k}` : k;
    // 注意：挑战链四关的奖励 id 里带 "cap"（紧箍咒，chain-cap），那是名字不是工资帽；
    // 这里只抓真正的数值加成字段名（bonus/buff/capLimit/工资帽 delta 等）。
    if (/bonus|buff|boost|prob|chance|rating|modifier|multiplier/i.test(k) || /cap(limit|delta|add|bonus)/i.test(k)) hit.push(p);
    if (v && typeof v === 'object') walkKeys(v, hit, p);
  }
}

/* 1) 初始状态：没有奖励、没有皮肤、没有挑战码 */
{
  store.clear();
  localStorage.setItem('r2r.nick', '小麦');
  const c = chain.loadChain();
  assert.equal(c.activeTitle, null);
  assert.equal(c.activeSkin, null);
  assert.equal(c.activeBall, 'classic');
  assert.equal(c.gauntlet.active, false);
  assert.deepEqual(chain.unlockedTitles(c), []);
  assert.deepEqual(chain.unlockedBalls(c).map((b) => b.id), ['classic']);
  assert.equal(chain.isChainStage('chain-cap'), true);
  assert.equal(chain.isChainStage('standard'), false);
  assert.equal(chain.isChainStage('daily'), false);
  assert.equal(chain.codeForStage(c, 'chain-cap'), null);
  assert.equal(chain.startGauntlet(c), null, '没全通不能开铁链');
  assert.ok(chain.stageRewardLine('chain-cap').includes('紧箍咒幸存者'));

  const run = makeRun('chain-cap');
  assert.deepEqual(chain.paletteOf(run), run.team.palette, '没皮肤时用本队配色');
  assert.deepEqual(chain.ballColorsOf(c), chain.CHAIN_BALLS.classic.colors);
  assert.equal(chain.recordChainResult(makeRun('standard'), true), null, '非挑战链不记奖励');
  assert.equal(chain.recordChainResult(makeRun('free'), true), null, '娱乐局不记链环');
  console.log('✓ 初始状态：无奖励、无皮肤、非挑战链不记');
}

/* 2) 链一通关：链环入柜 + 自动解锁/佩戴称号/皮肤/篮球；不碰任何数值 */
{
  store.clear();
  localStorage.setItem('r2r.nick', '小麦');
  const run = makeRun('chain-cap');
  const before = JSON.stringify({ roster: run.roster, cap: run.cap, season: run.season, system: run.system, training: run.training });
  const ev = chain.recordChainResult(run, true);
  assert.equal(JSON.stringify({ roster: run.roster, cap: run.cap, season: run.season, system: run.system, training: run.training }), before, '奖励不改比赛/经营数值');
  assert.ok(ev.firstClear);
  assert.equal(ev.reClear, false);
  assert.equal(ev.fullClear, false);
  assert.deepEqual(ev.newRewards.map((r) => `${r.kind}:${r.id}`).sort(), ['ball:cap', 'skin:cap', 'title:cap']);
  assert.equal(ev.title.id, 'cap');
  assert.equal(ev.skin.id, 'cap');
  assert.equal(ev.ball.id, 'cap');

  const c = chain.loadChain();
  const st = c.stages['chain-cap'];
  assert.equal(st.manager, '小麦');
  assert.equal(st.team.name, '猛犸');
  assert.equal(st.record.w, 8);
  assert.equal(st.seed, run.seed);
  assert.equal(st.roster.length, 8);
  assert.equal(st.roster[0].id, run.roster[0].id);
  assert.ok(Number.isFinite(st.roster[0].ovr));
  assert.ok(st.condition.includes('$110M'));
  assert.equal(st.clearCount, 1);
  assert.equal(c.activeTitle, 'cap');
  assert.equal(c.activeSkin, 'cap');
  assert.equal(c.activeBall, 'cap');
  assert.deepEqual(chain.paletteOf(run), chain.CHAIN_SKINS.cap.palette);
  assert.deepEqual(chain.ballColorsOf(c), chain.CHAIN_BALLS.cap.colors);
  assert.deepEqual(chain.chainUsedPlayers(c)[run.roster[0].id], ['chain-cap']);
  assert.equal(chain.clearedStages(c).join(','), 'chain-cap');
  assert.equal(chain.nextStageOf(c), 'chain-nostar');
  assert.equal(chain.codeForStage(c, 'chain-cap'), chain.chainCodeOf('chain-cap', run.seed));
  console.log('✓ 链一：链环入柜、自动佩戴、数值不变');
}

/* 3) 再次通关同一关：保留首通阵容，只计次数，不重复发奖励 */
{
  const c0 = chain.loadChain();
  const first = JSON.stringify(c0.stages['chain-cap']);
  const run2 = makeRun('chain-cap', { seed: 999, team: { city: '波士顿', name: '凯尔特人', abbr: 'BOS', palette: { primary: '#1f6f3f', secondary: '#f2e6c8' } } });
  run2.season = { ...run2.season, record: { w: 10, l: 0 } };
  const ev = chain.recordChainResult(run2, true);
  assert.equal(ev.firstClear, false);
  assert.ok(ev.reClear);
  assert.equal(ev.newRewards.length, 0);
  const c1 = chain.loadChain();
  const st = c1.stages['chain-cap'];
  assert.equal(st.clearCount, 2);
  assert.equal(st.team.name, '猛犸', '首通球队保留');
  assert.equal(st.seed, c0.stages['chain-cap'].seed, '首通种子保留');
  assert.equal(first.replace('"clearCount":1', '"clearCount":1'), JSON.stringify(c0.stages['chain-cap']));
  console.log('✓ 重通关：首通展品保留，只累计次数');
}

/* 4) 四关全通：链环印 + 链上宗师 + 链环金皮肤/篮球 */
{
  chain.recordChainResult(makeRun('chain-nostar'), true);
  chain.recordChainResult(makeRun('chain-twin'), true);
  let c = chain.loadChain();
  assert.equal(c.activeTitle, 'twin');
  assert.equal(c.activeSkin, 'twin');
  assert.equal(c.activeBall, 'twin');
  assert.equal(chain.isChainComplete(c), false);
  const ev = chain.recordChainResult(makeRun('chain-old'), true);
  assert.ok(ev.fullClear);
  const ids = ev.newRewards.map((r) => `${r.kind}:${r.id}`);
  for (const want of ['title:old', 'skin:old', 'ball:old', 'title:master', 'skin:full', 'ball:full']) assert.ok(ids.includes(want), '全通解锁 ' + want);
  c = chain.loadChain();
  assert.equal(chain.isChainComplete(c), true);
  assert.equal(c.activeTitle, 'master');
  assert.equal(c.activeSkin, 'full');
  assert.equal(c.activeBall, 'full');
  assert.equal(chain.unlockedTitles(c).filter((t) => !['iron', 'echo'].includes(t.id)).length, 5);
  assert.equal(chain.unlockedSkins(c).length, 5);
  assert.equal(chain.unlockedBalls(c).length, 6);
  console.log('✓ 四关全通：四环合印、链上宗师、链环金全套');
}

/* 5) 手动选择：只能选已解锁的；手选后不再被自动覆盖；卸下称号/恢复队色 */
{
  const c = chain.loadChain();
  assert.equal(chain.setActiveTitle(c, 'cap'), true);
  assert.equal(chain.setActiveTitle(c, 'echo'), false, '未解锁称号不能戴');
  assert.equal(chain.setActiveSkin(c, 'none'), false);
  assert.equal(chain.setActiveBall(c, 'none'), false);
  assert.equal(chain.setActiveSkin(c, 'nostar'), true);
  assert.equal(chain.setActiveTitle(c, null), true);
  assert.equal(chain.setActiveSkin(c, null), true);
  assert.equal(chain.setActiveBall(c, 'classic'), true);
  let c2 = chain.loadChain();
  assert.equal(c2.activeTitle, null);
  assert.equal(c2.activeSkin, null);
  assert.equal(c2.activeBall, 'classic');
  assert.equal(c2.chosen.title, true);
  assert.equal(c2.chosen.skin, true);
  assert.equal(c2.chosen.ball, true);
  const run = makeRun('chain-cap');
  assert.deepEqual(chain.paletteOf(run), run.team.palette, '卸下皮肤后回本队配色');
  chain.recordChainResult(run, true);
  c2 = chain.loadChain();
  assert.equal(c2.activeTitle, null, '手选过就不被自动覆盖');
  assert.equal(c2.activeSkin, null);
  assert.equal(c2.activeBall, 'classic');
  console.log('✓ 手动选择/卸下/不覆盖');
}

/* 6) 挑战码：编码/解析/容错；回响记录；两个不同码攻克解锁「回响猎手」 */
{
  store.clear();
  localStorage.setItem('r2r.nick', '小麦');
  const run = makeRun('chain-cap', { seed: 123456 });
  chain.recordChainResult(run, true);
  const code = chain.codeForStage(chain.loadChain(), 'chain-cap');
  assert.match(code, /^RR1-[0-9A-Z]+$/);
  const parsed = chain.parseChainCode(code.toLowerCase().replace('-', ' '));
  assert.equal(parsed.stageId, 'chain-cap');
  assert.equal(parsed.seed, 123456);
  assert.equal(parsed.code, code);
  for (const bad of ['', 'hello', 'RR0-ABC', 'RR5-ABC', 'RR1-', 'RR1-??']) assert.equal(chain.parseChainCode(bad), null, '坏码拒绝: ' + bad);

  // 失败先记一条未攻克
  const lose = makeRun('chain-cap', { chainCode: code });
  const le = chain.recordChainResult(lose, false);
  assert.equal(le.echo.won, false);
  assert.equal(lose.chainResultLogged, true);
  assert.equal(chain.loadChain().echoes.length, 1);
  assert.equal(chain.echoWins(chain.loadChain()), 0);

  // 再打同一码并攻克：同一条记录更新，不新增
  const win = makeRun('chain-cap', { chainCode: code });
  const we = chain.recordChainResult(win, true);
  assert.equal(we.echo.won, true);
  assert.equal(we.echo.firstWin, true);
  assert.equal(chain.loadChain().echoes.length, 1);
  assert.equal(chain.loadChain().echoes[0].attempts, 2);
  assert.equal(chain.echoWins(chain.loadChain()), 1);
  // 同一 run 重复渲染不重复记
  const dup = chain.recordChainResult(win, true);
  assert.equal(dup.echo, null);
  assert.equal(chain.loadChain().echoes[0].attempts, 2);

  // 第二个不同码攻克 → 解锁称号「回响猎手」
  chain.recordChainResult(makeRun('chain-nostar', { seed: 555 }), true);
  const code2 = chain.codeForStage(chain.loadChain(), 'chain-nostar');
  assert.match(code2, /^RR2-/);
  const ev2 = chain.recordChainResult(makeRun('chain-nostar', { seed: 555, chainCode: code2 }), true);
  assert.equal(ev2.echo.won, true);
  assert.equal(chain.echoWins(chain.loadChain()), 2);
  assert.ok(chain.unlockedTitles(chain.loadChain()).some((t) => t.id === 'echo'));
  assert.ok(ev2.newRewards.some((r) => r.kind === 'title' && r.id === 'echo'));
  assert.equal(chain.loadChain().activeTitle, 'nostar', '回响猎手不抢自动佩戴（仍是链二称号）');
  // 没通关的码：不写链环，只记回响
  const code3 = chain.chainCodeOf('chain-twin', 777);
  const ev3 = chain.recordChainResult(makeRun('chain-twin', { chainCode: code3 }), false);
  assert.equal(ev3.echo.won, false);
  assert.equal(chain.loadChain().stages['chain-twin'], undefined);
  console.log('✓ 挑战码：编码/容错/回响/回响猎手');
}

/* 7) 铁链四连：四关全通才解锁；连过四关得「铁链不坏」；中途没夺冠就断 */
{
  store.clear();
  localStorage.setItem('r2r.nick', '小麦');
  assert.equal(chain.startGauntlet(chain.loadChain()), null, '未全通不能开铁链');
  unlockAll();
  assert.equal(chain.startGauntlet(chain.loadChain()), 'chain-cap');
  assert.equal(chain.loadChain().gauntlet.active, true);
  assert.equal(chain.gauntletStage(chain.loadChain()), 'chain-cap');
  for (let i = 0; i < 4; i++) {
    const runG = makeRun(chain.CHAIN_ORDER[i], { chainGauntlet: { index: i } });
    const ev = chain.recordChainResult(runG, true);
    if (i < 3) {
      assert.equal(ev.gauntlet.done, false);
      assert.equal(ev.gauntlet.next, i + 1);
      assert.equal(chain.gauntletStage(chain.loadChain()), chain.CHAIN_ORDER[i + 1]);
    } else {
      assert.equal(ev.gauntlet.done, true);
    }
  }
  let cg = chain.loadChain();
  assert.equal(cg.gauntlet.wins, 1);
  assert.equal(cg.gauntlet.active, false);
  assert.equal(cg.gauntlet.next, 0);
  assert.equal(cg.gauntlet.cleared.length, 0);
  assert.ok(chain.unlockedTitles(cg).some((t) => t.id === 'iron'));
  assert.equal(cg.activeTitle, 'iron', '铁链通关自动换上铁链不坏');

  // 再开一轮：过一关后输掉 → 铁链断，记 brokenAt
  assert.equal(chain.startGauntlet(chain.loadChain()), 'chain-cap');
  chain.recordChainResult(makeRun('chain-cap', { chainGauntlet: { index: 0 } }), true);
  const loseEv = chain.recordChainResult(makeRun('chain-nostar', { chainGauntlet: { index: 1 } }), false);
  assert.equal(loseEv.gauntlet.broken, true);
  const cs = chain.loadChain();
  assert.equal(cs.gauntlet.active, false);
  assert.equal(cs.gauntlet.broken, true);
  assert.equal(cs.gauntlet.brokenAt, 'chain-nostar');
  assert.equal(cs.gauntlet.tries, 1);
  assert.equal(cs.gauntlet.wins, 1);
  // 重新接链清掉断标记；放弃也清
  assert.equal(chain.startGauntlet(chain.loadChain()), 'chain-cap');
  assert.equal(chain.loadChain().gauntlet.broken, false);
  assert.equal(chain.loadChain().gauntlet.brokenAt, null);
  chain.abandonGauntlet(chain.loadChain());
  const ca = chain.loadChain();
  assert.equal(ca.gauntlet.active, false);
  assert.equal(ca.gauntlet.next, 0);
  console.log('✓ 铁链四连：全通解锁、连过四关、断链与重接');
}

/* 8) 存储异常：坏 JSON / 越权字段 / localStorage 抛错 */
{
  store.set(chain.CHAIN_KEY, '{bad json');
  assert.equal(chain.loadChain().activeBall, 'classic');
  store.set(chain.CHAIN_KEY, JSON.stringify({
    v: 1,
    stages: { 'chain-cap': { clearedAt: '2026-12-18', manager: '老张', team: { city: 'A', name: 'B', abbr: 'AB' }, record: { w: 3, l: 7 }, roster: [{ id: 'x', cn: '甲' }], seed: 42 } },
    activeTitle: 'master', activeSkin: 'full', activeBall: 'full', chosen: { title: true, skin: true, ball: true },
    echoes: [{ code: 'RR1-ABC', stage: 'chain-cap', won: true }],
  }));
  const c = chain.loadChain();
  assert.equal(c.activeTitle, null, '没解锁的称号不能带进来');
  assert.equal(c.activeSkin, null);
  assert.equal(c.activeBall, 'classic');
  assert.equal(c.stages['chain-cap'].team.name, 'B');
  assert.equal(c.echoes.length, 1);
  assert.equal(c.echoes[0].code, 'RR1-ABC');

  globalThis.localStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(chain.loadChain().activeBall, 'classic', '读不了就回默认');
  assert.equal(chain.saveChain(chain.emptyChain()), false, '写不了就返回 false');
  const run = makeRun('chain-cap');
  const ev = chain.recordChainResult(run, true);
  assert.ok(ev.firstClear, '存储不可用也能正常返回事件');
  assert.deepEqual(chain.paletteOf(run), run.team.palette);
  globalThis.localStorage = realLocalStorage;
  console.log('✓ 存储异常降级');
}

/* 9) 奖励里没有任何数值/概率字段：全是文字、颜色、称号与收藏 */
{
  const hit = [];
  for (const k of ['CHAIN_REWARDS', 'CHAIN_TITLES', 'CHAIN_SKINS', 'CHAIN_BALLS']) walkKeys(chain[k], hit, k);
  assert.deepEqual(hit, [], '奖励定义不能出现数值加成字段: ' + hit.join(', '));
  const summary = chain.chainSummary(chain.loadChain());
  assert.ok(summary.total === 4);
  assert.ok(summary.cleared.every((id) => chain.CHAIN_ORDER.includes(id)));
  console.log('✓ 奖励定义无数值字段');
}

console.log('挑战链奖励检查全部通过');
