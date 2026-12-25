import {upgradeSeasonFormat,regularSeasonLength} from './sim/season-format.js';
import {officialHealth} from './sim/official-integrity.js';
import {durableOfficial,markedOfficial,inVerifiedMigration} from './sim/official-mode.js';
import {settlePeerTrades} from './sim/official-peer-trade.js';
import {beginSummerFacts,closeSummerFacts} from './sim/official-summer.js';
import {openOfficialSeason} from './sim/official-court.js';
import {activeTradeSubsidy10,subsidyMode,tradeReceiptIssue} from './sim/trade-subsidy.js';
import {usesOfficialMarket,beginOfficialMarketYear,refreshOfficialFreeAgency,availableToSign,noteUserSigning,noteUserDeparture,officialOpeningBlock,deferMarketDex,signingCard,officialUserTurn,atomicHumanDraft,noteOfficialRenewal} from './sim/official-market.js';
import { hasFourthReserve } from './sim/fourth-reserve.js';
import { playerFocus, redistributeGrowth, focusReceipt } from './sim/rookie-development.js';
import { openBidding, reservedBidMoney, summerSeats, ageSummerContracts } from './sim/summer-contracts.js';
import { namedOpponentCard } from './sim/opponent-rotation.js';
import { captureChallengeLineup } from './sim/challenge-lineups.js';
// 王朝引擎：老化、退役、合同、选秀、休赛期、下一季。
// 这里只动「名单和赛季状态」，比赛引擎一行不碰。

import { rng, clamp, toast } from './ui/dom.js';
import { bumpDex } from './ui/dex.js';
import { overallOf, salaryOf, teamProfile, POS_ORDER, fitFactor, posLabel, injuryRotation } from './sim/ratings.js';
import { ALL_PLAYERS, personIdOf } from './data/player-editions.js';
import { CHAMPION_TEAMS } from './data/champions.js';
import { seasonTeams } from './data/teams.js';
import { faceIndex } from './data/virtual-face.js';
import { retireKit } from './data/uniforms.js';
import { makeRookieClass, makeFreeAgents } from './data/rookies.js';
import { ensureDraftClasses } from './sim/draft-classes.js';
import { rookieRightsOf, setRookieRights, realRookieFreeAgents, realRookiesOwnedBy, canSignRealRookie, developRealRookie, developTrackedRookies, lockedRealRookiePersons } from './sim/real-rookie-draft.js';
import { buildSchedule, expandedSettlementBlocked, ROSTER_SIZE } from './state.js';
import { creditTeamCareer, rememberTeamDeparture, restoreTeamCareer } from './sim/team-career.js';
import { endPledges, freezePledgeRegular, pledgeDeparture, rememberRookieClass, settlePledgeSeason } from './sim/dynasty-pledges.js';
import { gameRecapOf } from './sim/game-recaps.js';
import { DYNASTY_MAX_SEASONS, isRankedRun, withinSigningRating } from './data/challenges.js';
import { scheduleRotationContext } from './sim/schedule-rotation.js';
import { advanceSocialSeason, marketStarFreeAgents, capLimit, socialCapBonus, marketDiscount } from './sim/social.js';
import { entryAgeOf, ensureTrades } from './sim/market.js';
import { settleDraftFollowups } from './sim/draft-followups.js';
import { removeFromTradeRosters } from './sim/player-ownership.js';
import { ensurePickAssets, recordDraftPick, initDraftState, userDraftSlot, finishDraftOnDeparture } from './sim/draft-assets.js';

const BASE_CAP = 140;
const DIMS = ['off', 'def', 'play', 'reb', 'phys', 'clutch'];

/** 一个王朝最多打多少季：15 季（每年休赛期都可以提前收官） */
export { DYNASTY_MAX_SEASONS };

/** 王朝分数：穹顶上所有球衣的队史评分之和 */
export function dynastyScore(run) {
  return (run.retiredJerseys || []).reduce((s, j) => s + (j.score || 0), 0);
}

/** 王朝能不能收尾：每年休赛期都可以提前收官 */
export function canEndDynasty(run) {
  const seasons = run.career?.seasons || run.seasonNo || 0;
  return seasons >= 1;
}

/** 收尾：结算数据打包，供结算页和排行榜使用 */
export function endDynasty(run) {
  if (!run.offseason && run.phase === 'result') settlePledgeSeason(run);
  endPledges(run);
  const jerseys = (run.retiredJerseys || []).slice().sort((a, b) => b.score - a.score);
  const score = dynastyScore(run);
  const c = run.career || { w: 0, l: 0, titles: 0, seasons: 0 };
  run.dynastyEnded = true;
  run.phase = 'legacy';
  run.legacy = {
    score,
    seasons: c.seasons || run.seasonNo || 1,
    wins: c.w,
    losses: c.l,
    titles: c.titles,
    jerseys: jerseys.length,
    best: jerseys.length ? Math.round(jerseys[0].score) : 0,
    topJersey: jerseys[0] || null,
    rafters: jerseys,
  };
  return run.legacy;
}

/** 年龄曲线：26 岁前涨，27–29 平台，30 后下滑，越老掉得越快 */
function ageStep(age, p) {
  // 天选之子：长得比别人快，越接近自己的上限长得越慢；27 岁到顶，之后掉得又早又狠
  if (p && p.phenom) {
    const gap = Math.max(0, (p.ceiling || 102) - (p.overall || 60));
    // 前三季是毛坯，练得慢；22–25 岁开窍，26–27 岁最后的冲刺
    if (age <= 21) return clamp(gap * 0.26, 1.6, 2.8);
    if (age <= 25) return clamp(gap * 0.58, 2.4, 5.6);
    if (age <= 27) return clamp(gap * 0.80, 3.0, 7.2);
    if (age <= 28) return 0.6;
    if (age <= 30) return -3.0;
    if (age <= 32) return -4.6;
    return -6.0;
  }
  if (age <= 25) return 1.8;
  if (age <= 28) return 0.6;
  if (age <= 31) return -2.2;
  if (age <= 33) return -3.4;
  return -4.8;
}

/**
 * 队史评分：冠军最重，其次效力年限和队史总得分，当过门面（巅峰 ≥88）再加一点。
 * 门槛 120，而且必须先满足「拿过冠军」或「待满 12 季且巅峰 ≥86」——不然三年替补也能挂。
 */
export function legacyScore(p) {
  const seasons = p.teamSeasons || 0;
  const titles = p.teamTitles || 0;
  const pts = p.teamPts || 0;
  const star = (p.peakOvr || 0) >= 88 ? 8 : 0;
  return Math.round(seasons * 8 + titles * 55 + pts / 80 + star);
}

export const JERSEY_THRESHOLD = 120;

/** 先过资格线，再看分数 */
export function qualifiesForJersey(p) {
  const titles = p.teamTitles || 0;
  const seasons = p.teamSeasons || 0;
  const peak = p.peakOvr || p.overall || 0;
  const gate = titles >= 1 || (seasons >= 12 && peak >= 86);
  return gate && legacyScore(p) >= JERSEY_THRESHOLD;
}

