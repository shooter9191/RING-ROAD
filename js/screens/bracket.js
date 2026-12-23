import { seasonDigest } from '../ui/season15-desk.js';
// 季后赛：8 强单败淘汰，三轮。我们打的那一轮是逐场临场指挥，其余系列赛自动出结果。
import { el, toast, modal, closeModal, rng } from '../ui/dom.js';
import { appBar } from '../ui/chrome.js';
import { findTeam } from '../data/teams.js';
import { teamProfile, posLabel, isResting } from '../sim/ratings.js';
import { playerName } from '../data/player-editions.js';
import { saveState, simulateStandings, oppSeed, afterDurableSave } from '../state.js';
import { activePool, recordMatchup } from '../dynasty.js';
import { makeOpponent, createGame, simulateFull, winner } from '../sim/engine.js';
import { showHighlights } from '../ui/highlight.js';
import { replayFinalShot } from '../ui/final-shot.js';
import { paletteOf } from '../data/chain-rewards.js';
import { settleGame } from '../sim/settle-game.js';
import { recoverOpponentRookies } from '../sim/real-rookie-draft.js';
import { gameRecaps } from '../sim/game-recaps.js';
import { hashStr } from '../ui/hash.js';
import { PLANS } from '../data/scouting.js';
import { playoffOpeningPlan, playoffPrepFor, savedPlayoffPlan, seriesMemory } from '../sim/series-memory.js';

const ROUNDS = [
  { name: '首轮', bestOf: 5 },
  { name: '半决赛', bestOf: 5 },
  { name: '总决赛', bestOf: 7 },
];

// 固定系列赛对手名单。逐场的比赛种子和主客场仍独立于名单。
export function playoffOpponent(run, team) {
  return makeOpponent(team, activePool(run, team.id), oppSeed(run, 0, true));
}

/**
 * 季后赛每场独立种子：赛季、轮次、场次、对手都参与派生。
 * 同一存档重打同一场结果一致；不同场次不得共用种子（旧版临场误用常规赛
 * 固定下标派生，导致整个系列赛每场同种子同比分）。
 */
export function playoffGameSeed(run, info) {
  return (run.seed
    ^ Math.imul(run.seasonNo || 1, 2654435761)
    ^ Math.imul((info.roundIndex ?? 0) + 1, 2246822519)
    ^ Math.imul(info.gameNo || 1, 977)
    ^ hashStr(info.oppId || '')) >>> 0;
}

export function quickPlayoffGame(run, team, info, profile, openingPlanId = null) {
  const opponent = playoffOpponent(run, team);
  const plan = playoffOpeningPlan(openingPlanId);
  const game = createGame({ run, profile, opponent, home: info.home, plan, seed: playoffGameSeed(run, { ...info, oppId: info.oppId || team.id }) });
  simulateFull(game);
  return game;
}

// 快模走和临场相同的赛后账本；系列赛结果仍只记一次。
export function settleQuickPlayoffGame(run, game, info) {
  const now = currentSeries(run);
  if (!now || now.roundIndex !== info.roundIndex || now.gameNo !== info.gameNo || now.oppId !== info.oppId) return null;
  const summary = settleGame(run, game, { playoff: true, home: now.home, oppId: now.oppId }, { playoffInfo: now });
  if (!summary) return null;
  recordPlayoffGame(run, winner(game) === 'us');
  return summary;
}

// 快模和临场的终场事务：系列赛分数、出局/夺冠、晋级树及待领奖项随战报一次落盘。
// 这里只改本局内存；调用方在展示任何动画之前调用一次 saveState。
export function settlePlayoffFinal(run, game, info) {
  const summary = settleQuickPlayoffGame(run, game, info);
  if (!summary) return null;
  const mine = run.bracket.rounds[info.roundIndex].series.find(s => s.a === 'me' || s.b === 'me');
  if (mine?.done && mine.winner === 'me') {
    simOthers(run);
    if (advanceRound(run)) {
      run.phase = 'result';
      run.champion = true;
      run.rewardPending = false;
    }
  }
  return summary;
}

