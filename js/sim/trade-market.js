import {quoteTradeSubsidy} from './trade-subsidy.js';
import {usesOfficialTrade,officialTradeLists,officialAssets,checkOfficialTrade,trialOfficialTrade,transferOfficials} from './official-trade.js';
import {officialPayroll} from './ai-contract-ledger.js';
import { captureTradeReceipt, recordTradeReceipt } from './trade-journal.js';
// 交易市场：对手有持续存在的名单、可交易的未来签；估值同时看即战力、年龄与签位。
import { rng, shuffle } from '../ui/dom.js';
import { ALL_PLAYERS, personIdOf } from '../data/player-editions.js';
import { seasonTeams } from '../data/teams.js';
import { overallOf, salaryOf, lineupAssessment, positionsOf, gateProgress, teamProfile } from './ratings.js';
import {
  ensureTrades, tradesLeft, tradeLimitReached, regularTradeWindow, spendTrade, playerTradeValue, pickTradeValue,
  marketAgeOf, youngAgeOf, TRADE_LIMIT,
} from './market.js';
import { ensurePickAssets, isPickExpired, syncDraftSlots, advanceDraft } from './draft-assets.js';
import { publicPickMarket } from './public-pick-market.js';
import { isRankedRun, withinSigningRating } from '../data/challenges.js';
import { ROSTER_SIZE } from '../state.js';
import { recordDraftPickTrade, settleDraftFollowups } from './draft-followups.js';
import { repairTradeRosterOwnership, removeFromTradeRosters } from './player-ownership.js';
import { tradeDiscount } from './social.js';
import { isLongSeason } from './season-format.js';
import { terminalSummer, reducingFinalSummerDeficit, isActive, maybeRetireJersey, recomputeCap, refreshLineup, updateOffseasonExpiring } from '../dynasty.js';
import { bumpDex, stageDex } from '../ui/dex.js';
import { rememberTeamDeparture, restoreTeamCareer } from './team-career.js';
import { rookieRightsOf, realRookiesOwnedBy, setRookieRights } from './real-rookie-draft.js';

export const AI_MARKUP = 1.05;
export const MAX_TRADE_PLAYERS = 3;
export const MAX_TRADE_PICKS = 3;

function isActiveInPool(run, p) {
  return isActive(run, p) && !rookieRightsOf(run, p);
}

/** 把历史球员变成有市场年龄/合同的可交易对象。明确的新秀和末期卡按时期；其余仍按原市场规则。 */
export function marketPlayer(run, p) {
  const r = { ...p.r };
  const overall = Math.round(overallOf(r) * 10) / 10;
  const age = marketAgeOf({ ...p, overall });
  const salary = Math.round(salaryOf({ ...p, r }) * 10) / 10;
  return {
    ...p, r, overall, age, salary, price: salary,
    contract: age >= 30 ? 2 : 3, teamSeasons: 0, teamPts: 0, teamTitles: 0, peakOvr: overall,
    slotIndex: null, slot: p.pos, role: null, market: true,
  };
}

function addToRosters(rosters, teams, players, r) {
  const list = shuffle(r, players);
  const teamPersons = Object.fromEntries(teams.map((t) => [
    t.id, new Set((rosters[t.id] || []).map(personIdOf)),
  ]));
  for (const p of list) {
    const eligible = teams.filter((t) => !teamPersons[t.id].has(personIdOf(p)));
    if (!eligible.length) continue;
    const sizes = eligible.map((t) => rosters[t.id].length);
    let idx = 0;
    for (let i = 1; i < eligible.length; i++) if (sizes[i] < sizes[idx]) idx = i;
    rosters[eligible[idx].id].push(marketPlayer({}, p));
    teamPersons[eligible[idx].id].add(personIdOf(p));
  }
}

function syncRookieRights(run, rosters) {
  if (!Object.keys(run.league?.rookieRights || {}).length) return rosters;
  for (const [teamId, roster] of Object.entries(rosters)) {
    const ordinary = roster.filter((p) => !rookieRightsOf(run, p));
    const owned = realRookiesOwnedBy(run, teamId).map((p) => ({ ...p, r: { ...p.r }, market: true }));
    rosters[teamId] = [...ordinary, ...owned];
  }
  return rosters;
}

