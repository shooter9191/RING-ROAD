import {requestOfficialRoster,officialHealth} from './sim/official-activation.js';
import { inExperimentSpace, inRescueSpace, inOfflineSpace, spaceURL } from './save-space.js';
// 入口：界面切换、全局状态、标题页。
import { readingRouter } from './ui/reading-router.js';
import { $, $$, el, toast, modal, closeModal } from './ui/dom.js';
import { refreshCover, editManager, confirmNewRun, requireNick } from './ui/cover.js';
import { ALL_PLAYERS } from './data/player-editions.js';
import { migrateOldRescueSlots, newRun, loadState, saveState, clearSave, reserveSaveSlot, activateSaveSlot, dealHand, pickCard, autoLineup, buildSchedule, finalizeRegular, expandedSettlementBlocked, CAP, ROSTER_SIZE, listSaveSlots, loadRecords } from './state.js';
import { CHALLENGES, CHALLENGE_BY_ID, applyChallenge, dailyChallenge, weeklyChallenge, loadCleared, isUnlocked } from './data/challenges.js';
import { runOffseason, endDynasty, seedContracts, DYNASTY_MAX_SEASONS } from './dynasty.js';
import { ensureDraftClasses } from './sim/draft-classes.js';
import { loadBoard, fetchDaily } from './ui/online.js';
import { dailyStatus, startDaily, DAILY_PLAYS } from './ui/daily.js';
import { loadNick } from './ui/player.js';
import { deviceId } from './ui/device.js';
import { showOnboarding } from './ui/onboarding.js';
import { pendingDynasties, reupload, markUploaded } from './ui/recover.js';
import { applyTeamTheme, applyGoldTheme } from './ui/theme.js';
import { applyChainLook } from './ui/chain-look.js';
import { openSaveSlots } from './ui/save-slots.js';
import { installSaveRecovery, deferSaveNavigation } from './ui/save-recovery.js';
import {
  loadChain, CHAIN_ORDER, CHAIN_REWARDS, startGauntlet,
  parseChainCode, isChainStage, isChainComplete, chainSummary,
} from './data/chain-rewards.js';
import * as draftScreen from './screens/draft.js';
import * as teamScreen from './screens/team.js';
import * as systemScreen from './screens/system.js';
import * as lineupScreen from './screens/lineup.js';
import * as seasonScreen from './screens/season.js';
import * as gameScreen from './screens/game.js';
import * as bracketScreen from './screens/bracket.js';
import * as tradeScreen from './screens/trade.js';
import * as resultScreen from './screens/result.js';
import * as offseasonScreen from './screens/offseason.js';
import * as legacyScreen from './screens/legacy.js';
import * as challengeScreen from './screens/challenge.js';
import { ensureBracket, repairPlayoffElimination } from './screens/bracket.js';
import { Sfx } from './ui/audio.js';
import { APP_VERSION } from './data/version.js';
import { loadUnlocked } from './data/achievements.js';
import { collectKits } from './data/kit-collection.js';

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
  stats: () => import('./screens/stats.js'),
  offseason: offseasonScreen,
  legacy: legacyScreen,
  challenge: challengeScreen,
  codex: () => import('./screens/codex.js'),
  chain: () => import('./screens/chain.js'),
  changelog: () => import('./screens/changelog.js'),
  almanac: () => import('./screens/almanac.js'),
  social: () => import('./screens/social.js'),
};