export function ensureBracket(run) {
  if (run.bracket) return run.bracket;
  // 季后赛开打前全员康复：不带伤进季后赛，也不会留下「伤停」标签打满全程
  const hurt = (run.roster || []).filter((p) => p.injury > 0);
  if (hurt.length) {
    for (const p of hurt) p.injury = 0;
    toast(`季后赛开打：${hurt.map((p) => p.cn).join('、')} 伤愈复出`, 'good');
  }
  const standings = run.season.standings && run.season.standings.length
    ? run.season.standings
    : simulateStandings(run);
  const top8 = standings.slice(0, 8);
  const pair = (i, j) => ({
    a: top8[i].id, b: top8[j].id,
    seedA: top8[i].seed, seedB: top8[j].seed,
    w: { a: 0, b: 0 }, done: false, winner: null,
  });
  run.bracket = {
    round: 0,
    rounds: [
      { name: '首轮', bestOf: 5, series: [pair(0, 7), pair(3, 4), pair(2, 5), pair(1, 6)] },
      { name: '半决赛', bestOf: 5, series: [] },
      { name: '总决赛', bestOf: 7, series: [] },
    ],
    champion: null,
    mvp: null,
  };
  return run.bracket;
}

export function seriesOf(run, round = run.bracket?.round ?? 0) {
  return run.bracket.rounds[round].series;
}

/** 当前正在进行（或待进行）的系列赛 */
export function currentSeries(run) {
  const b = ensureBracket(run);
  const round = b.rounds[b.round];
  const mine = round.series.find((s) => (s.a === 'me' || s.b === 'me') && !s.done);
  if (!mine) return null;
  const oppId = mine.a === 'me' ? mine.b : mine.a;
  const myW = mine.a === 'me' ? mine.w.a : mine.w.b;
  const oppW = mine.a === 'me' ? mine.w.b : mine.w.a;
  const gameNo = myW + oppW + 1;
  return {
    series: mine, roundIndex: b.round, roundName: round.name, bestOf: round.bestOf,
    oppId, myW, oppW, gameNo,
    home: homeCourt(mine, gameNo, round.bestOf),
    needs: Math.ceil(round.bestOf / 2),
  };
}

/** 主场分配：BO5 走 2-2-1（1、2、5 场在高种子），BO7 走 2-2-1-1-1（1、2、5、7 场在高种子） */
function homeCourt(series, gameNo, bestOf) {
  const highIsA = series.seedA < series.seedB;
  const highHome = bestOf >= 7 ? [1, 2, 5, 7].includes(gameNo) : [1, 2, 5].includes(gameNo);
  const meIsHigh = (series.a === 'me') === highIsA;
  return highHome ? meIsHigh : !meIsHigh;
}

/** 打完一场后记账，返回系列赛是否结束 */
export function recordPlayoffGame(run, won) {
  const info = currentSeries(run);
  if (!info) return { ended: false };
  // 季后赛的交手也算进对手叙事（临场和模拟两条路都走这里，不会重复记）
  recordMatchup(run, info.oppId, (findTeam(info.oppId) || {}).name, won);
  const s = info.series;
  if (s.a === 'me') { if (won) s.w.a++; else s.w.b++; } else if (won) s.w.b++; else s.w.a++;
  s.done = s.w.a >= info.needs || s.w.b >= info.needs;
  if (s.done) {
    s.winner = s.w.a > s.w.b ? s.a : s.b;
    if (s.winner === 'me') {
      run.rewardPending = true;
      run.stats = run.stats || {};
      const myW = s.a === 'me' ? s.w.a : s.w.b;
      const oppW = s.a === 'me' ? s.w.b : s.w.a;
      if (oppW === 0 && myW >= info.needs) run.stats.sweep = true;
    } else {
      // 比赛结果和出局阶段必须在同一次存档中，动画仅负责展示。
      run.phase = 'result';
      run.champion = false;
      run.eliminated = true;
      run.rewardPending = false;
    }
    return { ended: true, won: s.winner === 'me' };
  }
  return { ended: false };
}