/** 懒建/补全 15 支对手的名单；不会把玩家名单里的人复制到对手那边。 */
export function ensureLeagueRosters(run) {
  if(usesOfficialTrade(run))return officialTradeLists(run);
  const league = run.league || (run.league = {});
  const teams = seasonTeams(run);
  if (!league.aiRosters || typeof league.aiRosters !== 'object') {
    const rosters = Object.fromEntries(teams.map((t) => [t.id, []]));
    const taken = new Set([...(run.roster || []).map((p) => p.id), ...(run.retiredIds || [])]);
    const r = rng((run.seed ^ 0x7a1e5eed ^ ((run.seasonNo || 1) * 2654435761)) >>> 0);
    const active = shuffle(r, ALL_PLAYERS.filter((p) => isActiveInPool(run, p) && !taken.has(p.id)));
    league.aiRosters = rosters;
    addToRosters(rosters, teams, active, r);
    return syncRookieRights(run, rosters);
  }
  const rosters = league.aiRosters;
  repairTradeRosterOwnership(run);
  for (const t of teams) if (!Array.isArray(rosters[t.id])) rosters[t.id] = [];
  const known = new Set([...(run.roster || []).map((p) => p.id), ...(run.retiredIds || [])]);
  for (const list of Object.values(rosters)) for (const p of list) known.add(p.id);
  const fresh = ALL_PLAYERS.filter((p) => isActiveInPool(run, p) && !known.has(p.id));
  if (fresh.length) {
    const r = rng((run.seed ^ 0x3b9ac9f3 ^ ((run.seasonNo || 1) * 2246822519)) >>> 0);
    addToRosters(rosters, teams, fresh, r);
  }
  return syncRookieRights(run, rosters);
}

export function marketTeam(run, teamId) {
  return seasonTeams(run).find((t) => t.id === teamId) || null;
}

export function ownedPicks(run, owner) {
  if(!usesOfficialTrade(run))ensurePickAssets(run);
  return (run.league?.picks || []).filter((p) => p.owner === owner && !isPickExpired(run, p))
    .sort((a, b) => a.year - b.year || a.round - b.round || String(a.orig).localeCompare(String(b.orig)));
}

const sumValue = (players, picks, market) => players.reduce((s, p) => s + playerTradeValue(p), 0)
  + picks.reduce((s, p) => s + pickTradeValue(p, market), 0);

const currentTradeSalary = (p) => p.realRookie ? p.price ?? p.salary ?? 0 : p.salary ?? p.price ?? 0;
export const incomingTradePrice = (run, p, discount) =>
  usesOfficialTrade(run)?p.price:Math.round(currentTradeSalary(p) * (1 - (discount ?? tradeDiscount(run) ?? 0)) * 10) / 10;

export function effectiveIncomingSalary(run, players) {
  const d = usesOfficialTrade(run)?0:tradeDiscount(run) || 0;
  return players.reduce((s, p) => s + incomingTradePrice(run, p, d), 0);
}

export function offerPlayers(run, offer, side) {
  if(usesOfficialTrade(run)){const list=side==='give'?run.roster:officialAssets(run,offer.fromId);return (side==='give'?offer.giveIds||[]:offer.getIds||[]).map(id=>list.find(p=>p.id===id)).filter(Boolean);}
  ensureLeagueRosters(run);
  if (side === 'give') return (offer.giveIds || []).map((id) => run.roster.find((p) => p.id === id)).filter(Boolean);
  const list = run.league.aiRosters?.[offer.fromId] || [];
  return (offer.getIds || []).map((id) => list.find((p) => p.id === id)
    || (offer.getPlayer?.id === id ? offer.getPlayer : null)).filter(Boolean);
}

export function offerPicks(run, offer, side) {
  const ids = side === 'give' ? (offer.givePickIds || []) : (offer.getPickIds || []);
  return ids.map((id) => (run.league?.picks || []).find((p) => p.id === id && !isPickExpired(run, p)
    && p.owner === (side === 'give' ? 'me' : offer.fromId))).filter(Boolean);
}