/** 比赛前：把伤停的人换下去。愿意带伤上阵的（p.playHurt）留场上，按 82% 能力打 */
export function prepareGameLineup(run) {
  const lineup = run.lineup;
  if (!lineup?.starters) return { subs: [] };
  // 末节待命是本场预案，交给 createGame 做临时首发，不永久改写原先排好的首发。
  if (run.fourthReserveIds?.length && run.roster?.some(p => hasFourthReserve(run, p))) return { subs: [] };
  const byId = new Map((run.roster || []).map(p => [p.id, p]));
  const next = injuryRotation(lineup.starters.map(id => byId.get(id)), (lineup.bench || []).map(id => byId.get(id)));
  if (next.subs.length) {
    lineup.starters = next.starters.map((p, i) => p?.id || lineup.starters[i]);
    lineup.bench = next.bench.filter(Boolean).map(p => p.id);
  }
  return { subs: next.subs };
}

/** 赛后：只看实际出场时间；同意带伤上而未上场仍属休养，应急上场也会加重伤势。 */
export function tickInjuries(run, box = null) {
  delete run.fourthReserveIds; // 本场选择不随伤停跨场沿用。
  const healed = [];
  const worse = [];
  for (const p of run.roster || []) {
    if (!p.injury) { p.playHurt = false; continue; }
    const played = box ? (box[p.id]?.sec || 0) > 0 : !!p.playHurt;
    if (played) {
      p.injury += 1;
      worse.push(p);
    } else {
      p.injury -= 1;
      if (p.injury <= 0) { p.injury = 0; healed.push(p); }
    }
    p.playHurt = false;
  }
  return { healed, worse };
}

/** 比赛后：有人伤停。第一季不打伤病；常规赛 16%、季后赛 4%（季后赛一场伤就可能改变冠军归属，所以压得很低）。
 *  替补也会伤——这样八人深度才真的有价值。 */
export function rollInjury(run, seed, inPlayoffs = false) {
  if ((run.seasonNo || 1) <= 1) return null;
  const r = rng(seed >>> 0);
  if (r() > (inPlayoffs ? 0.04 : 0.16)) return null;
  const pool = (run.roster || []).filter((p) => !p.injury);
  if (!pool.length) return null;
  const p = pool[Math.floor(r() * pool.length)];
  // 基本只伤一场，偶尔两场
  p.injury = r() < 0.88 ? 1 : 2;
  return p;
}

/** 交手记录：谁赢过谁、连胜连败 */
export function recordMatchup(run, oppId, oppName, won) {
  if (!oppId) return null;
  run.rivalries = run.rivalries || {};
  const r = run.rivalries[oppId] || (run.rivalries[oppId] = { id: oppId, name: oppName || oppId, w: 0, l: 0, streak: 0, last: null, meetings: 0 });
  r.meetings += 1;
  if (won) {
    r.w += 1;
    r.streak = r.streak >= 0 ? r.streak + 1 : 1;
  } else {
    r.l += 1;
    r.streak = r.streak <= 0 ? r.streak - 1 : -1;
  }
  r.last = won ? 'w' : 'l';
  r.name = oppName || r.name;
  return r;
}

/** 最像宿敌的那支队：交手最多而且输多赢少 */
export function rivalOf(run) {
  const all = Object.values(run.rivalries || {});
  if (!all.length) return null;
  const scored = all
    .filter((r) => r.meetings >= 2)
    .sort((a, b) => (b.l - b.w) - (a.l - a.w) || b.meetings - a.meetings);
  const worst = scored[0];
  if (worst && worst.l > worst.w) return worst;
  return all.slice().sort((a, b) => b.meetings - a.meetings)[0] || null;
}

/** 联盟球星榜：15 支对手的头牌（按能力估算产出）+ 我们的球员（真实场均），放在同一个尺度上排。
 *  对手没有逐场数据，用「综合 → 预估场均」的换算来近似，只用来做联盟内相对排名。 */
export function leagueStarBoard(run, stats = run.stats) {
  const games = Math.max(1, stats?.team?.games || 0);
  const rows = [];
  for (const p of run.roster || []) {
    const s = stats?.players?.[p.id] || {};
    const ppg = (s.pts || 0) / games;
    rows.push({
      id: p.id, cn: p.cn, team: '本队', mine: true, pos: posLabel(p),
      ovr: Math.round(p.overall || overallOf(p.r)), ppg: Math.round(ppg * 10) / 10,
      impact: Math.round(((p.overall || overallOf(p.r)) + ppg * 0.8) * 10) / 10,
    });
  }
  for (const t of seasonTeams(run)) {
    let best = null;
    for (const n of (t.five || [])) {
      const p = namedOpponentCard(t, ALL_PLAYERS, n, new Set(), personIdOf);
      if (p && (!best || overallOf(p.r) > overallOf(best.r))) best = p;
    }
    if (!best) continue;
    // 同一个人不能在一届榜单里出现两次（同一个名字可能被两支冠军队共用）
    if (rows.some((x) => x.cn === best.cn)) continue;
    const ovr = Math.round(overallOf(best.r));
    // 对手球员没有赛季数据：按能力估一个场均（94 的传奇约 24 分，别估成 34 把我们的球员挤下去）
    const estPpg = Math.max(8, Math.round(((ovr - 70) * 0.75 + 6) * 10) / 10);
    rows.push({
      id: t.id, cn: best.cn, team: t.name, mine: false, pos: posLabel(best),
      ovr, ppg: estPpg, impact: Math.round((ovr + estPpg * 0.8) * 10) / 10,
    });
  }
  rows.sort((a, b) => b.impact - a.impact);
  return rows;
}

/** 赛季个人荣誉：MVP / 总决赛 MVP / 最佳阵容 / 全明星
 *  常规赛奖项现在按「联盟球星榜」的真实排名判定（不再只是队内比），
 *  所以 MVP 会真的稀罕、全明星会真的难。 */
function regularAwardCandidates(run, stats) {
  const games = Math.max(1, stats?.team?.games || 0);
  const seed = run.season?.seed || 16;
  const rows = (run.roster || []).map((p) => {
    const s = stats?.players?.[p.id] || {};
    const ppg = (s.pts || 0) / games;
    const rpg = (s.reb || 0) / games;
    const apg = (s.ast || 0) / games;
    const score = ppg + rpg * 0.7 + apg * 0.7;
    return { p, ppg, rpg, apg, score };
  }).sort((a, b) => b.score - a.score);

  const board = leagueStarBoard(run, stats);
  const rankOf = (pid) => board.findIndex((r) => r.id === pid && r.mine) + 1; // 1-based，0 = 不在榜
  const best = rows[0];
  const second = rows[1];

  const out = [];
  // MVP 直接取公开联盟榜的榜首，不再暗加「还须是队内综合产出第一」的条件。
  const leader = board[0]?.mine && rows.find(row => row.p.id === board[0].id);
  if (leader && seed <= 2 && leader.ppg >= 20) out.push({ pid: leader.p.id, kind: 'mvp' });
  if (best) {
    const rank = rankOf(best.p.id);
    // 最佳阵容：联盟前五
    if (rank > 0 && rank <= 5) out.push({ pid: best.p.id, kind: rank <= 2 ? 'allNba1' : 'allNba2' });
  }
  // 全明星：联盟前 12
  for (const row of [best, second]) {
    if (!row) continue;
    const rank = rankOf(row.p.id);
    if (rank > 0 && rank <= 12 && row.score >= 12) out.push({ pid: row.p.id, kind: 'allstar' });
  }
  return out;
}

// 常规赛最后一场已入账时冻结奖项。季后赛改变阵容加成和场均数据，
// 但不能改写常规赛荣誉。
export function freezeRegularAwards(run) {
  freezePledgeRegular(run);
  if (!Array.isArray(run.season?.regularAwards)) {
    const awards = regularAwardsOf(run);
    if (awards) run.season.regularAwards = awards;
  }
}