/** 自动模拟本轮剩余的系列赛（走种子 rng，同一局刷新不会变结果） */
function simOthers(run) {
  const b = ensureBracket(run);
  const round = b.rounds[b.round];
  const r = rng((run.seed ^ (b.round * 2654435761) ^ 0x51ed2701) >>> 0);
  for (const s of round.series) {
    if (s.done) continue;
    if (s.a === 'me' || s.b === 'me') continue;
    const needs = Math.ceil(round.bestOf / 2);
    const strengthA = strengthOf(s.a);
    const strengthB = strengthOf(s.b);
    const pA = 1 / (1 + Math.exp(-(strengthA - strengthB) / 4));
    while (s.w.a < needs && s.w.b < needs) {
      if (r() < pA) s.w.a++; else s.w.b++;
      recoverOpponentRookies(run, s.a);
      recoverOpponentRookies(run, s.b);
    }
    s.done = true;
    s.winner = s.w.a > s.w.b ? s.a : s.b;
  }
}

function strengthOf(id) {
  const t = findTeam(id);
  return t ? (t.off + t.def) / 2 : 0;
}

/** 本轮全部结束 → 生成下一轮 */
export function advanceRound(run) {
  const b = ensureBracket(run);
  const round = b.rounds[b.round];
  if (!round.series.every((s) => s.done)) return false;
  if (b.round >= b.rounds.length - 1) {
    b.champion = b.rounds[b.round].series[0].winner;
    return true;
  }
  const winners = round.series.map((s) => s.winner);
  const nextDef = b.rounds[b.round + 1];
  nextDef.series = [];
  for (let i = 0; i < winners.length; i += 2) {
    nextDef.series.push({
      a: winners[i], b: winners[i + 1],
      seedA: seedOf(run, winners[i]), seedB: seedOf(run, winners[i + 1]),
      w: { a: 0, b: 0 }, done: false, winner: null,
    });
  }
  b.round++;
  return false;
}

function seedOf(run, id) {
  const rows = run.season.standings || [];
  const row = rows.find((r) => r.id === id);
  return row ? row.seed : 8;
}

// 修复旧版动画中退出的坏档：只相信已结束且比分完整的玩家败局。
export function repairPlayoffElimination(run) {
  if (!run || !['playoffs', 'bracket', 'result'].includes(run.phase) || !Array.isArray(run.bracket?.rounds)) return false;
  const lost = run.bracket.rounds.findIndex(round => {
    const needs = Math.ceil(round.bestOf / 2);
    return Number.isInteger(needs) && needs >= 3 && (round.series || []).some(s => {
      if (!s?.done || !s.w || (s.a !== 'me' && s.b !== 'me')) return false;
      const mineA = s.a === 'me';
      const myW = mineA ? s.w.a : s.w.b;
      const oppW = mineA ? s.w.b : s.w.a;
      return s.winner === (mineA ? s.b : s.a) && Number.isInteger(myW) && myW >= 0 && myW < needs && oppW === needs;
    });
  });
  if (lost < 0) return false;
  const changed = run.phase !== 'result' || run.eliminated !== true || run.champion !== false
    || run.bracket.round !== lost || !!run.rewardPending;
  if (!changed) return false;
  run.phase = 'result';
  run.eliminated = true;
  run.champion = false;
  run.rewardPending = false;
  run.bracket.round = lost;
  return true;
}

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  if (repairPlayoffElimination(run)) saveState(run);
  if (run.phase === 'result') { app.go('result'); return; }
  if (run.phase !== 'playoffs') { app.go('season'); return; }
  ensureBracket(run);
  // 只有我们这一轮打完之后，才把同轮其他系列赛一次算完
  const round = run.bracket.rounds[run.bracket.round];
  const mine = round.series.find((s) => s.a === 'me' || s.b === 'me');
  if (mine && mine.done) {
    simOthers(run);
    advanceRound(run);
    if (run.bracket.champion) { finishRun(run, app); return; }
  }
  if (run.bracket.champion) { finishRun(run, app); return; }
  paint(host, app);
  if (run.rewardPending) showReward(run, host, app);
}

