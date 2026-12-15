// 入口：界面切换、全局状态、标题页。
import { $, $$, el, toast, modal, closeModal } from './ui/dom.js';
import { refreshCover, editManager, confirmNewRun } from './ui/cover.js';
import { POOL } from './data/players.js';
import { newRun, loadState, saveState, clearSave, dealHand, pickCard, autoLineup, buildSchedule, finalizeRegular, CAP, ROSTER_SIZE } from './state.js';
import { CHALLENGES, CHALLENGE_BY_ID, applyChallenge, dailyChallenge, weeklyChallenge, loadCleared, isUnlocked } from './data/challenges.js';
import { runOffseason, endDynasty, seedContracts } from './dynasty.js';
import { fetchTop, fetchDaily, renderBoard } from './ui/online.js';
import { showOnboarding } from './ui/onboarding.js';
import { pendingDynasties, reupload, markUploaded } from './ui/recover.js';
import { applyTeamTheme, applyGoldTheme } from './ui/theme.js';
import * as draftScreen from './screens/draft.js';
import * as teamScreen from './screens/team.js';
import * as systemScreen from './screens/system.js';
import * as lineupScreen from './screens/lineup.js';
import * as seasonScreen from './screens/season.js';
import * as gameScreen from './screens/game.js';
import * as bracketScreen from './screens/bracket.js';
import * as tradeScreen from './screens/trade.js';
import * as resultScreen from './screens/result.js';
import * as statsScreen from './screens/stats.js';
import * as offseasonScreen from './screens/offseason.js';
import * as legacyScreen from './screens/legacy.js';
import * as challengeScreen from './screens/challenge.js';
import * as codexScreen from './screens/codex.js';
import * as changelogScreen from './screens/changelog.js';
import * as almanacScreen from './screens/almanac.js';
import * as socialScreen from './screens/social.js';
import { ensureBracket } from './screens/bracket.js';
import { Sfx } from './ui/audio.js';

const SCREENS = {
  team: teamScreen,
  system: systemScreen,
  draft: draftScreen,
  lineup: lineupScreen,
  season: seasonScreen,
  game: gameScreen,
  bracket: bracketScreen,
  trade: tradeScreen,
  result: resultScreen,
  stats: statsScreen,
  offseason: offseasonScreen,
  legacy: legacyScreen,
  challenge: challengeScreen,
  codex: codexScreen,
  changelog: changelogScreen,
  almanac: almanacScreen,
  social: socialScreen,
};


const TICKER = [
  ['96 公牛', '72 胜的常规赛怪物'],
  ['17 勇士', '四星连珠，三分雨'],
  ['87 湖人', '表演时刻'],
  ['86 凯尔特人', '最会传球的前场'],
  ['01 湖人', '禁区绝对统治'],
  ['14 马刺', '体系机器'],
  ['04 活塞', '让对手得不了分'],
  ['13 热火', '两连冠'],
  ['94 火箭', '一人镇守禁区'],
  ['08 凯尔特人', '防守冠军'],
  ['12 雷霆', '三个年轻人'],
  ['21 雄鹿', '字母哥封王'],
  ['05 太阳', '七秒进攻'],
  ['19 猛龙', '一年租借，一座奖杯'],
  ['83 76人', '篮下全是他们的'],
];

export const App = {
  state: null,
  screen: 'title',
  go(name, payload) {
    const target = document.getElementById('screen-' + name);
    if (!target) { toast('这个界面还在施工：' + name, 'bad'); return; }
    // 抽屉开着就走了（节间面板、关键三分钟、终场）：这个标记会一直留在 body 上，
    // 下一场手机上底部操作栏会被它藏掉。每次换界面都清一次。
    document.body.classList.remove('panel-open');
    const stalePanel = document.getElementById('gamePanel');
    if (stalePanel) { stalePanel.classList.remove('is-open'); stalePanel.innerHTML = ''; }
    $$('.screen').forEach((s) => s.classList.toggle('is-active', s === target));
    this.screen = name;
    document.body.dataset.screen = name;
    // 队伍配色接管主题：有局就上球队色，标题页回到品牌金
    if (name === 'title' || !this.state || !this.state.team) applyGoldTheme();
    else applyTeamTheme(this.state);
    if (name === 'title') { refreshCover(); renderRecover(); }
    const mod = SCREENS[name];
    if (mod && mod.render) mod.render(target, this, payload || {});
    window.scrollTo({ top: 0, behavior: 'instant' });
  },
};