// 仅次要阅读页延迟加载；比赛、结算、换人和核心导航仍同步执行。
const requestReadingScreen = readingRouter(SCREENS, name =>
  document.querySelector(`link[data-screen-style="${name}"]`), (name, attempt) => {
    // Chrome 会在本页记住一次失败的模块请求。仅在用户重试时换 URL，保留构建的 v 参数。
    const spec = './screens/' + name + '.js';
    const url = new URL(typeof import.meta.resolve === 'function'
      ? import.meta.resolve(spec) : spec, import.meta.url);
    url.searchParams.set('rrRetry', String(attempt));
    return import(url.href);
  });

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
    if (deferSaveNavigation(() => this.go(name, payload))) return;
    if (inRescueSpace() && ['challenge','chain'].includes(name)) name='title';
    if (['result', 'bracket', 'offseason'].includes(name) && expandedSettlementBlocked(this.state)) name = 'season';
    const target = document.getElementById('screen-' + name);
    if (!target) { toast('这个界面还在施工：' + name, 'bad'); return; }
    const waiting = requestReadingScreen(name, () => this.go(name, payload),
      () => toast('此页未载入，请检查网络后重试。仍打不开时，先保存进度再刷新。', 'bad'));
    if (waiting) return waiting;
    if (this.screen === 'game') gameScreen.leaveGame();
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
    applyChainLook(name !== 'title');
    if (name === 'title') { refreshCover(); renderRecover(); }
    const mod = SCREENS[name];
    if (this.state && ['season', 'lineup', 'bracket', 'offseason', 'legacy', 'codex'].includes(name)) {
      const { fresh, stored } = collectKits([this.state]);
      if (fresh.length && stored) toast('球衣入柜 · ' + fresh.map(k => k.name).join('、'), 'good');
    }
    if (mod && mod.render) mod.render(target, this, payload || {});
    window.scrollTo({ top: 0, behavior: 'instant' });
  },
  /** 陈列柜：用挑战码开一关（同一关、同一选秀种子）；不带码就是普通开这一关。 */
  startChainStage(stageId, opts = {}) {
    if (inOfflineSpace()) return false;
    if (!isChainStage(stageId) || !CHALLENGE_BY_ID[stageId]) { toast('没有这一关', 'bad'); return false; }
    if (opts.code) {
      const parsed = parseChainCode(opts.code);
      if (!parsed || parsed.stageId !== stageId) { toast('挑战码对不上这一关', 'bad'); return false; }
      confirmNewRun((o = {}) => startRun('blind', stageId, { seed: parsed.seed, code: parsed.code, replaceSlot: o.replaceSlot }));
    } else {
      confirmNewRun((o = {}) => startRun('blind', stageId, { replaceSlot: o.replaceSlot }));
    }
    return true;
  },
  /** 铁链四连：四关全通后，从陈列柜开打或继续下一关。 */
  startChainGauntlet() {
    if (inOfflineSpace()) return false;
    const chain = loadChain();
    if (!isChainComplete(chain)) { toast('先把四关都通了，再开铁链', 'bad'); return false; }
    confirmNewRun((o = {}) => {
      const nextId = startGauntlet(chain);
      if (!nextId) { toast('铁链开不起来', 'bad'); return; }
      return startRun('blind', nextId, { gauntletIndex: CHAIN_ORDER.indexOf(nextId), replaceSlot: o.replaceSlot });
    });
    return true;
  },
};

function startRun(mode = 'blind', challengeId = 'standard', opts = {}) {
  if (inRescueSpace()) return false;
  if (inExperimentSpace() && (mode !== 'blind' || challengeId !== 'standard')) return false;
  if (!inExperimentSpace() && opts.seasonFormat === 'expanded15') return false;
  const ch = challengeId === 'daily'
    ? dailyChallenge()
    : challengeId === 'weekly'
      ? weeklyChallenge()
      : (CHALLENGE_BY_ID[challengeId] || CHALLENGE_BY_ID.standard);
  // 经理签名、满槽覆盖也可能跨过零点，真正保存/扣次前再核对玩家看到的期号。
  if (ch.period && opts.periodKey !== undefined && opts.periodKey !== (ch.dailyKey || ch.weeklyKey)) {
    modeModal('period', true);
    return false;
  }
  const run = newRun({ mode, seed: opts.seed != null ? opts.seed : ch.seed,
    seasonFormat: inExperimentSpace() ? 'expanded15' : 'unified15' });
  applyChallenge(run, ch);
  if(!inExperimentSpace()&&challengeId==='standard'&&mode==='blind'&&!requestOfficialRoster(run))return false;
  if (opts.code) run.chainCode = opts.code;
  if (opts.gauntletIndex != null) run.chainGauntlet = { index: opts.gauntletIndex };
  run.phase = 'team';
  if (ch.period === 'daily' && !dailyStatus(ch.dailyKey).remaining) {
    toast('今日 3 次已用完，明天再来', 'bad');
    return false;
  }
  if (!reserveSaveSlot(run, { replaceSlot: opts.replaceSlot })) {
    toast('6 个存档位都满了，请先选一档覆盖或删除旧档', 'bad');
    return false;
  }
  if (ch.period === 'daily') {
    if (!startDaily(run)) {
      toast('无法保存本局，请检查浏览器存储', 'bad');
      return false;
    }
  } else if (!saveState(run)) {
    toast('无法保存本局，请检查浏览器存储', 'bad');
    return false;
  }
  App.state = run;
  App.go('team');
  return true;
}

