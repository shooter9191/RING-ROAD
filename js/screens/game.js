// 比赛界面：分节推进 + 节间决策 + 最后三分钟的临场选择。
import { el, toast, modal, sleep, rng } from '../ui/dom.js';
import { appBar } from '../ui/chrome.js';
import { findTeam } from '../data/teams.js';
import { POOL } from '../data/players.js';
import { teamProfile } from '../sim/ratings.js';
import { saveState, finalizeRegular, accumulateBox, accumulateTeam, oppSeed } from '../state.js';
import { activePool, refreshLineup, prepareGameLineup, rollInjury, tickInjuries, recordMatchup } from '../dynasty.js';
import { submitRecord } from '../ui/online.js';
import { teamLabel } from '../ui/player.js';
import { PLAN_BY_ID } from '../data/scouting.js';
import { currentSeries, recordPlayoffGame, advanceRound } from './bracket.js';
import { Sfx } from '../ui/audio.js';
import { createCourt } from '../ui/court.js';
import { playPixelMoment, pixelEnabled } from '../ui/pixel-cutin.js';
import {
  createGame, simulate, nextQuarter, substitute, autoSubs, timeout as callTimeout,
  setTactic, clockText, boxRows, winner, OFF_TACTICS, DEF_TACTICS, onCourtOf, makeOpponent, MATRIX,
  teamFromSnapshot, CLUTCH_PLAYS,
} from '../sim/engine.js';

let ctx = null;

export function render(host, app, payload = {}) {
  const run = app.state;
  if (!run) { app.go('title'); return; }

  // 挑战王朝：拿别人的最强阵容打一场表演赛
  if (payload.exhibition) return startExhibition(host, app, run, payload.exhibition);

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
  } else if (!sched) {
    app.go('season');
    return;
  }

  // 伤病倒计时 + 伤员自动换下（没人替只能带伤上）——必须先跑，纸面要按换完的阵容算
  const injuryInfo = payload.playoff ? null : prepareGameLineup(run);
  const profile = teamProfile(run);
  const opp = makeOpponent(team, activePool(run), oppSeed(run, gIdx, !!payload.playoff));
  const plan = payload.playoff ? null : (PLAN_BY_ID[run.season.games[gIdx]?.plan] || null);
  // 背靠背：开局体力 -12%
  const fatigue = payload.playoff ? 0 : (sched.b2b ? 0.12 : 0);
  const game = createGame({ run, profile, opponent: opp, home, seed: (run.seed + gIdx * 8191) >>> 0, plan, fatigue });
  ctx = { host, app, run, profile, sched, gIdx, team, game, busy: false, done: false, logs: [], poInfo };
  window.__GAME__ = game;

  host.innerHTML = '';
  host.append(appBar(run, {
    step: (sched.home ? '主场' : '客场') + (plan ? ` · ${plan.name}` : ''),
    right: [{ label: '战术板', onClick: () => tacticalBoard() }],
    onExit: () => {
      modal({
        title: '要退出这场吗？',
        body: '<p>这场会重打。已经打完的场次不受影响。</p>',
        actions: [
          { label: '继续比赛' },
          { label: '退出', kind: 'btn-danger', onClick: () => app.go('season') },
        ],
      });
    },
  }));
  paintShell(ctx);
  if (injuryInfo && injuryInfo.subs.length) {
    toast(`${injuryInfo.subs.map((s) => `${s.out} 伤停，${s.in} 顶上`).join('；')}`, '');
  }
  playBlock(ctx, { first: true });
  // 调试用：?clutch=1 直接把比赛推到关键两分钟，方便验证面板
  if (new URLSearchParams(location.search).get('clutch') === '1') {
    setTimeout(() => {
      if (!ctx || ctx.done) return;
      const g = ctx.game;
      g.q = 4;
      g.clock = 179;
      g.score = { us: 96, them: 94 };
      g.stage = 'clutch';
      showClutch(ctx);
    }, 700);
  }
}

/* 表演赛：挑战王朝 */
function startExhibition(host, app, run, entry) {
  const lineup = entry.myLineup || null;
  const base = lineup && lineup.players && lineup.players.length >= 5 ? tempRunFromLineup(run, lineup) : run;
  if (!(base.roster || []).length) { app.go('challenge'); return; }
  const profile = teamProfile(base);
  const opp = teamFromSnapshot(entry);
  const seed = (run.seed ^ hashStr(entry.id || entry.name || 'x')) >>> 0;
  const game = createGame({ run: base, profile, opponent: opp, home: true, seed });
  ctx = {
    host, app, run: base, profile, sched: { home: true, exhibition: true },
    gIdx: -1, team: opp, game, busy: false, done: false, logs: [], poInfo: null,
    exhibition: entry, lineName: lineup ? lineup.name : '当前阵容',
  };
  host.innerHTML = '';
  host.append(appBar(base, {
    step: `表演赛 · 挑战 ${opp.name}`,
    right: [{ label: '战术板', onClick: () => tacticalBoard() }],
    onExit: () => {
      modal({
        title: '要离开这场挑战吗？',
        body: '<p>表演赛不计入赛季战绩，退出没有损失。</p>',
        actions: [
          { label: '继续比赛' },
          { label: '退出', kind: 'btn-danger', onClick: () => app.go('challenge') },
        ],
      });
    },
  }));
  paintShell(ctx);
  playBlock(ctx, { first: true });
}

