import { el } from './dom.js';
import { PLAN_BY_ID } from '../data/scouting.js';
import { OFF_TACTICS, DEF_TACTICS } from '../sim/engine.js';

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

function fillBody(body, run, recap) {
  const us = teamName(run);
  const them = recap.oppName || '对手';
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
  if (lines.length) {
    body.append(el('section', {}, [
      el('h3', { text: '赛前部署与战术实录' }),
      el('ul', {}, lines.map(text => el('li', { text }))),
    ]));
  }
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

export function gameRecapsPanel(run, records, recapId, { openIds, statLinksFor } = {}) {
  const panel = el('section.soc-game-recaps', { 'aria-label': '比赛战报' }, [
    el('h2', { text: '比赛战报' }),
    el('p', { text: '从最新一场翻起。展开战报，可看分节比分、关键回合和双方球员数据。' }),
  ]);
  let target = null;
  if (recapId && !records.some(r => r.id === recapId)) {
    panel.append(el('p.off-empty', { text: '这场战报不在保留范围，可查看下方仍在档案中的比赛。' }));
  }
  if (!records.length) panel.append(el('p.off-empty', { text: '还没有战报。完成一场比赛后，战报会刊登在这里。' }));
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
          el('span.soc-recap-kicker', { text: `第 ${recap.seasonNo} 季 · ${recap.playoff ? '季后赛' : '常规赛'}` }),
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
    panel.append(detail);
  }
  return { node: panel, target };
}
