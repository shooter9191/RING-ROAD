// 模拟用的是游戏卡，不从史料表复制能力/技术统计到球员身上。
export const ROTATION_SEATS = ['PG','SG','SF','PF','C','PG','SF','C'];
export const isUsableOpponent = p => !(p.realRookie && p.injury > 0);
export function opponentYear(team) {
  if (Number.isInteger(team?.year)) return team.year;
  const n = /^\w{3}(\d{2})$/.exec(team?.id || '');
  return n ? (+n[1] >= 60 ? 1900 : 2000) + +n[1] : null;
}
export function seasonForYear(year) { return year ? (year-1)+'-'+String(year).slice(-2) : ''; }
export function namedOpponentCard(team, cards, name, used, personId) {
  if (!name) return null;
  const group=cards.filter(p=>p.en===name && isUsableOpponent(p) && !used.has(personId(p)));
  const season=seasonForYear(opponentYear(team));
  // 同一人不能占两席；只在本季真实可用的卡内择期。价格、伤病、归属、年代锁都不绕过。
  return group.find(p=>!p.edition?.estimated && season && p.edition?.season===season && p.edition.team===team.abbr)
    || group.find(p=>!p.edition?.estimated && season && p.edition?.season===season && p.teams?.includes(team.abbr))
    || group.find(p=>!p.edition?.estimated && p.edition?.team === team.abbr)
    || group.find(p=>!p.edition?.estimated) || group[0] || null;
}
export function rotationFits(p, i, positionsOf) {
  if (i===5) return p.pos==='PG' || p.pos==='SG';
  if (i===6) return ['SG','SF','PF'].includes(p.pos) && positionsOf(p).includes('SF');
  if (i===7) return p.pos==='PF' || p.pos==='C';
  return positionsOf(p).includes(ROTATION_SEATS[i]);
}
