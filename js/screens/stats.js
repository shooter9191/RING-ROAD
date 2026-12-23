// 数据馆：本队球员的赛季场均、联盟（对手）得分榜、名人堂排行榜、成就墙。
import { el } from '../ui/dom.js';
import { appBar, reportTabs } from '../ui/chrome.js';
import { playerFace } from '../ui/photo.js';
import { teamProfile, overallOf, posLabel } from '../sim/ratings.js';
import {
  playerAverages, leagueLeaders, championBoard, recordBoard, loadRecords, saveState,
} from '../state.js';
import { loadUnlocked, ACHIEVEMENTS } from '../data/achievements.js';
import { isExpandedSeason, isRescueScenario } from '../sim/season-format.js';
import { BADGES, loadBadges } from '../data/badges.js';
import { DYNASTY_MAX_SEASONS, leagueStarBoard } from '../dynasty.js';
import { raftersScene } from '../ui/rafters.js';
import { fmtFans, socialFollowers } from '../sim/social.js';
import { paletteOf } from '../data/chain-rewards.js';

const fmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const pct = (v) => `${Math.round(v * 100)}%`;
const SVG_NS = 'http://www.w3.org/2000/svg';

export function render(host, app, { from, tab, anchor, onBack, backLabel } = {}) {
  const run = from === 'title' ? null : app.state;
  host.innerHTML = '';
  const wrap = el('div.stats-page');

  // 和别的页面一样有顶栏：队徽 + 工资帽 + 战绩 + 返回
  if (run) {
    host.append(appBar(run, {
      step: run.seasonNo ? `第 ${run.seasonNo} 季 · 数据馆` : '数据馆',
      right: [{ label: backLabel || '返回', onClick: typeof onBack === 'function' ? onBack : () => backTo(app, run) }],
      onExit: () => { saveState(run); app.go('title'); },
    }));
  }

  if (!run) {
    wrap.append(el('header.archive-head', {}, [el('h1', { text: '数据馆' }),
      el('button.btn.btn-outline', { text: '返回首页', onclick: () => app.go('title') })]),
      hallOfFame(), achievements(), badges());
  } else {
    const pages = {
      本赛季: () => run.stats?.team?.games ? [teamDashboard(run), playerTable(run)] : [openingRoster(run)],
      联盟: () => [starBoard(run), leagueBoard(run)],
      队史: () => [
        run.retiredJerseys?.length && raftersSection(run),
        run.history?.length && dynastyHistory(run),
        !run.history?.length && el('p.st-empty', { text: '完成首个赛季后，这里会记录历年战绩。' }),
      ].filter(Boolean),
      荣誉: () => [hallOfFame(run), achievements(run), badges()],
    };
    wrap.append(...reportTabs('数据馆栏目', pages, tab));
  }
  host.append(wrap);
  if (typeof anchor === 'string' && /^stats-(player-averages|opponent-leaders|history-\d+)$/.test(anchor)) requestAnimationFrame(() => {
    const target = host.querySelector(`#${anchor}`);
    if (!target?.isConnected || app.screen !== 'stats') return;
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  });
}

/** 数据馆的「返回」：按当前阶段回到该回的地方 */
function backTo(app, run) {
  if (!run) { app.go('title'); return; }
  if (run.phase === 'offseason') { app.go('offseason'); return; }
  if (run.phase === 'result') { app.go('result'); return; }
  if (run.phase === 'playoffs') { app.go('bracket'); return; }
  if (run.phase === 'season') { app.go('season'); return; }
  app.go('title');
}

function openingRoster(run) {
  const prof = teamProfile(run);
  const game = run.season?.games?.find(g => !g.result);
  const sec = el('section.opening');
  const hero = el('div.opening-hero');
  hero.append(el('span.report-label', { text: game ? '揭幕战 · ' + (game.home ? '主场' : '客场') : '赛前预览' }),
    el('h2', { text: game ? '对阵 ' + game.oppName : '新赛季阵容' }),
    el('p.sub', { text: '纸面实力 ' + Math.round(prof.overall) + ' · ' + prof.system.name + ' · ' + fmtFans(socialFollowers(run)) }));
  sec.append(hero, el('div.st-title', {}, [el('h2', { text: '出战名单' }),
    el('span', { text: '首战后更新球员场均和分差走势' })]));
  const list = el('div.review-list');
  for (const p of run.roster) {
    const starter = run.lineup.starters.includes(p.id);
    list.append(el('div.market-player', {}, [
      playerFace(p, { cls: 'market-face', num: false, run }),
      el('div.market-bio', {}, [el('b', { text: p.cn }),
        el('span', { text: (starter ? '首发' : '替补') + ' · ' + posLabel(p) + '  #' + p.num })]),
      el('div.market-rating', {}, [el('b', { text: Math.round(overallOf(p.r)) })]),
    ]));
  }
  sec.append(list);
  return sec;
}