const REWARDS = [
  { id: 'off', name: '进攻特训', desc: '全队进攻 +2.5。手感这东西，练得出来。', perk: { off: 2.5 } },
  { id: 'def', name: '防守特训', desc: '全队防守 +2.5。季后赛是防守的生意。', perk: { def: 2.5 } },
  { id: 'chem', name: '团建集训', desc: '默契 +3。五个人开始像一支球队。', perk: { chem: 3 } },
];

export function applyReward(run, id) {
  const r = REWARDS.find((x) => x.id === id) || REWARDS[0];
  run.perks = run.perks || { off: 0, def: 0, chem: 0, picked: [] };
  run.perks[r.perk.off ? 'off' : r.perk.def ? 'def' : 'chem'] += r.perk.off || r.perk.def || r.perk.chem;
  run.perks.picked.push(r.id);
  run.rewardPending = false;
  saveState(run);
  return r;
}

function showReward(run, host, app) {
  const box = el('div.rewards');
  box.append(el('p.pc-foot', { text: '闯过一轮，球队可以再强一点。选一样带进下一轮——不选就进不了下一轮。' }));
  const row = el('div.reward-row');
  for (const r of REWARDS) {
    const b = el('button.reward-card');
    b.append(el('b', { text: r.name }));
    b.append(el('span', { text: r.desc }));
    b.onclick = () => {
      applyReward(run, r.id);
      closeModal();
      toast(`${r.name} 已生效`, 'good');
      render(host, app);
    };
    row.append(b);
  }
  box.append(row);
  // 不让点背景/ESC 关掉：关掉就等于白丢一次奖励
  modal({ title: '晋级奖励', body: box, actions: [], dismissible: false });
}

function finishRun(run, app) {
  run.phase = 'result';
  run.champion = run.bracket.champion === 'me';
  saveState(run);
  app.go('result');
}

function paint(host, app) {
  const run = app.state;
  const b = run.bracket;
  if (host.__brLinesRO) { host.__brLinesRO.disconnect(); host.__brLinesRO = null; }
  host.innerHTML = '';
  const lastRound = gameRecaps(run).find(recap => recap.playoff && recap.seasonNo === (run.seasonNo || 1)
    && recap.series?.finished && recap.series.roundIndex < b.round);
  host.append(appBar(run, {
    step: '季后赛',
    right: [{ label: `第 ${b.round + 1} / 3 轮` }, ...(lastRound ? [{
      label: '看上轮总结',
      onClick: () => app.go('social', {
        tab: 'game-recaps', seriesId: lastRound.id, backLabel: '回到对阵',
        onBack: () => app.go('bracket'),
      }),
    }] : [])],
    onExit: () => { saveState(run); app.go('title'); },
  }));

  const wrap = el('div.playoffs');
  const head = el('div.po-head');
  head.append(el('p.eyebrow', { html: `<i></i>季后赛 · ${ROUNDS[b.round].name}` }));
  head.append(el('h1', { text: ['八强淘汰赛', '半决赛', '总决赛'][b.round] }));
  head.append(el('p.sub', { text: b.round === 2 ? '七战四胜 · 争夺总冠军' : '五战三胜 · 胜者晋级' }));
  wrap.append(head);

  const grid = el('div.bracket');
  const SLOTS = [4, 2, 1]; // 首轮 4 组、半决赛 2 组、总决赛 1 组
  b.rounds.forEach((round, ri) => {
    const col = el('div.br-col' + (ri === b.round ? '.is-now' : '') + (ri < b.round ? '.is-done' : ''));
    const head = el('h4', { text: round.name });
    head.style.gridColumn = String(ri + 1);
    head.style.gridRow = '1';
    col.append(head);
    const box = el('div.br-pair');
    for (const s of round.series) {
      const card = seriesCard(run, s, round, ri === b.round);
      placeCard(card, ri, box.children.length);
      box.append(card);
    }
    // 还没打出来的位置：留空卡，让整张对阵树一开始就是完整的
    for (let i = round.series.length; i < SLOTS[ri]; i++) {
      const card = el('div.series.is-pending', {
        html: `<div class="serie-row"><i></i><span>待定</span><b>–</b></div>
               <div class="serie-row"><i></i><span>待定</span><b>–</b></div>`,
      });
      placeCard(card, ri, box.children.length);
      box.append(card);
    }
    col.append(box);
    grid.append(col);
  });
  wrap.append(grid);
  host.__brLinesRO = watchBracket(grid);

  const info = currentSeries(run);
  if (info) wrap.append(actionCard(run, info, host, app));
  if (b.round === 0) { const deskSummary = seasonDigest(run); if (deskSummary) wrap.append(deskSummary); }
  host.append(wrap);
}