function startRun(mode = 'blind', challengeId = 'standard') {
  const ch = challengeId === 'daily'
    ? dailyChallenge()
    : challengeId === 'weekly'
      ? weeklyChallenge()
      : (CHALLENGE_BY_ID[challengeId] || CHALLENGE_BY_ID.standard);
  const run = newRun({ mode, seed: ch.seed });
  applyChallenge(run, ch);
  run.phase = 'team';
  App.state = run;
  saveState(run);
  App.go('team');
}

/** 排行榜弹窗：所有上传过的王朝成绩 */
function rankModal() {
  const body = el('div.rank-body');
  const board = el('div.lb-wrap');
  body.append(board);
  modal({ title: '王朝排行榜', body, actions: [{ label: '关闭' }], wide: true });
  renderBoard(board, { top: [], online: false });
  fetchTop().then(({ top, online, msg }) => renderBoard(board, { top, online, note: msg }));
}

/** 开局前挑一个玩法：标准局 / 每日每周 / 挑战（盲选）/ 娱乐局（自选） */
function challengeModal() {
  const body = el('div.ch-list');
  const cleared = loadCleared();
  const groups = [
    { id: 'standard', title: '标准局', note: '盲选 · 一个王朝最多 15 季 · 上王朝排行榜' },
    { id: 'period', title: '每日 / 每周', note: '盲选 · 固定种子 · 上种子榜（每日 1 季、每周 5 季，打完即结束）' },
    { id: 'challenge', title: '挑战 · 条件链', note: '盲选 · 单赛季 · 夺冠通关并解锁下一关，点亮徽章' },
    { id: 'casual', title: '娱乐局', note: '自选 · 单赛季 · 夺冠算通关并点亮徽章，不上排行榜' },
  ];
  for (const g of groups) {
    const list = CHALLENGES.filter((c) => (c.group || 'standard') === g.id);
    if (!list.length) continue;
    const head = el('div.ch-group');
    head.append(el('b', { text: g.title }));
    head.append(el('span', { text: g.note }));
    body.append(head);
    for (const ch of list) {
      const daily = ch.id === 'daily' ? dailyChallenge() : null;
      const weekly = ch.id === 'weekly' ? weeklyChallenge() : null;
      const live = daily || weekly;
      const done = cleared.has(ch.id);
      const unlocked = isUnlocked(ch, cleared);
      const card = el('button.ch-card' + (done ? '.is-cleared' : '') + (unlocked ? '' : '.is-locked'));
      const top = el('div.ch-top');
      top.append(el('b', { text: ch.name }));
      if (done) top.append(el('span.ch-done', { text: '✓ 已通关' }));
      top.append(el('span.ch-tag', { text: daily ? '今天' : weekly ? '本周' : ch.tag }));
      top.append(el('em.ch-level', { text: ch.level }));
      card.append(top);
      card.append(el('p.ch-desc', {
        text: unlocked
          ? (live ? live.desc : ch.desc)
          : `先通关「${(CHALLENGE_BY_ID[ch.requires] || {}).name || ch.requires}」才能解锁`,
      }));
      card.disabled = !unlocked;
      card.onclick = () => {
        if (!unlocked) return;
        closeModal();
        confirmNewRun(() => startRun(ch.free ? 'free' : 'blind', ch.id));
      };
      body.append(card);
    }
    if (g.id === 'period') {
      const links = el('div.seed-links');
      const today = dailyChallenge();
      const week = weeklyChallenge();
      const dailyBtn = el('button.btn.btn-outline.btn-sm', { text: '今日种子榜' });
      dailyBtn.onclick = () => { closeModal(); seedBoard('daily', today.dailyKey, '今日种子榜'); };
      const weeklyBtn = el('button.btn.btn-outline.btn-sm', { text: '本周冲刺榜' });
      weeklyBtn.onclick = () => { closeModal(); seedBoard('weekly', week.weeklyKey, '本周冲刺榜'); };
      links.append(dailyBtn, weeklyBtn);
      body.append(links);
    }
  }

  modal({
    title: '开一局',
    body,
    actions: [{ label: '再想想' }],
    wide: true,
  });
}

