// 常规赛：10 场，赛程 + 排名 + 下一场对手 + 赛前侦察。点进去才是临场指挥。
import { el, toast, modal } from '../ui/dom.js';
import { appBar, money, sectionTitle } from '../ui/chrome.js';
import { findTeam } from '../data/teams.js';
import { teamProfile, overallOf } from '../sim/ratings.js';
import { simulateStandings, saveState, buildSchedule, finalizeRegular, accumulateBox, accumulateTeam, oppSeed } from '../state.js';
import { makeOpponent, winner, createGame, simulateFull } from '../sim/engine.js';
import { POOL } from '../data/players.js';
import { PLANS, PLAN_BY_ID, scoutReport, recommendPlan } from '../data/scouting.js';
import {
  DYNASTY_MAX_SEASONS, activePool, prepareGameLineup, rivalOf, recordMatchup, rollInjury, tickInjuries,
} from '../dynasty.js';
import { showHighlights } from '../ui/highlight.js';
import { playClutchShot } from '../ui/court-pixel.js';
import { STORIES, STORY_BY_ID, applyStoryEffect } from '../data/stories.js';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  if (run.phase === 'lineup' || run.phase === 'draft') { app.go(run.phase); return; }
  if (!run.season.games.length) buildSchedule(run);
  paint(host, app);
}

function paint(host, app) {
  const run = app.state;
  host.innerHTML = '';
  const tradeOpen = canTrade(run);
  maybeStory(run);
  host.append(appBar(run, {
    step: `常规赛 · 第 ${run.seasonNo || 1} / ${DYNASTY_MAX_SEASONS} 季`,
    right: [
      { label: `${run.season.record.w} 胜 ${run.season.record.l} 负` },
      { label: '阵容', onClick: () => app.go('lineup') },
      { label: '数据', onClick: () => app.go('stats') },
      tradeOpen ? { label: '交易 · 未使用', onClick: () => app.go('trade') } : null,
    ].filter(Boolean),
    onExit: () => { saveState(run); app.go('title'); },
  }));

  const profile = teamProfile(run);
  const wrap = el('div.season');

  // 左：赛程
  const left = el('div.se-main');
  const idx = run.season.idx;
  const next = run.season.games[idx];

  if (tradeOpen && !run.trades.announced) {
    run.trades.announced = true;
    saveState(run);
    toast('交易窗口开启：赛季中段，只有一次机会', 'good');
  }
  if (tradeOpen) left.append(tradeBanner(run, app));

  // 近 5 场状态条：连胜/连败一眼看出来
  const recent = (run.recent || []).slice(-5);
  if (recent.length) {
    const strip = el('div.se-form');
    strip.append(el('span.sf-label', { text: '近 5 场' }));
    for (const r of recent) strip.append(el('i' + (r.w ? '.w' : '.l'), { text: r.w ? '胜' : '负' }));
    const wins = recent.filter((r) => r.w).length;
    strip.append(el('b', { text: `${wins}-${recent.length - wins}` }));
    left.append(strip);
  }

  if (next) {
    if (run.storyPending) left.append(storyCard(run, host, app));
    left.append(nextCard(run, profile, next, host, app, idx));
  } else {
    left.append(finishedCard(run, host, app));
  }

  left.append(scheduleList(run, idx));
  wrap.append(left);

  // 右：排名
  wrap.append(standings(run, profile));
  host.append(wrap);
}

const STORY_GAMES = [1, 4, 7];

/** 在赛季中段冒一条故事；一季最多三次 */
function maybeStory(run) {
  const idx = run.season.idx;
  // 上一场的故事没选就往前走了：过期作废，别挂在新一场头上
  if (run.storyPending && run.storyPending.idx !== idx) {
    run.storyPending = null;
    saveState(run);
  }
  if (!STORY_GAMES.includes(idx)) return;
  if (run.storyPending) return;
  const key = `${run.seasonNo || 1}:${idx}`;
  if ((run.storyLog || []).some((s) => s.key === key)) return;
  const seed = ((run.seed || 1) ^ (idx * 2654435761) ^ ((run.seasonNo || 1) * 97)) >>> 0;
  const story = STORIES[seed % STORIES.length];
  run.storyPending = { key, id: story.id, idx, seasonNo: run.seasonNo || 1 };
  saveState(run);
}

