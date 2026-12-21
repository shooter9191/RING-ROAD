// 选秀签情报只取当前联盟积分榜和已公开的顺位，不运行抽签。
import { simulateStandings } from '../state.js';
import { lotteryNightOf, teamNameOf } from '../sim/draft-assets.js';
import { el } from './dom.js';

export function tradePickStandings(run) {
  const season = run.season;
  const rows = season?.standings?.length ? season.standings
    : season?.idx > 0 ? simulateStandings(run) : [];
  return new Map(rows.filter(({ w, l }) => Number.isInteger(w) && Number.isInteger(l) && w + l > 0)
    .map(({ id, w, l, seed }) => [id, {
      w, l, rank: Number.isInteger(seed) && seed > 0 ? seed : null, total: rows.length,
    }]));
}

function draftPickStatus(run, pick) {
  const fallback = pick.round === 1 ? '未抽签' : '顺位未定';
  const off = run.offseason;
  const draft = off?.draft;
  if (draft?.year !== pick.year) return fallback;

  const night = lotteryNightOf(off);
  if (night && pick.round === 1) {
    const result = [...night.top, ...night.rest].find((row) => row.orig === pick.orig);
    return result?.number > 0 ? `第 ${result.number} 顺位` : night.top.length ? '尚未揭晓' : fallback;
  }
  // 没有抽签夜的流程，须进入选秀或已结束；有抽签夜须揭晓完毕，再展示次轮位置。
  if (night ? night.next !== null : !draft.complete && !['draft', 'fill', 'ready'].includes(off.step)) return fallback;
  const roundSlots = (draft.slots || []).filter((slot) => slot.round === pick.round);
  const idx = roundSlots.findIndex((slot) => slot.assetId === pick.id);
  return idx < 0 ? fallback : `第 ${idx + 1} 顺位${pick.round === 2 ? '（次轮）' : ''}`;
}

export function tradePickInfo(run, pick, standings) {
  return {
    title: `第 ${pick.year} 季选秀 · ${pick.round === 1 ? '首轮' : '次轮'}签`,
    origin: teamNameOf(run, pick.orig) || '未知球队',
    owner: pick.owner === 'me' ? '你' : teamNameOf(run, pick.owner) || '未知球队',
    standing: standings.get(pick.orig) || null,
    status: draftPickStatus(run, pick),
  };
}

export function renderTradePickInfo(run, pick, standings) {
  const { title, origin, owner, standing, status } = tradePickInfo(run, pick, standings);
  const form = standing
    ? `原队本季 ${standing.w} 胜 ${standing.l} 负${standing.rank ? ` · 第 ${standing.rank} / ${standing.total}` : ''}`
    : '原队本季暂无战绩';
  return el('span.tr-pick-info', {}, [
    el('b', { text: title }),
    el('small', { text: `原属 ${origin} · 现持有 ${owner}` }),
    el('small', { text: `${form} · ${status}` }),
  ]);
}