/** 每日 / 每周种子榜 */
function seedBoard(period, key, title) {
  const body = el('div.seed-board');
  body.append(el('p.ch-note', { text: '正在拉取…' }));
  modal({ title, body, actions: [{ label: '关闭' }], wide: true });
  fetchDaily(period, key).then(({ online, top, msg }) => {
    body.innerHTML = '';
    if (!online) {
      body.append(el('p.ch-empty', { text: `种子榜没拉到（${msg || '未联网'}），稍后再试。` }));
      return;
    }
    if (!top.length) {
      body.append(el('p.ch-empty', { text: '这一期还没有人提交。打完一季，榜上第一个就是你。' }));
      return;
    }
    const list = el('div.seed-rows');
    top.slice(0, 20).forEach((r, i) => {
      const row = el('div.seed-row');
      row.append(el('span.seed-rank', { text: String(i + 1) }));
      const info = el('div.seed-info');
      const name = el('div.seed-name');
      name.append(el('b', { text: r.name || '匿名玩家' }));
      if (r.champion) name.append(el('em.seed-crown', { text: '冠军季' }));
      info.append(name);
      info.append(el('span.seed-meta', {
        text: `${r.team || '—'} · ${r.wins || 0}-${r.losses || 0}${r.seasons ? ` · ${r.seasons} 季` : ''}`,
      }));
      row.append(info);
      row.append(el('b.seed-score', { text: String(r.score || 0) }));
      list.append(row);
    });
    body.append(list);
  });
}

function renderTicker() {
  const track = $('#ticker .ticker-track');
  if (!track) return;
  const line = TICKER.map(([t, d]) => `<span><i></i><b>${t}</b>${d}</span>`).join('');
  track.innerHTML = line + line;
}


/** 本机有「打完但没传上去」的王朝时，首页给个补传入口 */
function renderRecover() {
  const host = $('#recoverBar');
  if (!host) return;
  const pending = pendingDynasties();
  if (!pending.length) { host.hidden = true; host.innerHTML = ''; return; }
  host.hidden = false;
  host.innerHTML = '';
  host.append(el('b', { text: `本机有 ${pending.length} 个王朝没上传成功` }));
  host.append(el('span', { text: pending.map((p) => `${p.name} · ${p.legacy.seasons} 季 · ${p.legacy.score} 分`).join('；') }));
  const btn = el('button.btn.btn-primary.btn-sm', { text: '补传这些成绩' });
  btn.onclick = () => recoverModal(pending);
  host.append(btn);
}

