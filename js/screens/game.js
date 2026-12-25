import { themeSelect } from '../ui/theme-picker.js';
import {officialTradeRosterIssue} from '../sim/official-trade.js';
import {usesOfficialCourt,lockOfficialOpponent} from '../sim/official-court.js';
// 比赛界面：分节推进 + 节间决策 + 最后三分钟的临场选择。
import { pastSeasonEntry, separateOpponentIds } from '../sim/dynasty-duel.js';
import { hashStr } from '../ui/hash.js';
import { simulateBroadcastSegment } from '../sim/broadcast-segment.js';
import { el, toast, modal } from '../ui/dom.js';
import { appBar } from '../ui/chrome.js';
import { findTeam } from '../data/teams.js';
import { teamProfile, posLabel } from '../sim/ratings.js';
import { saveState, afterDurableSave, pendingSaveFailure, oppSeed } from '../state.js';
import { activePool, refreshLineup, prepareGameLineup } from '../dynasty.js';
import { settleGame } from '../sim/settle-game.js';
import { makeRegularBreak, regularBreakOf, resumeRegularBreak } from '../sim/regular-break.js';
import { regularGameSeed } from '../sim/regular-game-seed.js';
import { challengePlayer, hasChallengeOrder } from '../sim/challenge-lineups.js';
import { gameMilestones } from '../sim/game-milestones.js';
import { regularRosterMissing } from '../sim/regular-free-agency.js';
import { gameRecapOf, recapTeamTotals } from '../sim/game-recaps.js';
import { showExhibitionResult } from '../ui/exhibition-result.js';
import { teamLabel } from '../ui/player.js';
import { PLANS, PLAN_BY_ID, coachRead, coachStaffForTier, opponentTacticsFor, counterPlanFor, tacticEdge } from '../data/scouting.js';
import { marketSummary } from '../sim/social.js';
import { currentSeries, settlePlayoffFinal, playoffOpponent, playoffGameSeed } from './bracket.js';
import { Sfx } from '../ui/audio.js';
import { paletteOf } from '../data/chain-rewards.js';
import { matchUniforms } from '../data/uniforms.js';
import { createPixelCourt } from '../ui/court-pixel.js';
import { playerFace } from '../ui/photo.js';
import { replayRecordedShot, prefersStillReplay, stillShotCard } from '../ui/final-shot.js';
import { finalAttemptSnapshot } from '../sim/final-attempt.js';
import { configurePair, pairStyle, pairStyleLabel } from '../sim/pair-play.js';
import { coreRotationPanel } from '../ui/core-rotation.js';
import { setCorePlan } from '../sim/core-rotation.js';
import { trapCore } from '../sim/trap-read.js';
import { offballPicker } from '../ui/offball-call.js';
import { zonePicker } from '../ui/zone-read.js';
import { glassPanel } from '../ui/glass-plan.js';
import { glassSummary, glassSummaryText } from '../sim/glass-plan.js';
import { medicalRestriction } from '../sim/fourth-reserve.js';
import { canEnterFloor } from '../sim/foul-trouble.js';
import { isExpandedSeason } from '../sim/season-format.js';
import { pressPanel, sidelineChoice } from '../ui/clock-press.js';
import { resolveSideline } from '../sim/clock-press.js';
import { lastDefensePanel } from '../ui/last-defense.js';
import { foulChoice } from '../ui/foul-trouble.js';
import {
  createGame, simulate as simulateEngine, nextQuarter, substitute, autoSubs, timeout as callTimeout,
  setTactic, clockText, boxRows, winner, OFF_TACTICS, DEF_TACTICS, onCourtOf, makeOpponent,
  teamFromSnapshot, CLUTCH_PLAYS, setClutchPlay, setGamePlan, setMatchup, MATRIX,
} from '../sim/engine.js';
import { attackRoleOf } from '../sim/roles.js';
import { fiveLedgerButton } from '../ui/five-ledger.js';
import { tacticLedgerLines } from '../sim/tactic-ledger.js';

import { waitForPlayback, wakePlayback } from '../ui/playback-wake.js';

let ctx = null;

/**
 * 这场比赛还在不在屏幕上。
 * 比赛是异步一段段推进的，玩家中途退出（或者又开了一场）之后，旧的推进循环还在跑；
 * 它会继续往新一局的 DOM 里写比分和战报，两局画面串在一起。
 * 所以每次 await 醒来、每次要往面板里写东西之前都得先问一句。
 */
function alive(c) {
  return !!c && !c.dead && ctx === c && !!document.getElementById('gamePanel');
}

// 教练组对对手当前攻防的判断：先猜隐藏计划，再按比分和我方部署推当前打法。
function opponentIntel(c, g = c.game) {
  const staff = coachStaffForTier(marketSummary(c.run).tier.id);
  const read = coachRead(g.oppPlanId, g.seed, staff.id);
  const est = opponentTacticsFor(read.guessId, g.score.us - g.score.them, g.plan?.id || null);
  return { staff, read, est };
}

function tacticName(list, id) {
  return list.find((t) => t.id === id)?.name || id;
}

function edgeText(edge) {
  return edge.verdict === 'good' ? '克' : edge.verdict === 'bad' ? '怕' : '一般';
}

function announceOppChange(c) {
  const g = c.game;
  if (!g?.oppTacticChange?.changed || c.skip) return;
  const { est } = opponentIntel(c, g);
  toast(`对手变阵 · 教练组解读：攻 ${tacticName(OFF_TACTICS, est.off)} / 守 ${tacticName(DEF_TACTICS, est.def)}`, '');
}

export function leaveGame() {
  const c = ctx;
  if (!c) return;
  ctx = null;
  c.dead = true;
  c.finalReplay?.abort();
  wakePlayback(c);
  clearTimeout(c.bannerTimer);
  clearTimeout(c.finalCrowdTimer);
  clearTimeout(c.finalAmbienceTimer);
  c.court?.setPaused(true);
  c.court?.dispose?.();
  c.barObserver?.disconnect();
  c.host.innerHTML = '';
  Sfx.stopAll();
}

// 新场和离场都走显式生命周期，不用 600ms 定时探测球场还在不在。
function startAmbience() {
  Sfx.startAmbience();
  Sfx.setAmbience(0.3);
}

export function opponentAtLiveTipoff(run,team,payload,gIdx,poInfo){
  return usesOfficialCourt(run) ? lockOfficialOpponent(run,team,payload.playoff?poInfo:{regularIndex:gIdx}) : payload.playoff
    ? playoffOpponent(run, team)
    : makeOpponent(team, activePool(run, team.id), oppSeed(run, gIdx));
}
export function render(host, app, payload = {}) {
  const run = app.state;
  if (!run) { app.go('title'); return; }

  // 挑战王朝：拿别人的最强阵容打一场表演赛
  if (payload.dynastyDuel) {
    const past = pastSeasonEntry(run);
    return past ? startExhibition(host, app, run, past, true) : app.go('season');
  }
  if (payload.exhibition) return startExhibition(host, app, run, payload.exhibition);
  if (officialTradeRosterIssue(run)) { app.go(payload.playoff?'bracket':'season'); return; }
  if (!payload.playoff && regularRosterMissing(run)) { app.go('season'); return; }

  const gIdx = payload.gameIndex ?? run.season.idx;
  let sched = run.season.games[gIdx];
  let team = sched && findTeam(sched.oppId);
  let home = sched ? sched.home : false;
  let poInfo = null;

  if (payload.playoff) {
    poInfo = currentSeries(run);
    if (!poInfo) { app.go('bracket'); return; }
    team = findTeam(poInfo.oppId);
    home = poInfo.home;
    sched = { home, oppId: poInfo.oppId, playoff: true };
  } else if (!sched || sched.result || gIdx !== run.season.idx) {
    app.go(run.phase === 'result' ? 'result' : run.phase === 'playoffs' ? 'bracket' : 'season');
    return;
  }

  // 伤病倒计时 + 伤员自动换下（没人替只能带伤上）——必须先跑，纸面要按换完的阵容算
  const restored = payload.playoff ? null : resumeRegularBreak(run);
  if (!payload.playoff && run.regularBreak && !restored) { app.go('season'); return; }
  const officialOpp=!restored&&usesOfficialCourt(run)?opponentAtLiveTipoff(run,team,payload,gIdx,poInfo):null;
  const injuryInfo = payload.playoff || restored ? null : prepareGameLineup(run);
  const profile = teamProfile(run);
  const opp = restored ? null : officialOpp||opponentAtLiveTipoff(run,team,payload,gIdx,poInfo);
  const plan = payload.playoff
    ? (Object.hasOwn(PLAN_BY_ID, payload.seriesPlanId) ? PLAN_BY_ID[payload.seriesPlanId] : null)
    : (PLAN_BY_ID[run.season.games[gIdx]?.plan] || null);
  // 背靠背：开局体力 -12%
  const fatigue = payload.playoff ? 0 : (sched.b2b ? 0.12 : 0);
  // 季后赛由轮次、场次和对手派生；常规赛沿用同一场的侦察与快模序列。
  const gameSeed = payload.playoff ? playoffGameSeed(run, poInfo) : regularGameSeed(run, gIdx);
  const game = restored?.game || createGame({ run, profile, opponent: opp, home, seed: gameSeed, plan, fatigue });
  // Older standard break saves only exist before Q4: no relevant team foul history to invent.
  if (restored && !isExpandedSeason(run)) game.endDefenseFouls ||= {q:0,all:0,late:0};
  if (ctx) leaveGame(); // 包括暂停在等待信号的旧比赛
  ctx = { host, app, run, profile, sched, gIdx, team, game, busy: false, done: false, logs: [], poInfo, speed: 1, breakChoices: restored?.choices };
  window.__GAME__ = game;

  host.innerHTML = '';
  host.append(appBar(run, {
    step: (sched.home ? '主场' : '客场') + (plan ? ` · ${plan.name}` : ''),
    right: [{ label: '战术板', onClick: () => tacticalBoard() }],
    exit: { title: '离开这场比赛？', cancel: '继续观看', confirm: '离开比赛',
      get body() {
        return ctx?.bill?.saved ? '本场比分与战报已保存，离开不会重打。'
          : !payload.playoff && regularBreakOf(run) && !pendingSaveFailure(run)
          ? `离开后从第 ${run.regularBreak.game.q} 节结束时继续。本节未打完的部分不保存。`
          : '终场前退出，这场要重打。' + (payload.playoff ? '' : '每节结束后可从节间继续。') + '若在等待时打到终场，成绩会自动保存。';
      },
    },
    onExit: () => app.go(run.phase === 'result' ? 'result' : run.phase === 'playoffs' ? 'bracket' : 'season'),
  }));
  paintShell(ctx);
  startAmbience();
  if (restored) { showBreak(ctx); return; } // 留在节间布置，不自动开球/托管
  const injurySubs = [...(injuryInfo?.subs || []), ...(game.injurySubs || [])];
  if (injurySubs.length) toast(`${injurySubs.map((s) => `${s.out} 伤停，${s.in} 顶上`).join('；')}`, '');
  if (onCourtOf(game, 'us').some(p => p.resting)) toast('可出场球员不足五人，部分伤员只能应急上场', 'bad');
  // 调试用：?clutch=1 直接进入关键三分钟，不再同时启动开场循环。
  if (new URLSearchParams(location.search).get('clutch') === '1') {
    game.q = 4;
    game.clock = 179;
    game.score = { us: 96, them: 94 };
    game.stage = 'clutch';
    game.clutchStarted = true;
  }
  playBlock(ctx, { first: game.stage === 'playing' });
}

/* 表演赛：挑战王朝 */
function startExhibition(host, app, run, entry, dynastyDuel = false) {
  const lineup = entry.myLineup || null;
  // 展示、读战术会整理旧社媒字段；这些临时改动也不要落进真实王朝。无需复制整份战报。
  const isolated = dynastyDuel ? structuredClone(run) : { ...run, social: structuredClone(run.social || {}), lineup: structuredClone(run.lineup) };
  delete isolated.fourthReserveIds; // 王朝下一场的医疗计划不作用于表演赛。
  const base = lineup?.players?.length >= 5 ? tempRunFromLineup(isolated, lineup) : isolated;
  if (!(base.roster || []).length) { app.go('challenge'); return; }
  const profile = teamProfile(base);
  const opp = teamFromSnapshot(entry);
  if (dynastyDuel) { separateOpponentIds(opp, base.roster); opp.abbr = 'S' + entry.seasonNo; }
  const seed = (run.seed ^ hashStr(entry.id || entry.name || 'x')) >>> 0;
  const game = createGame({ run: base, profile, opponent: opp, home: true, seed });
  if (ctx) leaveGame();
  ctx = {
    host, app, run: base, profile, sched: { home: true, exhibition: true },
    gIdx: -1, team: opp, game, busy: false, done: false, logs: [], poInfo: null,
    exhibition: entry, dynastyDuel, lineName: lineup ? lineup.name : '当前阵容', speed: 1,
  };
  host.innerHTML = '';
  host.append(appBar(base, {
    step: `表演赛 · 挑战 ${opp.name}`,
    right: [{ label: '战术板', onClick: () => tacticalBoard() }],
    exit: { title: '离开这场挑战？', body: '表演赛不会写入赛季战绩，退出没有损失。', cancel: '继续比赛', confirm: '退出表演赛' },
    onExit: () => app.go(dynastyDuel ? 'season' : 'challenge'),
  }));
  paintShell(ctx);
  startAmbience();
  playBlock(ctx, { first: true });
}