function nameOf(id) {
  if (id === 'me') return null;
  const t = findTeam(id);
  return t ? { name: t.name, abbr: t.abbr, color: t.color } : { name: id, abbr: id.slice(0, 3), color: '#555' };
}

function seriesCard(run, s, round, isNow) {
  const card = el('div.series' + (isNow && !s.done ? '.is-live' : '') + (s.done ? '.is-done' : ''));
  const row = (id, score, won) => {
    const r = el('div.serie-row' + (id === 'me' ? '.is-me' : '') + (won ? '.is-won' : ''));
    const nm = nameOf(id);
    if (nm) {
      const chip = el('i');
      chip.style.background = nm.color;
      r.append(chip);
      r.append(el('span', { text: nm.name }));
    } else {
      const chip = el('i');
      chip.style.background = paletteOf(run).primary;
      r.append(chip);
      r.append(el('span', { text: `${run.team.city}${run.team.name}` }));
    }
    r.append(el('b', { text: String(score) }));
    return r;
  };
  card.append(row(s.a, s.w.a, s.done && s.winner === s.a));
  card.append(row(s.b, s.w.b, s.done && s.winner === s.b));
  return card;
}

/** 桌面端：把每张卡放进 4 行网格。首轮一人一行，半决赛跨两行，决赛跨四行。 */
function placeCard(card, round, index) {
  card.style.setProperty('--br-col', String(round + 1));
  if (round === 0) card.style.setProperty('--br-row', String(index + 2));
  else if (round === 1) card.style.setProperty('--br-row', `${2 + index * 2} / span 2`);
  else card.style.setProperty('--br-row', '2 / span 4');
}

function watchBracket(grid) {
  const draw = () => drawBracketLines(grid);
  // 老浏览器 / 无头环境没有 ResizeObserver：连线只是锦上添花，不该让整个对阵页崩掉
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(draw) : null;
  if (ro) ro.observe(grid);
  requestAnimationFrame(draw);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw).catch(() => {});
  return ro;
}