/** 补传确认弹窗：逐条上传，成功的标掉 */
function recoverModal(pending) {
  const body = el('div.rec-body');
  body.append(el('p', { text: '这些王朝还在你这台机器上，只是当初没传上去。现在补传到排行榜（名字用首页取的那个）。' }));
  const list = el('div.rec-list');
  for (const p of pending) {
    const row = el('div.rec-row');
    row.append(el('b', { text: p.name }));
    row.append(el('span', { text: `${p.legacy.seasons} 季 · ${p.legacy.titles} 冠 · ${p.legacy.jerseys} 件球衣 · ${p.legacy.score} 分` }));
    list.append(row);
  }
  body.append(list);
  const hint = el('p.rec-hint', { text: '' });
  body.append(hint);
  const doIt = el('button.btn.btn-primary', { text: '开始补传' });
  doIt.onclick = async () => {
    doIt.disabled = true;
    hint.textContent = '上传中…';
    let ok = 0;
    let lastRank = null;
    const fails = [];
    for (const p of pending) {
      const res = await reupload(p);
      if (res.ok) {
        ok += 1;
        lastRank = res.rank || lastRank;
        markUploaded(p); // 只标记这一条，失败的那几条之后还能再补
      } else {
        fails.push(`${p.name}：${res.msg || '没传上去'}`);
      }
    }
    hint.textContent = ok
      ? `已补传 ${ok} / ${pending.length} 条${lastRank ? `，最高排第 ${lastRank}` : ''}${fails.length ? `；没传上去：${fails.join('；')}` : ''}`
      : `一条都没传上去：${fails.join('；') || '网络不可用'}`;
    if (ok) { toast(`补传成功 ${ok} 条`, 'good'); renderRecover(); }
    else toast('补传失败', 'bad');
  };
  body.append(doIt);
  modal({ title: '补传本地成绩', body, actions: [{ label: '关闭' }] });
}


function helpModal() {
  modal({
    title: '一分钟看懂规则',
    body: `<p style="margin-bottom:8px"><b style="color:#e9e7e1">1 · 建队</b>　先起城市、队名、配色。</p>
           <p style="margin-bottom:8px"><b style="color:#e9e7e1">2 · 选体系</b>　七套体系各有核心位置（比如「双塔内线」的核心是大前/中锋），核心位置的签位会开出更强的牌。</p>
           <p style="margin-bottom:8px"><b style="color:#e9e7e1">3 · 按位置选秀</b>　$${loadState()?.baseCap || CAP}M 工资帽，依次选 1 号位到 5 号位，再补三个替补（内线/锋线/后卫）。前两签是核心、中间是绿叶、最后三签是板凳。签满后统一揭晓。</p>
           <p style="margin-bottom:8px"><b style="color:#e9e7e1">4 · 常规赛 10 场</b>　分节临场指挥，第 5 场之后开交易窗口。</p>
           <p style="margin-bottom:8px"><b style="color:#e9e7e1">5 · 季后赛</b>　8 强 → 半决赛 → 总决赛（七战四胜，主场 2-2-1-1-1）。第四节最后三分钟内分差不超过 9 分，可指定关键战术和出手人。</p>
           <p style="margin-bottom:8px"><b style="color:#e9e7e1">6 · 休赛期（王朝）</b>　球员每年老一岁，30 岁后开始掉、33 岁往后随时退役；合同到期要续约；选秀补新人；还能做一笔交易。名单和年龄会一路带进下一季。</p>
           <p><b style="color:#e9e7e1">7 · 王朝结算</b>　标准局（盲选）一个王朝最多 15 季，每年休赛期都可以提前收尾，穹顶总分上王朝排行榜。每日 1 季、每周 5 季是盲选短赛程，上种子榜。挑战（条件链，只能盲选）和娱乐局（自选：自由组队 / 紧箍咒 / 年代 / 无超巨）都是单赛季，夺冠才算通关并点亮徽章。</p>
           <p style="margin-top:12px;font-size:12px">扣篮采样剪辑自 IESP 的 <a href="https://freesound.org/people/IESP/sounds/340028/" target="_blank" rel="noopener">Basketball Players Drippling and Dunking</a>（<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a>）。</p>`,
    actions: [
      { label: '看 60 秒上手', onClick: () => setTimeout(() => showOnboarding({ force: true }), 80) },
      { label: '知道了', kind: 'btn-primary' },
    ],
  });
}

// 存档里的阶段名 → 界面名（季后赛存的是 playoffs，界面叫 bracket）
const PHASE_SCREEN = { team: 'team', draft: 'draft', lineup: 'lineup', season: 'season', playoffs: 'bracket', bracket: 'bracket', result: 'result', offseason: 'offseason', legacy: 'legacy', system: 'system' };