/** 用某个历史阵容打表演赛：造一个临时 run，不动真存档 */
function tempRunFromLineup(run, lineup) {
  const players = lineup.players.map((p, i) => ({
    ...challengePlayer(p, i),
    r: { ...p.r },
    price: 0,
    contract: 1,
    salary: 0,
    slotIndex: null,
    slot: p.pos,
    role: null,
    teamSeasons: 0,
    teamPts: 0,
    teamTitles: 0,
    peakOvr: p.overall,
  }));
  const temp = { ...run, roster: players, lineup: { starters: [], bench: [] } };
  if (hasChallengeOrder(players)) temp.lineup = { starters:players.slice(0,5).map(p=>p.id), bench:players.slice(5).map(p=>p.id) };
  else refreshLineup(temp);
  return temp;
}


/* ---------------------------------------------------------------- 骨架 */

function paintShell(c) {
  const { host, game, run, team, sched } = c;
  const wrap = el('div.gamewrap');

  // 记分牌
  const board = el('div.scoreboard');
  board.id = 'sb';

  const usBadge = el('div.sb-team.us');
  usBadge.style.setProperty('--c', paletteOf(run).primary);
  const ub = el('div.sb-badge');
  ub.style.setProperty('--c', paletteOf(run).primary);
  ub.append(el('span', { text: run.team.abbr }));
  usBadge.append(ub);
  usBadge.append(el('b', { text: `${run.team.city}${run.team.name}` }));
  usBadge.append(el('em', { text: sched.home ? '主' : '客' }));

  const mid = el('div.sb-mid');
  const q = el('div.sb-q', { id: 'sbQ' });
  const clock = el('div.sb-clock', { id: 'sbClock' });
  mid.append(q, clock);

  const themBadge = el('div.sb-team.them');
  themBadge.style.setProperty('--c', team.color);
  const tb = el('div.sb-badge');
  tb.style.setProperty('--c', team.color);
  tb.append(el('span', { text: team.abbr }));
  themBadge.append(tb);
  themBadge.append(el('b', { text: team.name }));

  const scoreRow = el('div.sb-scores');
  scoreRow.append(el('div.sb-us', { id: 'sbUs', text: '0' }));
  scoreRow.append(mid);
  scoreRow.append(el('div.sb-them', { id: 'sbThem', text: '0' }));

  board.append(usBadge, scoreRow, themBadge);
  wrap.append(board);

  // 分节比分
  const qstrip = el('div.qstrip', { id: 'qstrip' });
  wrap.append(qstrip);

  // 球场
  const courtPanel = el('div.court-panel');
  const cpHead = el('div.cp-head');
  cpHead.append(el('span.cp-poss', { id: 'cpPoss', text: '我方进攻' }));
  c.handler = el('div.cp-handler');
  cpHead.append(c.handler);
  // 手机右侧留一个固定状态位：疲劳只显示人数，点开仍能读到所有场上姓名。
  const status = el('div.cp-status');
  c.fatigueBtn = el('button.cp-note', { id: 'cpNote', type: 'button', hidden: true });
  c.fatigueBtn.onclick = () => {
    if (game.stage === 'final' || document.querySelector('#modalRoot.is-open')) return;
    const tired = onCourtOf(game, 'us').filter(p => game.state[p.id].stamina < .55);
    if (!tired.length) return;
    const wasPaused = !!c.paused;
    pausePlayback(c, true); // 与普通换人一样只按住播放，不叫球队暂停。
    const restore = () => {
      if (!alive(c)) return;
      pausePlayback(c, wasPaused);
      const target = c.fatigueBtn.hidden ? c.subBtn : c.fatigueBtn;
      target.focus({ preventScroll: true });
    };
    const body = el('div.cp-fatigue-detail');
    const canSwap = game.stage !== 'clutch';
    body.append(el('p', { text: canSwap ? '点一名场上球员，直接为他选替补。' : '关键球选择期间不能换人。' }));
    const list = el('ul');
    let handoff = false;
    for (const p of tired) {
      const choose = el('button.sub-row', { type: 'button', disabled: !canSwap,
        text: p.cn + ' · ' + Math.round(game.state[p.id].stamina * 100) + '%' });
      choose.onclick = () => {
        if (!game.onCourt.us.includes(p.id) || game.stage === 'clutch' || game.stage === 'final') return;
        handoff = true;
        dlg.close();
        openSubs(c, restore, p.id);
      };
      list.append(el('li', {}, choose));
    }
    body.append(list, el('p', { text: [c.planEl.textContent, c.runEl.textContent].filter(Boolean).join(' · ') }));
    const dlg = modal({ title: '体力告急 · ' + tired.length + ' 人', body, trapFocus: true,
      actions: [{ label: '关闭' }], onClose: () => { if (!handoff) restore(); } });
  };
  status.append(c.fatigueBtn);
  c.planEl = el('span.cp-plan', { id: 'cpPlan', text: '未部署' });
  status.append(c.planEl);
  c.runEl = el('span.cp-run', { id: 'cpRun' });
  status.append(c.runEl);
  cpHead.append(status);
  cpHead.append(el('span.cp-spacer'));

  // 临场控制条：倍速 / 暂停 / 叫暂停 / 跳过本节
  const ctl = el('div.cp-ctl');
  const speedBox = el('div.cp-speed');
  c.speedBtns = SPEEDS.map((sp, i) => {
    const b = el('button', { text: sp.label, title: `${sp.label}速 · ${sp.rate}×` });
    b.onclick = () => setSpeed(c, i);
    speedBox.append(b);
    return b;
  });
  c.pauseBtn = el('button.cp-btn', { text: '暂停' });
  c.pauseBtn.onclick = () => pausePlayback(c, !c.paused);
  c.toBtn = el('button.cp-btn', { text: `叫暂停 ${game.timeouts.us}` });
  c.toBtn.onclick = () => {
    if (game.timeouts.us <= 0) { toast('暂停用完了', 'bad'); return; }
    c.wantTimeout = true;
    pausePlayback(c, false);
    c.court.cancelPlay();
  };
  c.skipBtn = el('button.cp-btn', { text: '跳过本节' });
  c.skipBtn.onclick = () => {
    c.skip = true;
    c.skipped = true;
    c.wantTimeout = false;
    pausePlayback(c, false);
    c.court.cancelPlay();
    Sfx.stopAll();
  };
  // 托管：自动换人、自动过节间、关键三分钟用默认战术；随时可以接管
  c.autoBtn = el('button.cp-btn', { text: '托管', title: '托管：自动换人、自动过节间，关键三分钟用默认战术；随时可以接管' });
  c.autoBtn.onclick = () => {
    c.auto = !c.auto;
    c.autoBtn.textContent = c.auto ? '接管' : '托管';
    c.autoBtn.classList.toggle('is-on', c.auto);
    if (!c.auto) return;
    // 面板开着就替玩家点掉（终场面板不点，那个要玩家自己确认）
    const card = document.querySelector('#gamePanel .panel-card');
    if (!card || card.classList.contains('final')) return;
    const btn = card.querySelector('.clutch-actions .btn-primary') || card.querySelector('.pc-actions .btn-primary');
    if (btn && !btn.disabled) btn.click();
  };
  // 换人：先把比赛按住，换完再继续（节间面板里本来就有「调整轮换」，这里随时能用）
  c.subBtn = el('button.cp-btn', { text: '换人' });
  c.subBtn.onclick = () => {
    const st = game.stage;
    if (st === 'final' || st === 'clutch') { toast('现在不能换人', 'bad'); return; }
    if (document.querySelector('#modalRoot.is-open')) return;
    const wasPaused = !!c.paused;
    pausePlayback(c, true);
    openSubs(c, () => {
      pausePlayback(c, wasPaused);
      updateLineups(c);
    });
  };
  const more = el('button.cp-btn.cp-more', { type: 'button', text: '更多', 'aria-expanded': 'false', 'aria-controls': 'cpSecondary' });
  const secondary = el('div.cp-secondary', { id: 'cpSecondary', role: 'group', 'aria-label': '倍速与托管' });
  secondary.append(speedBox, c.autoBtn);
  function setMore(open, restore = false) {
    ctl.classList.toggle('more-open', open);
    more.setAttribute('aria-expanded', String(open));
    if (restore) more.focus({ preventScroll: true });
  }
  more.onclick = () => setMore(more.getAttribute('aria-expanded') !== 'true');
  ctl.onkeydown = e => {
    if (e.key === 'Escape' && more.getAttribute('aria-expanded') === 'true') { e.preventDefault(); setMore(false, true); }
  };
  ctl.addEventListener('focusout', e => { if (e.relatedTarget && !ctl.contains(e.relatedTarget)) setMore(false); });
  wrap.addEventListener('pointerdown', e => {
    if (more.getAttribute('aria-expanded') === 'true' && !more.contains(e.target) && !secondary.contains(e.target)) setMore(false);
  });
  secondary.addEventListener('click', e => {
    if (e.target.closest('button') && more.getAttribute('aria-expanded') === 'true') setMore(false, true);
  });
  ctl.append(c.pauseBtn, c.toBtn, c.skipBtn, c.subBtn, more, secondary);
  cpHead.append(ctl);

  const legend = el('div.cp-legend');
  legend.innerHTML = '<span class="u"><i></i>我们</span><span class="t"><i></i>对手</span>';
  cpHead.append(legend);
  const courtHost = el('div');
  const benchRow = el('div.cp-bench', { id: 'cpBench' });
  c.bannerEl = el('div.cp-banner');
  courtPanel.append(cpHead, courtHost, c.bannerEl, benchRow);
  // 手机竖屏用 4:3 取景（镜头更近、小人更大），宽屏还是 16:9
  c.court = createPixelCourt(courtHost, {
    responsive: true,
    onDunk: side => showBanner(c, { text: side === 'us' ? '暴扣！' : '对手暴扣', cls: side }),
  });
  const uniforms = matchUniforms(run, paletteOf(run), team, sched.home);
  c.court.setColors(uniforms.us.base, uniforms.them.base, run.team.abbr, team.color2, uniforms);
  legend.style.setProperty('--us', uniforms.us.base);
  legend.style.setProperty('--them', c.court.state.colors.them);
  // 中圈队标：主场放我方，客场放对手
  c.court.setCenter?.({
    home: !!sched.home,
    us: { abbr: run.team.abbr, name: `${run.team.city || ''}${run.team.name || ''}`, color: paletteOf(run).primary },
    them: { abbr: team.abbr || 'OPP', name: team.name || '对手', color: team.color || '#888' },
  });
  setSpeed(c, c.speed);
  window.__COURT__ = c.court; // 调试用：控制台里可以直接戳球场

  // 比分牌钉在顶栏下面：顶栏在手机上会换行变高，得按实测高度钉，不然比分牌被顶栏盖掉一半
  const bar = host.querySelector('.appbar');
  const syncBar = () => {
    if (bar) document.documentElement.style.setProperty('--appbar-h', `${bar.offsetHeight}px`);
  };
  syncBar();
  if (bar && window.ResizeObserver) {
    c.barObserver = new ResizeObserver(syncBar);
    c.barObserver.observe(bar);
  }

  // 实时战报：手机上默认只露最近三条，点一下展开
  const feed = el('div.feed', { id: 'feed' });
  const feedBox = el('div.feed-box');
  const feedToggle = el('button.feed-toggle', { type: 'button', text: '展开战报', 'aria-controls': 'feed', 'aria-expanded': 'false' });
  let beforeFeed = 0;
  feedToggle.onclick = () => {
    if (!feed.classList.contains('is-open')) beforeFeed = window.scrollY;
    const open = feed.classList.toggle('is-open');
    feedToggle.textContent = open ? '收起战报' : '展开战报';
    feedToggle.setAttribute('aria-expanded', String(open));
    if (open) {
      feed.scrollTop = 0;
      const top = Math.max(0, bar?.getBoundingClientRect().bottom || 0);
      window.scrollTo({ top: Math.max(0, beforeFeed + feedBox.getBoundingClientRect().top - top - 4), behavior: 'instant' });
    } else {
      window.scrollTo({ top: beforeFeed, behavior: 'instant' });
    }
  };
  feedBox.append(feedToggle, feed);

  const midGrid = el('div.game-mid');
  midGrid.append(courtPanel, feedBox);
  wrap.append(midGrid);

  const panel = el('div.game-panel', { id: 'gamePanel' });
  wrap.append(panel);

  host.append(wrap);
  updateBoard(c);
  updateLineups(c);
}