/** 模式说明框：挑战模式 / 每日每周挑战 / 娱乐模式（挑战王朝也收在娱乐模式里） */
function modeModal(kind, changedPeriod = false) {
  let stopPeriodClock;
  const cleared = loadCleared();
  const body = el('div.mode-picker');
  let title = '模式';

  if (kind === 'challenge') {
    title = '挑战链';
    const chain = CHALLENGES.filter((c) => c.group === 'challenge');
    const chainDone = chain.filter((c) => cleared.has(c.id)).length;
    body.append(el('p.mode-lead', { text: '盲选 8 人，单赛季夺冠解锁下一关。' }));
    const progress = el('div.chain-progress');
    const bar = el('div.chain-progress-bar');
    bar.append(el('i', { style: { width: `${chain.length ? (chainDone / chain.length) * 100 : 0}%` } }));
    progress.append(
      el('span', { text: '挑战进度' }),
      bar,
      el('b', { text: `${chainDone} / ${chain.length}` }),
    );
    body.append(progress);
    const collection = chainSummary(loadChain());
    const roomRow = el('div.chain-room-row');
    roomRow.append(el('span', { text: collection.count
      ? '链环 ' + collection.count + ' / 4 · ' + (collection.title?.name || '未佩戴称号')
      : '通关赢链环、外观和冠军特刊' }));
    roomRow.append(el('button.btn.btn-outline.btn-sm', { text: '陈列柜 →', type: 'button', 'data-act': 'chain-room' }));
    body.append(roomRow);
    const list = el('div.chain-list');
    list.append(el('span.chain-track'));
    for (const [i, ch] of chain.entries()) {
      const done = cleared.has(ch.id);
      const unlocked = isUnlocked(ch, cleared);
      const reward = CHAIN_REWARDS[ch.id];
      const card = el('button.chain-card' + (done ? '.is-cleared' : unlocked ? '.is-open' : '.is-locked'), {
        type: 'button',
        'data-act': 'mode-run',
        'data-challenge': ch.id,
        disabled: !unlocked,
        title: ch.desc,
      });
      const content = el('span.chain-content');
      const head = el('span.chain-head');
      head.append(el('b', { text: reward.short }));
      head.append(el('em.chain-state', { text: done ? '已通关' : unlocked ? '可挑战' : '未解锁' }));
      content.append(head);
      card.style.setProperty('--ring', reward.ringColor);
      const rule = reward.rule.split(' · ').filter(s => !s.startsWith('盲选') && s !== '单赛季夺冠').join(' · ');
      content.append(el('span.chain-note', { text: rule }));
      content.append(el('span.chain-reward', { text: reward.ringName + ' · ' + reward.loreTitle }));
      card.append(
        el('span.chain-mile', {}, [el('span', { text: String(i + 1).padStart(2, '0') })]),
        content,
        el('span.chain-go'),
      );
      list.append(card);
    }
    body.append(list);
    const special=el('div.mode-section-head',{},[el('b',{text:'独立挑战'}),el('span',{text:'本机存档 · 不计入挑战链或榜单'})]);
    const rescueEntry=el('button.casual-card',{type:'button','data-act':'rescue-entry'});
    rescueEntry.append(el('span.casual-main',{},[el('b',{text:'救火经理挑战'}),el('span.casual-rule',{text:'2 胜 5 负接手球队 · 独立存档'})]));
    body.append(special,rescueEntry);
  } else if (kind === 'period') {
    title = '每日 / 每周挑战';
    const today = dailyChallenge();
    const daily = dailyStatus(today.dailyKey,'unified15');
    const resumable=listSaveSlots().filter(e=>e.run.period?.type==='daily' && e.run.period.key===today.dailyKey && !['result','legacy'].includes(e.run.phase));
    const week = weeklyChallenge();
    body.append(el('p.mode-lead', { text: changedPeriod
      ? '挑战已经换期。尚未开局，也没有扣次数。请核对下面的新规则，再确认开始。'
      : '同一期、同一套条件。盲选组队，打完按种子榜计分。' }));
    // 只在该面板打开时关注零点；后台计时器被浏览器延后时，回前台和最终点击都会复核。
    const refreshPeriod = () => {
      if (body.isConnected && (today.dailyKey !== dailyChallenge().dailyKey || week.weeklyKey !== weeklyChallenge().weeklyKey)) {
        modeModal('period', true);
      }
    };
    const now = new Date(), midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    const timer = setTimeout(refreshPeriod, midnight - now + 10);
    document.addEventListener('visibilitychange', refreshPeriod);
    stopPeriodClock = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', refreshPeriod); };
    const periodGrid = el('div.mode-pick-grid');
    const periodCard = (ch, opt) => {
      const card = el('article.period-card.is-' + opt.tone);
      const top = el('div.period-top');
      top.append(el('span.period-flag', { text: opt.meta }), el('span.period-no', { text: opt.no }));
      const rule = el('p.period-rule');
      rule.append(el('span', { text: opt.ruleLabel }), el('b', { text: opt.ruleValue }));
      const start = el('button.period-action', { type: 'button', 'data-act': opt.act, 'data-period-key': ch.dailyKey || ch.weeklyKey, 'data-reconfirm': changedPeriod ? 'yes' : 'no', disabled: opt.disabled });
      start.append(el('span', { text: opt.cta }), el('i', { text: '→' }));
      const board = el('button.period-board', { type: 'button', 'data-act': opt.boardAct, text: opt.boardLabel });
      card.append(top, el('h4', { text: ch.name }), rule);
      if (opt.act === 'daily') {
        card.append(el('p.ch-note', { text: '开局扣 1 次，续玩不扣。每天只取最高分，本机零点重置。' }));
        for(const e of resumable)card.append(el('button.period-board',{
          text:'继续今日存档 · 槽 '+e.id.slice(1)+' · '+(e.run.team?.name||'球队'),'data-act':'resume-daily',
          'data-slot':e.id,'data-revision':e.run.saveRevision,'data-day':today.dailyKey,
        }));
      }
      card.append(start, board);
      return card;
    };
    periodGrid.append(
      periodCard(today, {
        tone: 'daily', meta: `每日 · 1 季 · 剩余 ${daily.remaining}/${DAILY_PLAYS} 次`, no: '01', ruleLabel: '今日条件',
        ruleValue: today.dailyLabel, cta: daily.remaining ? '开始今日挑战' : '今日次数已用完', act: 'daily', disabled: !daily.remaining,
        boardAct: 'daily-board', boardLabel: '看看今日种子榜',
      }),
      periodCard(week, {
        tone: 'weekly', meta: '每周 · 连打 5 季', no: '02', ruleLabel: '本周条件',
        ruleValue: week.weeklyLabel, cta: '开始本周冲刺', act: 'weekly',
        boardAct: 'weekly-board', boardLabel: '看看本周冲刺榜',
      }),
    );
    body.append(periodGrid);
  } else if (kind === 'casual') {
    title = '娱乐模式';
    const casual = CHALLENGES.filter((c) => c.group === 'casual');
    const casualRules = {
      free: '全池 202 人 · $140M 自选',
      'tight-cap': '工资帽压到 $110M',
      'era-90s': '只选 80–90 年代',
      'no-superstar': '86 分以上不出场',
    };
    body.append(el('p.mode-lead', { text: '自选 8 人，单赛季定胜负。四档玩法随便挑，夺冠点亮徽章。' }));
    body.append(el('div.mode-section-head', {}, [
      el('b', { text: '娱乐局' }),
      el('span', { text: '自选阵容 · 单赛季 · 夺冠点亮徽章' }),
    ]));
    const casualGrid = el('div.mode-pick-grid.casual-grid');
    for (const ch of casual) {
      const done = cleared.has(ch.id);
      const card = el('button.casual-card' + (done ? '.is-cleared' : ''), {
        type: 'button', 'data-act': 'mode-run', 'data-challenge': ch.id, title: ch.desc,
      });
      const main = el('span.casual-main');
      main.append(
        el('b', { text: ch.name }),
        el('span.casual-rule', { text: casualRules[ch.id] || ch.desc }),
      );
      card.append(main, el('em.casual-state', { text: done ? '已点亮' : '自选' }));
      casualGrid.append(card);
    }
    body.append(casualGrid);
    body.append(el('div.mode-section-head', {}, [
      el('b', { text: '玩家阵容' }),
      el('span', { text: '挑战其他玩家的最强赛季阵容' }),
    ]));
    const online = el('button.online-card', { type: 'button', 'data-act': 'challenge' });
    const onlineMain = el('span.online-main');
    const onlineTitle = el('span.online-title');
    onlineTitle.append(el('b', { text: '挑战王朝' }), el('span.ch-tag', { text: '玩家阵容' }));
    onlineMain.append(
      onlineTitle,
      el('span.online-desc', { text: '迎战其他玩家的阵容。看看你的选秀眼光，打不打得过别人手里的队。' }),
    );
    online.append(
      el('span.online-mark', { text: 'VS' }),
      onlineMain,
      el('span.online-cta', { text: '联机' }),
    );
    body.append(online);
  }

  modal({ title, body, wide: true, actions: [{ label: '关闭' }], onClose: stopPeriodClock });
}