/** 兼容旧调用：把当前折扣写回报价，省流言读取。 */
export function applyRumorDiscount(run) {
  const t = ensureTrades(run);
  const d = tradeDiscount(run) || 0;
  for (const o of t.offers) {
    const inP = offerPlayers(run, o, 'get');
    const outP = offerPlayers(run, o, 'give');
    if (inP.length !== (o.getIds || []).length || outP.length !== (o.giveIds || []).length) continue;
    const inSalary = Math.round(effectiveIncomingSalary(run, inP) * 10) / 10;
    const outSalary = Math.round(outP.reduce((s, p) => s + (p.price ?? p.salary ?? 0), 0) * 10) / 10;
    o.discount = d;
    o.getSalary = inSalary;
    o.delta = Math.round((inSalary - outSalary) * 10) / 10;
  }
  return t.offers;
}

/** AI 主动问价：它想要你的年轻筹码/即战力，报价必须通过同一套估值。 */
export function buildOffers(run) {
  const t = ensureTrades(run);
  ensurePickAssets(run);
  const rosters = ensureLeagueRosters(run);
  const r = rng((run.seed ^ 0x7f4a7c15 ^ ((run.seasonNo || 1) * 2654435761)) >>> 0);
  const teams = shuffle(r, seasonTeams(run)).slice(0, 3);
  const mine = (run.roster || []).filter((p) => !p.locked);
  const usedOut = new Set(), usedIn = new Set();
  const needs = lineupAssessment(run).needs;
  const offers = [];
  let mixedUsed = false;
  for (const team of teams) {
    if (!mine.length) break;
    const eligible = (rosters[team.id] || []).filter(p => withinSigningRating(run, p));
    let best = null;
    for (const out of mine) {
      if (usedOut.has(out.id)) continue;
      const outValue = playerTradeValue(out);
      for (const gain of eligible) {
        if (usedIn.has(gain.id)) continue;
        if (run.roster.some((p) => p.id !== out.id && personIdOf(p) === personIdOf(gain))
            || (rosters[team.id] || []).some((p) => p.id !== gain.id && personIdOf(p) === personIdOf(out))) continue;
        const gainValue = playerTradeValue(gain);
        const ratio = gainValue > 0 ? outValue / gainValue : 99;
        // 不拿你的当家球星换一个明显低一档的人；报价只能小幅溢价，不能把玩家当冤大头。
        if (ratio + 1e-9 < AI_MARKUP || ratio > 1.24) continue;
        const score = gain.overall + (needs.some((x) => positionsOf(gain).includes(x)) ? 2.5 : 0) - (ratio - AI_MARKUP) * 24;
        if (!best || score > best.score) best = { out, gain, score };
      }
    }
    let give = best ? [best.out] : null;
    let get = best ? [best.gain] : null;
    // 每组问价最多一笔不等人数的报价。先过估值，再确认至少有一种合法裁员选法。
    if (!mixedUsed && isRankedRun(run) && ['season', 'offseason'].includes(run.phase)) {
      const my = mine.filter((p) => !usedOut.has(p.id));
      const their = eligible.filter((p) => !usedIn.has(p.id));
      const pairs = (list) => list.flatMap((p, i) => list.slice(i + 1).map((q) => [p, q]));
      const choices = [];
      const collect = (outs, ins) => {
        const gain = sumValue(ins, []), out = sumValue(outs, []);
        const ratio = gain > 0 ? out / gain : Infinity;
        if (ratio + 1e-9 < AI_MARKUP || ratio > 1.24) return;
        if (run.roster.length - outs.length + ins.length < 5) return;
        if (outs.length > ins.length && Math.max(...ins.map((p) => p.overall)) < Math.max(...outs.map((p) => p.overall))) return;
        const score = Math.max(...ins.map((p) => p.overall)) + (ins.some((p) => needs.some((pos) => positionsOf(p).includes(pos))) ? 2.5 : 0) - (ratio - AI_MARKUP) * 24;
        choices.push({ outs, ins, score });
      };
      for (const pair of pairs(my)) for (const target of their) collect(pair, [target]);
      for (const pair of pairs(their)) for (const target of my) collect([target], pair);
      for (const choice of choices.sort((a,b) => b.score - a.score)) {
        const proposal = { teamId: team.id, outIds: choice.outs.map((p) => p.id), inIds: choice.ins.map((p) => p.id) };
        const check = evaluateTrade(run, proposal);
        if (!check.accepted) continue;
        if (!check.ok && !(check.cutNeeded === 1 && check.cutOptions.some(({ id }) => evaluateTrade(run, { ...proposal, cutIds: [id] }).ok))) continue;
        give = choice.outs;
        get = choice.ins;
        mixedUsed = true;
        break;
      }
    }
    if (!give || !get) continue;
    for (const p of give) usedOut.add(p.id);
    for (const p of get) usedIn.add(p.id);
    const discount = tradeDiscount(run) || 0;
    const inSalary = Math.round(effectiveIncomingSalary(run, get) * 10) / 10;
    const outSalary = Math.round(give.reduce((n,p) => n + (p.price ?? p.salary ?? 0), 0) * 10) / 10;
    offers.push({
      id: 'off' + offers.length, fromId: team.id, fromName: team.name, fromColor: team.color,
      giveIds: give.map((p) => p.id), getIds: get.map((p) => p.id), givePickIds: [], getPickIds: [],
      discount, getSalary: inSalary, delta: Math.round((inSalary - outSalary) * 10) / 10,
    });
  }
  t.offers = offers;
  return offers;
}