function updateBoard(c) {
  const g = c.game;
  const us = document.getElementById('sbUs');
  const them = document.getElementById('sbThem');
  if (!us) return;
  const prev = c.lastScore || { us: 0, them: 0 };
  us.textContent = String(g.score.us);
  them.textContent = String(g.score.them);
  // 比分变化时闪一下
  if (g.score.us !== prev.us) bump(us);
  if (g.score.them !== prev.them) bump(them);
  c.lastScore = { us: g.score.us, them: g.score.them };
  document.getElementById('sbQ').textContent = g.q > 4 ? `加时 ${g.q - 4}` : `第 ${g.q} 节`;
  document.getElementById('sbClock').textContent = clockText(Math.max(0, g.clock));
  const planEl = document.getElementById('cpPlan');
  if (planEl) {
    const pl = g.plan?.id ? PLAN_BY_ID[g.plan.id] : null;
    planEl.textContent = pl ? `部署 ${pl.name}` : '未部署';
    planEl.classList.toggle('is-on', !!pl);
    planEl.title = pl ? `代价：${pl.cost}` : '节间或暂停时可以部署';
  }
  const qs = document.getElementById('qstrip');
  if (qs) {
    qs.innerHTML = '';
    g.quarters.forEach((q, i) => {
      qs.append(el('span', { html: `<em>Q${i + 1}</em>${q.us}<i>-</i>${q.them}` }));
    });
    if (g.stage !== 'final' && g.quarters.length < g.q) {
      const label = g.q > 4 ? 'OT' + (g.q - 4) : 'Q' + g.q;
      qs.append(el('span.now', { html: `<em>${label}</em>${g.cur.us}<i>-</i>${g.cur.them}` }));
    }
  }
}

function bump(node) {
  node.classList.remove('is-bump');
  void node.offsetWidth;
  node.classList.add('is-bump');
}

function updateLineups(c) {
  const g = c.game;
  const us = onCourtOf(g, 'us');
  const them = onCourtOf(g, 'them');
  const stamina = {};
  for (const p of [...us, ...them]) stamina[p.id] = g.state[p.id].stamina;

  // 球权：球场当前展示的是谁在攻（跟着最后一次出手走）
  if (c.court) c.court.update({ us, them, stamina });
  syncPossession(c);

  // 势头：谁在连续得分
  if (c.runEl) {
    const r = g.run || { us: 0, them: 0 };
    const mine = r.us >= 6; const theirs = r.them >= 6;
    c.runEl.textContent = mine ? `我们 ${r.us}-0` : theirs ? `对手 ${r.them}-0` : '';
    c.runEl.className = 'cp-run' + (mine ? ' is-us' : theirs ? ' is-them' : '');
  }

  // 跑不动了就提示换人（终场后就不用提示了）
  const note = c.fatigueBtn;
  if (note) {
    const n = g.stage === 'final' ? 0 : us.filter(p => g.state[p.id].stamina < .55).length;
    if (note.dataset.count !== String(n)) {
      note.dataset.count = String(n);
      note.hidden = !n;
      note.textContent = n ? n + ' 人体力低' : '';
      note.setAttribute('aria-label', n ? '查看 ' + n + ' 名体力告急球员' : '体力提醒');
    }
  }

  // 板凳条
  const bench = document.getElementById('cpBench');
  if (bench) {
    bench.innerHTML = '';
    const reserves = g.rosters.us.filter((p) => !g.onCourt.us.includes(p.id));
    bench.append(el('span.bl', { text: '板凳' }));
    for (const p of reserves) {
      const st = g.state[p.id];
      const pill = el('div.bench-pill' + (st.stamina < 0.6 ? '.is-tired' : ''));
      pill.append(el('span', { text: posLabel(p) }));
      pill.append(el('b', { text: p.cn }));
      pill.append(el('em', { text: g.box[p.id]?.pf >= 6 ? '六犯离场' : `${Math.round(st.stamina * 100)}%` }));
      bench.append(pill);
    }
    bench.append(el('span.cp-spacer'));
    bench.append(el('span', { text: `暂停 ${g.timeouts.us}` }));
  }
  if (c.toBtn) {
    c.toBtn.textContent = `叫暂停 ${g.timeouts.us}`;
    c.toBtn.disabled = g.timeouts.us <= 0;
  }
}

const ACTIONS = {
  horns: '双高位策应', backdoor: '反跑空切', flare: '弱侧外弹', slip: '假掩护顺下',
  give: '传切配合', trail: '快攻跟进', lift: '底角上提',
  setup: '落位组织', cut: '无球空切', screen: '上前掩护', use: '借掩护',
  roll: '顺下攻筐', pop: '外弹接应', drive: '持球突破', run: '快攻',
  clear: '拉开单打', pass: '传球', to: '持球受压', shot: '出手',
};

/** 球权标签：队列里还排着球就按最后一球算，不然按场上正在打的那边算 */
function syncPossession(c) {
  const poss = document.getElementById('cpPoss');
  if (!poss || !c.court) return;
  const g = c.game;
  const dir = c.court.state.director;
  const flow = c.court.state.transition;
  if (flow) {
    const team = c.court.state.attackRight ? '我方' : '对手';
    if (flow.kind === 'orb') { poss.textContent = team + ' · 前场篮板'; return; }
    if (flow.kind === 'exchange' && flow.phase === 'recover') { poss.textContent = '球权交替'; return; }
    const action = flow.phase === 'push' ? '推进过半场'
      : flow.kind === 'make' ? '底线发球'
      : flow.kind === 'to' ? '失误反击' : flow.phase === 'recover' ? '保护篮板' : '一传快攻';
    poss.textContent = team + ' · ' + action;
    return;
  }
  const side = dir && dir.seq ? dir.seq.side : null;
  const q = c.court.state.queue || [];
  const ours = q.length ? q[q.length - 1].side === 'us' : c.court.state.attackRight;
  const attackSide = side || (ours ? 'us' : 'them');
  const action = ACTIONS[dir?.setup ? 'setup' : dir?.curBeat?.type] || (c.court.state.shot && ACTIONS.shot);
  if (action) {
    poss.textContent = (attackSide === 'us' ? '我方' : '对手') + ' · ' + action;
    return;
  }
  const offId = g.tactics[attackSide].off;
  const defId = g.tactics[attackSide === 'us' ? 'them' : 'us'].def;
  const off = OFF_TACTICS.find((t) => t.id === offId);
  const def = DEF_TACTICS.find((t) => t.id === defId);
  poss.textContent = `${attackSide === 'us' ? '我方' : '对手'}进攻 · ${off ? (off.short || off.name) : ''}/${def ? (def.short || def.name) : ''}`;
}

function pushFeed(c, evs) {
  const feed = document.getElementById('feed');
  if (!feed) return;
  for (const e of evs) {
    if (!e || !e.text) continue;
    const stamp = e.q ? `<span class="ft">${e.q > 4 ? `OT${e.q - 4}` : `Q${e.q}`} ${clockText(e.clock || 0)}</span>` : '';
    const line = el(`div.feed-line${e.sig ? '.is-sig' : ''}`, { html: `${stamp}${e.sig ? `<span class="sig-tag">招牌技</span>` : ''}${colorize(e)}` });
    if (e.pair) {
      const label = el('strong', { text: e.pair.label + '：' });
      if (line.firstChild) line.firstChild.after(label); else line.prepend(label);
    }
    feed.prepend(line);
  }
  while (feed.children.length > 9) feed.lastElementChild.remove();
}

/** 把这一段里最后一次出手放进球场队列；没有出手但有失误就把球权换过去 */
function playCourtEvents(c, evs, quick = false) {
  if (!c.court) return false;
  const cue = [...evs].reverse().find((e) => e && e.by && ['make', 'miss', 'ft', 'to'].includes(e.kind));
  if (!cue) return false;
  // 传出边线是死球，没有抢断者或反击镜头。
  if (cue.deadBall) {
    c.court.cutTo(cue.side === 'us' ? 'them' : 'us');
    c.cut = true;
    const poss=document.getElementById('cpPoss');if(poss)poss.textContent='传球出界 · 交换发球';
    return false;
  }
  if ((cue.foulerId || cue.zoneRead) && cue.onCourt) {
    const five = side => cue.onCourt[side].map(id => c.game.rosters[side].find(p=>p.id===id)).filter(Boolean);
    c.court.update({us:five('us'),them:five('them')});
  }
  const endPeriod = quick || cue.clock === 0;
  const linked = !quick && c.animUsed % 2 === 1;
  if (c.cut) {
    c.court.cutTo(cue.side);
    c.cut = false;
  }
  if (cue.beforeShotFoul && cue.ftShots) {
    // The contact was before the gather, not a missed field goal. Show the deciding FT.
    if(cue.shotFive) {
      const five=s=>cue.shotFive[s].map(id=>c.game.rosters[s].find(p=>p.id===id)).filter(Boolean);
      c.court.update({us:five('us'),them:five('them')});
    }
    c.court.shoot({side:cue.side,by:cue.by,ft:true,made:cue.ftShots[1],pts:1,endPeriod,linked,
      offensiveBoard:cue.offensiveBoard,rebounder:cue.rebounder});
  } else if (cue.kind === 'ft' && !cue.sig && !cue.offball && !cue.zoneRead) {
    c.court.shoot({
      side: cue.side, by: cue.by, ft: true, foulerId: cue.foulerId, endPeriod, linked,
      made: (cue.pts || 0) > 0, pts: Math.max(1, cue.pts || 1),
    });
  } else {
    const shot = cue.kind === 'to' ? null : {
      side: cue.side, by: cue.by, made: cue.kind === 'make' || (cue.kind === 'ft' && cue.pts > 0),
      ft: cue.kind === 'ft', foulerId: cue.foulerId,
      rebounder: cue.rebounder, offensiveBoard: cue.offensiveBoard, endPeriod, linked,
      pts: cue.pts || cue.attempt || 2,
      blocked: !!cue.blocked || /盖掉/.test(cue.text || ''),
      blocker: cue.blocker || null,
      sig: cue.sig, sigDefender: cue.sigDefender, passerId: cue.passerId,
    };
    // 5v5 回合导演：先演完传球/挡拆/空切，再把球交给出球人。
    // 一段里有多球时只演最后一球，比分已经算好了，画面不再回头补旧球。
    const seq = { ...cue.seq, endPeriod, linked, sig: cue.sig, stealerId: cue.stealerId };
    if (!(cue.seq && c.court.directSeq && c.court.directSeq(seq, shot, { quick }))) {
      if (cue.kind === 'to') {
        c.court.setPossession(cue.side === 'us' ? 'them' : 'us');
        c.court.turnover?.(cue.side, cue.by);
      } else c.court.shoot(shot);
    }
  }
  syncPossession(c);
  return cue.kind !== 'to';
}

/* ---------------------------------------------------------------- 临场节奏 */

const SPEEDS = [
  { label: '慢', rate: 0.75, gap: 240 },
  { label: '中', rate: 1.25, gap: 140 },
  { label: '快', rate: 2.5, gap: 60 },
];

function pausePlayback(c, paused) {
  c.paused = paused;
  wakePlayback(c); // 继续、跳节、叫暂停和换人共用同一唤醒点
  c.court.setPaused(paused);
  c.pauseBtn.textContent = paused ? '继续' : '暂停';
  c.pauseBtn.classList.toggle('is-on', paused);
  Sfx.setAmbience(paused ? 0.05 : 0.35);
}

function speedOf(c) { return SPEEDS[c.speed] || SPEEDS[0]; }

function setSpeed(c, i) {
  c.speed = i;
  const sp = speedOf(c);
  c.court.setPlaybackRate(sp.rate);
  if (c.speedBtns) c.speedBtns.forEach((b, k) => b.classList.toggle('is-on', k === i));
}

/** 等 ms 毫秒；暂停期间不走表，玩家退出这局就返回 false */
async function wait(c, ms) {
  let left = ms;
  while (alive(c)) {
    if (c.skip || c.wantTimeout) return true;
    if (c.paused) { await waitForPlayback(c); continue; }
    if (left <= 0) return true;
    const since = performance.now();
    if (await waitForPlayback(c, left)) left = 0;
    else left = Math.max(0, left - (performance.now() - since));
  }
  return false;
}

/** 球场这一回合还没演完（走位、传球、出手、落地都算） */
function courtBusy(c) {
  const s = c.court && c.court.state;
  return !!(s && (s.transition || s.director || s.pass || s.shot || s.loose || (s.queue && s.queue.length)));
}

// 转播栏跟随场上球权，球在空中时保留出球人。引擎可能已经换人，须读球场自己的名单。
function showHandler(c, s) {
  if (s.ballHolder == null) return;
  const side = s.attackRight ? 'us' : 'them';
  const p = s[side].find(player => player.id === s.ballHolder);
  if (!p || p === c.handlerPlayer) return;
  c.handlerPlayer = p;
  const color = s.colors[side];
  c.handler.style.setProperty('--team', color);
  c.handler.innerHTML = '';
  c.handler.append(playerFace(p, { cls: 'handler-chip', num: false, lazy: false, color, uniform:s.uniforms?.[side] }),
    el('b', { text: p.cn }));
}