function storyCard(run, host, app) {
  const pending = run.storyPending;
  const story = pending && STORY_BY_ID[pending.id];
  if (!story) { run.storyPending = null; return el('div'); }

  const sec = el('section.story');
  const head = el('div.story-head');
  head.append(el('span.story-tag', { text: story.tag }));
  head.append(el('span.story-when', { text: `第 ${pending.idx + 1} 场前` }));
  sec.append(head);
  sec.append(el('h3', { text: story.title }));
  sec.append(el('p.story-body', { text: story.body }));

  const opts = el('div.story-opts');
  for (const opt of story.options) {
    const b = el('button.story-opt');
    b.append(el('b', { text: opt.label }));
    b.append(el('span', { text: opt.sub }));
    b.onclick = () => {
      applyStoryEffect(run, opt.effect);
      run.storyLog = run.storyLog || [];
      run.storyLog.push({
        key: pending.key, id: story.id, option: opt.label,
        seasonNo: pending.seasonNo, idx: pending.idx,
      });
      run.storyPending = null;
      saveState(run);
      toast(opt.reply, 'good');
      paint(host, app);
    };
    opts.append(b);
  }
  sec.append(opts);
  return sec;
}

function nextCard(run, profile, game, host, app, idx) {
  const team = findTeam(game.oppId);
  const card = el('div.next-game');
  card.style.setProperty('--opp', team.color);

  const head = el('div.ng-head');
  head.append(el('span.ng-round', { text: `第 ${run.season.idx + 1} / ${run.season.games.length} 场` }));
  head.append(el('span.ng-venue', { text: game.home ? '主场' : '客场' }));
  if (game.b2b) head.append(el('span.ng-b2b', { text: '背靠背 · 体力 -12%' }));
  card.append(head);

  const body = el('div.ng-body');
  const us = el('div.ng-team');
  us.append(badge(run.team.abbr, run.team.palette.primary));
  us.append(el('b', { text: `${run.team.city}${run.team.name}` }));
  us.append(el('span', { text: `纸面 ${Math.round(profile.overall)}` }));

  const vs = el('div.ng-vs');
  vs.append(el('span', { text: 'VS' }));
  vs.append(el('em', { text: game.home ? '🏠' : '✈' }));

  const them = el('div.ng-team.right');
  them.append(badge(team.abbr, team.color));
  them.append(el('b', { text: team.name }));
  them.append(el('span', { text: `纸面 ${Math.round((team.off + team.def) / 2)}` }));

  body.append(us, vs, them);
  card.append(body);

  const note = el('p.ng-note');
  note.innerHTML = `${team.blurb} <em>核心：${team.star}</em>`;
  card.append(note);

  // 对手叙事：以前交过几次手、赢没赢过、算不算宿敌
  const rec = (run.rivalries || {})[team.id];
  if (rec && rec.meetings) {
    const line = el('p.ng-record');
    line.append(el('i', { text: '交手' }));
    line.append(el('b', { text: `${rec.w} 胜 ${rec.l} 负` }));
    if (rec.streak > 1) line.append(el('span.good', { text: `正在 ${rec.streak} 连胜` }));
    else if (rec.streak < -1) line.append(el('span.bad', { text: `正在 ${-rec.streak} 连败` }));
    else if (rec.last) line.append(el('span', { text: rec.last === 'w' ? '上次赢了' : '上次输了' }));
    const rival = rivalOf(run);
    if (rival && rival.id === team.id && (rec.l > rec.w || rec.meetings >= 3)) {
      line.append(el('em', { text: '· 宿敌' }));
    }
    card.append(line);
  }

  card.append(scoutPanel(run, team, game, idx, profile, host, app));

  // 伤兵名单：带伤上（82%，赛后伤停 +1 场）还是休养（这场不打，-1 场）——这是要你决定的
  const hurt = (run.roster || []).filter((p) => p.injury > 0);
  if (hurt.length) {
    const box = el('div.se-hurt');
    const head = el('div.sh-head');
    head.append(el('i', { text: '伤兵' }));
    head.append(el('b', { text: `${hurt.length} 人` }));
    head.append(el('span', { text: '带伤上＝这场按 82% 能力打，但赛后伤停 +1；休养＝这场不打，赛后 -1' }));
    box.append(head);
    for (const p of hurt) {
      const row = el('div.sh-row');
      row.append(el('span.sh-name', { text: `${p.pos} ${p.cn}` }));
      row.append(el('span.sh-meta', { text: `伤停 ${p.injury} 场` }));
      const playBtn = el('button.btn.btn-sm' + (p.playHurt ? '.btn-primary' : '.btn-ghost'), { text: '带伤上' });
      const restBtn = el('button.btn.btn-sm' + (p.playHurt ? '.btn-ghost' : '.btn-primary'), { text: '休养' });
      playBtn.onclick = () => { p.playHurt = true; saveState(run); paint(host, app); };
      restBtn.onclick = () => { p.playHurt = false; saveState(run); paint(host, app); };
      row.append(playBtn, restBtn);
      box.append(row);
    }
    card.append(box);
  }

  const actions = el('div.ng-actions');
  const play = el('button.btn.btn-primary.btn-xl', { html: '临场指挥 <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5l9 7-9 7z" fill="currentColor"/></svg>' });
  play.onclick = () => {
    app.go('game', { gameIndex: idx });
  };
  const sim = el('button.btn.btn-outline', { text: '快速模拟' });
  sim.onclick = async () => {
    // 连点两下别把同一场算两次
    if (game.result) return;
    sim.disabled = true;
    const res = quickSim(run, team, game, profile);
    saveState(run);
    const done = () => {
      toast(res.text, res.g && winner(res.g) === 'us' ? 'good' : 'bad');
      afterGame(run, host, app);
    };
    if (res.g) {
      // 先把最后两分钟的集锦放完，再自动放最后一球；顺序不能反
      let auto = false;
      let hl = null;
      const afterHighlight = async () => {
        await maybeClutchShot(res.g, run, team);
        done();
      };
      hl = showHighlights(res.g, run, team, {
        onFinish: () => {
          auto = true;
          if (hl) hl.close();
          afterHighlight();
        },
        onClose: () => {
          if (!auto) afterHighlight();
        },
      });
      if (!hl) afterHighlight();
    } else {
      done();
    }
  };
  actions.append(play, sim);
  card.append(actions);

  // 交易窗口：还没开的时候先预告一句
  if (run.season.idx === 4 && !run.trades.done) {
    card.append(el('p.ng-note.ng-trade-soon', { text: '打完这一场，赛季中交易窗口就会开启。' }));
  }
  return card;
}