function teamDashboard(run) {
  const prof = teamProfile(run);
  const t = run.stats.team;
  const g = t.games;
  const rec = run.season?.record || { w: 0, l: 0 };
  const played = rec.w + rec.l;
  const rate = played ? Math.round((rec.w / played) * 100) : 0;
  const ppg = t.pts / g;
  const oppg = t.opp / g;
  const diff = ppg - oppg;
  const games = (run.season?.games || []).filter((x) => x.result);

  const dash = el('div.st-dash');

  // 主指标一：战绩
  const hero = el('div.st-hero');
  hero.append(el('span.st-k', { text: '战绩' }));
  const big = el('b.st-record');
  big.append(el('i', { text: String(rec.w) }), el('em', { text: '-' }), el('i.is-loss', { text: String(rec.l) }));
  hero.append(big);
  const meter = el('div.st-meter');
  const fill = el('i');
  fill.style.width = `${rate}%`;
  meter.append(fill);
  hero.append(meter);
  hero.append(el('p.st-note', { text: played ? `胜率 ${rate}% · 常规赛 ${played} 场` : '常规赛还没开打' }));
  dash.append(hero);

  // 主指标二：场均得失分
  const scores = el('div.st-scores');
  const stat = (k, v, cls) => {
    const c = el('div.st-stat' + (cls ? '.' + cls : ''));
    c.append(el('span.st-k', { text: k }), el('b', { text: v }));
    return c;
  };
  scores.append(stat('场均得分', fmt1(ppg)));
  scores.append(stat('场均失分', fmt1(oppg)));
  scores.append(stat('净胜', `${diff >= 0 ? '+' : ''}${fmt1(diff)}`, diff >= 0 ? 'is-good' : 'is-bad'));
  dash.append(scores);

  // 主指标三：每场分差走势
  if (games.length) {
    const trend = el('div.st-trend');
    trend.append(el('span.st-k', { text: '本季分差' }), trendChart(games));
    const last5 = games.slice(-5);
    const wins = last5.filter(x => x.result.win).length;
    trend.append(el('p.st-note', {
      text: `近 ${last5.length} 场 ${wins} 胜 ${last5.length - wins} 负 · ${streakText(games)}`,
    }));
    dash.append(trend);
  }

  // 副指标
  const chips = el('div.st-chips');
  const chip = (k, v) => {
    const c = el('div.st-chip');
    c.append(el('span', { text: k }), el('b', { text: v }));
    return c;
  };
  chips.append(chip('纸面实力', String(Math.round(prof.overall))));
  chips.append(chip('球迷', fmtFans(socialFollowers(run))));
  dash.append(chips);
  return dash;
}

function streakText(games) {
  if (!games.length) return '';
  const last = !!games[games.length - 1].result.win;
  let n = 0;
  for (let i = games.length - 1; i >= 0 && !!games[i].result.win === last; i--) n++;
  return `${n} 连${last ? '胜' : '负'}`;
}

/** 分差柱状图：赢的往上、输的往下，鼠标停上去能看比分 */
function trendChart(games) {
  const W = 240;
  const H = 76;
  const mid = 38;
  const max = Math.max(6, ...games.map((x) => Math.abs(x.result.us - x.result.them)));
  const step = (W - 8) / games.length;
  const bw = Math.max(6, Math.min(18, Math.floor(step) - 3));
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'st-trend-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '本季每场分差');
  const line = document.createElementNS(SVG_NS, 'line');
  line.setAttribute('x1', '0');
  line.setAttribute('x2', String(W));
  line.setAttribute('y1', String(mid));
  line.setAttribute('y2', String(mid));
  line.setAttribute('class', 'st-trend-mid');
  svg.append(line);
  games.forEach((x, i) => {
    const d = x.result.us - x.result.them;
    const h = Math.max(2, Math.round((Math.abs(d) / max) * (mid - 6)));
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', (4 + i * step + (step - bw) / 2).toFixed(1));
    rect.setAttribute('y', String(d >= 0 ? mid - h : mid));
    rect.setAttribute('width', String(bw));
    rect.setAttribute('height', String(h));
    rect.setAttribute('class', d >= 0 ? 'is-up' : 'is-down');
    const tip = document.createElementNS(SVG_NS, 'title');
    tip.textContent = `${x.oppName || '对手'} ${x.result.us}-${x.result.them}（${d >= 0 ? '+' : ''}${d}）`;
    rect.append(tip);
    svg.append(rect);
  });
  return svg;
}