/** 等球场把当前回合演完；玩家暂停/跳过/退出时立刻收手 */
async function waitCourt(c, report, cue) {
  let stage, since, phase;
  while (alive(c)) {
    if (c.paused) { await waitForPlayback(c); continue; }
    if (!courtBusy(c)) break;
    // 慢速换边、掩护再回传可能超过 15 秒。只在同一动作卡住时兜底。
    const s = c.court.state;
    if (cue?.sig && (s.loose?.save || s.director?.thief || s.pass?.motion || (s.shot && !cue.offensiveBoard))) {
      showBanner(c, signatureBanner(cue));
      cue = null;
    }
    if (report && (s.loose || s.transition)) { report(); report = null; }
    const changed = phase !== s.transition?.phase;
    if (changed) {
      phase = s.transition?.phase;
      c.handlerPlayer = null;
      c.handler.innerHTML = '';
    }
    showHandler(c, s);
    const current = s.pass || s.director?.curBeat || s.director || s.shot || s.transition || s.loose || s.queue[0];
    if (changed || stage !== current) { stage = current; since = s.lastFrame ?? 0; syncPossession(c); }
    if (s.lastFrame - since > 15000) { c.court.cancelPlay(); break; }
    await waitForPlayback(c, 32);
  }
  if (alive(c)) {
    report?.();
    syncPossession(c);
  }
  c.handlerPlayer = null;
  c.handler.innerHTML = '';
  return alive(c);
}

/** 推进一个回合：先模拟，再让球场把整回合演完，接着才走下一个回合 */
async function stepPossession(c, { stopAtClutch = true } = {}) {
  const g = c.game;
  const before = {
    us: g.score.us, them: g.score.them, lead: g.score.us - g.score.them,
    runUs: (g.run || { us: 0 }).us, runThem: (g.run || { them: 0 }).them,
  };
  c.ptsBefore = pointsOf(g);
  const evs = simulate(g, { maxPossessions: 1, stopAtClutch });
  if (g.stage==='sideline' && !g.courtEvents?.length) return false;
  const shown = g.courtEvents && g.courtEvents.length ? g.courtEvents : evs;
  // 救球和二次进攻共用一次球权，先播救球，再揭晓下一投。
  const save = shown.length > 1 && shown[0].offensiveBoard && shown[0].sig ? shown[0] : null;
  if (save) {
    playCourtEvents(c, [save], true);
    if (!(await waitCourt(c, () => pushFeed(c, [save]), save))) return false;
  }
  const animated = !(c.skip || c.wantTimeout) && playCourtEvents(c, g.courtEvents || evs);
  // 引擎可能在该球之后自动换人，先用这次进攻的原阵容开演。
  updateLineups(c);
  // 模拟先结算，转播等球落筐或失误发生后再揭晓结果。
  if (!(await waitCourt(c, () => {
    updateBoard(c);
    pushFeed(c, save ? evs.filter(e => e.kind !== 'orb' || !e.sig) : evs);
    const banner = bigPlay(c, save ? shown.slice(1) : shown, before, scoreMilestone(c));
    if (banner) showBanner(c, banner);
    if (!c.skipped) playSounds(c, evs, before, animated);
  }, shown.at(-1)))) return false;
  if (!(await wait(c, speedOf(c).gap))) return false;
  return true;
}

const QUARTER_PLAYS = 6;

/** 每节三组一攻一防，加时重新计数。 */
function ensureAnimQuarter(c, g) {
  if (c.animQ === g.q) return;
  c.animQ = g.q;
  c.animUsed = 0;
  c.clutchQuota = null;
  c.animSpan = g.clock > 0 ? g.clock : (g.q >= 5 ? 300 : 720);
}

/** 只在每组开始时快进。第二球承接上一球的球权和十人站位。 */
function animSlotTarget(c, g, slot) {
  if (slot % 2 || slot >= QUARTER_PLAYS) return null;
  const span = c.animSpan || (g.q >= 5 ? 300 : 720);
  return Math.max(0, span * [0.75, 0.5, 0.25][slot / 2]);
}

/** 自动快进只保留招牌技短镜头；手动跳过仍立即结束。 */
async function fastForwardTo(c, target, stopAtClutch) {
  const g = c.game;
  if (!alive(c) || g.stage !== 'playing' || g.clock <= 0) return false;
  if (target !== null && g.clock <= target) return true;
  const before = {
    us: g.score.us, them: g.score.them, lead: g.score.us - g.score.them,
    runUs: (g.run || { us: 0 }).us, runThem: (g.run || { them: 0 }).them,
  };
  c.ptsBefore = pointsOf(g);
  const { events: evs, court } = await simulateBroadcastSegment(g, {
    untilClock: target, stopAtClutch, advance: opts => simulate(g, opts),
    interrupted: () => !alive(c) || c.wantTimeout || (target !== null && c.skip),
    paused: () => c.paused, waitForResume: () => waitForPlayback(c),
  });
  if (!alive(c)) return false;
  g.courtEvents = court;
  const shown = court.length ? court : evs;
  let followSave = false;
  const replayed = new Set();
  for (const cue of shown) {
    if (c.skip || c.skipped || c.wantTimeout) break;
    const showPair = cue.pair && ['make', 'miss'].includes(cue.kind) && !c.auto && c.pairHighlightQ !== g.q;
    const showOffball = cue.offball && !c.auto;
    const showZone = cue.zoneRead && !c.auto && c.zoneHighlightQ !== g.q;
    if ((!cue.sig && !followSave && !showPair && !showOffball && !showZone) || !cue.onCourt) continue;
    if (showZone) c.zoneHighlightQ=g.q;
    if (showPair) c.pairHighlightQ = g.q;
    followSave = !!(cue.sig && cue.offensiveBoard);
    const five = side => g.rosters[side].filter(p => cue.onCourt[side].includes(p.id));
    c.court.update({ us: five('us'), them: five('them') });
    c.cut = true;
    playCourtEvents(c, [cue], true);
    if (!(await waitCourt(c, () => {
      if (cue.sig || showPair || showOffball || showZone) {
        pushFeed(c, [cue]);
        replayed.add(cue.clock);
      }
    }, cue))) return false;
  }
  c.cut = true;
  updateBoard(c);
  updateLineups(c);
  pushFeed(c, evs.filter(e => (!e.sig && !e.pair && !e.offball && !e.zoneRead) || !replayed.has(Math.max(0, e.clock))));
  const banner = bigPlay(c, shown, before, scoreMilestone(c));
  if (banner) showBanner(c, banner);
  if (!c.skipped && !c.wantTimeout) playSounds(c, evs, before);
  const poss = document.getElementById('cpPoss');
  if (poss) poss.textContent = '快进至 ' + clockText(Math.max(0, g.clock));
  if (!(await wait(c, 480 / speedOf(c).rate))) return false;
  return true;
}

/**
 * 推进这一节：三个时间点各演一攻一防，节末、暂停和关键时刻优先。
 */
async function advanceQuarter(c, { stopAtClutch = true } = {}) {
  const g = c.game;
  if (!alive(c) || g.stage !== 'playing' || g.clock <= 0) return;
  ensureAnimQuarter(c, g);
  const quota = c.clutchQuota ?? QUARTER_PLAYS;
  while (c.animUsed < quota) {
    if (!alive(c) || g.stage !== 'playing' || g.clock <= 0) return;
    if (c.skip) {
      if (!stopAtClutch) {
        c.skip = false;
        await fastForwardTo(c, null, false);
      }
      return;
    }
    if (c.wantTimeout) break;
    const target = animSlotTarget(c, g, c.animUsed);
    if (target !== null && g.clock > target) {
      if (!(await fastForwardTo(c, target, stopAtClutch))) return;
      if (!alive(c) || g.stage !== 'playing' || g.clock <= 0) return;
      if (c.skip) {
        if (!stopAtClutch) {
          c.skip = false;
          await fastForwardTo(c, null, false);
        }
        return;
      }
      if (c.wantTimeout) break;
    }
    if (!(await stepPossession(c, { stopAtClutch }))) return;
    c.animUsed++;
    if (!alive(c) || g.stage !== 'playing' || g.q !== c.animQ) return;
  }
  if (!alive(c) || g.stage !== 'playing' || g.clock <= 0 || c.wantTimeout) return;
  await fastForwardTo(c, null, stopAtClutch);
}

function signatureBanner(e) {
  const defense = e.sigDefender || e.stealerId;
  return { text: `招牌技 · ${e.sig}！`, sig: true, cls: defense ? (e.side === 'us' ? 'them' : 'us') : e.side };
}

/** 这一段有没有值得拉横幅的事：反超 / 被反超 / 一波流 / 得分里程碑 / 关键三分 / 抢断 / 压哨 */
function bigPlay(c, evs, before, mile) {
  const g = c.game;
  const run = g.run || { us: 0, them: 0 };
  const lead = g.score.us - g.score.them;
  const tight = g.q >= 4 && Math.abs(lead) <= 6;
  if (evs.some(e => e?.sig)) return null; // waitCourt 已按实际动作时机播出。
  if (before.lead <= 0 && lead > 0) return { text: '反超！', cls: 'us' };
  if (before.lead > 0 && lead <= 0) return { text: lead === 0 ? '被追平' : '被反超', cls: 'them' };
  if (run.us >= 8 && before.runUs < 8) return { text: `我们打出一波 ${run.us}-0`, cls: 'us' };
  if (run.them >= 8 && before.runThem < 8) return { text: `对手打出一波 ${run.them}-0`, cls: 'them' };
  if (mile) return mile;
  if (evs.some((e) => e.kind === 'make' && e.side === 'us' && e.clock <= 3)) return { text: '压哨命中！', cls: 'us' };
  if (tight && evs.some((e) => e.kind === 'make' && e.side === 'us' && e.pts >= 3)) return { text: '关键三分！', cls: 'us' };
  if (tight && evs.some((e) => e.kind === 'make' && e.side === 'them' && e.pts >= 3)) return { text: '对手关键三分', cls: 'them' };
  if (tight && evs.some((e) => e.kind === 'to' && e.side === 'them')) return { text: '关键抢断！', cls: 'us' };
  const block = blockBanner(evs, g);
  if (block) return block;
  const turnover = turnoverBanner(evs, g);
  if (turnover) return turnover;
  return null;
}

/** 被盖掉的一球也要有醒目提示；只认这一段最后一次出手，避免盖帽后补进还误报。 */
export function blockBanner(evs, g) {
  const cue = [...evs].reverse().find((x) => x && x.by && ['make', 'miss', 'ft', 'to'].includes(x.kind));
  if (!cue || cue.kind !== 'miss') return null;
  if (!(cue.blocked || /盖掉/.test(cue.text || ''))) return null;
  const all = [...(g.rosters?.us || []), ...(g.rosters?.them || [])];
  if (cue.side === 'them') {
    const p = all.find((x) => x.id === cue.blocker);
    const name = cue.blockerName || p?.cn;
    return { text: name ? `盖帽！${name}` : '盖帽！', cls: 'us' };
  }
  const p = (g.rosters?.us || []).find((x) => x.id === cue.by);
  return { text: p?.cn ? `被盖！${p.cn}` : '被盖！', cls: 'them' };
}

/** 球权突然易手时也要有醒目提示；按失误方给出横幅，不依赖比赛结果随机数。 */
export function turnoverBanner(evs, g) {
  const e = [...evs].reverse().find((x) => x && x.kind === 'to');
  if (!e) return null;
  if (e.side === 'us') {
    const p = [...(g.rosters?.us || []), ...(g.rosters?.them || [])].find((x) => x.id === e.by);
    return { text: p ? `失误！${p.cn}` : '失误！', cls: 'them' };
  }
  return { text: '抢断！', cls: 'us' };
}

/** 我方球员此刻的得分快照，用来判断这一段有没有人跨过 30 / 40 / 50 分 */
function pointsOf(g) {
  const out = {};
  for (const p of g.rosters.us) out[p.id] = g.box[p.id] ? g.box[p.id].pts : 0;
  return out;
}

function scoreMilestone(c) {
  const g = c.game;
  if (!c.ptsBefore) return null;
  for (const p of g.rosters.us) {
    const now = g.box[p.id] ? g.box[p.id].pts : 0;
    const was = c.ptsBefore[p.id] || 0;
    for (const mark of [50, 40, 30]) {
      if (now >= mark && was < mark) return { text: `${p.cn} 砍下 ${mark} 分！`, cls: 'us' };
    }
  }
  return null;
}

/** 大事件横幅：一次只出一条，前一条没播完的先排队，不会两条叠着闪 */
function showBanner(c, banner) {
  if (!c.bannerEl || !alive(c)) return;
  c.bannerQ = c.bannerQ || [];
  if (banner.sig) {
    clearTimeout(c.bannerTimer);
    c.bannerQ.length = 0;
    c.bannerBusy = false;
  }
  if (c.bannerQ.length >= 3) c.bannerQ.shift();
  c.bannerQ.push(banner);
  if (!c.bannerBusy) pumpBanner(c);
}

