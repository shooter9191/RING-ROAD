// 选秀签情报只取当前联盟积分榜和已公开的顺位，不运行抽签。
import { teamNameOf } from '../sim/draft-assets.js';
import { publicPickMarket, tradePickStandings } from '../sim/public-pick-market.js';
import { el } from './dom.js';

export { tradePickStandings };

function draftPickStatus(pick, market) {
  const fallback = pick.round === 1 ? '未抽签' : '顺位未定';
  if (market.draftYear !== pick.year) return fallback;
  const number = market.numbers.get(`${pick.round}:${pick.orig}`);
  if (number) return `第 ${number} 顺位${pick.round === 2 ? '（次轮）' : ''}`;
  return pick.round === 1 && market.revealed ? '尚未揭晓' : fallback;
}

export function tradePickInfo(run, pick, standings, market = publicPickMarket(run, standings)) {
  return {
    title: `第 ${pick.year} 季选秀 · ${pick.round === 1 ? '首轮' : '次轮'}签`,
    origin: teamNameOf(run, pick.orig) || '未知球队',
    owner: pick.owner === 'me' ? '你' : teamNameOf(run, pick.owner) || '未知球队',
    standing: standings.get(pick.orig) || null,
    status: draftPickStatus(pick, market),
  };
}

export function renderTradePickInfo(run, pick, market) {
  const { title, origin, owner, standing, status } = tradePickInfo(run, pick, market.standings, market);
  const form = standing
    ? `原队本季 ${standing.w} 胜 ${standing.l} 负${standing.rank ? ` · 第 ${standing.rank} / ${standing.total}` : ''}`
    : '原队本季暂无战绩';
  const basis = pick.round === 2 ? '次轮定价' : market.draftYear === pick.year && market.numbers.has(`1:${pick.orig}`)
    ? '按公开顺位估值' : !standing ? '按起价估值' : pick.year > market.season + 1 ? '战绩参考 · 远期折价' : '按原队战绩估值';
  return el('span.tr-pick-info', {}, [
    el('b', { text: title }),
    el('small', { text: `原属 ${origin} · 现持有 ${owner}` }),
    el('small', { text: `${form} · ${status} · ${basis}` }),
  ]);
}
