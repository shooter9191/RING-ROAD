import { newRun } from '../state.js';
import { inRescueSpace } from '../save-space.js';
import { RESCUE_SCENARIO, RESCUE_FORMAT, isExpandedSeason } from './season-format.js';

export function rescueBrief(run) {
  if(!run)return null;
  const start=run.season, games=start?.games?.slice(0,7);
  if (run.seasonNo!==2 || !isExpandedSeason(run) || start?.idx!==7 || !games?.every(g=>g.result) || run.roster.length!==8) return null;
  const wins=games.filter(g=>g.result.us>g.result.them).length;
  const guard=run.roster.find(p=>p.pos==='PG' && p.injury>0);
  if (!guard || wins!==2 || start.record.w!==wins || start.record.l!==7-wins || start.games.slice(7).some(g=>g.result))return null;
  return {guard, wins, losses:7-wins, games, remaining:start.games.length-games.length,
    expiring:run.roster.filter(p=>p.contract===1)};
}
export function takeOver(template) {
  if(!inRescueSpace() || !rescueBrief(template))return null;
  const r=structuredClone(template),fresh=newRun({seed:r.seed,seasonFormat:'expanded15'});
  r.onlineKeyId=fresh.onlineKeyId;r.createdAt=fresh.createdAt;
  r.scenario={id:RESCUE_SCENARIO};r.seasonFormat=RESCUE_FORMAT;
  return r;
}