function table(headers, rows, cls = '') {
  const box = el('div.st-table-wrap');
  const grid = el('div.st-table' + (cls ? '.' + cls : ''));
  const head = el('div.st-row.st-head');
  for (const h of headers) head.append(el('span', { text: h }));
  grid.append(head);
  for (const r of rows) {
    const row = el('div.st-row');
    r.forEach((cell, i) => {
      let node;
      if (cell instanceof Node) node = cell;
      else node = el('span', { text: String(cell) });
      // 手机上表格会折成卡片，靠它给每个数字补回表头
      node.dataset.k = headers[i] || '';
      row.append(node);
    });
    grid.append(row);
  }
  box.append(grid);
  return box;
}

/** 穹顶：退役球衣 */
function raftersSection(run) {
  const sec = el('section.st-sec');
  const title = el('div.st-title');
  title.append(el('h2', { text: '穹顶' }));
  title.append(el('span', { text: `${run.retiredJerseys.length} 件球衣挂在这里 · 点一下旗帜看来历` }));
  sec.append(title);
  const scoreLine = el('p.st-rafter-score');
  scoreLine.innerHTML = `王朝总分 <b>${run.retiredJerseys.reduce((s, j) => s + (j.score || 0), 0)}</b>　<span>（已挂球衣的队史评分之和，第 ${DYNASTY_MAX_SEASONS} 季或提前收尾时结算）</span>`;
  sec.append(scoreLine);
  const pal = paletteOf(run);
  sec.append(raftersScene(run.retiredJerseys, { run, color: pal.primary || '#f2b23c', color2: pal.secondary || '#1b1f27' }));
  return sec;
}

function dynastyHistory(run) {
  const sec = el('section.st-sec');
  const c = run.career || { w: 0, l: 0, titles: 0, seasons: 0 };
  const title = el('div.st-title');
  title.append(el('h2', { text: '王朝历程' }));
  title.append(el('span', { text: `${c.seasons} 季 · ${c.w}-${c.l} · ${c.titles} 座奖杯` }));
  sec.append(title);
  // 编年史：每季的战绩、季后赛走到哪、纸面、场均得失、奖项、退役球衣
  const roundCn = ['未进季后赛', '首轮', '半决赛', '总决赛', '总冠军'];
  const rows = run.history.map((h) => {
    const result = h.champion ? '总冠军' : h.seed > 8 ? '未进季后赛'
      : h.eliminated ? roundCn[(h.round || 0) + 1] : '季后赛';
    const awards = (h.awards || []).map(a => a.label).filter(Boolean).join(' · ');
    const jerseys = (h.jerseys || []).length ? `#${h.jerseys.map((j) => j.num).join(' #')}` : '—';
    return [
      `第 ${h.seasonNo} 季`,
      `${h.w}-${h.l}`,
      h.seed ? `第 ${h.seed}` : '—',
      result,
      h.paper ? Number(h.paper).toFixed(1) : '—',
      `${h.ppg ?? '—'} / ${h.opp ?? '—'}`,
      awards || '—',
      jerseys,
    ];
  });
  const history = table(['赛季', '常规赛', '种子', '季后赛', '纸面', '场均得失', '荣誉', '球衣'], rows, 'st-history');
  history.querySelectorAll('.st-row:not(.st-head)').forEach((row, i) => {
    const season = run.history[i]?.seasonNo;
    if (Number.isInteger(season)) row.id = `stats-history-${season}`;
  });
  sec.append(history);

  // 每季的得分王，满足收集癖
  const keyCols = run.history.map((h) => {
    const top = (h.top || [])[0];
    return top ? `${top.cn} ${top.ppg}` : '—';
  });
  if (keyCols.some((x) => x !== '—')) {
    sec.append(table(['赛季', '得分王（每季）'], keyCols.map((x, i) => [`第 ${run.history[i].seasonNo} 季`, x]), 'st-history-key'));
  }

  // 宿敌榜：交手最多的几支队
  const rivals = Object.values(run.rivalries || {}).sort((a, b) => b.meetings - a.meetings || (b.l - b.w) - (a.l - a.w)).slice(0, 6);
  if (rivals.length) {
    const rt = el('div.st-title');
    rt.append(el('h2', { text: '老对手' }));
    rt.append(el('span', { text: '交手越多越眼熟，输多赢少的就是宿敌' }));
    sec.append(rt);
    sec.append(table(['对手', '交手', '战绩', '最近'], rivals.map((r) => [
      r.name,
      `${r.meetings} 次`,
      `${r.w}-${r.l}`,
      r.streak > 1 ? `${r.streak} 连胜` : r.streak < -1 ? `${-r.streak} 连败` : (r.last === 'w' ? '上次赢' : '上次输'),
    ]), 'st-rivals'));
  }
  return sec;
}