/** 赛前侦察 + 赛前部署：一场一次，用不用都不影响长期数值 */
function scoutPanel(run, team, game, idx, profile, host, app) {
  const opp = makeOpponent(team, activePool(run), oppSeed(run, idx));
  const report = scoutReport(team, opp.players, profile);
  const rec = recommendPlan(report, team);

  const box = el('div.scout');

  const head = el('div.scout-head');
  head.append(el('span.scout-tag', { text: '侦察' }));
  head.append(el('span.scout-meta', { text: `${report.shape} · ${report.edge}` }));
  head.append(el('span.scout-rec', { text: `建议：${rec.why}` }));
  box.append(head);

  const five = el('div.scout-five');
  for (const p of report.five) {
    const star = report.stars.some((s) => s.p.id === p.id);
    const row = el('div.sf-row' + (star ? '.is-star' : ''));
    row.append(el('span.sf-pos', { text: p.pos }));
    row.append(el('b', { text: p.cn }));
    row.append(el('span.sf-ovr', { text: String(Math.round(overallOf(p.r))) }));
    five.append(row);
  }
  box.append(five);

  const style = el('p.scout-style');
  style.innerHTML = `<b>${report.style.text}</b>　${report.style.warn}`;
  box.append(style);

  const row = el('div.plan-row');
  for (const plan of PLANS) {
    const on = game.plan === plan.id;
    const b = el('button.plan' + (on ? '.is-on' : ''));
    const top = el('div.plan-top');
    top.append(el('b', { text: plan.name }));
    if (rec.id === plan.id) top.append(el('em', { text: '推荐' }));
    b.append(top);
    b.append(el('span', { text: plan.desc }));
    // 提速对攻是自己更弱时的自杀选项，别让人踩了才发现
    if (plan.id === 'run-and-gun' && (profile?.overall ?? 0) < (team.off + team.def) / 2) {
      b.append(el('em.plan-warn', { text: '我们纸面更弱，提速会放大差距' }));
    }
    b.onclick = () => {
      if (game.plan === plan.id) delete game.plan;
      else game.plan = plan.id;
      saveState(run);
      paint(host, app);
    };
    row.append(b);
  }
  box.append(row);

  if (game.plan) {
    const active = PLAN_BY_ID[game.plan];
    box.append(el('p.plan-active', { text: `本场部署：${active.name}（${active.hint}）` }));
  }
  return box;
}

