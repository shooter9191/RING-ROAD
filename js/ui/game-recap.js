import { recordBook } from './franchise-books.js';
import { el, toast } from './dom.js';
import { PLAN_BY_ID } from '../data/scouting.js';
import { OFF_TACTICS, DEF_TACTICS } from '../sim/engine.js';
import { isExpandedSeason } from '../sim/season-format.js';
import { assistFlowPanel } from './assist-flow.js';
import { fiveLedgerButton } from './five-ledger.js';
import { hasFinalAttempt } from '../sim/final-attempt.js';
import { practicePanel } from './practice-session.js';
import { glassSummaryText } from '../sim/glass-plan.js';
import { playoffHighlights, playoffSeriesSummaries } from '../sim/game-recaps.js';

const show = n => Number.isFinite(n) ? String(n) : '—';
const split = (made, attempted) => [made, attempted].some(Number.isFinite)
  ? `${show(made)}/${show(attempted)}` : '—';
const period = q => q <= 4 ? `第 ${q} 节` : `加时 ${q - 4}`;

function table(caption, headers, rows, className) {
  return el('table.' + className, {}, [
    el('caption', { text: caption }),
    el('thead', {}, el('tr', {}, headers.map(h => el('th', { scope: 'col', text: h })))),
    el('tbody', {}, rows.map(([name, ...cells]) => el('tr', {}, [
      el('th', { scope: 'row', text: name }),
      ...cells.map((text, i) => el('td', {}, [
        el('span.soc-recap-mobile-label', { 'aria-hidden': 'true', text: headers[i + 1] }),
        text,
      ])),
    ]))),
  ]);
}

const teamName = run => [run.team?.city, run.team?.name].filter(Boolean).join('') || '我方';
const matchup = (run, recap) => `${teamName(run)} 对 ${recap.oppName || '对手'}`;
const score = recap => `${show(recap.us)}–${show(recap.them)}`;

function planRows(recap) {
  const impact = recap.planImpact;
  const lines = [];
  const plan = PLAN_BY_ID[impact?.planId];
  if (plan) {
    let result = '';
    const { planId, oppTpa, oppTpm, oppStarName, oppStarPts, totalPts } = impact;
    if (planId === 'pack-paint' && Number.isFinite(oppTpa) && Number.isFinite(oppTpm)) {
      result = `对手三分 ${oppTpa} 投 ${oppTpm} 中`;
    } else if (planId === 'lock-star' && oppStarName && Number.isFinite(oppStarPts)) {
      result = `对手核心 ${oppStarName} 得 ${oppStarPts} 分`;
    } else if (['run-and-gun', 'slow-down'].includes(planId) && Number.isFinite(totalPts)) {
      result = `两队合计 ${totalPts} 分`;
    }
    if (result) lines.push(`${plan.name}：${result}`);
  }
  for (const [kind, tactics, label, action] of [
    ['off', OFF_TACTICS, '进攻', '得'], ['def', DEF_TACTICS, '防守', '丢'],
  ]) {
    for (const [id, row] of Object.entries(recap.tacticLedger?.[kind] ?? {})) {
      if (!row || !(row.poss > 0) || !Number.isFinite(row.pts)) continue;
      const tactic = tactics.find(t => t.id === id);
      lines.push(`${label} ${tactic?.name || id}：${row.poss} 回合，${action} ${row.pts} 分`);
    }
  }
  return lines;
}

const roundName = (recap) => ['首轮','半决赛','总决赛'][recap.series?.roundIndex] || '季后赛';
const seriesScore = (recap) => `${recap.series.us}–${recap.series.them}`;
const statLine = (p) => [['pts','分'],['reb','篮板'],['ast','助攻']].filter(([key]) => Number.isFinite(p[key]))
  .map(([key,label]) => `${p[key]} ${label}`).join(' · ');

