// 运行真实比赛界面、回合引擎和球场；Node 只补 DOM、画布和时钟。
import assert from 'node:assert/strict';
import { render, blockBanner, turnoverBanner } from '../js/screens/game.js';
import { Sfx } from '../js/ui/audio.js';
import { autoLineup, buildSchedule, newRun } from '../js/state.js';
import { POOL } from '../js/data/players.js';
import { findTeam } from '../js/data/teams.js';
import { quickSim } from '../js/screens/season.js';
import { simulateFull } from '../js/sim/engine.js';

const noop = () => {};
const ink = new Proxy({ createLinearGradient: () => ({ addColorStop: noop }) }, {
  get: (obj, key) => obj[key] ?? noop,
});
class Element {
  constructor(tag) { this.tag = tag; }
  children = [];
  dataset = {};
  style = { setProperty: noop };
  classList = Object.assign(new Set(), {
    contains(name) { return this.has(name); },
    remove(name) { this.delete(name); },
    toggle(name, on) { if (on) this.add(name); else this.delete(name); },
  });
  set className(names) { this.classList.clear(); names.split(' ').forEach(n => this.classList.add(n)); }
  set innerHTML(value) { this.children = []; }
  get lastElementChild() { return this.children.at(-1); }
  setAttribute(key, value) { this[key] = value; }
  addEventListener() {}
  getContext() { return ink; }
  getBoundingClientRect() { return { top: 0, height: 0 }; }
  append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  prepend(node) { node.parent = this; this.children.unshift(node); }
  remove() { this.parent.children = this.parent.children.filter(n => n !== this); }
  querySelectorAll(sel) {
    return this.children.flatMap(n => {
      const hit = sel === n.tag || sel === '#' + n.id || n.classList.has(sel.slice(1));
      return [...(hit ? [n] : []), ...n.querySelectorAll(sel)];
    });
  }
  querySelector(sel) { return sel.split(' ').reduce((n, s) => n?.querySelectorAll(s)[0], this); }
  click() { if (!this.disabled) this.onclick(); }
  isConnected = true;
}
// 终场现在会立即落盘；每条独立的临场用例给一份可真实读写的存储。
const storage = new Map();
globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,String(v)),
  removeItem: k => storage.delete(k), key: i => [...storage.keys()][i] ?? null, get length() { return storage.size; } };
const body = new Element('body');
const $ = sel => body.querySelector(sel);
globalThis.document = { body, documentElement: body, createElement: tag => new Element(tag),
  querySelector: $, getElementById: id => $('#' + id) };
globalThis.window = { matchMedia: () => ({ matches: true }), scrollTo: noop };
globalThis.location = { search: '' };
globalThis.setInterval = noop;
globalThis.setTimeout = cb => setImmediate(cb);
const frames = [];
globalThis.requestAnimationFrame = cb => frames.push(cb);
let time = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => time } });
async function until(done, message) {
  // 加时赛会多打几段，给足帧数，别把慢一点的得分路径当成卡死。
  for (let i = 0; !done() && i < 6000; i++) {
    await new Promise(setImmediate);
    time += 50;
    for (const frame of frames.splice(0)) frame(time);
  }
  assert.ok(done(), message);
}

function start() {
  storage.clear();
  frames.length = 0;
  const state = newRun({ seed: 42 });
  state.roster = structuredClone(POOL.slice(0, 8));
  autoLineup(state);
  buildSchedule(state);
  render(body, { state });
  return window.__GAME__;
}