/** 真正的树：两张卡的右缘 → 同一根竖线 → 下一轮卡左缘的中点。 */
function drawBracketLines(grid) {
  const old = grid.querySelector('.br-lines');
  if (old) old.remove();
  const rect = grid.getBoundingClientRect();
  if (rect.width < 901) return; // 手机端不画连线

  const cols = [...grid.querySelectorAll('.br-col')];
  const cards = cols.map((col) => [...col.querySelectorAll('.series')]);
  const segments = [];

  for (let r = 0; r < cards.length - 1; r += 1) {
    for (let i = 0; i < cards[r + 1].length; i += 1) {
      const a = cards[r][i * 2];
      const b = cards[r][i * 2 + 1];
      const n = cards[r + 1][i];
      if (!a || !b || !n) continue;

      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      const nr = n.getBoundingClientRect();
      const ax = ar.right - rect.left;
      const ay = ar.top - rect.top + ar.height / 2;
      const bx = br.right - rect.left;
      const by = br.top - rect.top + br.height / 2;
      const nx = nr.left - rect.left;
      const ny = nr.top - rect.top + nr.height / 2;
      const busX = ax + (nx - ax) / 2;
      const midY = (ay + by) / 2;

      segments.push(`M ${ax} ${ay} H ${busX}`);
      segments.push(`M ${bx} ${by} H ${busX}`);
      segments.push(`M ${busX} ${ay} V ${by}`);
      // 正常网格下 ny 正好等于 midY；留一手，布局偏了也能接上
      if (Math.abs(ny - midY) > 0.6) segments.push(`M ${busX} ${midY} V ${ny}`);
      segments.push(`M ${busX} ${ny} H ${nx}`);
    }
  }
  if (!segments.length) return;

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'br-lines');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', segments.join(' '));
  svg.append(path);
  grid.append(svg);
}

/** 季后赛沿用常规赛的伤兵选择；默认休养，主动选择后两种模拟入口都读取此标记。 */
export function playoffInjuryPanel(run, onChange) {
  const hurt = (run.roster || []).filter(p => p.injury > 0);
  if (!hurt.length) return null;
  const box = el('div.se-hurt');
  const head = el('div.sh-head');
  const shortage = Math.max(0, 5 - (run.roster || []).filter(p => !isResting(p)).length);
  head.append(el('i', { text: '伤兵' }), el('b', { text: `${hurt.length} 人` }),
    el('span', { text: '带伤上＝出场按 82% 能力打、伤停 +1；休养＝不出场、伤停 -1。' }));
  if (shortage) head.append(el('b', { text: `可出场不足五人，至少 ${shortage} 名伤员只能应急上场（伤停 +1）。` }));
  box.append(head);
  for (const p of hurt) {
    const row = el('div.sh-row');
    row.append(el('span.sh-name', { text: `${posLabel(p)} ${playerName(p)}` }),
      el('span.sh-meta', { text: `伤停 ${p.injury} 场` }));
    const select = playHurt => {
      const old = p.playHurt;
      p.playHurt = playHurt;
      if (!saveState(run)) {
        p.playHurt = old;
        toast('伤病选择未保存，请先解决存档问题', 'bad');
        return;
      }
      onChange();
    };
    const playBtn = el('button.btn.btn-sm' + (p.playHurt ? '.btn-primary' : '.btn-ghost'), { text: '带伤上' });
    const restBtn = el('button.btn.btn-sm' + (p.playHurt ? '.btn-ghost' : '.btn-primary'), { text: '休养' });
    playBtn.onclick = () => select(true);
    restBtn.onclick = () => select(false);
    row.append(playBtn, restBtn);
    box.append(row);
  }
  return box;
}