function playerTable(run) {
  const rows = playerAverages(run);
  const sec = el('section.st-sec', { id: 'stats-player-averages' });
  const title = el('div.st-title');
  title.append(el('h2', { text: '本队球员' }));
  title.append(el('span', { text: '赛季场均（常规赛 + 季后赛）' }));
  sec.append(title);

  if (!rows.length) {
    sec.append(el('p.st-empty', { text: '还没有比赛数据。' }));
    return sec;
  }

  const data = rows.map((r) => {
    const name = el('span.st-name');
    name.append(playerFace(r.p, { cls: 'stat-face', num: false, run }), el('i', { text: posLabel(r.p) }));
    name.append(document.createTextNode(r.p.cn));
    const h = r.p.honors || {};
    const honors = [
      h.mvps ? `MVP ×${h.mvps}` : '',
      h.fmvps ? `FMVP ×${h.fmvps}` : '',
      h.allNba ? `最佳阵容 ×${h.allNba}` : '',
      h.allstars ? `全明星 ×${h.allstars}` : '',
    ].filter(Boolean).join(' ') || '—';
    return [
      name, `${r.p.age} 岁`,
      fmt1(r.ppg), fmt1(r.rpg), fmt1(r.apg),
      pct(r.fg), pct(r.tp), fmt1(r.mpg),
      honors,
    ];
  });
  sec.append(table(['球员', '年龄', '得分', '篮板', '助攻', '命中率', '三分', '时间', '荣誉'], data, 'st-players'));
  return sec;
}

function leagueBoard(run) {
  const rows = leagueLeaders(run, 10);
  const sec = el('section.st-sec', { id: 'stats-opponent-leaders' });
  const title = el('div.st-title');
  title.append(el('h2', { text: '对手得分榜' }));
  title.append(el('span', { text: '你打过的对手里，累计得分前 10（常规赛每个对手只碰一次）' }));
  sec.append(title);
  if (!rows.length) {
    sec.append(el('p.st-empty', { text: '打完一场之后这里会出现对手的得分榜。' }));
    return sec;
  }
  const data = rows.map((r, i) => [
    `${i + 1}`,
    r.name,
    r.team,
    r.gp,
    Math.round(r.pts),
    fmt1(r.ppg),
    fmt1(r.rpg),
    fmt1(r.apg),
  ]);
  sec.append(table(['#', '球员', '球队', '场次', '总得分', '场均', '篮板', '助攻'], data, 'st-league'));
  return sec;
}

/** 联盟球星榜：我们的人和 15 支对手的头牌放在同一个尺度上排名（MVP/最佳阵容就看这个） */
function starBoard(run) {
  const board = leagueStarBoard(run).slice(0, 12);
  const sec = el('section.st-sec');
  const title = el('div.st-title');
  title.append(el('h2', { text: '联盟球星榜' }));
  title.append(el('span', { text: '联盟前 12 · 决定 MVP / 最佳阵容 / 全明星' }));
  sec.append(title);
  if (!board.length) {
    sec.append(el('p.st-empty', { text: '还没有数据。' }));
    return sec;
  }
  const data = board.map((r, i) => {
    const name = el('span.st-name');
    name.append(el('i', { text: r.pos }));
    name.append(document.createTextNode(`${r.cn}${r.mine ? ' ★' : ''}`));
    return [
      `${i + 1}`,
      name,
      r.team,
      r.ovr,
      fmt1(r.ppg),
      fmt1(r.impact),
    ];
  });
  sec.append(table(['#', '球员', '球队', '综合', '场均', '评分'], data, 'st-stars'));
  return sec;
}