const button = label => body.querySelectorAll('button').find(b => b.textContent?.startsWith(label));
// 两个真实入口打开同一份中盘存档。把临场刚创建的比赛副本交给和快模相同的委托，
// 比较每节、技术统计及真实场上事件，不把教练中途换阵或亲自指挥后的结果也强求相同。
{
  const prior = newRun({ seed: 4812 });
  prior.phase = 'season';
  prior.system = 'twin-towers';
  prior.roster = structuredClone(POOL.slice(0, 8));
  autoLineup(prior);
  buildSchedule(prior);
  for (const fixture of prior.season.games.slice(0, 2)) {
    assert.ok(quickSim(prior, findTeam(fixture.oppId), fixture).g);
  }
  const idx = prior.season.idx;
  assert.equal(idx, 2);
  const firstGame = prior.season.games[0];
  prior.season.games[idx].plan = 'pack-paint';
  prior.season.games[idx].b2b = true;
  const liveRun = structuredClone(prior), quickRun = structuredClone(prior);
  render(body, { state: liveRun }, { gameIndex: idx });
  const live = simulateFull(structuredClone(window.__GAME__));
  const fixture = quickRun.season.games[idx];
  const { g: fast } = quickSim(quickRun, findTeam(fixture.oppId), fixture);
  assert.equal(live.seed, fast.seed, '同一场常规赛不能按临场/快模入口另抽种子');
  assert.equal(fast.seed, (prior.seed + idx * 31) >>> 0, '保留原快模与侦察序列');
  assert.equal(live.oppPlanId, fast.oppPlanId);
  assert.deepEqual(live.score, fast.score);
  assert.deepEqual(live.quarters, fast.quarters);
  assert.deepEqual(live.box, fast.box);
  assert.deepEqual(live.highlightEvents, fast.highlightEvents);
  assert.deepEqual(quickRun.season.games[0].result, firstGame.result);
  assert.deepEqual(liveRun.season.games[0].result, firstGame.result);
  console.log('✓ 同一场常规赛：临场/快模种子、隐藏计划、同指令逐节/球员统计/回合事件一致，已结算比分不改');
}

{
  const game = start();
  button('快').click();
  const court = window.__COURT__;
  let cuts = 0;
  const cut = court.cutTo;
  court.cutTo = side => { cuts++; cut(side); };
  await until(() => court.state.transition, '第一攻结束');
  const count = game.posCount;
  const side = game.courtEvents[0].side;
  const before = cuts;
  await until(() => game.posCount !== count, '接着打另一边');
  assert.equal(game.posCount, count + 1, '一攻一防中间不能跳回合');
  assert.notEqual(game.courtEvents[0].side, side);
  assert.equal(cuts, before, '连续回合不切镜');
  const sounds = [];
  const original = { ...Sfx };
  for (const key of ['swish','crowd','dribble','buzzer','horn','clank']) Sfx[key] = () => sounds.push(key);
  button('跳过本节').click();
  await until(() => button('开始第'), '节间');
  const stamp = time;
  await until(() => time > stamp + 1600, '节间不能继续运球或播放旧音效');
  Object.assign(Sfx, original);
  assert.deepEqual(sounds, []);
}
console.log('✓ 连续一攻一防、跳节后无残音');
function fourthQuarter(clock) {
  const game = start();
  Object.assign(game, { q: 4, clock, score: { us: 96, them: 94 } });
  button('跳过本节').click();
  return game;
}
{
  const game = start();
  const court = window.__COURT__.state;
  // 留出足够余下的飞行时间；扣篮从离手到结束只有 90ms，不能拿它验证「恢复后还在飞」。
  await until(() => court.shot && court.shot.dur >= 250
    && court.lastFrame > court.shot.releaseAt
    && court.lastFrame < court.shot.releaseAt + court.shot.dur - 200, '等待球离手并留住空中余量');
  button('暂停').click();
  const ball = { ...court.ball };
  const count = game.posCount;
  const pausedAt = time;
  await until(() => time - pausedAt > 18000, '长暂停');
  assert.deepEqual(court.ball, ball, '暂停立即定格空中的球');
  assert.equal(game.posCount, count);
  button('继续').click();
  await until(() => court.ball?.x !== ball.x, '继续后球从原处飞行');
  assert.ok(court.shot, '恢复不跳到回合末尾');
  button('暂停').click();
  button('跳过本节').click();
  const skippedAt = time;
  await until(() => game.stage === 'break', '立即进入节间');
  assert.ok(time - skippedAt <= 200, '跳过不等进球动画');
  assert.ok(!court.shot && !court.pass && !court.director && !court.loose && !court.queue.length);
  assert.equal(game.quarters.length, 1);
}
console.log('✓ 空中暂停、长暂停后续播、暂停时跳过本节');
{
  const game = fourthQuarter(1);
  await until(() => $('.clutch') || $('.final'), '读秒结束后结算');
  assert.equal(game.stage, 'final', '计时归零时不再等待战术选择');
}
{
  const game = fourthQuarter(1);
  game.score.them = 96;
  await until(() => $('.clutch') || $('.final'), '打平后进入加时并结算');
  assert.ok(game.q > 4 && $('.final'), '加时不重复弹出关键球面板');
}
{
  const game = fourthQuarter(195);
  button('托管').click();
  await until(() => $('.clutch') || $('.final'), '全程托管');
  assert.ok(game.clutch && $('.final'), '托管自动选战术、打到终场');
}
{
  const game = fourthQuarter(195);
  await until(() => $('.clutch'), '进入关键时刻');
  const plan = body.querySelectorAll('.clutch-card')[1];
  const shooter = body.querySelectorAll('.cs-chip')[1];
  plan.click();
  shooter.click();
  assert.ok($('.pc-foot').textContent.includes(plan.querySelector('b').textContent), '提示显示新选择的战术');
  assert.ok($('.pc-foot').textContent.includes(shooter.querySelector('b').textContent), '提示显示新选择的球员');
  const startBtn = button('执行关键战术');
  startBtn.click();
  const count = game.posCount;
  startBtn.click();
  assert.equal(game.posCount, count, '连点只执行一次');
  assert.equal(game.clutch.shooterId, shooter.dataset.id);
  assert.equal(game.clutch.play, 'paint');
  const remaining = game.timeouts.us;
  button('叫暂停').click();
  await until(() => button('继续比赛'), '关键球期间可叫暂停');
  assert.equal(game.timeouts.us, remaining - 1);
  button('继续比赛').click();
  await until(() => $('.final'), '叫暂停后正常终场');
}
console.log('✓ 读秒归零、加时、全程托管、切换战术和球员、连点、叫暂停');