function seriesCard(run, summary, jumpTo) {
  const { finale, games, mvp, comeback } = summary;
  const notes = [];
  if (mvp) notes.push(`系列赛最佳：${mvp.name}（${mvp.side === 'us' ? teamName(run) : finale.oppName}） · 合计 ${statLine(mvp)}`);
  if (comeback) notes.push(`G${comeback.gameNo} 曾${comeback.source==='possessions'?'在比赛中':'在节末'}落后 ${comeback.deficit} 分，最终逆转。`);
  return el('section.soc-recap-card', { tabindex: '-1' }, [
    el('div.soc-recap-body', {}, [
      el('h3', { text: `第 ${finale.seasonNo} 季 · ${roundName(finale)}总结 · ${finale.win ? (finale.series.roundIndex === 2 ? '夺冠' : '晋级') : '出局'} · ${seriesScore(finale)}` }),
      el('p', { text: matchup(run, finale) + '（大比分我方在前）' }),
      ...notes.map(text => el('p', { text })),
      el('ul', {}, games.map((game,i) => el('li', {}, [game
        ? el('button.btn.btn-outline.btn-sm', { type:'button', text:`G${i+1} · ${score(game)} · ${game.win ? '胜' : '负'} · 查看战报`, onClick: () => jumpTo(game.id) })
        : el('span', { text:`G${i+1} · 战报未保留` }),
      ]))),
    ]),
  ]);
}