/** 从完整、实际的战报恢复奖项数据，资料缺场时返回 null 而不是猜测。 */
function awardStatsFromRecaps(run, prefix, games) {
  if (!Number.isInteger(games) || games <= 0) return null;
  const players = {};
  for (let n = 1; n <= games; n++) {
    const recap = gameRecapOf(run, `s${run.seasonNo || 1}-${prefix}${n}`);
    if (!recap || recap.seasonNo !== (run.seasonNo || 1) || !!recap.playoff !== (prefix === 'p3-g')) return null;
    if (prefix === 'p3-g' && (recap.series?.roundIndex !== 2 || recap.series.gameNo !== n)) return null;
    const rows = recap.players?.us;
    if (!Array.isArray(rows) || !rows.length || !rows.every(p => p.id && ['pts','reb','ast','sec'].every(k => Number.isFinite(p[k])))) return null;
    for (const p of rows) {
      if (p.sec <= 0) continue;
      const row = players[p.id] ||= { pts: 0, reb: 0, ast: 0 };
      for (const key of ['pts','reb','ast']) row[key] += p[key];
    }
  }
  return { team: { games }, players };
}

function regularAwardsOf(run) {
  if (Array.isArray(run.season?.regularAwards)) return run.season.regularAwards;
  const games = run.season?.idx || 0;
  // 旧档的技术统计若仍全是常规赛，可直接使用；有季后赛混算则要有完整战报。
  if ((run.stats?.team?.games || 0) === games && games > 0) return regularAwardCandidates(run, run.stats);
  const stats = awardStatsFromRecaps(run, 'r', games);
  return stats ? regularAwardCandidates(run, stats) : null;
}

function finalsMvpOf(run) {
  if (!run.champion) return null;
  // 总决赛战报明确标明最终比分和场次，且每场技术统计齐全才授予 FMVP。
  const finale = (run.gameRecaps || []).find(r => r.seasonNo === (run.seasonNo || 1)
    && r.playoff && r.series?.roundIndex === 2 && r.series.finished && r.series.us === 4);
  if (!finale || ![4, 5, 6, 7].includes(finale.series.gameNo)) return null;
  const stats = awardStatsFromRecaps(run, 'p3-g', finale.series.gameNo);
  if (!stats) return null;
  const rows = Object.entries(stats.players).filter(([id]) => run.roster.some(p => p.id === id));
  rows.sort((a, b) => (b[1].pts + (b[1].reb + b[1].ast) * 0.7) - (a[1].pts + (a[1].reb + a[1].ast) * 0.7));
  return rows[0] ? { pid: rows[0][0], kind: 'fmvp' } : null;
}

export function computeSeasonAwards(run) {
  const regular = (regularAwardsOf(run) || []).slice();
  const fmvp = finalsMvpOf(run);
  if (fmvp) regular.push(fmvp);
  return regular;
}

/** 荣誉分数（进队史评分）：MVP 最重，FMVP 次之，最佳阵容、全明星递减。
 *  冠军是 55 分，MVP 给 24 —— 一个人再强也压不过一座总冠军，但能被记住。 */
export function honorScore(p) {
  const h = p.honors || {};
  return (h.mvps || 0) * 24 + (h.fmvps || 0) * 16 + (h.allNba || 0) * 8 + (h.allstars || 0) * 3;
}

/** 把这一季的荣誉记到人头上 */
export function applySeasonAwards(run) {
  const awards = computeSeasonAwards(run);
  const label = { mvp: 'MVP', fmvp: '总决赛 MVP', allNba1: '最佳阵容一阵', allNba2: '最佳阵容二阵', allstar: '全明星' };
  for (const a of awards) {
    const p = (run.roster || []).find((x) => x.id === a.pid);
    if (!p) continue;
    p.honors = p.honors || { mvps: 0, fmvps: 0, allNba: 0, allstars: 0, list: [] };
    if (a.kind === 'mvp') p.honors.mvps += 1;
    else if (a.kind === 'fmvp') p.honors.fmvps += 1;
    else if (a.kind === 'allNba1' || a.kind === 'allNba2') p.honors.allNba += 1;
    else if (a.kind === 'allstar') p.honors.allstars += 1;
    p.honors.list = p.honors.list || [];
    p.honors.list.push({ y: run.seasonNo || 1, kind: a.kind, label: label[a.kind] });
  }
  return awards.map((a) => ({ ...a, cn: (run.roster || []).find((x) => x.id === a.pid)?.cn || '', label: label[a.kind] }));
}

/** 球员离队（退役/裁员/交易）时看看够不够挂上穹顶 */
export function maybeRetireJersey(run, p) {
  if (!qualifiesForJersey(p)) return null;
  run.retiredJerseys = run.retiredJerseys || [];
  const prior = run.retiredJerseys.find(j => j.id === p.id);
  // 荣誉归实际效力的球员卡：同卡返队只更新原件；不同人曾穿同号，各留其真实号码。
  const seasons = p.teamSeasons || 0;
  const titles = p.teamTitles || 0;
  const peakRaw = Math.round((p.peakOvr || p.overall || 0) * 10) / 10;
  // 分数直接由这四项加出来，并且把这四项一起存下来：
  // 这样界面上显示的每个数字都能对上总数，不会出现「照着加算不对」。
  const parts = {
    seasons: seasons * 8,
    titles: titles * 55,
    points: Math.round((p.teamPts || 0) / 80),
    star: peakRaw >= 88 ? 8 : 0,
    honors: honorScore(p),
  };
  const entry = {
    id: p.id, faceId: faceIndex(p) ?? undefined,
    kit: retireKit(run),
    num: p.num,
    cn: p.cn,
    // 留着英文名和年代：穹顶上点开时要靠它画出和场上一样的长相
    en: p.en,
    era: p.era,
    pos: p.pos,
    seasons,
    pts: Math.round(p.teamPts || 0),
    titles,
    peak: peakRaw,
    parts,
    score: parts.seasons + parts.titles + parts.points + parts.star + parts.honors,
    honors: {
      mvps: p.honors?.mvps || 0,
      fmvps: p.honors?.fmvps || 0,
      allNba: p.honors?.allNba || 0,
      allstars: p.honors?.allstars || 0,
    },
    when: run.seasonNo || 1,
  };
  if (prior) {
    if (entry.score >= prior.score && entry.pts >= (prior.pts || 0)) {
      const updated = { ...entry, num: prior.num, kit: prior.kit, when: prior.when };
      Object.assign(prior, updated);
      const pending = (run.pendingHonors || []).find(j => j.id === p.id);
      if (pending) Object.assign(pending, updated);
    }
    return null;
  }
  run.retiredJerseys.push(entry);
  // 队列给界面弹提示：不管他是在退役、被裁还是被交易时走人，都要让你看见
  run.pendingHonors = run.pendingHonors || [];
  run.pendingHonors.push(entry);
  return entry;
}

/** 旧存档里的球衣没有 parts，按存下来的四项补一份（保证界面和总数一致） */
export function jerseyParts(j) {
  if (j.parts) return { honors: 0, ...j.parts };
  const peak = Math.round(((j.peak || 0) * 10)) / 10;
  return {
    seasons: (j.seasons || 0) * 8,
    titles: (j.titles || 0) * 55,
    points: Math.round((j.pts || 0) / 80),
    star: peak >= 88 ? 8 : 0,
    honors: 0,
  };
}

