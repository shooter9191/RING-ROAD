// 展示层快照，与手动社媒动态分开计数。只读结算时已有的数据。
import { isExpandedSeason } from './season-format.js';
import { buzzerEvidence } from './score-evidence.js';
import { gameNews } from './news.js';
import { findTeam } from '../data/teams.js';
import { finalAttemptSnapshot, replayAttemptOf } from './final-attempt.js';
import { checkedAssistFlow } from './assist-flow.js';
import { fiveLedgerRows } from './five-ledger.js';
import { retainFranchiseNames } from './franchise-records.js';

import { archivePractice } from './practice-capture.js';
import { archiveJerseyGames } from './jersey-keepsake.js';
import { glassSummary } from './glass-plan.js';

const LIMIT = 20;
const BOX_FIELDS = ['pts', 'ast', 'stl', 'blk', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'to', 'pf', 'sec'];
const isSide = (side) => side === 'us' || side === 'them';
const finite = Number.isFinite;

export function gameRecaps(run) {
  return Array.isArray(run?.gameRecaps) ? run.gameRecaps : [];
}

export function gameRecapOf(run, id) {
  return gameRecaps(run).find((item) => item?.id === id) || null;
}

function playerRows(game, side, rookieIdentity = false) {
  const roster = game?.rosters?.[side];
  if (!Array.isArray(roster)) return [];
  return roster.flatMap(({ id, cn, sourceId, realRookie }) => {
    const box = game.box?.[id];
    if (!box) return [];
    const row = { id, name: cn };
    // 实验档的真人新秀交手：对手 o0 只是席位；不靠同名猜哪张卡。
    if (rookieIdentity && realRookie === true && typeof sourceId === 'string' && sourceId) row.sourceId = sourceId;
    for (const key of BOX_FIELDS) {
      if (finite(box[key])) row[key] = box[key];
    }
    if (finite(box.reb)) row.reb = box.reb;
    else if (finite(box.orb) && finite(box.drb)) row.reb = box.orb + box.drb;
    return [row];
  }).sort((a, b) => (b.pts ?? -1) - (a.pts ?? -1));
}

export function recapTeamTotals(game) {
  const side = (key) => {
    const rows = playerRows(game, key);
    const result = {};
    for (const field of [...BOX_FIELDS, 'reb']) {
      if (rows.length && rows.every((r) => finite(r[field]))) {
        result[field] = rows.reduce((sum, r) => sum + r[field], 0);
      }
    }
    return result;
  };
  return { us: side('us'), them: side('them') };
}

function lastShot(game, entry) {
  const shot = replayAttemptOf(game);
  if (!shot || !isSide(shot.side) || !['make', 'miss'].includes(shot.kind)) return null;
  const name = game.rosters?.[shot.side]?.find((p) => p.id === shot.by)?.cn;
  if (!name) return null;
  const points = shot.kind === 'make' && (shot.pts === 2 || shot.pts === 3) ? shot.pts : null;
  const scored = shot.score?.us === entry.us && shot.score?.them === entry.them;
  const decisive = shot.kind === 'make' && !!buzzerEvidence(game, entry)?.decisive;
  const text = points ? `${name} 命中 ${points} 分球${scored ? `，比分 ${entry.us}-${entry.them}` : ''}`
    : shot.kind === 'miss' ? `${name} 最后一次运动战出手未中` : '';
  return { name, decisive, text, q: shot.q, clock: shot.clock };
}

function notableMoments(game, shot) {
  const result = [];
  // 临场只有可靠的最终一投；快进另外保留精选的可复核招牌命中。
  if (shot?.text) result.push(moment(shot.text, shot.q, shot.clock));
  const drawn=game?.lastOffball;
  if (drawn?.text) result.push(moment('点名无球：'+drawn.text,drawn.q,drawn.clock));
  const zone=game?.lastZoneRead;
  if (zone?.text) result.push(moment('高位破联防：'+zone.text,zone.q,zone.clock));
  const events = Array.isArray(game?.highlightEvents) ? game.highlightEvents : [];
  for (let i = events.length - 1; i >= 0 && result.length < 4; i--) {
    const event = events[i];
    if (event.kind !== 'make' || !event.sig || !isSide(event.side) || ![2, 3].includes(event.pts)) continue;
    if (shot && shot.q === event.q && shot.clock === event.clock) continue;
    const name = game.rosters?.[event.side]?.find((p) => p.id === event.by)?.cn;
    if (name) result.push(moment(`招牌回合「${event.sig}」：${name} 命中 ${event.pts} 分`, event.q, event.clock));
  }
  return result;
}

function moment(text, q, clock) {
  return { text, ...(Number.isInteger(q) && q > 0 ? { q } : {}), ...(finite(clock) && clock >= 0 ? { clock } : {}) };
}

const impact = (p) => p.pts + 0.7 * (p.reb ?? 0) + 0.7 * (p.ast ?? 0)
  + 1.2 * (p.stl ?? 0) + 1.2 * (p.blk ?? 0) - (p.to ?? 0);

function bestPlayer(players) {
  const candidates = [...players.us, ...players.them].filter((p) => p.name && finite(p.pts) && (p.sec > 0 || (!finite(p.sec) && p.pts > 0)));
  let best = null;
  for (const p of candidates) if (!best || impact(p) > impact(best)) best = p;
  return best;
}