function resumeRun() {
  const s = loadState();
  if (!s) { toast('还没有存档'); return; }
  // 只校验结构：刚开局（第一签之前）名单本来就是空的，那是合法存档
  if (!s.team || !Array.isArray(s.roster)) { toast('存档损坏', 'bad'); return; }
  App.state = s;
  if (s.phase === 'draft') { App.go('draft'); return; }
  const target = PHASE_SCREEN[s.phase];
  App.go(target && SCREENS[target] ? target : (s.roster.length ? 'season' : 'draft'));
}

function wireTitle() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'start') { Sfx.unlock(); Sfx.tick(); challengeModal(); }
    else if (act === 'profile') editManager();
    else if (act === 'daily') {
      Sfx.unlock();
      const today = dailyChallenge();
      modal({
        title: today.name, body: today.desc,
        actions: [
          { label: '返回' },
          { label: '今日种子榜', keepOpen: true, onClick: () => seedBoard('daily', today.dailyKey, '今日种子榜') },
          { label: '接受挑战', kind: 'btn-primary', keepOpen: true, onClick: () => {
            closeModal();
            confirmNewRun(() => startRun('blind', 'daily'));
          } },
        ],
      });
    }
    else if (act === 'help') helpModal();
    else if (act === 'onboard') showOnboarding({ force: true });
    else if (act === 'records') App.go('stats');
    else if (act === 'rank') rankModal();
    else if (act === 'changelog') App.go('changelog');
    else if (act === 'almanac') App.go('almanac');
    else if (act === 'social') {
      const s = App.state || loadState();
      if (!s) { toast('先开一局王朝', 'bad'); return; }
      if (!App.state) App.state = s;
      App.go('social');
    }
    else if (act === 'challenge') App.go('challenge');
    else if (act === 'codex') App.go('codex');
    else if (act === 'resume') resumeRun();
    else if (act === 'sound') {
      const next = !Sfx.isEnabled();
      Sfx.setEnabled(next);
      if (next) { Sfx.unlock(); Sfx.tick(); }
      btn.setAttribute('aria-pressed', String(next));
      btn.textContent = '音效 · ' + (next ? '开' : '关');
    }
  });
}