function pumpBanner(c) {
  const next = (c.bannerQ || []).shift();
  if (!next || !c.bannerEl || !alive(c)) { c.bannerBusy = false; return; }
  // 排队期间比分可能已经变了：反超/被反超/追平的横幅过期就不播，免得落后时还挂着「反超」
  const lead = c.game.score.us - c.game.score.them;
  if ((next.text === '反超！' && lead <= 0) || (next.text === '被反超' && lead >= 0)
    || (next.text === '被追平' && lead !== 0)) { pumpBanner(c); return; }
  c.bannerBusy = true;
  c.bannerEl.textContent = next.text;
  c.bannerEl.className = `cp-banner is-${next.cls}${next.sig ? ' is-sig' : ''}`;
  void c.bannerEl.offsetWidth;                 // 重启动画
  c.bannerEl.classList.add('is-show');
  clearTimeout(c.bannerTimer);
  c.bannerTimer = setTimeout(() => {
    if (c.bannerEl) c.bannerEl.classList.remove('is-show');
    c.bannerTimer = setTimeout(() => pumpBanner(c), 170);
  }, 1250);
}

/** 声音只挑关键的：进球、三分、被追分、大比分。animated=true 时进球声留给球场在球进筐那一刻出 */
function playSounds(c, evs, before, animated = false) {
  const g = c.game;
  const makes = evs.filter((e) => e.kind === 'make' && e.by);
  const threes = makes.filter((e) => e.side === 'us' && e.pts >= 3);
  if (evs.some((e) => e.kind === 'to')) Sfx.whistle(0.32);
  const blocks = evs.filter((e) => e && e.kind === 'miss' && (e.blocked || /盖掉/.test(e.text || '')));
  if (!animated && blocks.length) {
    Sfx.backboard?.(0.7);
    Sfx.crowd?.(blocks.some((e) => e.side === 'them') ? 0.46 : 0.26, 0.9);
  }
  if (!animated && makes.length) {
    Sfx.swish(makes.some((e) => e.side === 'us') ? 0.5 + Math.min(0.3, makes.length * 0.12) : 0.42);
  }
  if (!animated && threes.length) Sfx.crowd(0.5 + Math.min(0.4, threes.length * 0.2), 1.4);
  else if (g.score.them - before.them >= 6) Sfx.crowd(0.3, 0.8);
  // 底噪跟着场面走：分差越小越吵，我们进球再涨一档
  const lead = Math.abs(g.score.us - g.score.them);
  Sfx.setAmbience(0.2 + 0.5 * Math.max(0, 1 - lead / 18) + (g.score.us > before.us ? 0.15 : 0));
}

/* ---------------------------------------------------------------- 推进 */

async function playBlock(c, { first = false } = {}) {
  if (c.busy || !alive(c)) return;
  c.court.setDecisionIdle?.(false);
  c.busy = true;
  const g = c.game;
  g.autoManageUs = !!c.auto;            // 托管时引擎替我们换人
  const panel = document.getElementById('gamePanel');
  panel.classList.remove('is-open');
  panel.innerHTML = '';
  document.body.classList.remove('panel-open');

  if (first) {
    if (!(await wait(c, 900))) return;   // 开场先让观众和球场入画
    first = false;
  }

  if (c.skipped && !c.skip) {
    c.skipped = false;
    Sfx.startAmbience();
  }
  const stopAtClutch = !g.clutchStarted;
  await advanceQuarter(c, { stopAtClutch });
  if (!alive(c)) return;
  // 边线决策已停表、面板还在等上一个镜头时点跳节：先用默认选择交还球权，不能把这次点击吞掉。
  if (c.skip && g.stage === 'sideline') resolveSideline(g);
  if (c.skip && g.stage === 'playing' && g.clock > 0) {
    await fastForwardTo(c, null, stopAtClutch);
    if (!alive(c)) return;
  }
  c.skip = false;

  // 进入分差范围的那一球可能刚好打完本节，交回引擎判定终场或加时。
  if (g.stage === 'clutch' && g.clock <= 0) simulate(g, { stopAtClutch: false });
  c.busy = false;
  if (!alive(c)) return;
  updateBoard(c);
  updateLineups(c);

  if (g.stage === 'sideline') return sidelineChoice(g, () => {
    if (!alive(c)) return;
    if (c.wantTimeout) return showTimeout(c);
    playBlock(c);
  }, c.auto || c.skipped || c.wantTimeout);
  if (g.stage === 'foul') return foulChoice(g, substitute, () => {
    if (!alive(c)) return;
    updateLineups(c);
    if (g.stage === 'clutch') return showClutch(c);
    if (c.wantTimeout) return showTimeout(c);
    return playBlock(c);
  });
  if (c.wantTimeout && g.stage !== 'clutch' && g.stage !== 'final' && g.clock > 0) return showTimeout(c);
  // 托管：节间和关键三分钟自己过，不打扰玩家
  if (c.auto && !pendingSaveFailure(c.run)) {
    if (g.stage === 'break') {
      autoCoachBreak(c);
      nextQuarter(g);
      announceOppChange(c);
      g.focus = autoFocusId(g);
      return playBlock(c);
    }
    if (g.stage === 'clutch') return autoClutch(c);
  }
  if (g.stage === 'break') return showBreak(c);
  if (g.stage === 'clutch') return showClutch(c);
  if (g.stage === 'final') return showFinal(c);
  // 没到停顿点：继续
  if (g.clock > 0) return playBlock(c);
}

/** 打到一半叫暂停：吹哨、对手的势头清掉、我方喘口气，然后开节间面板（不改节数） */
function showTimeout(c) {
  c.wantTimeout = false;
  if (!alive(c)) return;
  const g = c.game;
  if (!callTimeout(g, 'us')) { toast('暂停用完了', 'bad'); return playBlock(c); }
  Sfx.whistle();
  updateBoard(c);
  updateLineups(c);
  toast('暂停。稳一下节奏。', 'good');
  showBreak(c, { timeout: true });
}

function colorize(e) {
  const cls = e.sig ? signatureBanner(e).cls : e.side === 'us' ? 'us' : 'them';
  const pts = e.pts ? `<b>+${e.pts}</b>` : '';
  return `<i class="${cls}"></i>${e.text}${pts}`;
}

/* ---------------------------------------------------------------- 节间 */

/**
 * 把球场顶到吸顶栏下面。顶栏和比分牌都是 sticky 的，
 * 直接 scrollIntoView 会把球场顶到屏幕最上面，控制条就被压在比分牌底下看不见了。
 */
function revealCourt() {
  requestAnimationFrame(() => {
    const court = document.querySelector('.court-panel');
    if (!court) return;
    let sticky = 0;
    for (const sel of ['.appbar', '.scoreboard']) {
      const bar = document.querySelector(sel);
      if (bar) sticky += bar.getBoundingClientRect().height;
    }
    const y = court.getBoundingClientRect().top + window.scrollY - sticky - 8;
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  });
}

