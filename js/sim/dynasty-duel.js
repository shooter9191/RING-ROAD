// 只归本档的手动纪念位，不参与最强三套的排序，也不导出到挑战榜。
import { captureChallengeLineup, hasChallengeOrder } from './challenge-lineups.js';
import { teamProfile } from './ratings.js';
import { isRankedRun } from '../data/challenges.js';

export function seasonToSeal(run) {
  if (!run || run.phase !== 'result' || run.offseason || !isRankedRun(run) || run.period) return null;
  const season=run.season, games=season?.games;
  if (!games?.length || season.idx !== games.length || !games.every(g=>g.result)) return null;
  const players=captureChallengeLineup(run);
  if (players.length !== 8 || !hasChallengeOrder(players)) return null;
  return {seasonNo:run.seasonNo||1, paper:Math.round(teamProfile(run).overall*10)/10,
    w:season.record.w, l:season.record.l, champion:!!run.champion,
    teamName:`${run.team.city}${run.team.name}`, teamAbbr:run.team.abbr, players};
}
export function pastSeasonEntry(run) {
  const s=run?.sealedSeason;
  if (!s || s.seasonNo >= (run.seasonNo||1) || run.roster?.length!==8 || s.players?.length!==8 || !hasChallengeOrder(s.players)) return null;
  return {id:'sealed-season-'+s.seasonNo, name:`第 ${s.seasonNo} 季 · ${s.teamName}`, seasonNo:s.seasonNo, players:s.players, teamAbbr:s.teamAbbr};
}
// 客队使用独立的比赛 ID，照样保留准确卡面来源；即使导入档本队 ID 也叫 c0，不会串统计。
export function separateOpponentIds(opponent,homeRoster) {
  const occupied=new Set(homeRoster.map(p=>p.id));
  for (const [i,p] of opponent.players.entries()) {
    let key='past:'+i; while(occupied.has(key))key='past:'+key;
    occupied.add(key);p.id=key;
  }
  return opponent;
}