/** 把待播报的「入选穹顶」提示吐出来（每个界面画完调用一次） */
export function flushHonors(run) {
  if (!run) return [];
  const list = run.pendingHonors || [];
  if (!list.length) return [];
  run.pendingHonors = [];
  for (const j of list) {
    toast(`#${j.num} ${j.cn} 的球衣升上穹顶（队史 ${j.score} 分）`, 'good');
  }
  return list;
}

/** 新球员如果抽到已经被挂起来的号码，换一个空号 */
export function claimJerseyNumber(run, p) {
  const taken = new Set((run.retiredJerseys || []).map((j) => j.num));
  if (!taken.has(p.num)) return p;
  for (let n = 1; n <= 55; n++) {
    if (!taken.has(n)) { p.num = n; return p; }
  }
  return p;
}

/**
 * 联盟登场表：202 个真实球员不是第一季就全在，而是各有一个「登场赛季」和一个「退场赛季」。
 * 出现在传奇队名单里的门面（乔丹、字母哥这些）大多第一季就在、生涯也长；
 * 其余的人从第 2 季起陆续进场，打完自己的生涯就退出联盟——对手阵容因此会换代。
 */
export function initLeague(run) {
  if (run.league) { ensurePickAssets(run); return run.league; }
  const r = rng((run.seed ^ 0x6a09e667) >>> 0);
  const featured = new Set();
  for (const t of CHAMPION_TEAMS) {
    for (const n of (t.five || [])) featured.add(n);
    for (const n of (t.assets || [])) featured.add(n);
  }
  // 冠军阵容的招牌球星永远在：保证了「96 公牛 = 乔丹」这种记忆点
  const stars = new Set(CHAMPION_TEAMS.map((t) => t.star).filter(Boolean));
  const debut = {};
  const until = {};
  for (const p of ALL_PLAYERS) {
    const isStar = stars.has(p.en);
    const isFeatured = featured.has(p.en);
    let d;
    if (isStar) d = 1;
    else d = r() < (isFeatured ? 0.92 : 0.55) ? 1 : 2 + Math.floor(r() * (isFeatured ? 12 : 30));
    debut[p.id] = d;
    // 生涯长度：招牌球星和常青树整段王朝都在；其余人打到 22–32 季就退（王朝最长 15 季）
    let career;
    if (isStar) career = 30 + Math.floor(r() * 11);
    else if (r() < 0.7) career = 22 + Math.floor(r() * 11);
    else career = DYNASTY_MAX_SEASONS + 1;
    until[p.id] = Math.min(DYNASTY_MAX_SEASONS, d + career - 1);
  }
  run.league = { debut, until };
  ensurePickAssets(run);
  return run.league;
}

/** 这个球员现在在不在联盟里（已经登场、还没到退场赛季、也没在你队里退役） */
export function isActive(run, p) {
  if (!p) return false;
  if ((run.retiredIds || []).includes(p.id)) return false;
  const season = run.seasonNo || 1;
  const person = personIdOf(p); // 旧档可能只记录过本人；时期自己的日期优先。
  const d = run.league?.debut?.[p.id] ?? run.league?.debut?.[person] ?? 1;
  const u = run.league?.until?.[p.id] ?? run.league?.until?.[person] ?? DYNASTY_MAX_SEASONS;
  return d <= season && season <= u;
}

/** 当前赛季在联盟里的真实球员 */
export function activePool(run, opponentId) {
  return [...ALL_PLAYERS.filter((p) => isActive(run, p) && !rookieRightsOf(run, p)), ...realRookiesOwnedBy(run, opponentId), ...summerSeats(run, opponentId)];
}

/** 这一季新登场的人 */
export function entrantsThisSeason(run) {
  const season = run.seasonNo || 1;
  const debut = run.league?.debut || {};
  return ALL_PLAYERS.filter((p) => debut[p.id] === season);
}

/** 给每个入队球员定年龄和合同（第一次进王朝时调用） */
export function seedContracts(run) {
  initLeague(run);
  ensureDraftClasses(run, DYNASTY_MAX_SEASONS);
  const r = rng((run.seed ^ 0x27d4eb2f) >>> 0);
  for (const p of run.roster || []) {
    const needAge = typeof p.age !== 'number';
    const needContract = typeof p.contract !== 'number';
    if (needAge || needContract) p.r = { ...p.r }; // 别改到球员池里的原对象
    if (needAge) p.age = entryAgeOf(p); // 时期卡按时期赋龄；经典卡仍 24 岁封顶、能力越低越年轻
    // 年龄和合同必须各自补齐：盲选时已定年龄，合同仍要在这里发（先发 2–4 年）。
    if (needContract) p.contract = 2 + Math.floor(r() * 3);
    if (needAge || needContract) p.overall = Math.round(overallOf(p.r) * 10) / 10;
  }
  // 图鉴用：开局的八个人算「带过」
  run.seenIds = run.seenIds || [];
  for (const p of run.roster || []) if (!run.seenIds.includes(p.id)) run.seenIds.push(p.id);
  bumpDex(run, (run.roster || []).map((p) => p.id));
}

function shouldRetire(p, r) {
  if (p.age >= 38) return true;
  if (p.age < 31) return false;
  // 31 岁以后：能力掉得越多、越接近底薪水平，越可能退
  const drop = Math.max(0, (p.peakOvr || p.overall) - p.overall);
  let base = 0.02 + drop * 0.025 + (p.overall < 76 ? 0.15 : 0);
  if (p.age >= 33) base += 0.12 + (p.age - 33) * 0.15;
  return r() < base;
}

/** 市场通胀：赛季越往后，同样的能力要价越高（不然长线钱会花不出去） */
export function marketMul(run) {
  const s = Math.max(1, run.seasonNo || 1);
  return Math.round(Math.min(1.32, 1 + (s - 1) * 0.011) * 1000) / 1000;
}

/** 续约价：原价 ×1.1 ×行情，再按球市等级打折（每级 1%，最高 4%） */
export function resignPriceOf(run, p) {
  return Math.round(salaryOf(p) * 1.1 * marketMul(run) * (1 - marketDiscount(run)) * 2) / 2;
}