function boot() {
  refreshCover();
  renderTicker();
  renderRecover();
  wireTitle();
  window.APP = App;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && App.screen === 'title') refreshCover();
  });

  // 调试用：页面上直接看到报错，方便截图排查
  const showErr = (msg) => {
    let box = document.getElementById('jsErr');
    if (!box) {
      box = el('pre#jsErr');
      box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;margin:0;padding:12px;max-height:40vh;overflow:auto;background:rgba(120,20,10,.95);color:#fff;font:12px/1.5 monospace;white-space:pre-wrap';
      document.body.append(box);
    }
    box.textContent = box.textContent + '\n' + msg;
  };
  window.addEventListener('error', (e) => showErr(`${e.message}\n  @ ${e.filename}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => showErr('Promise: ' + (e.reason && e.reason.stack || e.reason)));

  const q = new URLSearchParams(location.search);
  const soundBtn = document.querySelector('[data-act="sound"]');
  if (soundBtn) {
    soundBtn.setAttribute('aria-pressed', String(Sfx.isEnabled()));
    soundBtn.textContent = '音效 · ' + (Sfx.isEnabled() ? '开' : '关');
  }
  if (q.get('dev') === '1') {
    startRun(q.get('mode') === 'free' ? 'free' : 'blind', q.get('challenge') || 'standard');
    // ?fill=1 时自动选完 8 个人，便于直接看后面的界面
    if (q.get('fill') === '1') {
      const run = App.state;
      if (!run.system) run.system = q.get('system') || 'system';
      run.systemLocked = true;
      run.phase = 'draft';
      let guard = 0;
      while (run.roster.length < ROSTER_SIZE && guard++ < 40) {
        if (!run.draft.hand.length) dealHand(run, POOL);
        const slotsLeft = ROSTER_SIZE - run.roster.length;
        const affordable = run.draft.hand
          .map((c, i) => ({ c, i }))
          .filter(({ c }) => run.cap - c.price >= (slotsLeft - 1) * 4);
        const pickIdx = affordable.length
          ? affordable[Math.floor(Math.random() * affordable.length)].i
          : 0;
        const res = pickCard(run, POOL, pickIdx);
        if (!res.ok) { console.warn('dev fill stop:', res.msg); break; }
      }
      if (run.roster.length === ROSTER_SIZE) {
        autoLineup(run);
        seedContracts(run);
        run.phase = 'lineup';
        run.revealDone = q.get('reveal') === '0';
        buildSchedule(run);
        const target = q.get('screen') || 'lineup';
        if (target === 'season' || target === 'game') run.phase = 'season';
        if (q.get('mid') === '1') { run.phase = 'season'; run.season.idx = 5; }
        if (target === 'trade') { run.phase = 'season'; run.season.idx = 5; }
        if (target === 'bracket' || target === 'result') {
          run.season.idx = 10;
          run.season.record = { w: 7, l: 3 };
          finalizeRegular(run);
          run.season.seed = 4;
          ensureBracket(run);
          run.phase = target === 'bracket' ? 'playoffs' : 'result';
          run.champion = target === 'result' && q.get('champ') === '1';
        }
        if (target === 'offseason') {
          run.season.idx = 10;
          run.season.record = { w: 6, l: 4 };
          finalizeRegular(run);
          run.season.seed = q.get('champ') === '1' ? 1 : 5;
          run.champion = q.get('champ') === '1';
          run.eliminated = !run.champion;
          runOffseason(run);
        }
        if (target === 'legacy') {
          run.season.idx = 10;
          run.season.record = { w: 7, l: 3 };
          finalizeRegular(run);
          run.season.seed = 2;
          run.champion = true;
          run.career = { w: 320, l: 180, titles: 6, seasons: 50 };
          run.seasonNo = 50;
          run.legacyName = `${run.team.city}${run.team.name}`;
          run.retiredJerseys = [
            { id: 'p074', num: 23, cn: '迈克尔·乔丹', pos: 'SG', seasons: 14, pts: 8200, titles: 5, peak: 99, score: 718, parts: { seasons: 112, titles: 275, points: 103, star: 8, honors: 220 }, honors: { mvps: 3, fmvps: 3, allNba: 8, allstars: 12 }, when: 14 },
            { id: 'p075', num: 34, cn: '沙克·奥尼尔', pos: 'C', seasons: 11, pts: 6100, titles: 3, peak: 96, score: 471, parts: { seasons: 88, titles: 165, points: 76, star: 8, honors: 134 }, honors: { mvps: 1, fmvps: 2, allNba: 6, allstars: 10 }, when: 11 },
            { id: 'p133', num: 3, cn: '克里斯·保罗', pos: 'PG', seasons: 13, pts: 5200, titles: 2, peak: 93, score: 360, parts: { seasons: 104, titles: 110, points: 65, star: 8, honors: 73 }, honors: { mvps: 0, fmvps: 0, allNba: 5, allstars: 11 }, when: 13 },
            { id: 'p079', num: 20, cn: '加里·佩顿', pos: 'PG', seasons: 9, pts: 3100, titles: 2, peak: 90, score: 274, parts: { seasons: 72, titles: 110, points: 39, star: 8, honors: 45 }, honors: { mvps: 0, fmvps: 0, allNba: 3, allstars: 7 }, when: 9 },
            { id: 'p014', num: 44, cn: '兰尼·威尔肯斯', pos: 'PG', seasons: 7, pts: 1800, titles: 1, peak: 88, score: 162, parts: { seasons: 56, titles: 55, points: 23, star: 8, honors: 20 }, honors: { mvps: 0, fmvps: 0, allNba: 1, allstars: 4 }, when: 7 },
          ];
          endDynasty(run);
        }
        saveState(run);
        App.go(target);
        return;
      }
    }
    App.go(q.get('screen') || 'team');
  }
  void $$; void saveState; void clearSave; void ROSTER_SIZE; void dealHand;
}

boot();