function actionCard(run, info, host, app) {
  const card = el('div.po-action');
  const oppTeam = findTeam(info.oppId);
  const profile = teamProfile(run);

  const line = el('div.poa-line');
  line.append(el('span.poa-round', { text: `${info.roundName} 第 ${info.gameNo} 场` }));
  line.append(el('b', { text: `我们 ${info.myW} - ${info.oppW} ${oppTeam.name}` }));
  line.append(el('span.poa-home', { text: info.home ? '主场' : '客场' }));
  card.append(line);

  const sub = el('p.poa-sub');
  const format = info.bestOf >= 7 ? '七战四胜 · 主场 2-2-1-1-1' : '五战三胜 · 主场 2-2-1';
  sub.innerHTML = `${format}。再赢 <b>${info.needs - info.myW}</b> 场就能过关。纸面实力 ${Math.round(profile.overall)}，对面联盟评级 ${Math.round((oppTeam.off + oppTeam.def) / 2)}。`;
  card.append(sub);
  const memory = seriesMemory(run, info, oppTeam.name);
  if (memory) card.append(el('p.poa-sub.poa-memory', { text: `教练提醒：${memory.text}` }));
  // 没有上场材料只能不显示提醒，不能拿走首场的部署选择。
  const deployment = el('select', { 'aria-label': '本场赛前部署' });
  deployment.append(el('option', { value: '', text: '不预设部署' }));
  for (const p of PLANS) {
    deployment.append(el('option', { value: p.id, text: p.id === memory?.planId ? `沿用：${p.name}` : p.name }));
  }
  deployment.value = savedPlayoffPlan(run, info) || '';
  const prepSeason = run.seasonNo;
  deployment.onchange = () => {
    if (app.state !== run || app.screen !== 'bracket' || run.seasonNo !== prepSeason || !run.bracket || run.phase === 'result') return;
    const now = currentSeries(run);
    if (!now || now.series !== info.series || now.gameNo !== info.gameNo || now.roundIndex !== info.roundIndex) return;
    const next = playoffPrepFor(run, info, deployment.value);
    const previous = run.playoffPrep;
    if (next) run.playoffPrep = next;
    else delete run.playoffPrep;
    if (!saveState(run)) {
      if (previous) run.playoffPrep = previous;
      else delete run.playoffPrep;
      deployment.value = savedPlayoffPlan(run, info) || '';
      toast('本场部署未保存，请先解决存档问题', 'bad');
    }
  };
  const label = el('label.poa-deployment');
  label.append(el('span', { text: '本场部署' }), deployment);
  card.append(label);
  const injuries = playoffInjuryPanel(run, () => paint(host, app));
  if (injuries) card.append(injuries);

  const actions = el('div.poa-actions');
  const play = el('button.btn.btn-primary.btn-xl', { html: `打第 ${info.gameNo} 场 <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5l9 7-9 7z" fill="currentColor"/></svg>` });
  play.onclick = () => app.go('game', { playoff: true, seriesPlanId: deployment.value || null });
  actions.append(play);

  const quick = el('button.btn.btn-outline', { text: '模拟这一场' });
  quick.onclick = async () => {
    // 连点两下别把同一场算两次
    if (quick.disabled) return;
    quick.disabled = true;
    const g = quickPlayoffGame(run, oppTeam, info, profile, deployment.value);
    const won = winner(g) === 'us';
    const summary = settlePlayoffFinal(run, g, info);
    if (!summary) { render(host, app); return; }
    const saved = saveState(run);
    let displayed = false;
    const done = () => {
      if (displayed || app.state !== run || app.screen !== 'bracket') return;
      displayed = true;
      toast(`${won ? '赢' : '输'}了 ${g.score.us}-${g.score.them}`, won ? 'good' : 'bad');
      if (summary.hurt) toast(`${summary.hurt.cn} 伤停 ${summary.hurt.injury} 场`, 'bad');
      // 走 render 接续已存好的对阵/结果及晋级奖励。
      render(host, app);
    };
    if (!saved) { afterDurableSave(run, done); return; }
    // 成绩已保存，下面只负责集锦、末球和后续导航。
    const afterHighlight = async () => {
      await replayFinalShot(g, run, oppTeam);
      done();
    };
    const hl = showHighlights(g, run, oppTeam, {
      onFinish: () => {
        if (hl) hl.close();
        afterHighlight();
      },
      onClose: () => { done(); },
    });
    if (!hl) afterHighlight();
  };
  actions.append(quick);
  card.append(actions);
  return card;
}

export { simOthers };