location.search = '?clutch=1';
for (const action of ['执行关键战术', '托管', '交给教练']) {
  const game = start();
  await until(() => $('.clutch'), '进入关键球决策');
  const panel = $('#gamePanel');
  const startBtn = button(action);
  assert.ok(startBtn, '关键球可选' + action);
  assert.equal($('.clutch').querySelectorAll('.face').length, 5, '主攻人都有头像');
  button('暂停').click();
  startBtn.click();
  assert.ok(!panel.classList.contains('is-open') && !body.classList.contains('panel-open'), '执行后立即收起面板、恢复控制条');
  assert.equal(panel.children.length, 0, '不残留决策卡');
  assert.ok(button('暂停'), '解除暂停');
  assert.ok(game.clutch && game.clock < 179, '应用关键战术并推进');
  await until(() => $('.cp-handler b'), '转播栏展示当前球员');
  await until(() => $('.final'), '关键时刻后正常终场');
  assert.equal(game.stage, 'final');
  assert.equal(game.quarters.length, game.q - 3, '没有重复结算');
  console.log('✓ 暂停时' + action + '，收起面板并推进到终场');
}
{
  const g = { rosters: { us: [{ id: 'a1', cn: '测试甲' }], them: [] } };
  assert.deepEqual(turnoverBanner([{ kind: 'to', side: 'us', by: 'a1' }], g), { text: '失误！测试甲', cls: 'them' });
  assert.deepEqual(turnoverBanner([{ kind: 'to', side: 'them', by: 'b1' }], g), { text: '抢断！', cls: 'us' });
  assert.equal(turnoverBanner([], g), null);
  const court = window.__COURT__;
  court.state.popups.length = 0;
  court.turnover('us', null);
  court.turnover('them', null);
  assert.deepEqual(court.state.popups.map((p) => p.text), ['失误！', '抢断！']);
  console.log('✓ 失误/抢断横幅与场上飘字');

  assert.deepEqual(
    blockBanner([{ kind: 'miss', side: 'them', by: 'b1', blocked: true, blocker: 'a1', blockerName: '测试甲' }], g),
    { text: '盖帽！测试甲', cls: 'us' },
  );
  assert.deepEqual(
    blockBanner([{ kind: 'miss', side: 'us', by: 'a1', blocked: true, blocker: 'b1', blockerName: '测试乙' }], g),
    { text: '被盖！测试甲', cls: 'them' },
  );
  assert.equal(blockBanner([{ kind: 'miss', side: 'them', by: 'b1', text: '三分不中' }], g), null);
  assert.equal(blockBanner([
    { kind: 'miss', side: 'them', by: 'b1', blocked: true, blockerName: '测试甲' },
    { kind: 'make', side: 'them', by: 'b1', pts: 2 },
  ], g), null, '盖帽后补进不报盖帽横幅');
  court.state.popups.length = 0;
  court.block('us', null, null);
  court.block('them', null, null);
  assert.deepEqual(court.state.popups.map((p) => p.text), ['被盖！', '盖帽！']);
  console.log('✓ 盖帽横幅与场上飘字');
}
