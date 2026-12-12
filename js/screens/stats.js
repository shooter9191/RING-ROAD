// 数据馆：本队球员的赛季场均、联盟（对手）得分榜、名人堂排行榜、成就墙。
import { el } from '../ui/dom.js';
import { appBar } from '../ui/chrome.js';
import { teamProfile } from '../sim/ratings.js';
import {
  playerAverages, leagueLeaders, championBoard, recordBoard, loadRecords, CAP, saveState,
} from '../state.js';
import { loadUnlocked, ACHIEVEMENTS } from '../data/achievements.js';
import { jerseyParts, leagueStarBoard } from '../dynasty.js';

const fmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const pct = (v) => `${Math.round(v * 100)}%`;

export function render(host, app) {
  const run = app.state;
  host.innerHTML = '';
  const wrap = el('div.stats-page');

  // 和别的页面一样有顶栏：队徽 + 工资帽 + 战绩 + 返回
  if (run) {
    host.append(appBar(run, {
      step: run.seasonNo ? `第 ${run.seasonNo} 季 · 数据馆` : '数据馆',
      right: [{ label: '返回', onClick: () => backTo(app, run) }],
      onExit: () => { saveState(run); app.go('title'); },
    }));
  }

  const head = el('div.st-head');
  head.append(el('p.eyebrow', { html: '<i></i>DATA &amp; HALL OF FAME' }));
  head.append(el('h1', { text: '数据馆' }));
  head.append(el('p.sub', {
    text: run
      ? '本队球员的赛季场均、联盟得分榜（对手），还有历届战绩排行。'
      : '还没有进行中的一局。这里是历届战绩与成就。',
  }));
  wrap.append(head);

  if (run) {
    wrap.append(teamSummary(run));
    if ((run.retiredJerseys || []).length) wrap.append(raftersSection(run));
    if ((run.history || []).length) wrap.append(dynastyHistory(run));
    wrap.append(playerTable(run));
    wrap.append(starBoard(run));
    wrap.append(leagueBoard(run));
  }

  wrap.append(hallOfFame());
  wrap.append(achievements());

  const bar = el('div.st-bar');
  const back = el('button.btn.btn-primary.btn-xl', { text: '返回' });
  back.onclick = () => backTo(app, run);
  bar.append(back);
  wrap.append(bar);

  host.append(wrap);
}

/** 数据馆的「返回」：按当前阶段回到该回的地方 */
function backTo(app, run) {
  if (!run) { app.go('title'); return; }
  if (run.phase === 'result') { app.go('result'); return; }
  if (run.phase === 'playoffs') { app.go('bracket'); return; }
  if (run.phase === 'season') { app.go('season'); return; }
  app.go('title');
}

function teamSummary(run) {
  const prof = teamProfile(run);
  const t = run.stats?.team || { pts: 0, opp: 0, games: 0 };
  const g = Math.max(1, t.games);
  const cards = el('div.st-cards');
  const items = [
    ['战绩', `${run.season.record.w} - ${run.season.record.l}`],
    ['场次', String(t.games)],
    ['场均得分', fmt1(t.pts / g)],
    ['场均失分', fmt1(t.opp / g)],
    ['净胜', `${t.pts - t.opp >= 0 ? '+' : ''}${fmt1((t.pts - t.opp) / g)}`],
    ['纸面实力', String(Math.round(prof.overall))],
    ['工资帽', `$${fmt1((run.baseCap || CAP) - run.cap)}M / $${run.baseCap || CAP}M`],
  ];
  for (const [k, v] of items) {
    const c = el('div.st-cell');
    c.append(el('span', { text: k }));
    c.append(el('b', { text: v }));
    cards.append(c);
  }
  return cards;
}