/** 交易窗口：第 5 场之后打开，用过一次或常规赛结束就关闭 */
export function canTrade(run) {  if (!run || !run.season) return false;
  if (run.trades.done) return false;
  if (run.phase !== 'season') return false;
  return run.season.idx >= 5 && run.season.idx < (run.season.games || []).length;
}

function tradeBanner(run, app) {
  const b = el('button.trade-banner');
  const left = el('div.tb-left');
  left.append(el('b', { text: '交易窗口开启中' }));
  left.append(el('span', { text: '赛季中段只有一次机会。换进来的人要能补上你最缺的那一块。' }));
  b.append(left);
  b.append(el('span.tb-go', { text: '进入交易 →' }));
  b.onclick = () => app.go('trade');
  return b;
}

function quickSim(run, team, game, profile) {
  if (game.result) return { g: null, text: '这场已经打过了' };
  const idx = run.season.games.indexOf(game);
  // 托管也要遵守伤病：先倒计时、把伤员换下去，再按新阵容算纸面
  prepareGameLineup(run);
  const useProfile = teamProfile(run);
  const opp = makeOpponent(team, activePool(run), oppSeed(run, idx >= 0 ? idx : run.season.idx));
  const plan = PLAN_BY_ID[game.plan] || null;
  const g = createGame({ run, profile: useProfile, opponent: opp, home: game.home, seed: (run.seed + run.season.idx * 31) >>> 0, plan, fatigue: game.b2b ? 0.12 : 0 });
  simulateFull(g);
  const w = winner(g);
  accumulateBox(run, g.box, g.rosters, g.oppName);
  accumulateTeam(run, g.score.us, g.score.them);
  recordMatchup(run, game.oppId, team?.name, w === 'us');
  run.recent = (run.recent || []).concat({ seasonNo: run.seasonNo || 1, w: w === 'us' }).slice(-5);
  // 托管也会有人受伤：先结算伤停，再判定新伤（季后赛 4%）
  if ((run.seasonNo || 1) > 1) {
    tickInjuries(run);
    const hurt = rollInjury(run, (g.seed ^ (g.score.us * 31 + g.score.them * 17)) >>> 0);
    if (hurt) game.injuryNote = `${hurt.cn} 伤停 ${hurt.injury} 场`;
  }
  game.result = { us: g.score.us, them: g.score.them, win: w === 'us', quarters: g.quarters };
  run.season.record[w === 'us' ? 'w' : 'l']++;
  run.season.idx++;
  if (run.season.idx >= run.season.games.length) finalizeRegular(run);
  return { g, text: `${w === 'us' ? '赢' : '输'}了 ${g.score.us}-${g.score.them} · vs ${g.oppName}` };
}

/** 快速模拟：最后两分钟的最后一球，模拟完自动切高清镜头 */
function maybeClutchShot(g, run, team) {
  return new Promise((resolve) => {
    const evs = g.events || [];
    const last = [...evs].reverse().find((e) => (e.kind === 'make' || e.kind === 'miss')
      && Number.isFinite(e.clock) && e.clock <= 120 && e.q >= 4);
    if (!last) { resolve(false); return; }
    const side = last.side;
    const roster = g.rosters && g.rosters[side];
    const player = roster ? roster.find((x) => x.id === last.by) : null;
    if (!player) { resolve(false); return; }
    const oppSide = side === 'us' ? 'them' : 'us';
    const oppRoster = g.rosters && g.rosters[oppSide];
    const opp = oppRoster
      ? oppRoster.find((x) => (g.onCourt && g.onCourt[oppSide] || []).includes(x.id)) || null
      : null;
    const made = last.kind === 'make';
    const points = last.pts || 2;
    const diff = g.score.us - g.score.them;
    const margin = Math.abs(diff);
    let label;
    if (side === 'us') label = made ? (margin <= 2 ? '绝杀' : '制胜一球') : (margin <= 2 ? '绝杀不中' : '关键一球');
    else label = made ? '被绝杀' : '对手绝杀不中';
    const usColor = (run.team && run.team.palette && run.team.palette.primary) || '#f2b23c';
    const usDark = (run.team && run.team.palette && run.team.palette.dark) || '#8c5a1f';
    const oppColor = (team && team.color) || '#3d6fb5';
    const oppDark = '#1f3d69';
    playClutchShot({
      player,
      defender: opp,
      side,
      made,
      points,
      label,
      usAbbr: (run.team && run.team.abbr) || 'MAM',
      themAbbr: (team && team.abbr) || (g.oppName || 'OPP').slice(0, 3),
      usScore: g.score.us,
      themScore: g.score.them,
      color: side === 'us' ? usColor : oppColor,
      dark: side === 'us' ? usDark : oppDark,
      oppColor: side === 'us' ? oppColor : usColor,
      oppDark: side === 'us' ? oppDark : usDark,
    }).then(() => resolve(true)).catch(() => resolve(false));
  });
}

