// 只在这场真正结算时记七场的排名；不拿日后阵容或排名倒推当时的位置。
import { isExpandedSeason, tradeWindowAfter } from './season-format.js';

function fromGames(run, rows) {
  if (!isExpandedSeason(run) || run.season?.games?.length !== 15 || run.season.idx < tradeWindowAfter(run)) return null;
  const games = run.season.games.slice(0, tradeWindowAfter(run)).map(g => g.result);
  if (!games.every(g => g && Number.isFinite(g.us) && Number.isFinite(g.them) && g.us !== g.them)) return null;
  const wins = games.filter(g => g.us > g.them).length;
  const quarters = games.every(g => Array.isArray(g.quarters) && g.quarters.length >= 4 &&
    g.quarters.slice(0, 4).every(q => Number.isFinite(q?.us) && Number.isFinite(q?.them)))
    ? [0, 1, 2, 3].map(i => games.reduce((n, g) => n + g.quarters[i].us - g.quarters[i].them, 0)) : null;
  const mine = rows?.find(r => r.me || r.id === 'me'), cutoff = rows?.find(r => r.seed === 8);
  return { games: games.length, wins, losses:games.length-wins, rank:mine?.seed ?? null, cutoffWins:cutoff?.w ?? null,
    forPoints:games.reduce((n,g)=>n+g.us,0), againstPoints:games.reduce((n,g)=>n+g.them,0), quarters };
}

export function captureMidpoint(run, standingsFor) {
  if (!isExpandedSeason(run) || run.season.idx !== tradeWindowAfter(run) || run.season.midseasonReport) return;
  const report = fromGames(run, standingsFor(run));
  if (report) run.season.midseasonReport = report;
}

export function midpointReport(run) {
  if (!isExpandedSeason(run) || run.season?.games?.length !== 15 || run.season.idx < tradeWindowAfter(run)) return null;
  return run.season.midseasonReport || fromGames(run, null);
}