function showBreak(c, { timeout = false } = {}) {
  if (!alive(c)) return;
  const g = c.game;
  c.court.setDecisionIdle?.(true);
  if (!timeout && !c.skipped) Sfx.buzzer();
  const panel = document.getElementById('gamePanel');
  panel.innerHTML = '';
  panel.classList.add('is-open');
  // 底部抽屉会盖住球场：给页面留出抽屉的高度，并把球场顶到屏幕上方
  document.body.classList.add('panel-open');
  revealCourt();

  const card = el('div.panel-card.break-card');
  const scroll = el('div.break-scroll');
  card.append(scroll);
  const head = el('div.pc-title');
  head.append(el('h3', { text: timeout ? `暂停 · 第 ${g.q} 节 ${clockText(g.clock)}` : `第 ${g.q} 节结束` }));
  head.append(el('span', { text: `${g.score.us} - ${g.score.them}` }));
  scroll.append(head);

  const diff = g.score.us - g.score.them;
  const leftQ = Math.max(0, 4 - g.q);
  const left = timeout ? `本节还剩 ${clockText(g.clock)}` : `还剩 ${leftQ} 节`;
  scroll.append(el('p.pc-sub', {
    html: diff > 0
      ? `领先 <b>${diff}</b> 分，${left}。别把节奏交回去。`
      : diff < 0
        ? `落后 <b>${-diff}</b> 分，${left}。`
        : `打平，${left}。这一节的选择决定后面。`,
  }));

  const offPick = tacticPicker(c, 'off');
  const troubleNote = el('p.focus-note');
  const refreshTrouble = () => {
    const near = onCourtOf(g,'us').filter(p => g.box[p.id].pf >= 4);
    troubleNote.hidden=!near.length;
    troubleNote.textContent=near.length?'场上犯规提醒：'+near.map(p=>p.cn+' '+g.box[p.id].pf+' 犯').join('、')+'。可点「调整轮换」。':'';
  };
  refreshTrouble();scroll.append(troubleNote);
  card.addEventListener('break-rotation-change',refreshTrouble);
  const defPick = tacticPicker(c, 'def');
  scroll.append(offPick, defPick);
  const extra = el('details.break-extra');
  extra.open = !window.matchMedia('(max-width: 760px)').matches;
  extra.append(el('summary', { text: '更多安排 · 部署、对位与配合' }));
  scroll.append(extra);
  if (sidelineEligible(c)) extra.append(pressPanel(g),lastDefensePanel(g));
  const five = fiveLedgerButton(g.fiveLedger, g.score, g.rosters.us);
  if (five) extra.append(five);

  // 节间/暂停可改本场部署，后续回合立刻生效
  const planPick = el('div.focus-row.break-plan-row');
  planPick.append(el('span.focus-label', { text: '本场部署' }));
  for (const pl of [{ id: '', name: '不部署' }, ...PLANS]) {
    const on = (g.plan?.id || '') === pl.id;
    const b = el('button.focus-chip' + (on ? '.is-on' : ''), { title: pl.id ? PLAN_BY_ID[pl.id].desc : '取消本场部署' });
    b.append(el('b', { text: pl.name }));
    if (pl.id) b.append(el('span', { text: PLAN_BY_ID[pl.id].hint }));
    b.onclick = () => {
      setGamePlan(g, pl.id ? PLAN_BY_ID[pl.id] : null);
      updateBoard(c);
      offPick.refresh?.();
      defPick.refresh?.();
      planPick.querySelectorAll('.focus-chip').forEach((x) => x.classList.remove('is-on'));
      b.classList.add('is-on');
      paintIntel();
      toast(pl.id ? `已改部署：${pl.name}，后续回合生效` : '已取消本场部署', 'good');
    };
    planPick.append(b);
  }
  extra.append(planPick);

  // 对位：指定谁去防对面第一得分点；只有他在场时生效，换下就回到全队平均防守
  const mrow = el('div.focus-row.break-matchup-row');
  const matchupNote = el('p.focus-note');
  const paintMatchup = () => {
    const oppCore = trapCore(g, 'them', onCourtOf(g, 'them'));
    mrow.innerHTML = '';
    matchupNote.textContent = '';
    mrow.hidden = !oppCore;
    if (!oppCore) return;
    mrow.append(el('span.focus-label', { text: `谁防对面核心` }));
    mrow.append(el('span.focus-sub', { text: `${oppCore.cn}（${Math.round(oppCore.r.off)}）` }));
    for (const p of onCourtOf(g, 'us')) {
      const on = g.matchup?.oppId === oppCore.id && g.matchup?.usId === p.id;
      const chip = el('button.focus-chip' + (on ? '.is-on' : ''));
      chip.append(el('b', { text: p.cn }));
      chip.append(el('span', { text: `防守 ${Math.round(p.r.def)} · ${attackRoleOf(p).name}` }));
      chip.onclick = () => {
        const cancel = g.matchup?.oppId === oppCore.id && g.matchup?.usId === p.id;
        setMatchup(g, cancel ? null : oppCore.id, cancel ? null : p.id);
        mrow.querySelectorAll('.focus-chip').forEach((x) => x.classList.remove('is-on'));
        if (!cancel) chip.classList.add('is-on');
        matchupNote.textContent = cancel ? '对位已取消' : `已安排 ${p.cn} 主防 ${oppCore.cn}；他不在场时回到全队平均防守`;
        toast(cancel ? '已取消核心对位' : `已安排 ${p.cn} 主防 ${oppCore.cn}`, 'good');
      };
      mrow.append(chip);
    }
    if (g.matchup?.oppId === oppCore.id && g.matchup?.usId) {
      const who = onCourtOf(g, 'us').find((p) => p.id === g.matchup.usId);
      matchupNote.textContent = who
        ? `已安排 ${who.cn} 主防 ${oppCore.cn}；他不在场时回到全队平均防守`
        : '指定的防守人不在场，对位暂时失效';
    }
  };
  paintMatchup();
  extra.append(mrow, matchupNote);

  // 对手布置不再明牌：只展示教练组的解读，准确度由社媒档位决定
  const intel = el('div.break-intel');
  const paintIntel = () => {
    const { staff, read, est } = opponentIntel(c, g);
    const cand = read.candidates?.length > 1 ? ` · 候选：${read.candidates.map((x) => x.name).join(' / ')}` : '';
    intel.innerHTML = `教练组（${staff.name}）解读：对面本场更像 <b>${read.guessName}</b>（${read.confidence}）`
      + `，当前预计攻 <b>${tacticName(OFF_TACTICS, est.off)}</b> / 守 <b>${tacticName(DEF_TACTICS, est.def)}</b>`
      + `<span class="bi-tip">会随比分和我方部署变，仅供参考${cand}</span>`;
  };
  paintIntel();
  extra.append(intel);

  // 本段/上节攻防账：只记实际发生过的回合
  const ledgerLines = tacticLedgerLines(g.quarterTacticLedger, { off: OFF_TACTICS, def: DEF_TACTICS }, { limit: 2 });
  if (ledgerLines.length) {
    const ledgerBox = el('div.break-intel.break-ledger');
    ledgerBox.append(el('b', { text: timeout ? '本段攻防账' : '上节攻防账' }));
    for (const line of ledgerLines) ledgerBox.append(el('p', { text: line }));
    extra.append(ledgerBox);
  }

  // 这一节主打谁：只倾斜球权，不加命中——喂给手热的人是赚，喂错是亏
  const previous = !timeout ? c.breakChoices || {} : {};
  let picked = timeout ? g.focus || null : previous.focus || null;
  const focus = el('div.focus-row');
  const focusNote = el('p.focus-note');
  const paintFocus = () => {
    focus.innerHTML = '';
    focusNote.textContent = '';
    focus.append(el('span.focus-label', { text: timeout ? '接下来主打' : '这一节主打' }));
    const allOnCourt = onCourtOf(g, 'us');
    if (picked && !allOnCourt.some(p => p.id === picked)) picked = null;
    const byRole = allOnCourt.slice().sort((a, b) => {
      const aa = attackRoleOf(a), bb = attackRoleOf(b);
      return bb.usage * b.r.off - aa.usage * a.r.off;
    });
    const hotOne = allOnCourt.slice().sort((a, b) => g.state[b.id].hot - g.state[a.id].hot || b.r.off - a.r.off)
      .find((p) => !byRole.slice(0, 2).includes(p));
    const onCourt = [byRole[0], byRole[1], hotOne || byRole[2], ...byRole].filter(Boolean)
      .filter((p, i, arr) => arr.indexOf(p) === i);
    for (const p of onCourt) {
      const hot = g.state[p.id].hot;
      const chip = el('button.focus-chip' + (picked === p.id ? '.is-on' : ''));
      chip.append(el('b', { text: p.cn }));
      const role = attackRoleOf(p);
      chip.append(el('span', { text: hot >= 0.35 ? '🔥 手热' : hot <= -0.35 ? '❄ 手冷' : `火力 ${Math.round(p.r.off)} · ${role.name}` }));
      const hint = !['star', 'second'].includes(role.key)
        ? `${p.cn} 是${role.name}，主打会多喂球，但球权有上限，不会抢成主攻` : '';
      if (picked === p.id) focusNote.textContent = hint;
      chip.onclick = () => {
        picked = picked === p.id ? null : p.id;
        focus.querySelectorAll('.focus-chip').forEach((x) => x.classList.toggle('is-on', x === chip && !!picked));
        focusNote.textContent = picked ? hint : '';
      };
      focus.append(chip);
    }
  };
  paintFocus();
  extra.append(focus);
  extra.append(focusNote);
  const offball = !c.exhibition && !isExpandedSeason(c.run) ? offballPicker(g,timeout ? g.offballCall : previous.offball) : null;
  const pair = pairPicker(g, timeout, previous.pair);
  const zone = !c.exhibition && !isExpandedSeason(c.run) ? zonePicker(g,c.run,timeout ? g.zoneCall?.hubId : previous.zoneHub) : null;
  extra.append(pair.box);
  if (offball) extra.append(offball.box);
  if (zone) extra.append(zone.box);
  const glass = glassPanel(g);
  extra.append(glass.box);

  const actions = el('div.pc-actions');
  const to = el('button.btn.btn-outline', { html: `叫暂停 <span class="sub">剩 ${g.timeouts.us}</span>` });
  let usedTimeout = !!previous.usedTimeout;
  to.disabled = usedTimeout || g.timeouts.us <= 0;
  to.onclick = () => {
    if (callTimeout(g, 'us')) {
      usedTimeout = true;
      Sfx.whistle();
      updateBoard(c);
      updateLineups(c);
      toast('暂停。稳一下节奏。', 'good');
      to.disabled = true;
      to.innerHTML = `暂停已用 <span class="sub">剩 ${g.timeouts.us}</span>`;
    }
  };
  const subs = el('button.btn.btn-outline', { text: '调整轮换' });
  subs.onclick = () => openSubs(c);

  const next = el('button.btn.btn-primary.btn-xl', {
    text: timeout ? '继续比赛' : g.q >= 4 ? '打完最后十二分钟' : `开始第 ${g.q + 1} 节`,
  });
  next.onclick = () => {
    if (pendingSaveFailure(c.run)) return;
    if (!timeout) {
      nextQuarter(g);
      announceOppChange(c);
    }
    // nextQuarter 会把 focus 清掉，所以在这之后再设定
    g.focus = picked && onCourtOf(g, 'us').some(p => p.id === picked) ? picked : null;
    pair.apply();
    offball?.apply();
    zone?.apply();
    playBlock(c);
  };
  if (!timeout) actions.append(to);
  actions.append(subs, next);
  card.append(actions);
  panel.append(card);
  // 选择变化才安排一帧。打开说明、滚动、再点已选项目都不唤醒背景比赛。
  const selection=()=>[...card.querySelectorAll('button.is-on,select')].map(n=>n.value||n.textContent).join('|');
  let selected=selection();
  const changed=()=>{
    if(!card.isConnected)return;
    const key=selection();
    if(key!==selected){selected=key;c.court.refreshDecision?.();}
  };
  // 抽屉「调整轮换」和主控栏「换人」走同一个入口；确实换过人才重建名单。
  card.addEventListener('break-rotation-change', () => {
    paintMatchup(); paintFocus(); pair.refresh(); offball?.refresh(); zone?.refresh(); glass.refresh(); changed();
  });
  card.addEventListener('click',changed);card.addEventListener('change',changed);
  if (!timeout && !c.poInfo && !c.exhibition) {
    const saveChoices = () => {
      if (!card.isConnected || !alive(c) || g.stage !== 'break') return;
      c.breakChoices = { focus:picked, pair:pair.read(), usedTimeout, ...(offball?.read() ? {offball:offball.read()} : {}), ...(zone?.read()?{zoneHub:zone.read()}:{}) };
      saveBreak(c);
    };
    const exit = el('button.btn.btn-outline.btn-sm', { text:'存下节间并离开', onclick:() => {
      saveChoices();
      if (regularBreakOf(c.run) && !pendingSaveFailure(c.run)) c.app.go('season');
    } });
    const note = el('p.pc-foot', { text:'节末比分和布置随本局存档。下节若中途退出，会回到最近一次节间。' });
    scroll.append(note, exit);
    card.addEventListener('click',saveChoices);
    card.addEventListener('change',saveChoices);
    card.addEventListener('break-rotation-change',saveChoices);
    card.addEventListener('break-decision-change',saveChoices);
  }
}

function pairPicker(g, duringQuarter, draft) {
  const current = duringQuarter && g.pairCall?.quarter === g.q ? g.pairCall : null;
  let handlerId = current?.handlerId || draft?.handlerId || '';
  let partnerId = current?.partnerId || draft?.partnerId || '';
  const box = el('details.break-pair');
  box.open = !!(current || handlerId || partnerId);
  box.append(el('summary.focus-label', { text: '双人挡拆（选填）' }));
  const fields = el('div.pair-fields');
  const note = el('p.focus-note', { 'aria-live': 'polite' });
  const reset = el('button.btn.btn-outline.btn-sm', { text: '取消双人挡拆', type: 'button' });
  box.append(fields, note, reset);

  function refresh() {
    const players = onCourtOf(g, 'us');
    if (!players.some(p => p.id === handlerId)) handlerId = '';
    if (!players.some(p => p.id === partnerId)) partnerId = '';
    fields.innerHTML = '';
    const picker = (label, value, forbidden, setter, suffix) => {
      const control = el('label');
      control.append(el('span.focus-label', { text: label }));
      const select = themeSelect('select', { 'aria-label': label });
      select.append(el('option', { value: '', text: '请选择' }));
      for (const p of players) select.append(el('option', { value: p.id, text: p.cn + suffix(p), disabled: p.id === forbidden }));
      select.value = value;
      select.disabled = players.length < 2;
      select.onchange = () => {
        setter(select.value);
        refresh();
        // 重绘后把键盘焦点还给对应下拉框。
        Array.from(fields.querySelectorAll('select')).find(n => n.getAttribute('aria-label') === label)?.focus();
      };
      control.append(select);
      fields.append(control);
    };
    picker('持球发起', handlerId, partnerId, (id) => { handlerId = id; }, () => '');
    picker('掩护搭档', partnerId, handlerId, (id) => { partnerId = id; }, p => ' · ' + pairStyleLabel(pairStyle(p)));
    const player = players.find(p => p.id === partnerId);
    note.textContent = handlerId && player
      ? player.cn + '：' + pairStyleLabel(pairStyle(player)) + '。两人同场时约每四次我方进攻执行一次，只在本节有效。'
      : '选两名在场球员。搭档决定顺下还是外弹；任何一人下场时暂停执行。';
    reset.hidden = !handlerId && !partnerId;
  }

  reset.onclick = () => { handlerId = partnerId = ''; refresh(); fields.querySelector('select')?.focus(); };
  refresh();
  return { box, refresh, read:() => ({ handlerId, partnerId }), apply() {
    if (current && current.handlerId === handlerId && current.partnerId === partnerId) return;
    if (current || (handlerId && partnerId)) configurePair(g, handlerId, partnerId);
  } };
}

function tacticPicker(c, kind) {
  const g = c.game;
  const list = kind === 'off' ? OFF_TACTICS : DEF_TACTICS;
  const wrap = el('div.tac-picker');
  wrap.append(el('span.tp-label', { text: kind === 'off' ? '进攻' : '防守' }));
  const row = el('div.tp-row');
  const items = [];
  for (const t of list) {
    const on = g.tactics.us[kind] === t.id;
    const b = el('button.tp' + (on ? '.is-on' : ''), { title: t.desc });
    b.append(el('b', { text: t.name }));
    const edgeEl = el('span.tp-edge');
    b.append(edgeEl);
    b.onclick = () => {
      setTactic(g, 'us', kind, t.id);
      row.querySelectorAll('.tp').forEach((x) => x.classList.remove('is-on'));
      b.classList.add('is-on');
    };
    row.append(b);
    items.push({ t, edgeEl });
  }
  const paintEdges = () => {
    const { est } = opponentIntel(c, g);
    const oppId = kind === 'off' ? est.def : est.off;
    const oppName = kind === 'off' ? tacticName(DEF_TACTICS, oppId) : tacticName(OFF_TACTICS, oppId);
    for (const { t, edgeEl } of items) {
      const edge = tacticEdge(kind, t.id, oppId, MATRIX);
      edgeEl.className = 'tp-edge ' + (edge.verdict === 'good' ? 'is-good' : edge.verdict === 'bad' ? 'is-bad' : 'is-flat');
      edgeEl.textContent = edgeText(edge);
      edgeEl.title = `按教练组解读，对手现在${kind === 'off' ? '守' : '攻'}：${oppName}`;
    }
  };
  paintEdges();
  wrap.refresh = paintEdges;
  wrap.append(row);
  return wrap;
}

/* ---------------------------------------------------------------- 最后三分钟 */