function table(headers, rows, cls = '') {
  const box = el('div.st-table-wrap');
  const grid = el('div.st-table' + (cls ? '.' + cls : ''));
  const head = el('div.st-row.st-head');
  for (const h of headers) head.append(el('span', { text: h }));
  grid.append(head);
  for (const r of rows) {
    const row = el('div.st-row');
    for (const cell of r) {
      if (cell instanceof Node) row.append(cell);
      else row.append(el('span', { text: String(cell) }));
    }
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
  title.append(el('span', { text: `${run.retiredJerseys.length} 件球衣挂在这里` }));
  sec.append(title);
  const scoreLine = el('p.st-rafter-score');
  scoreLine.innerHTML = `王朝总分 <b>${run.retiredJerseys.reduce((s, j) => s + (j.score || 0), 0)}</b>　<span>（每件球衣的队史评分之和，50 季或提前收尾时结算）</span>`;
  sec.append(scoreLine);
  const row = el('div.rafters-row');
  for (const j of run.retiredJerseys) {
    const card = el('div.rafter-jersey');
    const parts = jerseyParts(j);
    card.append(el('span.rj-num', { text: String(j.num) }));
    card.append(el('b', { text: j.cn }));
    card.append(el('span.rj-meta', { text: `${j.seasons} 季 · ${j.titles} 冠` }));
    card.append(el('span.rj-pts', { text: `队史 ${j.pts} 分` }));
    if (j.parts) {
      const line = el('span.rj-line', {
        text: `${parts.seasons}+${parts.titles}+${parts.points}+${parts.star}+${parts.honors || 0}=${j.score}`,
      });
      line.title = `评分 = 季数×8(${parts.seasons}) + 冠军×55(${parts.titles}) + 队史得分÷80(${parts.points}) + 巅峰≥88(${parts.star}，巅峰 ${j.peak}) + 个人荣誉(${parts.honors || 0})`;
      card.append(line);
    } else {
      card.append(el('span.rj-line', { text: `评分 ${j.score}` }));
    }
    row.append(card);
  }
  sec.append(row);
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
    const result = h.champion ? '🏆 总冠军' : (h.eliminated ? (roundCn[Math.max(1, (h.round || 0) + 1)] || '出局') : (h.seed && h.seed <= 8 ? '季后赛' : '未进季后赛'));
    const awards = (h.awards || []).map((a) => (a.kind === 'mvp' ? '🏆' : a.kind === 'fmvp' ? '👑' : a.kind === 'allstar' ? '⭐' : '✩')).join('');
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
  sec.append(table(['赛季', '常规赛', '种子', '季后赛', '纸面', '场均得失', '荣誉', '球衣'], rows, 'st-history'));

  // 每季的得分王，满足收集癖
  const keyCols = run.history.map((h) => {
    const top = (h.top || [])[0];
    return top ? `${top.cn} ${top.ppg}` : '—';
  });
  if (keyCols.some((x) => x !== '—')) {
    sec.append(table(['得分王（每季）'], keyCols.map((x, i) => [`第 ${run.history[i].seasonNo} 季`, x]), 'st-history-key'));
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
  const sec = el('section.st-sec');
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
    name.append(el('i', { text: r.p.pos }));
    name.append(document.createTextNode(r.p.cn));
    const h = r.p.honors || {};
    const honorIcons = [
      h.mvps ? `🏆${h.mvps}` : '',
      h.fmvps ? `👑${h.fmvps}` : '',
      h.allNba ? `✩${h.allNba}` : '',
      h.allstars ? `⭐${h.allstars}` : '',
    ].filter(Boolean).join(' ') || '—';
    return [
      name, `${r.p.age} 岁`,
      fmt1(r.ppg), fmt1(r.rpg), fmt1(r.apg),
      pct(r.fg), pct(r.tp), fmt1(r.mpg),
      honorIcons,
    ];
  });
  sec.append(table(['球员', '年龄', '得分', '篮板', '助攻', '命中率', '三分', '时间', '荣誉'], data, 'st-players'));
  return sec;
}

function leagueBoard(run) {
  const rows = leagueLeaders(run, 10);
  const sec = el('section.st-sec');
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

function hallOfFame() {
  const champs = championBoard(8);
  const best = recordBoard(8);
  const sec = el('section.st-sec');
  const title = el('div.st-title');
  title.append(el('h2', { text: '名人堂' }));
  title.append(el('span', { text: `本机共 ${loadRecords().length} 局记录` }));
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

function achievements() {
  const got = loadUnlocked();
  const sec = el('section.st-sec');
  const title = el('div.st-title');
  title.append(el('h2', { text: '成就' }));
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
