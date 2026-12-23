import { positionsOf, POS_ORDER, overallOf } from '../sim/ratings.js';
import { pickTradeValue } from '../sim/market.js';

const ovr = p => p.overall ?? overallOf(p.r);
const byOvr = (a, b) => ovr(b) - ovr(a) || String(a.id).localeCompare(String(b.id));
export function newMarketView() {
  return { position: '', sort: 'ovr', pickSort: { in: 'value', out: 'value' }, open: { first: true, reserve: false } };
}

// The official desk groups by contracted seat before filtering: a PG may be a reserve and an injured starter keeps their seat.
export function officialGroups(players,view,salary,rows){
  const all=players,used=new Set(rows.filter(q=>Number.isInteger(q.seat)&&q.seat>=0&&q.seat<5).map(q=>q.cardId));
  const order = (a, b) => (view.sort === 'salary' ? salary(b) - salary(a)
    : view.sort === 'position' ? POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) : 0) || byOvr(a, b);
  const visible = all.filter(p => !view.position || positionsOf(p).includes(view.position));
  return { first: visible.filter(p => used.has(p.id)).sort(order), reserve: visible.filter(p => !used.has(p.id)).sort(order) };
}

export function sortMarketPicks(picks, mode, market) {
  return [...picks].sort((a, b) => (mode === 'year' ? a.year - b.year : 0)
    || pickTradeValue(b, market) - pickTradeValue(a, market) || a.year - b.year || String(a.id).localeCompare(String(b.id)));
}
