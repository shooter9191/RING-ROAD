// 史料只作展示证据；不更改比赛卡或模拟结果。同季效力不等于证实过这五人一起首发。
import { ALL_BY_ID, editionStatLine } from '../data/player-editions.js';
import { opponentYear, seasonForYear } from '../sim/opponent-rotation.js';
export function opponentProvenance(p,team) {
  if (p.realRookie) return '王朝新秀';
  if (p.rosterOrigin !== 'named') return '模拟轮换';
  const card=ALL_BY_ID[p.sourceId], season=seasonForYear(opponentYear(team));
  if (!card || !season || card.edition?.estimated || card.edition?.season !== season) return '模拟选用';
  const row=editionStatLine(card);
  const abbr=team.abbr==='WAS'&&opponentYear(team)===1978?'WSB':team.abbr;
  return row.league==='NBA' && row.season===season && row.teams?.includes(abbr) ? '同季效力有据' : '模拟选用';
}