export function recordGameRecap(run, id, entry, game, { planImpact, tacticLedger, series } = {}) {
  if (!run || typeof id !== 'string' || !id || !finite(entry?.us) || !finite(entry?.them)) return null;
  const existing = gameRecapOf(run, id);
  if (existing) return existing;
  const recent = gameRecaps(run);
  const players = { us: playerRows(game, 'us'), them: playerRows(game, 'them', isExpandedSeason(run)) };
  const quarters = Array.isArray(entry.quarters) && entry.quarters.every((q) => finite(q?.us) && finite(q?.them))
    ? entry.quarters.map(({ us, them }) => ({ us, them })) : [];
  const shot = lastShot(game, entry);
  const finalAttempt = finalAttemptSnapshot(game, run, findTeam(entry.oppId));
  const glass = glassSummary(game);
  const best = bestPlayer(players);
  const scoring = [...players.us, ...players.them].filter((p) => p.name && p.pts >= 50).sort((a, b) => b.pts - a.pts)[0];
  const top = best ? { cn: best.name, pts: best.pts, reb: best.reb, ast: best.ast } : entry.top;
  // 快模拟季后赛没有改年鉴连续场次；不能把上一场的旧连败拿来当本场数字。
  const news = gameNews(run, { ...entry, quarters, top }, {
    recap: true, decisiveName: shot?.decisive ? shot.name : null,
    scoringLeader: scoring ? { cn: scoring.name, pts: scoring.pts } : entry.top,
  });
  const lastPractice = !isExpandedSeason(run) && archivePractice(game);
  const item = {
    id, seasonNo: entry.seasonNo ?? run.seasonNo, playoff: !!entry.playoff, oppName: entry.oppName || '对手',
    us: entry.us, them: entry.them, win: !!entry.win, title: news.lead,
    ...(entry.deficitSource === 'possessions' ? {maxUsDeficit:entry.deficit} : {}),
    quarters, players, moments: notableMoments(game, shot),
    ...(checkedAssistFlow(game.assistFlow, players) ? { assistFlow: structuredClone(game.assistFlow) } : {}),
    ...(fiveLedgerRows(game?.fiveLedger, entry) ? {fiveLedger:structuredClone(game.fiveLedger)} : {}),
    ...(finalAttempt ? { finalAttempt } : {}),
    ...(lastPractice ? { lastPractice } : {}),
    ...(glass ? { glass } : {}),
    ...(game.lastDefenseRecap?.length ? {lastDefense:structuredClone(game.lastDefenseRecap)} : {}),
    ...(entry.playoff && series ? { series: { ...series } } : {}),
    planImpact: planImpact ? structuredClone(planImpact) : null,
    tacticLedger: tacticLedger ? structuredClone(tacticLedger) : null,
  };
  run.gameRecaps = [item, ...recent].slice(0, LIMIT);
  if (lastPractice) {
    let kept=0;
    for (const old of run.gameRecaps) if (old.lastPractice && ++kept > 2) delete old.lastPractice;
  }
  archiveJerseyGames(run, item, recent);
  retainFranchiseNames(run, item);
  return item;
}

const played = (p) => p?.name && finite(p.pts) && p.sec > 0;

export function playoffHighlights(recap) {
  const rows = ['us', 'them'].flatMap(side => (recap.players?.[side] ?? []).filter(played).map(p => ({ ...p, side })));
  const best = bestPlayer({ us: rows, them: [] });
  // 不给短时间替补贴标签；大量出手、命中率明显偏低，而且没有其它数据撑起表现，才写失准。
  const slump = rows.filter(p => p !== best && p.sec >= 900 && p.fga >= 10 && finite(p.fgm)
    && p.fgm / p.fga <= 0.27 && impact(p) <= 15)
    .sort((a,b) => (b.fga * .4 - b.fgm) - (a.fga * .4 - a.fgm))[0] ?? null;
  return { best, slump };
}

function seriesMvp(games) {
  if (games.some(g => !g?.players?.us?.some(played) || !g?.players?.them?.some(played))) return null;
  const total = new Map();
  for (const g of games) {
    for (const side of ['us', 'them']) {
      for (const p of g.players[side].filter(played)) {
        // 对手球员席位号可复用，必须按姓名和球队区分旧档里曾经被重抽的球员。
        const key = JSON.stringify([side, p.name]);
        const row = total.get(key) ?? { name: p.name, side, impact: 0, pts: 0, reb: 0, ast: 0 };
        row.impact += impact(p);
        for (const stat of ['pts','reb','ast']) row[stat] += p[stat] ?? 0;
        total.set(key,row);
      }
    }
  }
  return [...total.values()].sort((a,b) => b.impact - a.impact)[0] ?? null;
}

export function playoffSeriesSummaries(records) {
  const byId = new Map(records.map(r => [r.id, r]));
  return records.filter(r => r.playoff && r.series?.finished && [3,4,5,6,7].includes(r.series.gameNo)).map(finale => {
    const { roundIndex, gameNo } = finale.series;
    const games = Array.from({ length:gameNo }, (_,i) => {
      const game = byId.get(`s${finale.seasonNo}-p${roundIndex+1}-g${i+1}`);
      return game?.playoff && game.oppName === finale.oppName ? game : null;
    });
    let comeback = null;
    games.forEach((game, index) => {
      if (!game?.win || !game.quarters?.length) return;
      let margin = 0, deficit = 0;
      for (const quarter of game.quarters) {
        margin += quarter.us - quarter.them;
        deficit = Math.max(deficit,-margin);
      }
      if (Number.isInteger(game.maxUsDeficit)) deficit = game.maxUsDeficit;
      if (deficit >= 8 && (!comeback || deficit > comeback.deficit)) comeback = { gameNo:index+1, deficit,
        ...(Number.isInteger(game.maxUsDeficit) ? {source:'possessions'} : {}) };
    });
    return { finale, games, mvp:seriesMvp(games), comeback };
  });
}