function showClutch(c) {
  if (!alive(c)) return;
  const g = c.game;
  if (!c.skipped) Sfx.heartbeat();
  Sfx.setAmbience(0.9);
  const panel = document.getElementById('gamePanel');
  panel.innerHTML = '';
  panel.classList.add('is-open');
  document.body.classList.add('panel-open');
  revealCourt();

  const diff = g.score.us - g.score.them;
  const card = el('div.panel-card.clutch');
  const head = el('div.pc-title');
  head.append(el('h3', { text: `最后 ${clockText(g.clock)}` }));
  head.append(el('span', { text: `${g.score.us} - ${g.score.them}` }));
  card.append(head);
  card.append(el('p.pc-sub', { text: diff > 0 ? '守住这两个回合，就够了。' : diff < 0 ? '还差一点。现在每一个球都得有答案。' : '一球定生死的时候。' }));
  card.append(el('p.px-hint', { text: '像素镜头已待命：这轮的反超 / 追平会切回放' }));

  // 对面布置不明牌：按教练组解读给出当前攻防估计，低档社媒可能看错
  const { staff, read, est } = opponentIntel(c, g);
  const estDefId = est.def;
  const theirOff = OFF_TACTICS.find((t) => t.id === est.off);
  const theirDef = DEF_TACTICS.find((t) => t.id === estDefId);
  const intel = el('div.clutch-intel');
  intel.append(el('span', { text: '教练组解读' }));
  intel.append(el('b', { text: `${read.guessName} · 攻 ${theirOff ? theirOff.name : '未明'} / 守 ${theirDef ? theirDef.name : '未明'}` }));
  intel.append(el('em', { text: `${staff.name} · ${read.confidence}，仅供参考` }));
  card.append(intel);

  // 挑打法：每种打法对他们现在这套防守的加成，直接写在卡上
  let picked = null;
  const row = el('div.clutch-row');
  for (const plan of CLUTCH_PLAYS) {
    const mod = plan.mods[estDefId] ?? 1;
    const b = el('button.clutch-card');
    const top = el('div.cc-top');
    top.append(el('b', { text: plan.name }));
    const pct = el('em.cc-pct' + (mod > 1.02 ? '.good' : mod < 0.98 ? '.bad' : ''));
    pct.textContent = `估计${mod > 1 ? '+' : ''}${Math.round((mod - 1) * 100)}%`;
    top.append(pct);
    b.append(top);
    b.append(el('span', { text: plan.desc }));
    b.append(el('span.cc-hint', { text: `${plan.hint}　节奏 ×${plan.tempo}` }));
    b.onclick = () => {
      picked = plan;
      row.querySelectorAll('.clutch-card').forEach((x) => x.classList.toggle('is-on', x === b));
      paintShooters();
    };
    row.append(b);
  }
  card.append(row);

  // 谁来操刀
  const shooters = el('div.clutch-shooters');
  shooters.append(el('span.cs-label', { text: '打给谁' }));
  const onCourt = onCourtOf(g, 'us').slice().sort((a, b) => (b.r.clutch + b.r.off) - (a.r.clutch + a.r.off));
  let shooterId = onCourt[0]?.id || null;
  function paintShooters() {
    shooters.querySelectorAll('.cs-chip').forEach((x) => x.classList.toggle('is-on', x.dataset.id === shooterId));
    sync();
  }
  for (const p of onCourt) {
    const chip = el('button.cs-chip');
    chip.dataset.id = p.id;
    chip.append(playerFace(p, { cls: 'cs-face-chip', num: false, uniform:c.court.state.uniforms.us }));
    chip.append(el('b', { text: p.cn }));
    chip.append(el('span', { text: `关键 ${Math.round(p.r.clutch)} · 火力 ${Math.round(p.r.off)}` }));
    chip.onclick = () => { shooterId = p.id; paintShooters(); };
    shooters.append(chip);
  }
  card.append(shooters);

  const start = el('button.btn.btn-primary.btn-xl', { text: '执行关键战术' });
  start.disabled = true;
  const foot = el('p.pc-foot', { text: '先挑一种打法。' });
  const sync = () => {
    start.disabled = !picked;
    foot.textContent = picked
      ? `${picked.name}（教练组估计对面守 ${theirDef ? theirDef.name : '未明'}）。交给 ${onCourt.find((p) => p.id === shooterId)?.cn || '核心'}。`
      : '先挑一种打法。';
  };
  start.onclick = () => {
    if (!picked || start.dataset.busy) return;
    // 点一次就锁住整张卡，避免重复执行。
    start.dataset.busy = '1';
    start.disabled = true;
    card.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    runClutch(c, picked, shooterId);
  };
  const coach = el('button.btn.btn-outline', { text: '交给教练', title: '只让教练决定这一次关键球' });
  coach.onclick = () => autoClutch(c);
  const acts = el('div.clutch-actions');
  acts.append(coach, start);
  card.append(foot);
  card.append(acts);
  // 初始化：默认选中第一种，并且同步一次状态
  picked = CLUTCH_PLAYS[0];
  row.children[0]?.classList.add('is-on');
  paintShooters();
  panel.append(card);
}

/** 托管节间：教练组按自己读到的对手计划选部署；读错就会选错 */
function autoCoachBreak(c) {
  const g = c.game;
  const staff = coachStaffForTier(marketSummary(c.run).tier.id);
  const read = coachRead(g.oppPlanId, g.seed, staff.id);
  if (!g.plan) {
    const pick = counterPlanFor(read.guessId);
    if (pick) setGamePlan(g, pick);
  }
  const oppCore = onCourtOf(g, 'them').slice().sort((a, b) => b.r.off - a.r.off)[0];
  const bestDef = onCourtOf(g, 'us').slice().sort((a, b) => (b.r.def + b.r.phys * 0.2) - (a.r.def + a.r.phys * 0.2))[0];
  if (oppCore && bestDef) setMatchup(g, oppCore.id, bestDef.id);
}

function autoFocusId(g) {
  const list = onCourtOf(g, 'us');
  if (!list.length) return null;
  return list.slice().sort((a, b) => {
    const score = (p) => {
      const role = attackRoleOf(p);
      return role.usage * (p.r.off + p.r.clutch * 0.25) * (0.75 + g.state[p.id].form * 0.5);
    };
    return score(b) - score(a);
  })[0].id;
}

/**
 * 托管进关键三分钟：挑对对面防守加成最高的打法，交给关键属性最高的人。
 * 玩家任何时候点「接管」都能拿回决定权。
 */
function autoClutch(c) {
  if (!alive(c)) return;
  const g = c.game;
  const estDef = opponentIntel(c, g).est.def;
  let best = CLUTCH_PLAYS[0];
  let bv = -1;
  for (const plan of CLUTCH_PLAYS) {
    const v = plan.mods[estDef] ?? 1;
    if (v > bv) { bv = v; best = plan; }
  }
  const core = onCourtOf(g, 'us').slice().sort((x, y) => (y.r.clutch + y.r.off) - (x.r.clutch + x.r.off))[0];
  toast(`托管：${best.name}，交给 ${core ? core.cn : '核心'}`, '');
  runClutch(c, best, core?.id ?? null);
}

function runClutch(c, plan, shooterId) {
  const g = c.game;
  if (!alive(c) || g.stage !== 'clutch') return;
  setClutchPlay(g, plan.id, shooterId);
  ensureAnimQuarter(c, g);
  c.clutchQuota = c.animUsed + (c.animUsed % 2 ? 1 : 2);
  g.stage = 'playing';
  c.skip = false;
  if (c.paused) c.pauseBtn.click();
  playBlock(c);
}

/* ---------------------------------------------------------------- 换人 */

function subUnavailable(game, player, quick) {
  return medicalRestriction(game, player) || (!canEnterFloor(game, 'us', player) ? '六犯离场' : quick && player.injured ? '带伤' : '');
}

function openSubs(c, onClose = null, tiredId = null) {
  const g = c.game;
  const rotationBefore = g.onCourt.us.join('|');
  const box = el('div.subs');
  const quick = tiredId !== null;
  const outgoing = quick && g.rosters.us.find(p => p.id === tiredId);
  if (quick && (!outgoing || !g.onCourt.us.includes(tiredId))) { onClose?.(); return; }
  const hint = el('p.pc-foot', { text: quick
    ? `为 ${outgoing.cn} 选择一名健康替补；取消不会改变阵容。`
    : '先点场上一个人，再点板凳上的替补。换完不用关窗口，可以接着换。' });
  box.append(hint);
  const checkpointChanged = () => document.querySelector('#gamePanel .break-card')?.dispatchEvent(new Event('break-rotation-change'));
  if (!quick) {
    const starters = g.rosters.us.filter(p => g.rotationStarters.includes(p.id));
    box.append(coreRotationPanel({ starters, bench: g.rosters.us.filter(p => !g.rotationStarters.includes(p.id)),
      plan: g.coreRotation?.plan, live: () => g.coreRotation, change: plan => { setCorePlan(g, plan); checkpointChanged(); } }));
  }
  const grid = el(quick ? 'div.subs-quick' : 'div.subs-grid');
  box.append(grid);

  let outId = tiredId;
  let dlg;
  function renderLists() {
    grid.innerHTML = '';
    const onCourt = onCourtOf(g, 'us');
    const bench = g.rosters.us.filter((p) => !g.onCourt.us.includes(p.id));

    const left = el('div.subs-col');
    left.append(el('h4', { text: '场上' }));
    for (const p of quick ? [] : onCourt) {
      const st = g.state[p.id];
      const row = el('button.sub-row' + (outId === p.id ? '.is-pick' : ''));
      row.append(el('span.sr-pos', { text: posLabel(p) }));
      row.append(el('b', { text: p.cn }));
      row.append(el('span.sr-st', { text: `${Math.round(st.stamina * 100)}%` }));
      row.onclick = () => {
        outId = outId === p.id ? null : p.id;
        renderLists();
      };
      left.append(row);
    }

    const right = el('div.subs-col');
    right.append(el('h4', { text: '板凳' }));
    for (const p of bench) {
      const st = g.state[p.id];
      const unavailable = subUnavailable(g, p, quick);
      const row = el('button.sub-row', { disabled: !!unavailable });
      row.append(el('span.sr-pos', { text: posLabel(p) }));
      row.append(el('b', { text: p.cn }));
      row.append(el('span.sr-st', { text: unavailable || `${Math.round(st.stamina * 100)}%` }));
      row.onclick = () => {
        if (!outId) { toast('先点一个场上球员', 'bad'); return; }
        if (!substitute(g, 'us', outId, p.id)) { toast('这位球员不能上场', 'bad'); return; }
        updateLineups(c);
        checkpointChanged();
        toast(`${p.cn} 上场`, 'good');
        if (quick) { dlg.close(); return; }
        outId = null;
        renderLists();
      };
      right.append(row);
    }

    if (!quick) grid.append(left);
    if (quick && !Array.from(right.querySelectorAll('button')).some(b => !b.disabled))
      right.append(el('p', { text: '暂无可上场的健康替补。' }));
    grid.append(right);
  }

  // 一键把体力最低的几个换下去
  const auto = el('button.btn.btn-outline.btn-sm', { text: '自动轮换（换下累了的）' });
  auto.onclick = () => {
    let n = 0;
    for (let i = 0; i < 5; i++) {
      const changes = autoSubs(g, 'us');
      if (!changes.length) break;
      n += changes.length;
    }
    updateLineups(c);
    renderLists();
    if (n) checkpointChanged();
    toast(n ? `换下 ${n} 人` : '还没人累到需要换', n ? 'good' : '');
  };

  renderLists();
  dlg = modal({ title: quick ? '选择替补' : '调整轮换', body: box, trapFocus: quick,
    actions: [{ label: quick ? '取消' : '完成', kind: quick ? 'btn-outline' : 'btn-primary' }], onClose: () => {
    onClose?.();
    if (rotationBefore !== g.onCourt.us.join('|'))
      document.querySelector('#gamePanel .break-card')?.dispatchEvent(new Event('break-rotation-change'));
  } });
  // 把自动轮换按钮放到标题旁边
  if (!quick) document.querySelector('.modal .modal-actions')?.prepend(auto);
}

/* ---------------------------------------------------------------- 终场 */

function pickMvp(g) {
  let best = null;
  for (const side of ['us', 'them']) {
    for (const { p, b } of boxRows(g, side)) {
      const v = b.pts + 0.7 * (b.orb + b.drb) + 0.7 * b.ast + 1.2 * b.stl + 1.2 * b.blk - b.to;
      if (!best || v > best.v) best = { v, side, p, b };
    }
  }
  return best;
}

// 所有临场推进（含跳节、后台分段和压哨加时判断）在同步返回事件前先提交终场。
// 游戏对象只属于当前转播；已经离开的旧比赛、表演赛和非终场绝不写王朝。
function saveBreak(c) {
  if (c.poInfo || c.exhibition || c.app.state !== c.run || pendingSaveFailure(c.run)) return false;
  const cp = makeRegularBreak(c.run, c.game, c.breakChoices);
  if (!cp) return false;
  // 展开说明或点已选项目不触发写盘。
  if (JSON.stringify(cp) === JSON.stringify(c.run.regularBreak)) return true;
  c.run.regularBreak = cp;
  return saveState(c.run, { activate:false });
}

function sidelineEligible(c) {
  return !!c && !c.exhibition && !isExpandedSeason(c.run);
}

function simulate(game, options) {
  const manual = ctx?.game === game && !ctx.auto && !ctx.skip && !ctx.skipped;
  const events = simulateEngine(game, { ...options, stopAtFoul:manual,
    stopAtSideline:manual && sidelineEligible(ctx) && !ctx.wantTimeout && !document.querySelector('#modalRoot.is-open') });
  if (game.stage === 'break' && ctx?.game === game) {
    ctx.breakChoices = { focus:null, pair:{ handlerId:'', partnerId:'' }, usedTimeout:false };
    saveBreak(ctx); // 引擎结束整个球权后同一任务保存，不等动画、滚动或下一次点击。
  }
  if (game.stage === 'final' && ctx?.game === game) bookFinal(ctx);
  return events;
}