function fillBody(body, run, recap) {
  const us = teamName(run);
  const them = recap.oppName || '对手';
  // 新战报里有整条出手事实才可重看。旧简讯不能由比分、头条或得分最多的人倒推一球。
  if (hasFinalAttempt(recap.finalAttempt)) {
    const replay = el('button.btn.btn-outline', { type: 'button', text: '重看最后一球', onClick: async () => {
      if (replay.disabled) return;
      replay.disabled = true;
      try {
        // 只读纸面战报不为这一个可选按钮加载像素回放模块。
        const { replayRecordedShot } = await import('./final-shot.js');
        if (replay.isConnected) await replayRecordedShot(recap.finalAttempt);
      } catch { toast('回放暂时没有载入，可再点一次。', 'bad'); }
      finally { replay.disabled = false; if (replay.isConnected) replay.focus?.({ preventScroll: true }); }
    } });
    body.append(replay);
  } else {
    body.append(el('p.off-empty', { text: '这场没有保留可重播的末次出手。' }));
  }
  const practice = !isExpandedSeason(run) && practicePanel(recap.lastPractice);
  if (practice) body.append(practice);
  if (recap.playoff) {
    const { best, slump } = playoffHighlights(recap);
    const sideName = p => p.side === 'us' ? us : them;
    if (best || slump) body.append(el('section', {}, [
      el('h3', { text: '本场发挥' }),
      best ? el('p', { text: `本场最佳：${best.name}（${sideName(best)}） · ${statLine(best)}` }) : null,
      slump ? el('p', { text: `手感不佳：${slump.name}（${sideName(slump)}） · 投篮 ${slump.fga} 投 ${slump.fgm} 中` }) : null,
    ]));
  }
  if (recap.quarters?.length) {
    let ours = 0;
    let theirs = 0;
    const rows = recap.quarters.map((q, i) => {
      ours += q.us;
      theirs += q.them;
      return [period(i + 1), show(q.us), show(q.them), `${show(ours)}–${show(theirs)}`];
    });
    body.append(table('分节走势', ['节次', us, them, '累计'], rows, 'soc-recap-splits'));
  }
  if (recap.moments?.length) {
    const moments = el('ol', {}, recap.moments.map(({ q, clock, text }) => {
      const stamp = [];
      if (Number.isInteger(q) && q > 0) stamp.push(period(q));
      if (Number.isFinite(clock) && clock >= 0) {
        const sec = Math.ceil(clock);
        stamp.push(`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
      }
      return el('li', {}, [stamp.length ? el('span.soc-recap-time', { text: stamp.join(' · ') }) : null, text]);
    }));
    body.append(el('section', {}, [el('h3', { text: '关键回合' }), moments]));
  }
  const lines = planRows(recap);
  if (recap.glass) lines.push(glassSummaryText(recap.glass));
  for (const e of recap.lastDefense || []) lines.push((e.q>4?'加时 '+(e.q-4):'第 4 节')+' · '+e.text);
  if (lines.length) {
    body.append(el('section', {}, [
      el('h3', { text: '赛前部署与战术实录' }),
      el('ul', {}, lines.map(text => el('li', { text }))),
    ]));
  }
  const history = recordBook(run, !!recap.playoff, null, recap.id);
  if (history) body.append(history);
  const five = fiveLedgerButton(recap.fiveLedger, recap, recap.players?.us);
  if (five) body.append(five);
  if (!isExpandedSeason(run) && (recap.players?.us?.length || recap.players?.them?.length)) body.append(assistFlowPanel(recap, us, them));
  const boxes = [['us', us], ['them', them]].filter(([side]) => recap.players?.[side]?.length);
  if (boxes.length) {
    const section = el('section.soc-recap-rosters', {}, el('h3', { text: '双方球员数据' }));
    const headers = ['球员', '得分', '篮板', '助攻', '抢断', '盖帽', '投篮', '三分', '罚球', '失误', '犯规'];
    for (const [side, sideName] of boxes) {
      const rows = recap.players[side].map(p => [
        p.name, show(p.pts), show(p.reb), show(p.ast), show(p.stl), show(p.blk),
        split(p.fgm, p.fga), split(p.tpm, p.tpa), split(p.ftm, p.fta), show(p.to), show(p.pf),
      ]);
      section.append(table(sideName, headers, rows, 'soc-recap-box'));
    }
    body.append(section);
  }
  if (!recap.quarters?.length && !recap.moments?.length && !lines.length && !boxes.length) {
    body.append(el('p.off-empty', { text: '这场比赛只保留了比分与简讯。' }));
  }
}

export function recapTeaser(run, recap, onClick) {
  return el('button.soc-recap-teaser', { type: 'button', onClick }, [
    el('span.soc-recap-kicker', { text: '最新战报 · 查看详细数据' }),
    el('span', { text: recap.title || matchup(run, recap) }),
    el('strong.soc-recap-score', { text: score(recap) }),
  ]);
}

export function gameRecapsPanel(run, records, recapId, { openIds, statLinksFor, seriesId } = {}) {
  const panel = el('section.soc-game-recaps', { 'aria-label': '比赛战报' }, [
    el('h2', { text: '比赛战报' }),
    el('p', { text: '从最新一场翻起。展开战报，可看分节比分、关键回合和双方球员数据。' }),
  ]);
  let target = null;
  if (recapId && !records.some(r => r.id === recapId)) {
    panel.append(el('p.off-empty', { text: '这场战报不在保留范围，可查看下方仍在档案中的比赛。' }));
  }
  if (!records.length) panel.append(el('p.off-empty', { text: '还没有战报。完成一场比赛后，战报会刊登在这里。' }));
  const detailById = new Map();
  const summaries = playoffSeriesSummaries(records);
  const jumpTo = (id) => {
    const entry = detailById.get(id);
    if (!entry) return;
    const { detail, populate } = entry;
    populate();
    detail.open = true;
    detail.scrollIntoView?.({ block: 'start' });
    detail.querySelector?.('summary')?.focus({ preventScroll: true });
  };
  let seriesTarget = null;
  for (const summary of summaries) {
    const card = seriesCard(run, summary, jumpTo);
    if (summary.finale.id === seriesId) seriesTarget = card;
    panel.append(card);
  }
  for (const recap of records) {
    const body = el('div.soc-recap-body');
    let filled = false;
    const populate = () => {
      if (filled) return;
      filled = true;
      fillBody(body, run, recap);
      const links = statLinksFor?.(recap);
      if (links) body.append(links);
    };
    const detail = el('details.soc-recap-card', { 'data-recap-id': recap.id, onToggle: () => {
      if (detail.open) populate();
    } }, [
      el('summary', {}, [
        el('span.soc-recap-summary-copy', {}, [
          el('span.soc-recap-kicker', { text: `第 ${recap.seasonNo} 季 · ${recap.series ? `${roundName(recap)} G${recap.series.gameNo} · 赛后大比分 ${seriesScore(recap)}（我方在前）` : recap.playoff ? '季后赛' : '常规赛'}` }),
          el('strong', { text: recap.title || matchup(run, recap) }),
          el('span', { text: matchup(run, recap) }),
        ]),
        el('strong.soc-recap-score', { text: score(recap) }),
      ]),
      body,
    ]);
    if (recap.id === recapId && !Array.isArray(openIds)) target = detail;
    if (target === detail || openIds?.includes(recap.id)) {
      populate();
      detail.open = true;
    }
    detailById.set(recap.id, { detail, populate });
    panel.append(detail);
  }
  return { node: panel, target, seriesTarget };
}
