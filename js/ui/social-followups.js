import { el } from './dom.js';
import { teamNameOf } from '../sim/draft-assets.js';
import { leagueLeaders } from '../state.js';

function historyLink(run, season) {
  return (run.history || []).some(h => h.seasonNo === season && Number(h.w) + Number(h.l) > 0)
    ? { tab: '队史', anchor: `stats-history-${season}`, label: `看第 ${season} 季队史` } : null;
}
export function socialStatTargets(run, { recap, year } = {}) {
  const current = run.seasonNo || 1;
  if (!recap) return year ? [historyLink(run, year - 1)].filter(Boolean) : [];
  if (recap.seasonNo !== current) return [historyLink(run, recap.seasonNo)].filter(Boolean);
  const list = [];
  const players = run.stats?.players || {};
  const ids = new Set((run.roster || []).map(p => p.id));
  if (run.stats?.team?.games > 1 && (recap.players?.us || []).some(p => ids.has(p.id) && players[p.id]?.gp > 1)) {
    list.push({ tab: '本赛季', anchor: 'stats-player-averages', label: '看本季球员场均' });
  }
  const names = new Set((recap.players?.them || []).map(p => p.name));
  if (run.stats?.team?.games > 1 && leagueLeaders(run, 10).some(p => p.team === recap.oppName && names.has(p.name))) {
    list.push({ tab: '联盟', anchor: 'stats-opponent-leaders', label: '看对手得分榜' });
  }
  return list;
}

export function openSocialStats(app, target, route) {
  const run = app.state;
  app.go('stats', { tab: target.tab, anchor: target.anchor, backLabel: '回到社媒', onBack: () => {
    if (app.state === run) app.go('social', route);
  } });
}

export function socialStatsLinks(targets, open) {
  if (!targets.length) return null;
  return el('div.soc-stat-links', { 'aria-label': '数据馆链接' }, targets.map(target =>
    el('button.btn.btn-outline.btn-sm', { type: 'button', text: target.label, onclick: () => open(target) })));
}

export function draftFollowupCopy(run, item) {
  const year = `第 ${item.year} 届`;
  const team = id => id ? teamNameOf(run, id) : '';
  const owner = team(item.ownerId);
  const number = Number.isInteger(item.number) && item.number > 0 ? `第 ${item.number} 顺位` : '';
  if (item.kind === 'prospect-drafted' || item.kind === 'prospect-undrafted') {
    if (!item.name || (item.kind === 'prospect-drafted' && (!owner || !number))) return null;
    const after = item.kind === 'prospect-undrafted' ? '落选，进入自由市场' : `被 ${owner} 以${number}选中`;
    return { tag: '新秀去向', title: `${item.name}${after}`, source: `${year}选秀风向曾点名${item.cue ? `：「${item.cue}」` : '。'}` };
  }
  if (!['pick-number','pick-drafted'].includes(item.kind)) return null;
  const original = team(item.originalTeamId);
  const other = team(item.sourceTeamId);
  if (!original || !number || !other || !['sent','acquired'].includes(item.direction)) return null;
  if (item.kind === 'pick-drafted' && (!item.name || !owner)) return null;
  const traded = item.direction === 'sent' ? `送给 ${other}` : `从 ${other} 换来`;
  return {
    tag: item.kind === 'pick-drafted' ? '签位兑现' : '签位落点',
    title: item.kind === 'pick-drafted' ? `${owner}用${number}选中 ${item.name}` : `${original}原属首轮签落在${number}。`,
    source: `${item.tradeSeason ? `第 ${item.tradeSeason} 季交易：` : '来源交易：'}${traded}的${original}原属首轮签（${year}）。`,
  };
}

export function draftFollowupPanel(run, records, open) {
  const panel = el('section.soc-sec.soc-draft-followups', { 'aria-label': '选秀后续' }, [
    el('h2', { text: '选秀后续' }), el('p', { text: '看曾关注的新秀和换过的首轮签，后来去了哪里。' }),
  ]);
  const list = el('div.soc-feed-list');
  for (const item of records) {
    const entry = draftFollowupCopy(run, item);
    if (!entry) continue;
    const article = el('article.soc-post', { 'data-followup-id': item.id }, [
      el('div.soc-post-top', {}, [el('span.soc-tag', { text: entry.tag }), el('span', { text: `第 ${item.year} 届` })]),
      el('h3', { text: entry.title }), el('p', { text: entry.source }),
    ]);
    const link = socialStatsLinks(socialStatTargets(run, { year: item.year }), open);
    if (link) article.append(link);
    list.append(article);
  }
  if (!list.childElementCount) panel.append(el('p.off-empty', { text: '暂时没有可确认的选秀后续。' }));
  panel.append(list);
  return panel;
}