/** 赛季结束：记账 → 老化 → 退役 → 合同到期 */
export function runOffseason(run) {
  if(markedOfficial(run)&&!inVerifiedMigration(run)&&officialHealth(run))return null;
  if(run.dynastyEnded && markedOfficial(run))return run.legacy;
  if (expandedSettlementBlocked(run)) return null;
  // 防重复进休赛期：连点「进入休赛期」不该让人多老一岁、历史多一条
  if (run.offseason) return run.offseason;
  if(subsidyMode(run) && tradeReceiptIssue(run))return null;
  // Close the ending season on the taxed team's actual cap charge, before summer expires relief.
  // No snapshot for legacy/zero-credit games: their existing luxury-tax rules remain unchanged.
  const closingCredit10=subsidyMode(run)?activeTradeSubsidy10(run):0;
  const subsidyClosing=closingCredit10 ? {year:run.seasonNo,relief10:closingCredit10,
    netRoom10:Math.round(recomputeCap({...run})*10)} : null;
  const officialTerminal=usesOfficialMarket(run)&&run.seasonNo===DYNASTY_MAX_SEASONS;
  if(!officialTerminal){beginSummerFacts(run);if(usesOfficialMarket(run)&&!beginOfficialMarketYear(run).ok)return null;}
  settlePledgeSeason(run);
  // 交易次数全季共享（常规赛 + 休赛期）：进休赛期不清零，下一季开打才重置
  ensureTrades(run);
  const r = rng((run.seed ^ (0x9e3779b9 * ((run.seasonNo || 1) + 1))) >>> 0);
  seedContracts(run);

  const w = run.season.record.w;
  const l = run.season.record.l;

  run.career = run.career || { w: 0, l: 0, titles: 0, seasons: 0 };
  run.career.w += w;
  run.career.l += l;
  run.career.seasons += 1;
  if (run.champion) run.career.titles += 1;
  advanceSocialSeason(run);

  // 记下老化前的纸面实力，休赛期结束好对比
  run.paperBefore = Math.round(teamProfile(run).overall * 10) / 10;

  // 老化、退役或流动之前：按同一份真实首发和替补阵容同时记入挑战记录及本地柜。
  const snapshot = { seasonNo:run.seasonNo || 1, paper:run.paperBefore, w, l, champion:!!run.champion,
    players:captureChallengeLineup(run) };
  if (!run.bestSeason || run.paperBefore >= (run.bestSeason.paper || 0)) run.bestSeason = snapshot;
  const saved = (run.savedLineups || []).filter(x => x.seasonNo !== snapshot.seasonNo);
  saved.push(snapshot);
  run.savedLineups = saved.sort((a,b) => b.paper-a.paper).slice(0,3);

  if(!usesOfficialMarket(run))ageSummerContracts(run);
  developTrackedRookies(run, shouldRetire);
  const aged = [];
  const retired = [];
  const expiring = [];
  const honored = [];

  // ---- 赛季个人荣誉（初版：用本队球员的赛季数据 + 球队成绩近似联盟奖项）
  const awards = applySeasonAwards(run);

  for (const p of run.roster || []) {
    const before = p.overall;
    // 队史累计：这一季的得分、冠军、效力年限
    p.teamSeasons = (p.teamSeasons || 0) + 1;
    creditTeamCareer(run, p);
    if (run.champion) p.teamTitles = (p.teamTitles || 0) + 1;
    p.peakOvr = Math.max(p.peakOvr || 0, p.overall);

    p.age += 1;
    let step = ageStep(p.age, p);
    // 隐藏成长系数：27 岁前，每个人的发育速度不一样——这是报告永远测不出来的东西
    if (p.age <= 27 && typeof p.growth === 'number' && !p.phenom) {
      step += (p.growth - 1.5) * 0.9;
    }
    // 上限：天选之子能突破 99（最高 106），普通人封顶 99
    const cap = p.phenom ? Math.min(110, p.ceiling || 102) : 99;
    const focus = run.rookieDevelopment ? playerFocus(run, p) : 'balanced';
    const beforeRatings = focus !== 'balanced' ? { ...p.r } : null;
    if (p.realRookie) p.r = developRealRookie(p, p.age, r);
    else for (const k of DIMS) {
      const grown = p.r[k] + step + (r() - 0.5) * 2.4;
      p.r[k] = clamp(grown, 35, step > 0 ? cap : 99);
    }
    const moved = beforeRatings ? redistributeGrowth(focus, beforeRatings, p.r, step > 0 ? cap : 99) : 0;
    p.overall = Math.round(overallOf(p.r) * 10) / 10;
    p.peakOvr = Math.max(p.peakOvr, p.overall);
    p.contract = (p.contract || 1) - 1;
    const retire = shouldRetire(p, r);
    aged.push({ pid: p.id, faceId: p.faceId, cn: p.cn, pos: posLabel(p), age: p.age, before, after: p.overall, retire, contract: p.contract, seasons: p.teamSeasons,
      ...(beforeRatings ? { development: focusReceipt(focus, beforeRatings, p.r, moved) } : {}) });
    if (retire) {
      pledgeDeparture(run, p.id, true);
      const jersey = maybeRetireJersey(run, p);
      if (jersey) honored.push(jersey);
      retired.push(p.id);
      setRookieRights(run, p, 'retired');
      // 退役的人彻底退出联盟：以后不会再出现在交易市场或自由球员池里
      run.retiredIds = run.retiredIds || [];
      if (!run.retiredIds.includes(p.id)) run.retiredIds.push(p.id);
      continue;
    }
    if (p.contract <= 0) {
      p.resignPrice = resignPriceOf(run, p);
      expiring.push(p.id);
    }
  }

  if (run.rookieDevelopment) delete run.rookieDevelopment; // 离队者、已兑现及过期的选择都不带到下一季。
  run.roster = (run.roster || []).filter((p) => !retired.includes(p.id));

  // 王朝编年史：每季留一条，数据馆里能一季一季翻
  const recordHistory=()=>{
    const games = Math.max(1, run.stats?.team?.games || 0);
    const rows = Object.entries(run.stats?.players || {}).filter(([, s]) => s.gp > 0).map(([id, s]) => ({
      id, cn: s.name || (run.roster || []).find(p => p.id === id)?.cn || ALL_PLAYERS.find(p => p.id === id)?.cn || '未知球员',
      ppg: (s.pts || 0) / s.gp, rpg: (s.reb || 0) / s.gp, apg: (s.ast || 0) / s.gp,
    })).sort((a, b) => b.ppg - a.ppg);
    run.history = run.history || [];
    run.history.push({
      seasonNo: run.seasonNo || 1,
      w: run.season?.record?.w || 0,
      l: run.season?.record?.l || 0,
      seed: run.season?.seed || 0,
      champion: !!run.champion,
      regularLength:regularSeasonLength(run),
      round: run.bracket?.round ?? 0,
      eliminated: !!run.eliminated,
      ppg: Math.round(((run.stats?.team?.pts || 0) / games) * 10) / 10,
      opp: Math.round(((run.stats?.team?.opp || 0) / games) * 10) / 10,
      paper: run.paperBefore,
      cap: Math.round((capLimit(run) - (run.cap || 0)) * 10) / 10,
      awards: awards.map((a) => ({ cn: a.cn, label: a.label, kind: a.kind })),
      jerseys: honored.map((j) => ({ cn: j.cn, num: j.num })),
      top: rows.slice(0, 3).map((r) => ({ cn: r.cn, ppg: Math.round(r.ppg * 10) / 10, rpg: Math.round(r.rpg * 10) / 10, apg: Math.round(r.apg * 10) / 10 })),
    });
  }

  // The actual final season is archived once. There is no S16 draft, market, or payroll.
  if(officialTerminal){recordHistory();endDynasty(run);return run.legacy;}

  // 自由球员池：虚拟老将 + 下季刚登场的真实新人（各取一点，让「新人」真的被遇到）
  const nextSeason = (run.seasonNo || 1) + 1;
  const terminal = nextSeason > DYNASTY_MAX_SEASONS;
  const fa = terminal ? [] : [...makeFreeAgents(run, 10), ...realRookieFreeAgents(run)];
  const lockedReal = lockedRealRookiePersons(run);
  const debutMap = run.league.debut;
  const fresh = terminal ? [] : ALL_PLAYERS.filter((p) => {
    const d = debutMap[p.id] || 1;
    return d === nextSeason
      && !rookieRightsOf(run, p) && !lockedReal.has(personIdOf(p))
      && !run.roster.some((x) => personIdOf(x) === personIdOf(p))
      && !(run.retiredIds || []).includes(p.id);
  });
  const freshPicks = [];
  const fr = rng((run.seed ^ 0x61c88647 ^ (nextSeason * 2654435761)) >>> 0);
  while (freshPicks.length < 3 && fresh.length) {
    const idx = Math.floor(fr() * fresh.length);
    freshPicks.push(fresh.splice(idx, 1)[0]);
  }
  for (const p of freshPicks) {
    fa.push({
      ...p,
      r: { ...p.r },
      salary: Math.round(salaryOf(p) * 10) / 10,
      overall: Math.round(overallOf(p.r) * 10) / 10,
      age: entryAgeOf(p),
      fa: true,
      freshEntrant: true,
    });
  }
  // 大球市：球市等级越高，越有超级明星愿意主动来投
  const marketStars = terminal ? [] : marketStarFreeAgents(run, fa);
  for (const p of marketStars) fa.push(p);
  fa.sort((a, b) => b.overall - a.overall);

  recordHistory();
  run.offseason = {
    step: 'summary',
    ...(subsidyClosing && {subsidyClosing}),
    seasonNo: run.seasonNo || 1,
    aged,
    retired,
    expiring,
    honored,
    awards,
    entrants: freshPicks.map((p) => ({ cn: p.cn, pos: posLabel(p), overall: Math.round(overallOf(p.r)) })),
    rookies: terminal ? [] : run.draftClasses?.[nextSeason] ? structuredClone(run.draftClasses[nextSeason]) : makeRookieClass(run, 40, fa),
    fa,
    picksLeft: 0,
    signed: [],
  };
  if(usesOfficialMarket(run)){run.phase='offseason';refreshOfficialFreeAgency(run);}
  if (!terminal) initDraftState(run, run.offseason);
  run.phase = 'offseason';
  recomputeCap(run);
  return run.offseason;
}