/** 排行榜弹窗：所有上传过的王朝成绩 */
function rankModal() {
  const body = el('div.rank-body');
  const board = el('div.lb-wrap');
  body.append(board);
  modal({ title: '王朝排行榜', body, actions: [{ label: '关闭' }], wide: true });
  loadBoard(board);
}

/** 每日 / 每周种子榜 */
function seedBoard(period, key, title, format='unified15') {
  const body = el('div.seed-board.lb-wrap');
  body.append(el('p.ch-note', { text: '正在拉取…' }));
  modal({ title, body, actions: [{ label: '关闭' }], wide: true });
  fetchDaily(period, key, format).then(({ online, top, msg }) => {
    body.innerHTML = '';
    const daily = period === 'daily';
    const me = deviceId();
    const rank = top.findIndex(r => r.device === me);
    const head = el('div.lb-head');
    head.append(el('b', { text: key }), el('span', { text: daily ? '每日 3 次 · 取最高分 · 前 50 名' : '每周冲刺 · 前 50 名' }));
    body.append(head);
    const filters=el('div.mode-section-head');
    for(const f of ['unified15','legacy10'])filters.append(el('button.btn.btn-outline.btn-sm',{text:f==='unified15'?'十五场正式榜':'十场历史榜',disabled:format===f,onclick:()=>seedBoard(period,key,title,f)}));
    body.append(filters);
    const summary = () => {
      if (!daily) return;
      const local = dailyStatus(key,format);
      const score = Math.max(local.best ?? -1, top[rank]?.score ?? -1);
      const place = !online ? '排名待联网' : rank >= 0 ? `第 ${rank + 1} 名` : '暂未上榜';
      const personal = local.best > (top[rank]?.score ?? 0) ? '本机最高' : '最高';
      const footer = el('div.lb-head.seed-self');
      footer.append(el('b', { text: loadNick() || '匿名经理' }),
        el('span', { text: `${place} · ${score < 0 ? '暂无成绩' : personal + ' ' + score + ' 分'} · 剩余 ${local.remaining} 次` }));
      body.append(footer);
    };
    if (!online) {
      body.append(el('p.ch-empty', { text: `种子榜没拉到（${msg || '未联网'}），稍后再试。` }));
      body.append(el('button.btn.btn-outline', { text: '重新连接', onclick: () => seedBoard(period, key, title,format) }));
      summary();
      return;
    }
    if (!top.length) {
      body.append(el('p.ch-empty', { text: '这一期还没有人提交。打完一季，榜上第一个就是你。' }));
      summary();
      return;
    }
    const list = el('div.lb-list');
    top.slice(0, 50).forEach((r, i) => {
      const row = el('div.lb-row');
      if (i === rank) row.classList.add('is-me');
      const manager = r.manager || (i === rank ? loadNick() : '') || '匿名经理';
      const details = [daily ? manager : r.team, `${r.wins || 0} 胜 ${r.losses || 0} 负`, r.champion && '冠军季'].filter(Boolean);
      row.append(el('span.lb-rank', { text: String(i + 1) }),
        el('b.lb-name', { text: r.name || '未命名球队' }),
        el('span.lb-score', { text: Number(r.score || 0).toLocaleString('zh-CN') }),
        el('span.lb-meta', { text: details.join(' · ') }));
      list.append(row);
    });
    body.append(list);
    summary();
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
  host.append(el('b', { text: `本机有 ${pending.length} 个王朝尚未完整上传` }));
  host.append(el('span', { text: pending.map((p) => `${p.name} · ${p.legacy.seasons} 季 · ${p.legacy.score} 分`).join('；') }));
  const btn = el('button.btn.btn-primary.btn-sm', { text: '补传这些成绩' });
  btn.onclick = () => requireNick(() => recoverModal(pending), {
    actionLabel: '保存并上传',
    note: '补传前先留个经理名，榜单会显示这个名字。',
  });
  host.append(btn);
}

/** 补传确认弹窗：逐条上传，成功的标掉 */
function recoverModal(pending) {
  const body = el('div.rec-body');
  body.append(el('p', { text: '这些王朝的成绩或最强阵容还没确认上传。只会补传尚未成功的部分。' }));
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
      markUploaded(p, res, App.state); // 成绩与阵容分别保留回执；失败的部分仍可补传。
      if (res.ok) {
        ok += 1;
        lastRank = res.rank || lastRank;
      } else {
        fails.push(`${p.name}：${res.msg || '没传上去'}`);
      }
    }
    hint.textContent = ok
      ? `已补传 ${ok} / ${pending.length} 条${lastRank ? `，最高排第 ${lastRank}` : ''}${fails.length ? `；没传上去：${fails.join('；')}` : ''}`
      : `尚无王朝完整上传：${fails.join('；') || '网络不可用'}`;
    if (ok) toast(`完整补传 ${ok} 条`, 'good');
    else toast('仍有内容待补传', 'bad');
    renderRecover();
    doIt.disabled = true; // 重新打开补传列表即可获取最新回执，仅重试尚未完成的部分。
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
           <p style="margin-bottom:8px"><b style="color:#e9e7e1">4 · 常规赛</b>　正式王朝 15 场，第 7 场后开交易窗口。老档当前十场照常完成，下季自动升级；实验、救火档仍独立。</p>
           <p style="margin-bottom:8px"><b style="color:#e9e7e1">5 · 季后赛</b>　8 强 → 半决赛 → 总决赛（七战四胜，主场 2-2-1-1-1）。第四节最后三分钟内分差不超过 9 分，可指定关键战术和出手人。</p>
           <p style="margin-bottom:8px"><b style="color:#e9e7e1">6 · 休赛期（王朝）</b>　球员每年老一岁，30 岁后开始掉、33 岁往后随时退役；合同到期要续约；选秀补新人；还能做一笔交易。名单和年龄会一路带进下一季。</p>
           <p><b style="color:#e9e7e1">7 · 王朝结算</b>　标准局（盲选）一个王朝最多 15 季，每年休赛期都可以提前收尾，穹顶总分上王朝排行榜。每日 1 季、每周 5 季是盲选短赛程，上种子榜。挑战（条件链，只能盲选）和娱乐局（自选：自由组队 / 紧箍咒 / 年代 / 无超巨）都是单赛季，夺冠才算通关并点亮徽章。挑战链每过一关会掉一枚链环，还送称号、球队皮肤、篮球皮肤和冠军特刊——全是收藏和外观，不加任何数值。</p>
           <p style="margin-top:12px;font-size:12px">扣篮采样剪辑自 IESP 的 <a href="https://freesound.org/people/IESP/sounds/340028/" target="_blank" rel="noopener">Basketball Players Drippling and Dunking</a>（<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a>）。</p>`,
    actions: [
      { label: '看 60 秒上手', onClick: () => setTimeout(() => showOnboarding({ force: true }), 80) },
      { label: '知道了', kind: 'btn-primary' },
    ],
  });
}

// 存档里的阶段名 → 界面名（季后赛存的是 playoffs，界面叫 bracket）
const PHASE_SCREEN = { team: 'team', draft: 'draft', lineup: 'lineup', season: 'season', playoffs: 'bracket', bracket: 'bracket', result: 'result', offseason: 'offseason', legacy: 'legacy', system: 'system' };

function resumeRun(slotId = null, expectedRevision) {
  const s = slotId ? activateSaveSlot(slotId,expectedRevision) : loadState();
  if (!s) { toast(slotId ? (expectedRevision?'存档已变化，请重新选择。':'这个存档暂时打不开') : '还没有存档', slotId ? 'bad' : ''); return; }
  // 只校验结构：刚开局（第一签之前）名单本来就是空的，那是合法存档
  if (!s.team || !Array.isArray(s.roster)) { toast('存档损坏', 'bad'); return; }
  const damaged=officialHealth(s);if(damaged){toast(damaged,'bad');return;}
  requireNick(() => {
    App.state = s;
    if (repairPlayoffElimination(s)) saveState(s);
    if (['lineup', 'season', 'playoffs', 'bracket', 'result', 'offseason'].includes(s.phase) && ensureDraftClasses(s, DYNASTY_MAX_SEASONS)) saveState(s);
    if (s.phase === 'draft') { App.go('draft'); return; }
    const target = PHASE_SCREEN[s.phase];
    App.go(target && SCREENS[target] ? target : (s.roster.length ? 'season' : 'draft'));
  }, {
    actionLabel: '保存并继续',
    note: inOfflineSpace() ? '补一个本机显示的经理名，继续本机存档。这一局不进正式榜。' : '旧存档还没有经理名。补一个再继续：球队名前缀和排行榜都会用这个名字。',
  });
}

function wireTitle() {
  if(inOfflineSpace())document.querySelector('[data-act=mode-official]')?.remove();
  const menu = document.querySelector('.cover-more');
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (menu.open && (!menu.contains(e.target) || (btn && btn.dataset.act !== 'sound'))) menu.open = false;
    if (!btn) return;
    const act = btn.dataset.act;
    if (act==='rescue-entry' && !inOfflineSpace()) { location.assign(spaceURL('rescue')); return; }
    if (act==='rescue-start' && inRescueSpace()) {
      btn.disabled=true;
      import('./ui/rescue-scenario.js').then(m=>m.openRescueScenario(App)).catch(()=>toast('接手档案暂时未载入，请刷新重试','bad')).finally(()=>{btn.disabled=false;});
      return;
    }
    if (inRescueSpace() && ['mode-expanded15','challenge'].includes(act)) return;
    if (act === 'return-standard') { location.assign(spaceURL(false)); return; }
    if (inOfflineSpace() && ['mode-standard','mode-challenge','mode-period','mode-casual','mode-run','daily','weekly','rank','daily-board','weekly-board','resume-daily','chain-room'].includes(act)) return;
    if(act==='mode-official'&&!inOfflineSpace()){
      Sfx.unlock();Sfx.tick();
      confirmNewRun((o={})=>startRun('blind','standard',{replaceSlot:o.replaceSlot,officialRoster:true}));
      return;
    }
    if (act === 'mode-standard') {
      Sfx.unlock();
      Sfx.tick();
      confirmNewRun((o = {}) => startRun('blind', 'standard', { replaceSlot: o.replaceSlot }));
    }
    else if (act === 'mode-expanded15') {
      if (!inExperimentSpace()) { location.assign(spaceURL(true)); return; }
      Sfx.unlock(); Sfx.tick();
      confirmNewRun((o = {}) => startRun('blind', 'standard', { replaceSlot: o.replaceSlot, seasonFormat: 'expanded15' }));
    }
    else if (act === 'mode-challenge') { Sfx.unlock(); Sfx.tick(); modeModal('challenge'); }
    else if (act === 'mode-period') { Sfx.unlock(); Sfx.tick(); modeModal('period'); }
    else if (act === 'mode-casual') { Sfx.unlock(); Sfx.tick(); modeModal('casual'); }
    else if (act === 'profile') editManager();
    else if (act === 'resume-daily') {
      if(btn.dataset.day!==dailyChallenge().dailyKey){toast('已经是新的一天，请重新打开今日挑战。','bad');return;}
      closeModal();resumeRun(btn.dataset.slot,btn.dataset.revision);
    }
    else if (act === 'daily' || act === 'weekly') {
      Sfx.unlock();
      Sfx.tick();
      closeModal();
      const ch = act === 'daily' ? dailyChallenge() : weeklyChallenge();
      const key = ch.dailyKey || ch.weeklyKey;
      if (key !== btn.dataset.periodKey) { modeModal('period', true); return; }
      const start = () => confirmNewRun((o = {}) => startRun('blind', act, { replaceSlot: o.replaceSlot, periodKey: key }));
      if (btn.dataset.reconfirm === 'yes') {
        modal({ title: '按新一期规则开始？', body: el('p', { text:
          key + ' · ' + (ch.dailyLabel || ch.weeklyLabel) + (act === 'daily' ? '。开局扣今天 1 次。' : '。本周连打 5 季。') }),
          actions: [{ label: '先不开始', onClick: () => modeModal('period', true) },
            { label: '确认新规则，开始挑战', kind: 'btn-primary', keepOpen: true, onClick: () => { closeModal(); start(); } }] });
      } else start();
    }
    else if (act === 'daily-board') {
      const today = dailyChallenge();
      seedBoard('daily', today.dailyKey, '今日种子榜');
    }
    else if (act === 'weekly-board') {
      const week = weeklyChallenge();
      seedBoard('weekly', week.weeklyKey, '本周冲刺榜');
    }
    else if (act === 'mode-run') {
      const ch = CHALLENGE_BY_ID[btn.dataset.challenge];
      if (!ch) return;
      if (!isUnlocked(ch, loadCleared())) { toast('先通关上一关', 'bad'); return; }
      Sfx.unlock();
      Sfx.tick();
      closeModal();
      confirmNewRun((o = {}) => startRun(ch.free ? 'free' : 'blind', ch.id, { replaceSlot: o.replaceSlot }));
    }
    else if (act === 'help') helpModal();
    else if (act === 'onboard') showOnboarding({ force: true });
    else if (act === 'records') App.go('stats', { from: 'title' });
    else if (act === 'rank') rankModal();
    else if (act === 'changelog') App.go('changelog');
    else if (act === 'almanac') {
      App.state ||= loadState();
      App.go('almanac', { from: 'title' });
    }
    else if (act === 'challenge') { closeModal(); App.go('challenge'); }
    else if (act === 'codex') App.go('codex', { from: 'title' });
    else if (act === 'chain-room') { closeModal(); App.go('chain'); }
    else if (act === 'resume') resumeRun();
    else if (act === 'slots') { Sfx.tick(); openSaveSlots({ onResume: (id) => resumeRun(id), onChanged: () => { refreshCover(); renderRecover(); } }); }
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
  installSaveRecovery(App);
  if (inOfflineSpace()) {
    const isRescue=inRescueSpace();
    const migration=migrateOldRescueSlots();
    const title = $('#screen-title');
    for (const act of ['mode-standard',isRescue?'mode-expanded15':'mode-challenge','mode-period','mode-casual','rank','chain-room','records','onboard']) {
      title.querySelector('[data-act="'+act+'"]')?.remove();
    }
    title.querySelector('.cover-lead').textContent = isRescue ? '救火经理挑战 · 独立六个存档位，仅本机保存，不上榜。' : '15 场实验王朝 · 独立六个存档位。继续或新开，只在本机保存，不上正式榜。';
    const button=title.querySelector(isRescue?'[data-act="mode-challenge"]':'[data-act="mode-expanded15"]');
    if(!isRescue)button.querySelector('b').textContent='新开 15 场实验王朝';
    button.classList.add('mode-entry-primary');
    if (isRescue) {
      button.dataset.act='rescue-start';
      button.querySelector('b').textContent='新开救火经理挑战';
      button.querySelector('.mode-entry-note').textContent='接手 2 胜 5 负的阵容，打完剩余八场';
      const kicker=button.querySelector('.mode-entry-kicker');if(kicker)kicker.textContent='独立挑战';
      button.title='从固定残局接手球队';
    }
    button.after(el('button.mode-entry',{type:'button','data-act':'return-standard',text:isRescue?'返回主游戏':'返回正式王朝'}));
    if(migration.warning || migration.moved) title.querySelector('.cover-lead').after(el('p',{role:'status',text:migration.warning || '已将 '+migration.moved+' 份旧救火进度移到主游戏 → 挑战模式 → 救火经理挑战。'}));
    title.querySelector('#saveSlotsBtn span').textContent=isRescue?'救火挑战存档':'实验存档';
    title.querySelector('.cover-resume b').textContent=isRescue?'继续救火挑战':'继续上次实验';
  } else {
    collectKits(listSaveSlots().map(slot => slot.run), loadRecords(), loadUnlocked());
  }
  refreshCover();
  const verEl = document.getElementById('appVersion');
  if (verEl) verEl.textContent = `v${APP_VERSION}`;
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
      box = el('pre', { id: 'jsErr', role: 'alert' });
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
  if (q.get('gallery') === 'kits') {
    App.go('codex', { from:'title', view:'kits' });
    return;
  }
  if (!inOfflineSpace() && q.get('dev') === '1') {
    if (!startRun(q.get('mode') === 'free' ? 'free' : 'blind', q.get('challenge') || 'standard')) return;
    // ?fill=1 时自动选完 8 个人，便于直接看后面的界面
    if (q.get('fill') === '1') {
      const run = App.state;
      if (!run.system) run.system = q.get('system') || 'system';
      run.systemLocked = true;
      run.phase = 'draft';
      let guard = 0;
      while (run.roster.length < ROSTER_SIZE && guard++ < 40) {
        if (!run.draft.hand.length) dealHand(run, ALL_PLAYERS);
        const slotsLeft = ROSTER_SIZE - run.roster.length;
        const affordable = run.draft.hand
          .map((c, i) => ({ c, i }))
          .filter(({ c }) => run.cap - c.price >= (slotsLeft - 1) * 4);
        const pickIdx = affordable.length
          ? affordable[Math.floor(Math.random() * affordable.length)].i
          : 0;
        const res = pickCard(run, ALL_PLAYERS, pickIdx);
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