// 旧模式的内部询价接口维持兼容；实验档的已过期按钮不得创建报价缓存或改动资产。
const expandedWindowClosed = run => isLongSeason(run) && run.phase !== 'offseason'
  && !regularTradeWindow(run).inWindow;

const closedQuote = run => ({
  ok: false, accepted: false, reasons: ['当前不在交易窗口'], outValue: 0, inValue: 0, ask: 0, gap: 0,
  incomingSalary: 0, outgoingSalary: 0, delta: 0, left: run.cap || 0, newCount: run.roster?.length || 0,
  cutNeeded: 0, cutOptions: [], cutPlayers: [], outPlayers: [], inPlayers: [], outPicks: [], inPicks: [],
});

/** 交易估值：用户的出价足额大于对方要价、薪资不超帽、名单人数合法才可成交。 */
export function evaluateTrade(run, { teamId, outIds = [], inIds = [], outPickIds = [], inPickIds = [], cutIds = [] }) {
  if (terminalSummer(run)||expandedWindowClosed(run)) return closedQuote(run);
  const official=usesOfficialTrade(run);if(!official)ensureTrades(run);
  // 过期签（届别已过，如跳过选秀留下的签）双方都不得作筹码，AI 报价走同一校验。
  const expiredPick = [...outPickIds, ...inPickIds]
    .some((id) => isPickExpired(run, (run.league?.picks || []).find((p) => p.id === id)));
  if(!official)ensurePickAssets(run);
  const rosters = official?{[teamId]:officialAssets(run,teamId)}:ensureLeagueRosters(run);
  const reasons = [];
  if (expiredPick) reasons.push('已过期的选秀签不能再交易');
  const team = marketTeam(run, teamId);
  if (!team) return { ok: false, accepted: false, reasons: ['请选择交易对象'], outValue: 0, inValue: 0, gap: 0 };
  if (outIds.length > MAX_TRADE_PLAYERS || inIds.length > MAX_TRADE_PLAYERS) reasons.push(`每队最多打包 ${MAX_TRADE_PLAYERS} 名球员`);
  if (outPickIds.length > MAX_TRADE_PICKS || inPickIds.length > MAX_TRADE_PICKS) reasons.push(`每队最多附带 ${MAX_TRADE_PICKS} 个选秀签`);
  if (new Set(outIds).size !== outIds.length || new Set(inIds).size !== inIds.length
    || new Set(outPickIds).size !== outPickIds.length || new Set(inPickIds).size !== inPickIds.length) reasons.push('不能重复选择同一项资产');
  if (!(outIds.length + outPickIds.length) || !(inIds.length + inPickIds.length)) reasons.push('双方都要至少送出一项资产');
  const outPlayers = outIds.map((id) => run.roster.find((p) => p.id === id)).filter(Boolean);
  const inRoster = rosters[teamId] || [];
  const inPlayers = inIds.map((id) => inRoster.find((p) => p.id === id)).filter(Boolean);
  const outPicks = outPickIds.map((id) => (run.league.picks || []).find((p) => p.id === id && p.owner === 'me')).filter(Boolean);
  const inPicks = inPickIds.map((id) => (run.league.picks || []).find((p) => p.id === id && p.owner === teamId)).filter(Boolean);
  if (outPlayers.length !== outIds.length) reasons.push('送出的球员不在你的名单里');
  if (inPlayers.length !== inIds.length) reasons.push('对方名单里没有这名球员');
  if (inPlayers.some(p => !withinSigningRating(run, p))) reasons.push('本局赛制不允许换入该评分的球员');
  if (outPicks.length !== outPickIds.length) reasons.push('送出的选秀签已不属于你');
  if (inPicks.length !== inPickIds.length) reasons.push('对方已不持有这个选秀签');
  if (outPlayers.some((p) => p.locked)) reasons.push('锁定球员不能送出，先去阵容页解锁');
  // 双方名单都必须遵守一人一时期；换出旧版本换来新版本则仍然合法。
  const incomingToMe = new Set(inIds);
  const theirPersons = new Set();
  for (const p of [...inRoster.filter((p) => !incomingToMe.has(p.id)), ...outPlayers]) {
    const pid = personIdOf(p);
    if (theirPersons.has(pid)) reasons.push(`对方同一个球员只能保留一个时期版本：${p.cn}`);
    theirPersons.add(pid);
  }
  const outIdsSet = new Set(outIds);
  const staying = (run.roster || []).filter((p) => !outIdsSet.has(p.id));
  const grossRoster = [...staying, ...inPlayers];
  const newCount = grossRoster.length;
  const cutNeeded = official?(cutIds.length?Math.max(0,newCount-ROSTER_SIZE):0):isRankedRun(run) ? Math.max(0, newCount - ROSTER_SIZE) : 0;
  const incomingIds = new Set(inIds);
  const cutOptions = grossRoster.filter((p) => !p.locked).map((p) => ({
    id: p.id, cn: p.cn, pos: p.pos, price: incomingIds.has(p.id) ? incomingTradePrice(run, p) : p.price ?? 0,
  }));
  const chosenCuts = new Set(cutIds);
  const cutPlayers = cutOptions.filter((p) => chosenCuts.has(p.id));
  const cutsValid = cutIds.length === cutNeeded && chosenCuts.size === cutIds.length && cutPlayers.length === cutIds.length;
  if (!official && newCount > ROSTER_SIZE && !cutNeeded) reasons.push('换入人数太多，名单上限 8 人');
  if (newCount < 5) reasons.push('换出人数太多，至少保留 5 人');
  if (!cutsValid) reasons.push(cutNeeded ? `成交前请选择 ${cutNeeded} 名未锁定球员裁掉` : '这笔报价不需要裁员');
  const persons = new Set();
  for (const p of grossRoster) {
    if (cutsValid && chosenCuts.has(p.id)) continue;
    const pid = personIdOf(p);
    if (persons.has(pid)) reasons.push(`同一个球员只能保留一个时期版本：${p.cn}`);
    persons.add(pid);
  }
  const market = outPicks.length || inPicks.length ? publicPickMarket(run) : null;
  const outValue = sumValue(outPlayers, outPicks, market);
  const inValue = sumValue(inPlayers, inPicks, market);
  const ask = inValue * AI_MARKUP;
  const gap = Math.max(0, ask - outValue);
  const accepted = inValue > 0 && outValue + 1e-9 >= ask;
  if (!accepted && outPlayers.length === outIds.length && inPlayers.length === inIds.length) {
    reasons.push('对方认为筹码还不够');
  }
  const incomingEff = Math.round(effectiveIncomingSalary(run, inPlayers) * 10) / 10;
  const outgoingRelief = Math.round(outPlayers.reduce((s, p) => s + (p.price ?? p.salary ?? 0), 0) * 10) / 10;
  const delta = Math.round((incomingEff - outgoingRelief) * 10) / 10;
  const cutRelief = cutsValid ? cutPlayers.reduce((sum, p) => sum + p.price, 0) : 0;
  const actualCap=official?recomputeCap({...run}):run.cap||0;
  const benefit = official ? quoteTradeSubsidy(run,inPlayers,outPlayers,cutsValid?cutPlayers:[]) : null;
  const left = (Math.round((actualCap - delta + cutRelief) * 10) + (benefit?.grant10 || 0) - (benefit?.lost10 || 0)) / 10;
  if (left < 0 && !reducingFinalSummerDeficit(run,left)) reasons.push('换完后会超过工资帽');
  const result={
    ok: reasons.length === 0, accepted, team, teamId,
    outPlayers, inPlayers, outPicks, inPicks,
    ...(official&&{rawValue:{outValue,inValue,ask},assetValues:Object.fromEntries([...outPlayers,...inPlayers].map(p=>[p.id,playerTradeValue(p)]).concat([...outPicks,...inPicks].map(p=>[p.id,pickTradeValue(p,market)])))}),
    outValue: Math.round(outValue * 100) / 100, inValue: Math.round(inValue * 100) / 100,
    ask: Math.round(ask * 100) / 100, gap: Math.round(gap * 100) / 100,
    ...(benefit && {...benefit, grossSalary10:grossRoster.filter(p=>!cutsValid||!chosenCuts.has(p.id)).reduce((n,p)=>n+Math.round((p.price??0)*10),0)}),
    incomingSalary: incomingEff, outgoingSalary: outgoingRelief, delta, left,
    newCount, cutNeeded, cutOptions, cutPlayers, cutRelief,
    reasons: reasons.filter((x, i) => reasons.indexOf(x) === i),
  };
  return official?checkOfficialTrade(run,result):result;
}