function afterGame(run, host, app) {
  if (run.phase === 'playoffs') { app.go('bracket'); return; }
  if (run.phase === 'result') { app.go('result'); return; }
  paint(host, app);
}

function scheduleList(run, idx) {
  const sec = el('section.se-sched');
  sec.append(sectionTitle('赛程', '十场定成败。前八名进季后赛。'));
  const list = el('div.sched-list');
  run.season.games.forEach((g, i) => {
    const row = el('div.sched-row' + (i === idx ? '.is-next' : '') + (g.result ? (g.result.win ? '.is-win' : '.is-loss') : ''));
    row.append(el('span.sr-idx', { text: String(i + 1).padStart(2, '0') }));
    row.append(el('span.sr-venue', { text: g.home ? '主' : '客' }));
    const opp = el('span.sr-opp');
    opp.append(el('i', { style: { background: g.oppColor } }));
    opp.append(document.createTextNode(g.oppName));
    if (g.b2b) opp.append(el('em.b2b', { text: '背靠背' }));
    row.append(opp);
    row.append(el('span.sr-score', {
      text: g.result ? `${g.result.us} - ${g.result.them}` : (i === idx ? '待战' : '—'),
    }));
    if (g.result) row.append(el('span.sr-tag' + (g.result.win ? '.w' : '.l'), { text: g.result.win ? '胜' : '负' }));
    list.append(row);
  });
  sec.append(list);
  return sec;
}

function standings(run, profile) {
  const rows = simulateStandings(run);
  const side = el('aside.se-side');
  side.append(sectionTitle('联盟排名', '常规赛结束前八进季后赛'));
  const table = el('div.standings');
  const head = el('div.st-row.st-head');
  head.append(el('span', { text: '#' }), el('span', { text: '球队' }), el('span', { text: '战绩' }));
  table.append(head);
  for (const r of rows) {
    const row = el('div.st-row' + (r.me ? '.is-me' : ''));
    row.append(el('span.st-seed', { text: String(r.seed) }));
    const nm = el('span.st-name');
    nm.append(el('i', { style: { background: r.color } }));
    nm.append(document.createTextNode(r.name));
    row.append(nm);
    row.append(el('span.st-rec', { text: `${r.w}-${r.l}` }));
    if (r.seed <= 8) row.classList.add('is-playoff');
    table.append(row);
  }
  side.append(table);
  side.append(el('p.st-note', { text: `你现在的纸面实力 ${Math.round(profile.overall)}。常规赛只打 10 场，一场的分量很重。` }));
  return side;
}

function finishedCard(run, host, app) {
  const card = el('div.next-game.done');
  const w = run.season.record.w;
  card.append(el('h2', { text: `常规赛结束：${w} 胜 ${run.season.record.l} 负` }));
  if (run.phase === 'playoffs') {
    card.append(el('p', { text: '你进季后赛了。去看看对阵表。' }));
    const b = el('button.btn.btn-primary.btn-xl', { text: '进入季后赛对阵' });
    b.onclick = () => app.go('bracket');
    card.append(b);
  } else {
    card.append(el('p', { text: '排名不够，这赛季到此为止。' }));
    const b = el('button.btn.btn-outline', { text: '看看结算' });
    b.onclick = () => app.go('result');
    card.append(b);
  }
  void host; void app;
  return card;
}

function badge(text, color) {
  const b = el('div.mini-badge');
  b.style.setProperty('--c', color);
  b.append(el('span', { text }));
  return b;
}

export { quickSim, afterGame };