/** 用某个历史阵容打表演赛：造一个临时 run，不动真存档 */
function tempRunFromLineup(run, lineup) {
  const players = lineup.players.map((p, i) => ({
    ...p,
    r: { ...p.r },
    id: p.id || `snap${i}`,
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
  refreshLineup(temp);
  return temp;
}

function hashStr(s) {  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function makeOpponentFor(team, gIdx, run) {
  return makeOpponent(team, activePool(run), (run.seed ^ (gIdx * 2654435761)) >>> 0);
}
void makeOpponentFor;

/* ---------------------------------------------------------------- 骨架 */

function paintShell(c) {
  const { host, game, run, team, sched } = c;
  const wrap = el('div.gamewrap');

  // 记分牌
  const board = el('div.scoreboard');
  board.id = 'sb';

  const usBadge = el('div.sb-team.us');
  usBadge.style.setProperty('--c', run.team.palette.primary);
  const ub = el('div.sb-badge');
  ub.style.setProperty('--c', run.team.palette.primary);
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
  cpHead.append(el('span.cp-note', { id: 'cpNote' }));
  cpHead.append(el('span.cp-spacer'));
  const legend = el('div.cp-legend');
  legend.style.setProperty('--us', run.team.palette.primary);
  legend.style.setProperty('--them', team.color);
  legend.innerHTML = '<span class="u"><i></i>我们</span><span class="t"><i></i>对手</span>';
  cpHead.append(legend);
  const courtHost = el('div');
  const benchRow = el('div.cp-bench', { id: 'cpBench' });
  courtPanel.append(cpHead, courtHost, benchRow);
  c.court = createCourt(courtHost);
  c.court.setColors(run.team.palette.primary, team.color || '#888', run.team.abbr);
  window.__COURT__ = c.court; // 调试用：控制台里可以直接戳球场

  // 实时战报
  const feed = el('div.feed', { id: 'feed' });

  const midGrid = el('div.game-mid');
  midGrid.append(courtPanel, feed);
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
  const qs = document.getElementById('qstrip');
  if (qs) {
    qs.innerHTML = '';
    g.quarters.forEach((q, i) => {
      qs.append(el('span', { html: `<em>Q${i + 1}</em>${q.us}<i>-</i>${q.them}` }));
    });
    if (g.stage !== 'final') {
      const curNo = Math.min(4, g.quarters.length + 1);
      qs.append(el('span.now', { html: `<em>Q${curNo}</em>${g.cur.us}<i>-</i>${g.cur.them}` }));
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
  const ourTurn = c.court ? c.court.state.attackRight : true;

  const poss = document.getElementById('cpPoss');
  if (poss) poss.textContent = ourTurn ? '我方进攻' : '对手进攻';

  // 跑不动了就提示换人
  const note = document.getElementById('cpNote');
  if (note) {
    const tired = us.filter((p) => g.state[p.id].stamina < 0.55);
    note.innerHTML = tired.length
      ? `⚠ <b>${tired.map((p) => p.cn).slice(0, 2).join('、')}</b> 体力见底，节间考虑换人`
      : '';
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
      pill.append(el('span', { text: p.pos }));
      pill.append(el('b', { text: p.cn }));
      pill.append(el('em', { text: `${Math.round(st.stamina * 100)}%` }));
      bench.append(pill);
    }
    bench.append(el('span.cp-spacer'));
    bench.append(el('span', { text: `暂停 ${g.timeouts.us}` }));
  }
}

function pushFeed(c, lines) {
  const feed = document.getElementById('feed');
  if (!feed) return;
  for (const line of lines) {
    feed.prepend(el('div.feed-line', { html: line }));
  }
  while (feed.children.length > 7) feed.lastElementChild.remove();
}

/** 把这一段里最后两次出手在球场上演一遍 */
function playCourtEvents(c, evs) {
  // 记住每一方最后一个运动战进球：终场如果是 3 分以内的胜局，用它做像素关键镜头
  for (const e of evs) {
    if (e && e.kind === 'make' && e.side) {
      c.lastMadeBySide = c.lastMadeBySide || {};
      c.lastMadeBySide[e.side] = e;
    }
  }
  if (!c.court) return;
  const shots = evs.filter((e) => (e.kind === 'make' || e.kind === 'miss') && e.by).slice(-2);
  shots.forEach((s, i) => {
    setTimeout(() => {
      c.court.shoot({ side: s.side, by: s.by, made: s.kind === 'make', pts: s.pts || 2 });
    }, i * 420);
  });
}

/** 最后两分钟：反超/追平的球，切一个短像素镜头 */
async function maybeClutchPixel(c, evs, before) {
  const g = c.game;
  if (!pixelEnabled()) return;
  if ((c.clutchPixels || 0) >= 2) return;
  if (g.stage === 'final') return; // 终场交给 showFinal 统一演
  if (g.q < 4 || g.clock > 180) return;
  const beforeDiff = before.us - before.them;
  const afterDiff = g.score.us - g.score.them;
  if (Math.abs(afterDiff) > 3) return;
  const leadBefore = Math.sign(beforeDiff);
  const leadAfter = Math.sign(afterDiff);
  const changed = leadAfter !== leadBefore;
  const close = Math.abs(afterDiff) <= 2;
  if (!changed && !close) return;

  const side = afterDiff > beforeDiff ? 'us' : 'them';
  const shot = [...evs].reverse().find((e) => e.kind === 'make' && e.side === side);
  if (!shot) return;
  const p = g.rosters[side].find((x) => x.id === shot.by);
  if (!p) return;

  c.clutchPixels = (c.clutchPixels || 0) + 1;
  const label = afterDiff === 0
    ? '追平'
    : changed
      ? (side === 'us' ? '反超' : '被反超')
      : (side === 'us' ? '关键球' : '对手关键球');
  const usColor = (c.run.team && c.run.team.palette && c.run.team.palette.primary) || '#f2b23c';
  const usDark = (c.run.team && c.run.team.palette && c.run.team.palette.dark) || '#8c5a1f';
  const oppColor = (c.team && c.team.color) || '#3d6fb5';
  const oppDark = '#1f3d69';
  try {
    await playPixelMoment({
      playerName: p.cn,
      num: p.num,
      label,
      points: shot.pts || 2,
      usAbbr: (c.run.team && c.run.team.abbr) || 'MAM',
      themAbbr: (c.team && c.team.abbr) || (g.oppName || 'OPP').slice(0, 3),
      usScore: g.score.us,
      themScore: g.score.them,
      color: side === 'us' ? usColor : oppColor,
      dark: side === 'us' ? usDark : oppDark,
      oppColor: side === 'us' ? oppColor : usColor,
      oppDark: side === 'us' ? oppDark : usDark,
      duration: 1600,
      kicker: 'CLUTCH · 关键球',
    });
  } catch (e) { /* 演出失败不要挡比赛 */ }
}

/* ---------------------------------------------------------------- 推进 */

async function playBlock(c, { first = false } = {}) {
  if (c.busy) return;
  c.busy = true;
  const g = c.game;
  const panel = document.getElementById('gamePanel');
  panel.innerHTML = '';

  // 一节拆成几段，让比分滚动起来
  const targets = g.clock > 200 ? [Math.max(0, g.clock - 170), Math.max(0, g.clock - 340), Math.max(0, g.clock - 500), 0] : [0];
  for (const t of targets) {
    if (g.stage === 'clutch' || g.stage === 'final') break;
    const before = { us: g.score.us, them: g.score.them };
    const evs = simulate(g, { untilClock: t === 0 ? null : t, stopAtClutch: true });
    updateBoard(c);
    updateLineups(c);
    pushFeed(c, evs.filter((e) => e.text).map((e) => colorize(e)));
    playCourtEvents(c, evs);
    // 声音只挑关键的：三分进、被追分、大比分
    const made = evs.filter((e) => e.kind === 'make');
    const ours = made.filter((e) => e.side === 'us');
    const threes = ours.filter((e) => e.pts >= 3);
    if (g.score.us > before.us) Sfx.swish(0.35 + Math.min(0.4, (g.score.us - before.us) / 12));
    if (threes.length) Sfx.crowd(0.5 + Math.min(0.4, threes.length * 0.2));
    else if (g.score.them - before.them >= 6) Sfx.crowd(0.3, 0.8);
    await sleep(first ? 120 : 200);
    if (g.stage === 'clutch' || g.stage === 'final') break;
    if (g.clock <= 0) break;
  }

  c.busy = false;
  updateBoard(c);
  updateLineups(c);

  if (g.stage === 'break') return showBreak(c);
  if (g.stage === 'clutch') return showClutch(c);
  if (g.stage === 'final') return showFinal(c);
  // 没到停顿点：继续
  if (g.clock > 0) return playBlock(c);
}

function colorize(e) {
  const cls = e.side === 'us' ? 'us' : 'them';
  const pts = e.pts ? `<b>+${e.pts}</b>` : '';
  return `<i class="${cls}"></i>${e.text}${pts}`;
}

/* ---------------------------------------------------------------- 节间 */

function showBreak(c) {
  const g = c.game;
  Sfx.buzzer();
  const panel = document.getElementById('gamePanel');
  panel.innerHTML = '';
  panel.classList.add('is-open');
  // 底部抽屉会盖住球场：给页面留出抽屉的高度，并把球场顶到屏幕上方
  document.body.classList.add('panel-open');
  requestAnimationFrame(() => {
    const court = document.querySelector('.court-panel');
    if (court) court.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });

  const card = el('div.panel-card');
  const head = el('div.pc-title');
  head.append(el('h3', { text: `第 ${g.q} 节结束` }));
  head.append(el('span', { text: `${g.score.us} - ${g.score.them}` }));
  card.append(head);

  const diff = g.score.us - g.score.them;
  const leftQ = Math.max(0, 4 - g.q);
  card.append(el('p.pc-sub', {
    html: diff > 0
      ? `领先 <b>${diff}</b> 分，还剩 ${leftQ} 节。别把节奏交回去。`
      : diff < 0
        ? `落后 <b>${-diff}</b> 分，还剩 ${leftQ} 节。`
        : `打平，还剩 ${leftQ} 节。这一节的选择决定后面。`,
  }));

  card.append(tacticPicker(c, 'off'));
  card.append(tacticPicker(c, 'def'));

  // 对面这节在打什么、用什么能压住——把博弈摆到台面上
  const theirOff = OFF_TACTICS.find((t) => t.id === g.tactics.them.off);
  const theirDef = DEF_TACTICS.find((t) => t.id === g.tactics.them.def);
  let bestOff = null;
  for (const o of OFF_TACTICS) {
    const v = MATRIX[o.id]?.[g.tactics.them.def] ?? 1;
    if (!bestOff || v > bestOff.v) bestOff = { v, name: o.name };
  }
  const intel = el('div.break-intel');
  intel.innerHTML = `对面在打 <b>${theirOff ? theirOff.name : '—'}</b>，防 <b>${theirDef ? theirDef.name : '人盯人'}</b>　<span class="bi-tip">用「${bestOff.name}」能压住（+${Math.round((bestOff.v - 1) * 100)}%）</span>`;
  card.append(intel);

  // 这一节主打谁：只倾斜球权，不加命中——喂给手热的人是赚，喂错是亏
  let picked = null;
  const focus = el('div.focus-row');
  focus.append(el('span.focus-label', { text: '这一节主打' }));
  const onCourt = onCourtOf(g, 'us').slice().sort((a, b) => {
    const ha = g.state[a.id].hot, hb = g.state[b.id].hot;
    return hb - ha || b.r.off - a.r.off;
  }).slice(0, 3);
  for (const p of onCourt) {
    const hot = g.state[p.id].hot;
    const chip = el('button.focus-chip');
    chip.append(el('b', { text: p.cn }));
    chip.append(el('span', { text: hot >= 0.35 ? '🔥 手热' : hot <= -0.35 ? '❄ 手冷' : `火力 ${Math.round(p.r.off)}` }));
    chip.onclick = () => {
      picked = picked === p.id ? null : p.id;
      focus.querySelectorAll('.focus-chip').forEach((x) => x.classList.toggle('is-on', x === chip && !!picked));
    };
    focus.append(chip);
  }
  card.append(focus);

  const actions = el('div.pc-actions');
  const to = el('button.btn.btn-outline', { html: `叫暂停 <span class="sub">剩 ${g.timeouts.us}</span>` });
  to.disabled = g.timeouts.us <= 0;
  to.onclick = () => {
    if (callTimeout(g, 'us')) {
      Sfx.whistle();
      updateBoard(c);
      toast('暂停。稳一下节奏。', 'good');
      to.disabled = true;
      to.innerHTML = `暂停已用 <span class="sub">剩 ${g.timeouts.us}</span>`;
    }
  };
  const subs = el('button.btn.btn-outline', { text: '调整轮换' });
  subs.onclick = () => openSubs(c);

  const next = el('button.btn.btn-primary.btn-xl', {
    text: g.q >= 4 ? '打完最后十二分钟' : `开始第 ${g.q + 1} 节`,
  });
  next.onclick = () => {
    panel.classList.remove('is-open');
    panel.innerHTML = '';
    document.body.classList.remove('panel-open');
    nextQuarter(g);
    // nextQuarter 会把 focus 清掉，所以在这之后再设定
    if (picked) g.focus = picked;
    // 对手也会调整
    aiOpponentTactic(g);
    playBlock(c);
  };
  actions.append(to, subs, next);
  card.append(actions);
  panel.append(card);
}

function tacticPicker(c, kind) {
  const g = c.game;
  const list = kind === 'off' ? OFF_TACTICS : DEF_TACTICS;
  const wrap = el('div.tac-picker');
  wrap.append(el('span.tp-label', { text: kind === 'off' ? '进攻' : '防守' }));
  const row = el('div.tp-row');
  for (const t of list) {
    const on = g.tactics.us[kind] === t.id;
    const b = el('button.tp' + (on ? '.is-on' : ''), { title: t.desc });
    b.append(el('b', { text: t.name }));
    b.onclick = () => {
      setTactic(g, 'us', kind, t.id);
      row.querySelectorAll('.tp').forEach((x) => x.classList.remove('is-on'));
      b.classList.add('is-on');
    };
    row.append(b);
  }
  wrap.append(row);
  return wrap;
}

/** 对手的临场调整：从比赛种子派生 rng，同一场重开不会变卦 */
function aiOpponentTactic(g) {
  const pool = ['balanced', 'three', 'paint', 'fast', 'iso'];
  const defs = ['man', 'zone', 'double', 'switch', 'press'];
  const r = rng((g.seed ^ (g.q * 104729) ^ (g.score.us * 31 + g.score.them)) >>> 0);
  g.tactics.them.off = pool[Math.floor(r() * pool.length)];
  g.tactics.them.def = defs[Math.floor(r() * defs.length)];
  if (g.score.them < g.score.us) g.tactics.them.def = 'press';
}

/* ---------------------------------------------------------------- 最后三分钟 */

function showClutch(c) {
  const g = c.game;
  Sfx.heartbeat();
  const panel = document.getElementById('gamePanel');
  panel.innerHTML = '';
  panel.classList.add('is-open');
  document.body.classList.add('panel-open');

  const diff = g.score.us - g.score.them;
  const card = el('div.panel-card.clutch');
  const head = el('div.pc-title');
  head.append(el('h3', { text: `最后 ${clockText(g.clock)}` }));
  head.append(el('span', { text: `${g.score.us} - ${g.score.them}` }));
  card.append(head);
  card.append(el('p.pc-sub', { text: diff > 0 ? '守住这两个回合，就够了。' : diff < 0 ? '还差一点。现在每一个球都得有答案。' : '一球定生死的时候。' }));
  card.append(el('p.px-hint', { text: '像素镜头已待命：这轮的反超 / 追平会切回放' }));

  // 对面的布置是明牌：读对了才有便宜占
  const theirDef = DEF_TACTICS.find((t) => t.id === g.tactics.them.def);
  const tendency = {
    double: '他们要夹击你的持球人',
    zone: '他们缩在联防里',
    press: '他们要全场紧逼',
    switch: '他们换防，不给你错位',
    man: '他们人盯人，不协防',
  }[g.tactics.them.def] || '他们在人盯人';
  const intel = el('div.clutch-intel');
  intel.append(el('span', { text: '对面' }));
  intel.append(el('b', { text: theirDef ? theirDef.name : '人盯人' }));
  intel.append(el('em', { text: tendency }));
  card.append(intel);

  // 挑打法：每种打法对他们现在这套防守的加成，直接写在卡上
  let picked = null;
  const row = el('div.clutch-row');
  for (const plan of CLUTCH_PLAYS) {
    const mod = plan.mods[g.tactics.them.def] ?? 1;
    const b = el('button.clutch-card');
    const top = el('div.cc-top');
    top.append(el('b', { text: plan.name }));
    const pct = el('em.cc-pct' + (mod > 1.02 ? '.good' : mod < 0.98 ? '.bad' : ''));
    pct.textContent = `${mod > 1 ? '+' : ''}${Math.round((mod - 1) * 100)}%`;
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
  }
  for (const p of onCourt) {
    const chip = el('button.cs-chip');
    chip.dataset.id = p.id;
    chip.append(el('b', { text: p.cn }));
    chip.append(el('span', { text: `关键 ${Math.round(p.r.clutch)} · 火力 ${Math.round(p.r.off)}` }));
    chip.onclick = () => { shooterId = p.id; paintShooters(); };
    shooters.append(chip);
  }
  card.append(shooters);

  const start = el('button.btn.btn-primary.btn-xl', { text: '开始最后两分钟' });
  start.disabled = true;
  const foot = el('p.pc-foot', { text: '先挑一种打法。' });
  const sync = () => {
    start.disabled = !picked;
    foot.textContent = picked
      ? `${picked.name} 打 ${theirDef ? theirDef.name : '人盯人'}：${picked.mods[g.tactics.them.def] > 1.02 ? '对上了' : picked.mods[g.tactics.them.def] < 0.98 ? '被克制了' : '差不多'}。交给 ${onCourt.find((p) => p.id === shooterId)?.cn || '核心'}。`
      : '先挑一种打法。';
  };
  start.onclick = () => {
    if (!picked) return;
    g.clutch = { play: picked.id, shooterId, tempo: picked.tempo };
    g.tactics.us.off = picked.id === 'three' ? 'three' : picked.id === 'paint' ? 'paint' : 'iso';
    const r = rng((g.seed ^ 0x2f6b1a3d ^ Math.round(g.clock * 13)) >>> 0);
    const themOff = ['three', 'iso', 'paint'];
    g.tactics.them.off = themOff[Math.floor(r() * themOff.length)];
    runClutch(c, card);
  };
  const acts = el('div.clutch-actions');
  acts.append(start);
  card.append(acts);
  card.append(foot);
  // 初始化：默认选中第一种，并且同步一次状态
  picked = CLUTCH_PLAYS[0];
  row.children[0]?.classList.add('is-on');
  paintShooters();
  sync();
  panel.append(card);
}

async function runClutch(c, card) {
  const g = c.game;
  card.querySelector('.clutch-row')?.remove();
  card.append(el('p.pc-sub', { text: '打最后这几分钟……' }));
  g.stage = 'playing';
  const panel = document.getElementById('gamePanel');

  const steps = g.clock > 90 ? [90, 30, 0] : [30, 0];
  for (const t of steps) {
    if (g.stage === 'final') break;
    const before = { us: g.score.us, them: g.score.them };
    const evs = simulate(g, { untilClock: t === 0 ? null : Math.max(t, 0), stopAtClutch: false });
    updateBoard(c);
    updateLineups(c);
    pushFeed(c, evs.filter((e) => e.text).map(colorize));
    playCourtEvents(c, evs);
    await maybeClutchPixel(c, evs, before);
    await sleep(420);
  }
  // 加时
  let guard = 0;
  while (g.stage !== 'final' && guard++ < 6) {
    if (g.stage === 'break') { nextQuarter(g); }
    simulate(g, { stopAtClutch: false });
    if (g.stage === 'break') nextQuarter(g);
    updateBoard(c);
  }
  panel.classList.remove('is-open');
  panel.innerHTML = '';
  document.body.classList.remove('panel-open');
  updateBoard(c);
  if (g.stage === 'final') await showFinal(c);
  else playBlock(c);
}

/* ---------------------------------------------------------------- 换人 */

function openSubs(c) {
  const g = c.game;
  const box = el('div.subs');
  const hint = el('p.pc-foot', { text: '先点场上一个人，再点板凳上的替补。换完不用关窗口，可以接着换。' });
  box.append(hint);
  const grid = el('div.subs-grid');
  box.append(grid);

  let outId = null;

  function renderLists() {
    grid.innerHTML = '';
    const onCourt = onCourtOf(g, 'us');
    const bench = g.rosters.us.filter((p) => !g.onCourt.us.includes(p.id));

    const left = el('div.subs-col');
    left.append(el('h4', { text: '场上' }));
    for (const p of onCourt) {
      const st = g.state[p.id];
      const row = el('button.sub-row' + (outId === p.id ? '.is-pick' : ''));
      row.append(el('span.sr-pos', { text: p.pos }));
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
      const row = el('button.sub-row');
      row.append(el('span.sr-pos', { text: p.pos }));
      row.append(el('b', { text: p.cn }));
      row.append(el('span.sr-st', { text: `${Math.round(st.stamina * 100)}%` }));
      row.onclick = () => {
        if (!outId) { toast('先点一个场上球员', 'bad'); return; }
        substitute(g, 'us', outId, p.id);
        updateLineups(c);
        toast(`${p.cn} 上场`, 'good');
        outId = null;
        renderLists();
      };
      right.append(row);
    }

    grid.append(left, right);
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
    toast(n ? `换下 ${n} 人` : '还没人累到需要换', n ? 'good' : '');
  };

  renderLists();
  modal({ title: '调整轮换', body: box, actions: [{ label: '完成', kind: 'btn-primary' }] });
  // 把自动轮换按钮放到标题旁边
  document.querySelector('.modal .modal-actions')?.prepend(auto);
}

/* ---------------------------------------------------------------- 终场 */

async function showFinal(c) {
  const g = c.game;
  const won = winner(g) === 'us';
  const diff = g.score.us - g.score.them;

  const side = won ? 'us' : 'them';
  const shot = c.lastMadeBySide && c.lastMadeBySide[side];
  const p = shot && g.rosters[side].find((x) => x.id === shot.by);
  const usColor = (c.run.team && c.run.team.palette && c.run.team.palette.primary) || '#f2b23c';
  const usDark = (c.run.team && c.run.team.palette && c.run.team.palette.dark) || '#8c5a1f';
  const oppColor = (c.team && c.team.color) || '#3d6fb5';
  const oppDark = '#1f3d69';
  const pixelOpts = (label) => ({
    playerName: p.cn,
    num: p.num,
    label,
    points: shot.pts || 2,
    usAbbr: (c.run.team && c.run.team.abbr) || 'MAM',
    themAbbr: (c.team && c.team.abbr) || (g.oppName || 'OPP').slice(0, 3),
    usScore: g.score.us,
    themScore: g.score.them,
    color: side === 'us' ? usColor : oppColor,
    dark: side === 'us' ? usDark : oppDark,
    oppColor: side === 'us' ? oppColor : usColor,
    oppDark: side === 'us' ? oppDark : usDark,
  });

  // 3 分以内的胜负：自动切一个像素关键镜头，再出终场面板
  if (!c.pixelShown && pixelEnabled() && diff !== 0 && Math.abs(diff) <= 3 && shot && p) {
    c.pixelShown = true;
    const points = shot.pts || 2;
    const margin = Math.abs(diff);
    const label = won
      ? (diff <= 2 && points >= diff ? '绝杀' : '制胜一球')
      : (margin <= 2 && points >= margin ? '被绝杀' : '被制胜');
    try {
      await playPixelMoment(pixelOpts(label));
    } catch (e) { /* 演出失败不要挡终场 */ }
  }

  Sfx.horn();
  setTimeout(() => Sfx.crowd(1, 1.6), 300);
  const panel = document.getElementById('gamePanel');
  panel.innerHTML = '';
  panel.classList.add('is-open');
  document.body.classList.add('panel-open');

  const card = el('div.panel-card.final');
  const head = el('div.pc-title');
  head.append(el('h3', { text: won ? '赢了' : '输了' }));
  head.append(el('span', { text: `${g.score.us} - ${g.score.them}` }));
  card.append(head);
  card.append(el('p.pc-sub', {
    text: `${g.oppName}。${won ? '这一夜属于你。' : '下一次，把最后三分钟拿回来。'}`,
  }));

  const box = el('div.boxscore');
  const head2 = el('div.bs-row.bs-head');
  for (const t of ['球员', '分', '板', '助', '投篮']) head2.append(el('span', { text: t }));
  box.append(head2);
  for (const { p, b } of boxRows(g, 'us')) {
    const row = el('div.bs-row');
    row.append(el('span.bs-name', { text: p.cn }));
    row.append(el('span', { text: String(b.pts) }));
    row.append(el('span', { text: String(b.orb + b.drb) }));
    row.append(el('span', { text: String(b.ast) }));
    row.append(el('span', { text: `${b.fgm}/${b.fga}` }));
    box.append(row);
  }
  card.append(box);

  const actions = el('div.pc-actions');
  if (shot && p && pixelEnabled()) {
    const pxBtn = el('button.btn.btn-outline', { text: c.pixelShown ? '重看像素回放' : '看像素回放' });
    pxBtn.onclick = async () => {
      pxBtn.disabled = true;
      try {
        await playPixelMoment(pixelOpts('关键镜头'));
      } finally {
        pxBtn.disabled = false;
      }
    };
    actions.append(pxBtn);
  }
  const cont = el('button.btn.btn-primary.btn-xl', { text: '继续' });
  cont.onclick = () => {
    if (c.done) return;
    c.done = true;
    finishGame(c, won);
  };
  actions.append(cont);
  card.append(actions);
  panel.append(card);
}

function finishGame(c, won) {
  // 离开比赛界面：把抽屉占的版面和状态收干净
  document.body.classList.remove('panel-open');
  const { run } = c;
  const g = c.game;

  // 表演赛：不计入赛季战绩，也不进技术统计
  if (c.exhibition) {
    const margin = g.score.us - g.score.them;
    // 赢了就上传战绩：同一支王朝按分差排名
    if (won) {
      submitRecord({
        teamId: c.exhibition.id,
        teamName: c.exhibition.name,
        // 谁赢的：玩家名字 + 出战阵容，让大家看得见
        by: teamLabel(c.run) || '匿名玩家',
        lineName: c.lineName || '当前阵容',
        margin,
        us: g.score.us,
        them: g.score.them,
        paper: Math.round(c.profile.overall),
      });
    }
    modal({
      title: won ? '挑战成功' : '挑战失败',
      body: `<p>${won ? '你打赢了' : '你输给了'}「${c.exhibition.name || '挑战王朝'}」的最强赛季阵容。<br>
        比分 <b>${g.score.us} - ${g.score.them}</b>（${margin >= 0 ? '+' : ''}${margin}）${won ? '，战绩已记到它名下。' : '。'}<br>
        <span style="color:#949aa1">表演赛不计入赛季战绩。</span></p>`,
      actions: [{ label: '回挑战殿堂', kind: 'btn-primary', onClick: () => c.app.go('challenge') }],
      dismissible: false,
    });
    return;
  }

  // 本局数据：给成就判定用
  run.stats = run.stats || { wins: 0, losses: 0, bestScore: 0, comeback: false, sweep: false };
  if (won) run.stats.wins = (run.stats.wins || 0) + 1;
  else run.stats.losses = (run.stats.losses || 0) + 1;
  run.stats.bestScore = Math.max(run.stats.bestScore || 0, g.score.us);
  // 赛后：先结算伤停（轮休 -1 场 / 带伤上阵 +1 场），再判定有没有新伤（季后赛 4%）
  {
    const inj = tickInjuries(run);
    if (inj.healed.length) toast(`${inj.healed.map((p) => p.cn).join('、')} 伤愈复出`, 'good');
    if (inj.worse.length) toast(`${inj.worse.map((p) => p.cn).join('、')} 带伤硬扛，伤停又延长了一场`, 'bad');
    const hurt = rollInjury(run, (g.seed ^ (g.score.us * 31 + g.score.them * 17)) >>> 0, !!c.poInfo);
    if (hurt) toast(`${hurt.cn} 伤停 ${hurt.injury} 场`, 'bad');
  }
  // 技术统计进累计表（本队 + 对手）
  accumulateBox(run, g.box, g.rosters, g.oppName);
  accumulateTeam(run, g.score.us, g.score.them);
  // 交手记录：常规赛在这里记；季后赛统一由 recordPlayoffGame 记，免得重复
  if (!c.poInfo) recordMatchup(run, c.sched.oppId, c.team?.name, won);
  // 近 5 场状态条
  if (!c.poInfo) run.recent = (run.recent || []).concat({ seasonNo: run.seasonNo || 1, w: !!won }).slice(-5);
  if (won) {
    // 逆风局：按「累计分差」判断曾经落后多少，而不是单节
    let us = 0, them = 0, worst = 0;
    for (const q of g.quarters) {
      us += q.us;
      them += q.them;
      worst = Math.min(worst, us - them);
    }
    if (worst <= -12) run.stats.comeback = true;
  }

  // 季后赛：记账 → 晋级 / 出局
  if (c.poInfo) {
    const r = recordPlayoffGame(run, won);
    saveState(run);
    if (r.ended && !r.won) {
      run.phase = 'result';
      run.champion = false;
      run.eliminated = true;
      saveState(run);
      c.app.go('result');
      return;
    }
    if (r.ended && r.won) {
      const champ = advanceRound(run);
      if (champ) {
        run.phase = 'result';
        run.champion = true;
        saveState(run);
        c.app.go('result');
        return;
      }
      // 过了这一轮：去对阵页选晋级奖励、看下一轮对手
      c.app.go('bracket');
      return;
    }
    // 系列赛还没打完：直接开下一场，不用回对阵页再点一次
    const next = currentSeries(run);
    saveState(run);
    if (next) {
      const lead = next.myW > next.oppW ? '领先' : next.myW < next.oppW ? '落后' : '打平';
      toast(`系列赛 ${next.myW}-${next.oppW} ${lead} · 下一场第 ${next.gameNo} 场（${next.home ? '主场' : '客场'}）`, next.myW > next.oppW ? 'good' : 'bad');
    }
    c.app.go('game', { playoff: true });
    return;
  }

  c.sched.result = { us: g.score.us, them: g.score.them, win: won, quarters: g.quarters };
  if (c.gIdx === run.season.idx) {
    run.season.record[won ? 'w' : 'l']++;
    run.season.idx++;
  }
  saveState(run);
  if (run.season.idx >= run.season.games.length) finalizeRegular(run);
  if (run.phase === 'playoffs') c.app.go('bracket');
  else if (run.phase === 'result') c.app.go('result');
  else c.app.go('season');
}

/* ---------------------------------------------------------------- 杂项 */

function tacticalBoard() {
  if (!ctx) return;
  const g = ctx.game;
  const body = el('div.tac-board');

  const cur = el('div.tb-current');
  cur.innerHTML = `我方：<b>${OFF_TACTICS.find((t) => t.id === g.tactics.us.off)?.name}</b> / <b>${DEF_TACTICS.find((t) => t.id === g.tactics.us.def)?.name}</b>
    　对面：<b>${OFF_TACTICS.find((t) => t.id === g.tactics.them.off)?.name}</b>`;
  body.append(cur);

  // 克制表直接从引擎矩阵生成，避免文案和数值各说各话
  const table = el('table.tac-matrix');
  const hr = el('tr');
  hr.append(el('th', { text: '我方 \\ 对面防守' }));
  for (const d of DEF_TACTICS) hr.append(el('th', { text: d.name }));
  table.append(hr);
  let best = { v: 0, off: '', def: '' };
  for (const o of OFF_TACTICS) {
    const tr = el('tr');
    const th = el('th', { text: o.name });
    tr.append(th);
    for (const d of DEF_TACTICS) {
      const v = MATRIX[o.id]?.[d.id] ?? 1;
      const cell = el('td', { text: `${v > 1 ? '+' : ''}${Math.round((v - 1) * 100)}%` });
      if (v > 1.03) cell.classList.add('is-good');
      else if (v < 0.97) cell.classList.add('is-bad');
      if (v > best.v) best = { v, off: o.name, def: d.name };
      tr.append(cell);
    }
    table.append(tr);
  }
  body.append(table);
  body.append(el('p.pc-foot', {
    text: `绿色是对得上位（命中率最高 +${Math.round((best.v - 1) * 100)}%），红色是被吃。当前最好的一手：${best.off} 打 ${best.def}。`,
  }));
  modal({ title: '战术板', body, actions: [{ label: '关闭' }], wide: true });
}

function teamColorByPos(pos) {
  return { PG: '#3f7fd1', SG: '#c0563f', SF: '#c9a03c', PF: '#3f9a72', C: '#8a63c9' }[pos] || '#666';
}