function bookFinal(c) {
  if (c.exhibition || c.bill || c.game.stage !== 'final' || c.app.state !== c.run) return;
  const { run, game, poInfo } = c;
  const summary = poInfo ? settlePlayoffFinal(run, game, poInfo) : settleGame(run, game, c.sched);
  // 同轮也要交还赛前决策：下一场的伤员、部署和临场/快模都在对阵页选。
  const screen = run.phase === 'result' ? 'result' : run.phase === 'playoffs' ? 'bracket' : 'season';
  // 先挂账单，再尝试落盘。配额不足或旧标签冲突时，保护页重试的是同一份结果，不再掷伤病。
  c.bill = { summary, screen, saved: !summary };
  if (!summary) return;
  if (!poInfo) delete run.regularBreak; // 与终场战绩同一笔持久化
  if (saveState(run, { activate: false })) { c.bill.saved = true; return; }
  afterDurableSave(run, () => {
    c.bill.saved = true;
    if (c.waitingForSave && alive(c)) showFinal(c);
  });
}

async function showFinal(c) {
  if (!alive(c) || c.finalPresented) return;
  // 终场不再恢复场上导演；存档重试和近景回放也不需并行画十个人。
  c.court.setDecisionIdle?.(true);
  const g = c.game;
  const won = winner(g) === 'us';
  if (!c.exhibition) {
    bookFinal(c);
    if (!c.bill?.saved) { c.waitingForSave = true; return; }
    if (!c.bill.summary) { c.app.go(c.bill.screen); return; }
  }
  c.finalPresented = true;
  // 减少动态时把事实直接放进终场页，不挡住「继续」。其他模式的回放不能决定是否记成绩。
  const source = c.exhibition ? finalAttemptSnapshot(g, c.run, c.team)
    : gameRecapOf(c.run, c.bill.summary.recapId)?.finalAttempt;
  const still = prefersStillReplay() && source;
  if (!still) {
    c.finalReplay = new AbortController();
    try { c.skipped = await replayRecordedShot(source, { signal:c.finalReplay.signal }); }
    finally { c.finalReplay = null; }
    if (!alive(c)) return;
  }

  if (!c.skipped) {
    Sfx.horn();
    c.finalCrowdTimer = setTimeout(() => { if (alive(c)) Sfx.crowd(1, 1.6); }, 300);
    Sfx.setAmbience(1);
    c.finalAmbienceTimer = setTimeout(() => { if (alive(c)) Sfx.stopAmbience(); }, 5000);
  }
  const panel = document.getElementById('gamePanel');
  panel.innerHTML = '';
  panel.classList.add('is-open');
  document.body.classList.add('panel-open');

  const card = el('div.panel-card.final');
  const body = el('div.final-scroll', { role:'region', 'aria-label':'比赛结果与统计', tabindex:'0' });
  card.append(body);
  const head = el('div.pc-title');
  head.append(el('h3', { text: won ? '赢了' : '输了' }));
  head.append(el('span', { text: `${g.score.us} - ${g.score.them}` }));
  body.append(head);
  body.append(el('p.pc-sub', {
    text: `${g.oppName}。${won ? '这一夜属于你。' : '下一次，把最后三分钟拿回来。'}`,
  }));

  if (!c.exhibition) body.append(el('p.pc-sub', { text: '本场比分与战报已保存。' }));
  if (still) body.append(stillShotCard(still));

  // 本场最佳：两边一起算，谁打得好给谁
  const mvp = pickMvp(g);
  if (mvp) {
    const potg = el('div.potg');
    const face = playerFace(mvp.p, {
      cls: 'potg-face', num: false, lazy: false,
      uniform: c.court.state.uniforms[mvp.side],
    });
    potg.append(face);
    const info = el('div.potg-info');
    info.append(el('span.potg-kicker', { text: mvp.side === 'us' ? '本场最佳 · 我们' : '本场最佳 · 对手' }));
    info.append(el('b', { text: mvp.p.cn }));
    const mb = mvp.b;
    info.append(el('span.potg-line', {
      text: `${mb.pts} 分 · ${mb.orb + mb.drb} 篮板 · ${mb.ast} 助攻 · ${mb.fgm}/${mb.fga} 投篮${mb.tpm ? ` · ${mb.tpm}/${mb.tpa} 三分` : ''}`,
    }));
    potg.append(info);
    body.append(potg);
  }

  const miles = gameMilestones(g);
  if (miles.length) {
    const row = el('div.miles');
    row.append(el('span.miles-label', { text: '本场里程碑' }));
    for (const m of miles) row.append(el('span.mile', { text: m.text }));
    body.append(row);
  }

  if (c.exhibition) {
    const five = fiveLedgerButton(g.fiveLedger, g.score, g.rosters.us);
    if (five) body.append(five);
    const tabs = el('div.bs-tabs');
    const box = el('div.boxscore');
    const paintBox = (side) => {
      box.innerHTML = '';
      const head2 = el('div.bs-row.bs-head');
      for (const t of ['球员', '分', '板', '助', '犯规', '投篮']) head2.append(el('span', { text: t }));
      box.append(head2);
      const played = boxRows(g, side);
      const rows = c.dynastyDuel ? [...played, ...g.rosters[side].filter(p => !g.box[p.id]?.sec).map(p => ({p, b:g.box[p.id]}))] : played;
      for (const { p, b } of rows) {
        const row = el('div.bs-row');
        const name = el('span.bs-name', { title: p.cn });
        name.append(playerFace(p, { cls: 'bs-chip', num: false, uniform:c.court.state.uniforms[side] }),
          el('b', { text: p.cn + (!b.sec ? '（未登场）' : '') }));
        row.append(name);
        row.append(el('span', { text: String(b.pts) }));
        row.append(el('span', { text: String(b.orb + b.drb) }));
        row.append(el('span', { text: String(b.ast) }));
        row.append(el('span', { text: String(b.pf ?? 0) }));
        row.append(el('span', { text: `${b.fgm}/${b.fga}` }));
        box.append(row);
      }
      tabs.querySelectorAll('button').forEach((x) => x.classList.toggle('is-on', x.dataset.side === side));
    };
    for (const [side, label] of [['us', '我们'], ['them', '对手']]) {
      const t = el('button.bs-tab', { text: c.dynastyDuel ? (side === 'us' ? '本季阵容' : '第 ' + c.exhibition.seasonNo + ' 季') : label });
      t.dataset.side = side;
      t.onclick = () => paintBox(side);
      tabs.append(t);
    }
    body.append(tabs, box);
    paintBox('us');
  }

  if (g.quarters?.length) {
    const splits = el('dl.game-recap-splits', { 'aria-label': '分节得分' });
    for (const [i, q] of g.quarters.entries()) {
      const segment=el('div');
      segment.append(el('dt', { text: i < 4 ? '第 ' + (i + 1) + ' 节' : '加时 ' + (i - 3) }),
        el('dd', { text: q.us + '–' + q.them }));
      splits.append(segment);
    }
    body.append(splits);
  }
  const glassResult = glassSummary(g);
  if (glassResult) body.append(el('p.pc-sub.final-glass', {text:glassSummaryText(glassResult)}));
  const totals = recapTeamTotals(g);
  if (totals?.us && totals?.them) {
    // 两队对比不是球员明细；独立表格按内容分列，而非给“球队”预留姓名和头像的空间。
    const summary = el('table.game-recap-totals', { 'aria-label': '两队总体数据' });
    const headers = el('tr');
    for (const label of ['球队', '篮板', '助攻', '失误', '投篮', '三分']) headers.append(el('th', { scope:'col', text:label }));
    const rows = el('tbody');
    for (const [side, label] of [['us', '我们'], ['them', '对手']]) {
      const t = totals[side];
      const row = el('tr');
      row.append(el('th', { scope:'row', text:label }));
      for (const v of [t.reb, t.ast, t.to, t.fga == null || t.fgm == null ? '—' : `${t.fgm}/${t.fga}`, t.tpa == null || t.tpm == null ? '—' : `${t.tpm}/${t.tpa}`]) {
        row.append(el('td', { text: String(v ?? '—') }));
      }
      rows.append(row);
    }
    const thead = el('thead');
    thead.append(headers);
    summary.append(thead, rows);
    body.append(summary);
  }

  const actions = el('div.pc-actions');
  const cont = el('button.btn.btn-primary', { text: '继续' });
  cont.onclick = () => {
    if (c.done) return;
    c.done = true;
    finishGame(c, won);
  };
  if (!c.exhibition) {
    const report = el('button.btn.btn-outline', { text: '看完整战报' });
    report.onclick = () => {
      if (c.done) return;
      c.done = true;
      finishGame(c, won, { openRecap: true });
    };
    actions.append(report);
  }
  actions.append(cont);
  card.append(actions);
  panel.append(card);
}

function finishGame(c, won, { openRecap = false } = {}) {
  // 离开比赛界面：把抽屉占的版面和状态收干净
  document.body.classList.remove('panel-open');
  const { run } = c;

  // 表演赛：不计入赛季战绩，也不进技术统计
  if (c.exhibition) {
    showExhibitionResult(c, won);
    return;
  }

  // 此处只导航/展示，绝不重新结算、推进对阵或重写存档。
  const { summary, screen } = c.bill;
  const { healed, worse, hurt, feedback, recapId } = summary;
  if (healed.length) toast(`${healed.map((p) => p.cn).join('、')} 伤愈复出`, 'good');
  if (worse.length) toast(`${worse.map((p) => p.cn).join('、')} 带伤硬扛，伤停又延长了一场`, 'bad');
  if (hurt) toast(`${hurt.cn} 伤停 ${hurt.injury} 场`, 'bad');
  if (feedback) toast(feedback);
  const proceed = () => {
    if (c.app.state !== run) return;
    c.app.go(screen);
  };
  if (openRecap && recapId) {
    const backLabel = screen === 'result' ? '去赛季结算' : screen === 'bracket' ? '回到对阵' : '回到赛季';
    c.app.go('social', { tab: 'game-recaps', recapId, backLabel, onBack: proceed });
  } else proceed();
}

/* ---------------------------------------------------------------- 杂项 */

function tacticalBoard() {
  if (!ctx) return;
  const g = ctx.game;
  const body = el('div.tac-board');

  const cur = el('div.tb-current');
  const { staff, read, est } = opponentIntel(ctx, g);
  const paintCurrent = () => {
    const cand = read.candidates?.length > 1 ? ` · 候选：${read.candidates.map((x) => x.name).join(' / ')}` : '';
    cur.innerHTML = `我方：<b>${tacticName(OFF_TACTICS, g.tactics.us.off)}</b> / <b>${tacticName(DEF_TACTICS, g.tactics.us.def)}</b>
      　对面（教练组解读）：计划 <b>${read.guessName}</b>（${read.confidence}）· 预计攻 <b>${tacticName(OFF_TACTICS, est.off)}</b> / 守 <b>${tacticName(DEF_TACTICS, est.def)}</b>${cand}`;
  };
  paintCurrent();
  body.append(cur);

  // 临场喊战术：换完从下一回合生效，不打断正在播的镜头
  const picks = el('div.tb-picks');
  for (const [kind, list, label] of [['off', OFF_TACTICS, '进攻'], ['def', DEF_TACTICS, '防守']]) {
    const row = el('div.tb-pick-row');
    row.append(el('span.tb-pick-label', { text: label }));
    const oppId = kind === 'off' ? est.def : est.off;
    const oppName = kind === 'off' ? tacticName(DEF_TACTICS, oppId) : tacticName(OFF_TACTICS, oppId);
    for (const t of list) {
      const b = el('button.tb-pick' + (g.tactics.us[kind] === t.id ? '.is-on' : ''), {
        title: `${t.desc}（按教练组解读，对手现在${kind === 'off' ? '守' : '攻'}：${oppName}）`,
      });
      b.append(el('b', { text: t.short || t.name }));
      const edge = tacticEdge(kind, t.id, oppId, MATRIX);
      b.append(el('span.tb-edge.' + (edge.verdict === 'good' ? 'is-good' : edge.verdict === 'bad' ? 'is-bad' : 'is-flat'), {
        text: edgeText(edge),
      }));
      b.onclick = () => {
        setTactic(g, 'us', kind, t.id);
        row.querySelectorAll('.tb-pick').forEach((x) => x.classList.toggle('is-on', x === b));
        paintCurrent();
        toast(`${label}换成「${t.name}」，下一回合生效`, 'good');
      };
      row.append(b);
    }
    picks.append(row);
  }
  body.append(picks);
  if (sidelineEligible(ctx)) body.append(pressPanel(g),lastDefensePanel(g,()=>{if(g.stage==='break')saveBreak(ctx);}));

  body.append(el('p.pc-foot', {
    text: '对手具体布置不会明牌，会随比分调整；教练组解读和“克/怕”只是判断，赛后才会揭晓。休赛期把社媒做上去，解读会更准。',
  }));
  modal({ title: '战术板', body, actions: [{ label: '关闭' }], wide: true });
}

function teamColorByPos(pos) {
  return { PG: '#3f7fd1', SG: '#c0563f', SF: '#c9a03c', PF: '#3f9a72', C: '#8a63c9' }[pos] || '#666';
}