// 预演与成交共用名单和长约价格；预演不拨选秀签、不占额度，也不触发球衣或图鉴。
function tradeRoster(run, check) {
  const incoming = check.inPlayers.map((p) => {
    const price = incomingTradePrice(run, p);
    return restoreTeamCareer(run, {
      ...p, r: { ...p.r }, price, traded: true, market: false,
      contract: usesOfficialTrade(run)||p.realRookie ? p.contract : 3, teamSeasons: 0, teamPts: 0, teamTitles: 0,
      peakOvr: overallOf(p.r), slotIndex: null, slot: p.pos, role: null,
    });
  });
  const outSet = new Set(check.outPlayers.map((p) => p.id));
  const cutSet = new Set(check.cutPlayers.map((p) => p.id));
  const gross = [...run.roster.filter((p) => !outSet.has(p.id)), ...incoming];
  return { roster: gross.filter((p) => !cutSet.has(p.id)), incoming, cuts: gross.filter((p) => cutSet.has(p.id)) };
}

export function tradeLineupPreview(run, evaluation) {
  if (!evaluation?.ok || !evaluation.accepted) return null;
  const summarize = (state) => {
    const { slots, needs } = lineupAssessment(state);
    return { slots, needs, gate: gateProgress(state), overall: teamProfile(state).overall, cap: state.cap, count: state.roster.length };
  };
  const current = { ...run, lineup: run.lineup || { starters: [], bench: [] } };
  const after = { ...current, roster: tradeRoster(run, evaluation).roster };
  // 两者只改顶层字段；当前阵容与其余深层状态仍保持原样。
  refreshLineup(after);
  if(usesOfficialTrade(run))after.cap=evaluation.left;else recomputeCap(after);
  return { before: summarize(current), after: summarize(after) };
}