function hallOfFame(run) {
  const champs = championBoard(8);
  const best = recordBoard(8);
  const sec = el('section.st-sec');
  const title = el('div.st-title');
  title.append(el('h2', { text: '名人堂' }));
  title.append(el('span', { text: isRescueScenario(run) ? '救火挑战不计入本榜' : isExpandedSeason(run) ? `正式记录 ${loadRecords().length} 局 · 不含实验档` : `本机共 ${loadRecords().length} 局记录` }));
  sec.append(title);

  const two = el('div.st-two');

  const champBox = el('div.st-board');
  champBox.append(el('h3', { text: '冠军榜 · 花得越少越靠前' }));
  if (!champs.length) champBox.append(el('p.st-empty', { text: '还没有夺冠记录。' }));
  else {
    champs.forEach((r, i) => {
      const row = el('div.bd-row');
      row.append(el('span.bd-rank', { text: String(i + 1) }));
      row.append(el('b', { text: r.title || '—' }));
      row.append(el('span.bd-meta', { text: `$${fmt1(r.spent ?? 0)}M · ${r.wins ?? '-'}-${r.losses ?? '-'}${r.challenge ? ` · ${r.challenge}` : ''}` }));
      row.append(el('span.bd-date', { text: r.date || '' }));
      champBox.append(row);
    });
  }
  two.append(champBox);

  const recBox = el('div.st-board');
  recBox.append(el('h3', { text: '常规赛战绩榜' }));
  if (!best.length) recBox.append(el('p.st-empty', { text: '还没有完整赛季记录。' }));
  else {
    best.forEach((r, i) => {
      const row = el('div.bd-row');
      row.append(el('span.bd-rank', { text: String(i + 1) }));
      row.append(el('b', { text: r.title || '—' }));
      row.append(el('span.bd-meta', { text: `${r.wins}-${r.losses}${r.champion ? ' · 冠军' : ''}${r.challenge ? ` · ${r.challenge}` : ''}` }));
      row.append(el('span.bd-date', { text: r.date || '' }));
      recBox.append(row);
    });
  }
  two.append(recBox);

  sec.append(two);
  return sec;
}

function achievements(run) {
  const experimental = isExpandedSeason(run);
  const got = experimental ? (run.achievements || []) : loadUnlocked();
  const sec = el('section.st-sec');
  const title = el('div.st-title');
  title.append(el('h2', { text: isRescueScenario(run) ? '本档救火成就' : experimental ? '本档实验成就' : '成就' }));
  title.append(el('span', { text: `${got.length} / ${ACHIEVEMENTS.length}` }));
  sec.append(title);
  const row = el('div.ach-row');
  for (const a of ACHIEVEMENTS) {
    const on = got.includes(a.id);
    const cell = el('div.ach' + (on ? '.is-on' : ''));
    cell.append(el('i', { text: a.icon }));
    cell.append(el('b', { text: a.name }));
    cell.append(el('span', { text: a.desc }));
    row.append(cell);
  }
  sec.append(row);
  return sec;
}

/** 单赛季挑战通关徽章墙：每个挑战/自选模式拿总冠军点亮一枚 */
function badges() {
  const got = loadBadges();
  const sec = el('section.st-sec');
  const title = el('div.st-title');
  title.append(el('h2', { text: '单赛季徽章' }));
  title.append(el('span', { text: `${got.length} / ${BADGES.length}` }));
  sec.append(title);
  const row = el('div.ach-row');
  for (const b of BADGES) {
    const on = got.includes(b.id);
    const cell = el('div.ach' + (on ? '.is-on' : ''));
    cell.append(el('i', { text: b.icon }));
    cell.append(el('b', { text: b.name }));
    cell.append(el('span', { text: b.desc }));
    row.append(cell);
  }
  sec.append(row);
  return sec;
}