/** 剩余工资帽 = 工资帽 - 名单里所有合同的价钱 */
export function recomputeCap(run) {
  const base = capLimit(run);
  const spent = (run.roster || []).reduce((s, p) => s + (p.price || 0), 0);
  // 球探报告也是要花钱的：从本季工资帽里扣
  const scout = run.scoutSpend || 0;
  run.cap = (Math.round((base - spent - scout - reservedBidMoney(run)) * 10) + activeTradeSubsidy10(run)) / 10;
  return run.cap;
}

/** 按位置契合度贪心排首发 */
export function refreshLineup(run) {
  const pool = (run.roster || []).slice();
  const used = new Set();
  const starters = [];
  for (const slot of POS_ORDER) {
    let best = null, bestScore = -1;
    for (const p of pool) {
      if (used.has(p.id)) continue;
      const fit = fitFactor(p, slot);
      const score = (p.r.off * 0.4 + p.r.def * 0.3 + p.r.play * 0.15 + p.r.reb * 0.15) * fit;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (best) { starters.push(best.id); used.add(best.id); }
  }
  const bench = pool.filter((p) => !used.has(p.id)).map((p) => p.id);
  run.lineup = { starters, bench };
  return run.lineup;
}

/** 休赛期人员流动同步待续约名单：离队不用续约，新合同不沿用旧待办。 */
export function updateOffseasonExpiring(run, departingIds = [], incoming = []) {
  if (!run.offseason) return;
  const pending = new Set(run.offseason.expiring || []);
  for (const id of departingIds) pending.delete(id);
  for (const p of incoming) {
    // AI 真人新秀交易可能沿用旧合同，真正到期仍须续约。
    if (Number.isFinite(p.contract) && p.contract >= 1) {
      pending.delete(p.id);
      delete p.resignPrice;
    } else if (Number.isFinite(p.contract) && p.contract <= 0) {
      pending.add(p.id);
    }
  }
  run.offseason.expiring = [...pending];
}

// 到期球员的原合同仍在名单里。续约替换原合同，只扣差价。
export function renewalQuote(run, p) {
  const price = p.resignPrice ?? resignPriceOf(run, p);
  const delta = price - (p.price || 0);
  const left = Math.round((run.cap - delta) * 10) / 10;
  return { price, delta, left };
}

export function nextCap(run, {withoutTax=false}={}) {
  const close=run.offseason?.subsidyClosing;
  const settled=close && close.year===run.offseason.seasonNo && Number.isSafeInteger(close.netRoom10)
    && Number.isSafeInteger(close.relief10) && close.relief10>0;
  const tax = withoutTax ? 0 : Math.max(0, settled ? -close.netRoom10/10 : -run.cap, run.taxOwed || 0);
  const grown = (run.baseCap || BASE_CAP) + 1.8 - Math.round(tax * 5) / 10;
  const base = Math.round(clamp(grown, 128, 158) * 10) / 10;
  // 球市加成随队，支线的一季预算不属于下季工资帽。
  return { tax, base, limit: Math.round((base + socialCapBonus(run)) * 10) / 10 };
}

export const terminalSummer = run => run.seasonNo >= DYNASTY_MAX_SEASONS && run.phase === 'offseason';

// 末季筹备时可分步压薪；只豁免「仍超帽但这笔交易实实在在减薪」。
export function reducingFinalSummerDeficit(run, left) {
  return !usesOfficialMarket(run) && run.seasonNo === DYNASTY_MAX_SEASONS - 1 && run.phase === 'offseason' &&
    !!run.offseason && left < 0 && left > run.cap;
}

// 末季没有下一季承担税负。复用真正换季的账本：先结第14季的税，
// 再去掉一次性的球探、竞价和剧情预算；只在临时对象上重算，不信任缓存的 cap。
export function finalSeasonBudget(run) {
  if (usesOfficialMarket(run) || run.seasonNo !== DYNASTY_MAX_SEASONS - 1) return null;
  const closing = { ...run }; recomputeCap(closing);
  const { base, limit } = nextCap(closing);
  const opening = { ...closing, seasonNo: DYNASTY_MAX_SEASONS, baseCap: base, season: {}, offseason: null, scoutSpend: 0 };
  const left = recomputeCap(opening);
  return { limit, payroll: Math.round((limit - left) * 10) / 10, left };
}

/** 续约：花 `p.resignPrice` 留人，合同 3 年 */
export function resign(run, pid, years = 3, { overCap = false } = {}) {
  if (terminalSummer(run)) return { ok: false, msg: '末季已结束，没有下季合同。' };
  const p = (run.roster || []).find((x) => x.id === pid);
  if (!p) return { ok: false, msg: '不在名单里' };
  if(usesOfficialMarket(run)&&(!Number.isInteger(years)||years<1||!run.offseason?.expiring?.includes(pid)))return {ok:false,msg:'没有待续约合同'};
  const { price, delta, left } = renewalQuote(run, p);
  if (left < 0 && !overCap && !reducingFinalSummerDeficit(run, left)) return { ok: false, msg: `续约还差 $${-left}M，可开启超帽` };
  const over = Math.max(0, Math.round((delta - Math.max(0, run.cap)) * 10) / 10);
  if (over > 0) run.taxOwed = Math.round(((run.taxOwed || 0) + over) * 10) / 10;
  p.price = price;
  p.contract = years;
  noteOfficialRenewal(run,p,years);
  delete p.resignPrice;
  delete p.salaryCut;
  run.roster = run.roster.map((x) => (x.id === pid ? p : x));
  run.offseason.expiring = (run.offseason.expiring || []).filter((x) => x !== pid);
  recomputeCap(run);
  return { ok: true, price };
}

/** 勾选的人续三年；其余到期球员先放走。只对名单副本按界面顺序使用真实的续约/计税规则。 */
export function renewalPlan(run, keepIds) {
  const expiring = new Set(run.offseason?.expiring || []);
  const keep = new Set(keepIds);
  const fixed = (run.roster || []).filter(p => !expiring.has(p.id));
  const renewed = (run.roster || []).filter(p => expiring.has(p.id) && keep.has(p.id)).map(p => ({ ...p }));
  // A display-only renewal forecast must never append evidence to the real summer.
  const yearKey=(run.seasonNo||1)+1,logs=run.league?.officialTransactions;
  const isolated=durableOfficial(run)?{league:{...run.league,officialTransactions:{...logs,[yearKey]:[...(logs?.[yearKey]||[])]}}}:{};
  const trial = { ...run, ...isolated, roster: [...fixed, ...renewed], offseason: { ...run.offseason, expiring: renewed.map(p => p.id) } };
  recomputeCap(trial);
  for (const p of renewed) resign(trial, p.id, 3, { overCap: true });
  const forecast = nextCap(trial);
  const untaxed = nextCap(trial,{withoutTax:true});
  const year = run.seasonNo || 1;
  const sum = (players, term) => Math.round(players.reduce((n, p) => n + (p.contract >= term ? p.price || 0 : 0), 0) * 10) / 10;
  const commitments = [];
  for (let term = 1; term <= 3 && year + term <= DYNASTY_MAX_SEASONS; term++) {
    commitments.push({ year: year + term, signed: sum(fixed, term), proposed: sum(renewed, term) });
  }
  return { left: trial.cap, nextLimit: forecast.limit, taxLoss: Math.round((untaxed.limit - forecast.limit) * 10) / 10, commitments };
}

/** 放走：从名单里删掉（够格的话球衣照样挂上去） */
export function release(run, pid) {
  const p = (run.roster || []).find((x) => x.id === pid);
  if (p) {
    rememberTeamDeparture(run, p);
    maybeRetireJersey(run, p);
    setRookieRights(run, p, 'fa');
    noteUserDeparture(run,p);
  }
  run.roster = (run.roster || []).filter((x) => x.id !== pid);
  // 只有在休赛期才有到期名单；赛季中裁人不该崩
  if (run.offseason) run.offseason.expiring = (run.offseason.expiring || []).filter((x) => x !== pid);
  recomputeCap(run);
  return { ok: true };
}

export function signingPrice(run, player, rookie = false) {
  if (player.walkOn) return 0;
  const salary = rookie ? player.salary * 0.65 : player.salary * marketMul(run) * (1 - marketDiscount(run));
  return Math.round(salary * 2) / 2;
}

/** 只读报价：先检查选秀权、球员归属、指定裁员和净薪资，再允许一次性签约。 */
export function signingQuote(run, player, { rookie = false, market = false, cutId = null, replace = false, overCap = false, summerPremium = 0, roundSettlement = false } = {}) {
  if (terminalSummer(run)) return { ok: false, msg: '末季已结束，没有下一季可以签约。' };
  player=signingCard(run,player,{rookie,market});
  if(!player||usesOfficialMarket(run)&&!availableToSign(run,player))return {ok:false,msg:'已被球队签约或持有选秀权'};
  const bids = openBidding(run);
  if (market && bids && !roundSettlement) return {ok:false,msg:'已参加分轮自由市场，请先揭晓本轮报价。'};
  if (summerPremium !== 0 && !(market && bids && roundSettlement && [1.5,3].includes(summerPremium))) return {ok:false,msg:'无效竞价'};
  if (!withinSigningRating(run, player)) return { ok: false, msg: '本局赛制不允许签下该评分的球员' };
  const slot = userDraftSlot(run.offseason);
  const validPick = rookie && slot?.owner === 'me' && (run.league?.picks || []).some((p) => p.id === slot.assetId && p.owner === 'me')
    && run.offseason.rookies?.some((p) => p.id === player.id);
  if (rookie && run.offseason?.draft && !validPick) return { ok: false, msg: '没有可用的本届选秀签' };
  if (rookie && run.offseason && !run.offseason.draft &&
      (!(run.offseason.picksLeft > 0) || !(run.offseason.rookies || []).some(p => p.id === player.id))) {
    return { ok: false, msg: '选秀签已用完，或球员已被选走' };
  }
  if (market && !(run.offseason?.fa || []).some(p => p.id === player.id)) return { ok: false, msg: '这名球员已不在自由市场' };
  if ((run.retiredIds || []).includes(player.id)) return { ok: false, msg: '该球员已退役' };
  if (!canSignRealRookie(run, player, validPick)) return { ok: false, msg: '该真人的选秀签约权不在你手中' };
  if (run.roster.some((p) => p.id === player.id)) return { ok: false, msg: '已经在队里了' };
  // 同一支球队默认只留一个时期版本：想换版本，先放走旧版本再签。
  if (run.roster.some((p) => personIdOf(p) === personIdOf(player))) {
    return { ok: false, msg: '同一个球员只能保留一个时期版本，先放走旧版本再签' };
  }
  let cut = null;
  if (run.roster.length >= ROSTER_SIZE) {
    // replace:true 保留给自动模拟；玩家界面只允许传入亲自选定的 cutId。
    cut = cutId !== null ? run.roster.find(p => p.id === cutId)
      : replace ? run.roster.filter(p => !p.locked).sort((a, b) => a.overall - b.overall)[0] : null;
    if (!cut) return { ok: false, msg: '名单已满，请选一名未锁定的队员离队' };
    if (cut.locked) return { ok: false, msg: '不能裁掉锁定球员' };
  } else if (cutId !== null) {
    return { ok: false, msg: '名单已腾出位置，不必裁员，请重新选择' };
  }
  const price = signingPrice(run, player, rookie) + summerPremium;
  const available = (Math.round((run.cap + (cut?.price || 0)) * 10) - (cut ? activeTradeSubsidy10(run,[cut]) : 0)) / 10;
  const left = Math.round((available - price) * 10) / 10;
  // 免费兜底即使已超帽也能签。
  if (price > 0 && left < 0 && !overCap && (roundSettlement || !reducingFinalSummerDeficit(run, left))) {
    return { ok: false, left, msg: `签下他还差 $${-left}M。${cut ? '可换一名离队球员，或' : '可'}开启超帽签约。` };
  }
  return { ok: true, cut, price, left };
}

export function signPlayer(run, player, options = {}) {
  if(usesOfficialMarket(run)&&run.phase==='offseason'){
    if(options.rookie&&!deferMarketDex(run))return atomicHumanDraft(run,player,options);
    if(!options.rookie&&!player?.walkOn&&!officialUserTurn(run,player))return {ok:false,msg:'请在公开轮次中操作，或揭晓已封盘的竞价'};
  }
  player=signingCard(run,player,options);
  if(!player)return {ok:false,msg:'已经不在公共市场或选秀池'};
  const quote = signingQuote(run, player, options);
  if (!quote.ok) return quote;
  const { rookie = false } = options;
  const { cut, price } = quote;
  const repairsDeficit = reducingFinalSummerDeficit(run, quote.left);
  if (cut) release(run, cut.id);
  // 超帽：超出的部分记成奢侈税，下季工资帽扣回去
  const over = repairsDeficit ? 0 : Math.max(0, Math.round((price - Math.max(0, run.cap)) * 10) / 10);
  if (over > 0) run.taxOwed = Math.round(((run.taxOwed || 0) + over) * 10) / 10;
  const entry = restoreTeamCareer(run, {
    ...player,
    r: { ...player.r },
    price,
    contract: rookie ? 3 : 2,
    discount: 0,
    salaryCut: null,
    slotIndex: null,
    slot: player.pos,
    role: null,
    teamSeasons: 0,
    teamPts: 0,
    teamTitles: 0,
    peakOvr: player.overall,
  });
  claimJerseyNumber(run, entry);
  if (rookie && run.offseason && isRankedRun(run)) entry.ownDraftSeason = (run.seasonNo || 1) + 1;
  run.roster.push(entry);
  noteUserSigning(run,entry,rookie);
  if(!usesOfficialMarket(run))removeFromTradeRosters(run, [entry.id]);
  setRookieRights(run, entry, 'me');
  if (rookie && run.offseason?.draft) recordDraftPick(run, player);
  // 图鉴用：记下你带过哪些人（跨存档计数，带够次数出铜/银/金框）
  run.seenIds = run.seenIds || [];
  if (!run.seenIds.includes(entry.id)) run.seenIds.push(entry.id);
  if(!deferMarketDex(run))(options.onDex||bumpDex)(run,entry.id);
  // 休赛期相关记账：赛季中（比如买断）签人不该崩
  if (run.offseason) {
    updateOffseasonExpiring(run, [], [entry]);
    if (rookie) {
      if (!run.offseason.draft) {
        run.offseason.picksLeft = Math.max(0, (run.offseason.picksLeft || 1) - 1);
        run.offseason.rookies = (run.offseason.rookies || []).filter((x) => x.id !== player.id);
      }
    } else {
      run.offseason.fa = (run.offseason.fa || []).filter((x) => x.id !== player.id);
    }
    run.offseason.signed = run.offseason.signed || [];
    run.offseason.signed.push({ cn: player.cn, ovr: player.overall, rookie, cut: cut ? cut.cn : null });
  }
  recomputeCap(run);
  refreshLineup(run);
  return { ok: true, cut };
}

/** 进入下一季：赛季状态全部重置，名单和年龄带过去 */
export function startNextSeason(run,{unifyFormat=false}={}) {
  if(durableOfficial(run)&&run.phase!=='offseason')return run;
  if(usesOfficialMarket(run)&&!canStartSeason(run).ok)return run;
  if (openBidding(run)) return run;
  if ((run.seasonNo || 1) >= DYNASTY_MAX_SEASONS) return run;
  // 校验在弃签、改阵容等一切写入前；第1–13季继续走原规则。
  const final = !usesOfficialMarket(run) && run.seasonNo === DYNASTY_MAX_SEASONS - 1;
  if (final && (!run.offseason || run.phase !== 'offseason' || !canStartSeason(run).ok)) return run;
  if (final) recomputeCap(run);
  finishDraftOnDeparture(run);
  if(durableOfficial(run)&&!settlePeerTrades(run))return run;
  rememberRookieClass(run);
  settleDraftFollowups(run, run.offseason, { leaving: true });
  const rotation = isRankedRun(run) ? scheduleRotationContext(run) : undefined;
  // Never touch the previous schedule or receipts; only the next opening adopts fifteen.
  if(unifyFormat)upgradeSeasonFormat(run);
  run.seasonNo = (run.seasonNo || 1) + 1;
  // 工资帽每年涨一点，给王朝留出补强空间（有上限，别通胀到没人记得约束）
  // 上季超帽（不管是硬签出来的还是名单本来就超了）：奢侈税从本季工资帽里扣
  const { tax, base } = nextCap(run);
  run.baseCap = base;
  run.taxOwed = 0;
  run.lastTax = Math.round(tax * 10) / 10;
  run.season = { games: [], idx: 0, record: { w: 0, l: 0 }, log: [] };
  run.bracket = null;
  run.champion = false;
  run.eliminated = false;
  run.rewardPending = false;
  run.perks = { off: 0, def: 0, chem: 0, picked: [] };
  // 球探预算和当年买的报告都是「一季一次性」的
  run.scoutSpend = 0;
  run.scoutReports = {};
  run.trades = { done: false, offers: [], bought: [], count: 0, history: [] };
  ensurePickAssets(run, run.seasonNo + 2);
  run.stats = { wins: 0, losses: 0, bestScore: 0, comeback: false, sweep: false, players: {}, league: {}, team: { pts: 0, opp: 0, games: 0 } };
  run.offseason = null;
  run.revealDone = true;
  recomputeCap(run);
  buildSchedule(run, rotation);
  refreshLineup(run);
  run.phase = 'season';
  ensureDraftClasses(run, DYNASTY_MAX_SEASONS);
  if(durableOfficial(run)){openOfficialSeason(run);closeSummerFacts(run);}
  return run;
}

/** 王朝能不能开下一季：人要够 8 个；工资帽超了也能开，但本季超出的部分下季扣回来 */
export function canStartSeason(run) {
  if(durableOfficial(run)){const reason=officialHealth(run);if(reason)return {ok:false,msg:reason};}
  if(usesOfficialMarket(run)){const blocked=officialOpeningBlock(run);if(blocked)return {ok:false,msg:blocked};}
  if (openBidding(run)) return {ok:false,msg:'请先到补位页揭晓或跳过剩余自由市场轮次。'};
  if ((run.roster || []).length < 8) return { ok: false, msg: `名单只有 ${run.roster.length} 人，还差 ${8 - run.roster.length} 个` };
  // 到期合同必须先处理：不然 contract 会一路减成负数，球员白占名额和工资
  const pending = (run.offseason && run.offseason.expiring) || [];
  const still = pending.filter((id) => (run.roster || []).some((p) => p.id === id));
  if (still.length) {
    return { ok: false, msg: `还有 ${still.length} 份到期合同没处理（去「续约」那一步：留下或放走）` };
  }
  const final = finalSeasonBudget(run);
  if (final) {
    if (run.roster.length !== ROSTER_SIZE || new Set(run.roster.map(p => p.id)).size !== ROSTER_SIZE)
      return { ok: false, msg: '末季开赛需要 8 名不同的签约球员。' };
    if (run.roster.some(p => !Number.isFinite(p.contract) || p.contract <= 0 || !Number.isFinite(p.price) || p.price < 0))
      return { ok: false, msg: '名单里还有无效合同，请先处理或手动裁补。' };
    if (final.left < 0) return { ok: false, msg: `第15季工资超出税后帽额 $${-final.left}M，请手动降薪资后再开赛。` };
    return { ok: true, msg: `第15季税后帽额 $${final.limit}M，剩余 $${final.left}M。` };
  }
  const { tax, limit } = nextCap(run);
  if (subsidyMode(run)) {
    const gross10=run.roster.reduce((n,p)=>n+Math.round((p.price||0)*10),0);
    const excess10=gross10-Math.round(limit*10);
    if(excess10>0)return {ok:false,code:'official-cap',msg:`新季合同工资超帽 $${(excess10/10).toFixed(1)}M，旧季补贴不结转。请先交易或裁员补位。`};
  }
  if (tax) return { ok: true, tax, msg: `计入超帽后，下季工资帽预计 $${limit}M` };
  return { ok: true };
}