export function executeTrade(run, proposal, {persist,onDex=bumpDex}={}) {
  if(usesOfficialTrade(run)){
    const current=evaluateTrade(run,proposal);
    if(!current.ok||!current.accepted)return {...current,done:false};
    const trial=trialOfficialTrade(run);if(!trial)return {...current,done:false,reasons:['正式名册无效']};
    try {
      const flush=stageDex(trial);
      const result=commitTrade(trial,proposal,true);
      if(!result.done||!officialPayroll(trial,proposal.teamId))return {...current,done:false,reasons:result.reasons?.length?result.reasons:['双边产权校验未通过']};
      bumpDex(trial,result.incoming.filter(p=>trial.roster.some(x=>x.id===p.id)).map(p=>p.id));
      if(persist&&!persist(trial))return {...current,done:false,reasons:['交易未保存：存档可能已在另一窗口更新或空间不足。请回标题重新载入最新存档。']};
      Object.assign(run,trial);flush();return result;
    } catch {return {...current,done:false,reasons:['相关合同、签位或选秀变动无法原子结算']};}
  }
  return commitTrade(run,proposal,false,onDex);
}
function commitTrade(run, proposal,official,onDex=bumpDex) {
  if (terminalSummer(run)||expandedWindowClosed(run)) return { ...closedQuote(run), done: false };
  if (tradeLimitReached(run)) return { done: false, reasons: ['本季交易额度已用完'] };
  const check = evaluateTrade(run, proposal);
  if (!check.ok || !check.accepted) return { ...check, done: false };
  const { teamId, outIds = [], inIds = [], outPickIds = [], inPickIds = [] } = proposal;
  const rosters = ensureLeagueRosters(run);
  const receipt = official ? null : captureTradeReceipt(run, check);
  const { roster, incoming, cuts } = tradeRoster(run, check);
  for (const p of check.outPlayers) {
    rememberTeamDeparture(run, p);
    maybeRetireJersey(run, p);
  }
  run.roster = roster;
  // 送走的人去对方名单；换出去过的人以后不会再凭空复制出来。
  if(official){transferOfficials(run,check,proposal,incoming,cuts);}else{
  removeFromTradeRosters(run, [...outIds, ...inIds]);
  rosters[teamId] = [
    ...(rosters[teamId] || []),
    ...check.outPlayers.map((p) => ({ ...p, r: { ...p.r }, price: p.price ?? p.salary ?? 0, market: true })),
  ];
  }
  for (const p of check.outPlayers) setRookieRights(run, p, teamId);
  for (const p of incoming) setRookieRights(run, p, 'me');
  for (const p of cuts) {
    rememberTeamDeparture(run, p);
    maybeRetireJersey(run, p);
    setRookieRights(run, p, 'fa');
  }
  const cutSet = new Set(cuts.map((p) => p.id));
  const kept = incoming.filter((p) => !cutSet.has(p.id));
  if (run.offseason) {
    updateOffseasonExpiring(run, [...outIds, ...cutSet], kept);
    // 交易后名单归属已变，旧自由市场报价不能绕开刚完成的交易。
    const moved = new Set([...outIds, ...inIds]);
    run.offseason.fa = (run.offseason.fa || []).filter((p) => !moved.has(p.id));
  }
  const pickOut = new Set(outPickIds), pickIn = new Set(inPickIds);
  for (const p of run.league.picks || []) {
    if (pickOut.has(p.id)) p.owner = teamId;
    if (pickIn.has(p.id)) p.owner = 'me';
  }
  // 休赛期中途交易本届签：选秀棋盘归属立刻同步，卖掉的签由新东家选、
  // 买来的签轮到玩家时能选；当前签位若已易主，AI 先推进到下一次轮到玩家。
  // 先登记已成交交易，否则最后一签易主并立即选完，会漏掉本届跟进。
  recordDraftPickTrade(run, teamId, check);
  if (run.offseason?.draft && !run.offseason.draft.complete) {
    syncDraftSlots(run, run.offseason);
    advanceDraft(run, run.offseason);
    settleDraftFollowups(run, run.offseason);
  }
  if(!official)for (const p of kept) onDex(run, p.id);
  const t = ensureTrades(run);
  spendTrade(run, kept.map((p) => p.id), {
    seasonNo: run.seasonNo || 1, teamId, outIds, inIds, outPickIds, inPickIds,
    ...(cuts.length ? { cutIds: cuts.map((p) => p.id) } : {}),
  });
  t.offers = [];
  recomputeCap(run);
  refreshLineup(run);
  if (receipt) recordTradeReceipt(run, receipt);
  return { ...check, done: true, incoming: kept, cuts, tradesLeft: tradesLeft(run) };
}

export { tradesLeft, tradeLimitReached, TRADE_LIMIT, youngAgeOf };
