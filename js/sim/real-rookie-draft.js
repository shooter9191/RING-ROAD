import {usesOfficialMarket,syncOfficialRookieGrowth} from './official-market.js';
import { usesOfficialCourt } from './official-court.js';
// 王朝选秀只引入第一次登场的真人新秀时期，不改原卡或虚拟生成器。
import { ALL_PLAYERS, ALL_BY_ID, BASE_CARDS_BY_ID, personIdOf } from '../data/player-editions.js';
import { EDITION_HISTORY } from '../data/edition-history.js';
import { isRankedRun } from '../data/challenges.js';
import { overallOf, salaryOf } from './ratings.js';
import { rng, shuffle, clamp, hash } from '../ui/dom.js';

const PRIMARY_POSITION = new Map(ALL_PLAYERS.map((p) => [p.en, p.pos]));

const DEBUT_AGES = new Map(ALL_PLAYERS.filter((p) => p.edition?.kind === 'rookie').flatMap((p) => {
  const age = EDITION_HISTORY[p.id]?.[3];
  return Number.isInteger(age) && age >= 18 && age <= 22 ? [[p, age]] : [];
}));

/**
 * 在锁档生成某一届名单时注入真人新秀。
 * year 是这届选秀对应的赛季；只生成新届别时调用，已锁进存档的届别永不重掷。
 * reservedPersons 是其他已锁届别里已占用的真人身份，跨届去重。
 */
export function addRealRookies(run, virtualClass, year, lastSeason, reservedPersons = new Set()) {
  const nextSeason = year;
  if (!isRankedRun(run) || nextSeason > lastSeason || !run.league?.debut) return { rookies: virtualClass, added: [] };

  const debut = new Map();
  for (const p of ALL_PLAYERS) {
    const id = personIdOf(p);
    debut.set(id, Math.min(debut.get(id) ?? Infinity, run.league.debut[p.id] ?? 1));
  }
  const ineligible = new Set([...(run.roster || []).map(personIdOf), ...Object.keys(run.league.rookieRights || {}), ...reservedPersons]);
  if(usesOfficialMarket(run)){
    for(const t of Object.values(run.league.contractLedger.teams))for(const q of t.rows)ineligible.add(q.personId);
    for(const q of Object.values(run.league.contractLedger.pending))ineligible.add(q.personId);
  }
  for (const roster of Object.values(usesOfficialMarket(run)?{}:run.league.aiRosters || {})) {
    for (const p of roster || []) ineligible.add(personIdOf(p));
  }
  for (const id of [...(run.seenIds || []), ...(run.retiredIds || [])]) {
    ineligible.add(personIdOf(ALL_BY_ID[id]) || id);
  }
  const eligible = [...DEBUT_AGES].filter(([p]) => {
    const id = personIdOf(p);
    return debut.get(id) === nextSeason && !ineligible.has(id);
  });
  if (!eligible.length) return { rookies: virtualClass, added: [] };

  // 单独的种子流，不让虚拟新秀、本届签位或比赛的随机数串线。
  const r = rng((run.seed ^ 0x64b61c35 ^ (nextSeason * 2654435761)) >>> 0);
  const ordered = shuffle(r, eligible).sort((a, b) => Number(a[1] === 22) - Number(b[1] === 22));
  const rookies = virtualClass.slice();
  const added = [];
  for (const [p, age] of ordered) {
    const id = personIdOf(p);
    if (ineligible.has(id) || (age === 22 && added.some((x) => x.age === 22))) continue;
    let index = -1;
    let gap = 7;
    for (const [i, v] of rookies.entries()) {
      if (v.pos !== p.pos || v.realRookie || v.phenom || v.scout) continue;
      const diff = Math.abs(v.overall - p.overall);
      if (diff < gap) { index = i; gap = diff; }
    }
    if (index < 0) continue;
    const card = { ...p, age, r: { ...p.r }, traits: [...(p.traits || [])], rookie: true, realRookie: true, scout: null };
    rookies[index] = card;
    added.push(card);
    ineligible.add(id);
    if (added.length === 2) break;
  }
  return added.length ? { rookies: rookies.sort((a, b) => b.overall - a.overall), added } : { rookies: virtualClass, added };
}

/** 只锁这批经王朝选秀进入的真人；不改变历史模板的一人多期规则。 */
export function rookieRightsOf(run, player) {
  return run.league?.rookieRights?.[personIdOf(player)] || null;
}

export function setRookieRights(run, player, owner) {
  if (!player.realRookie || !run.league) return;
  const rights = run.league.rookieRights ||= {};
  rights[personIdOf(player)] = {
    owner, player: { ...player, r: { ...player.r } },
  };
}

export function realRookieFreeAgents(run) {
  return Object.values(run.league?.rookieRights || {})
    .filter((right) => right.owner === 'fa')
    .map(({ player }) => ({ ...player, r: { ...player.r }, fa: true }));
}

export function realRookiesOwnedBy(run, owner) {
  if (!owner || ['me', 'fa', 'retired', 'draft'].includes(owner)) return [];
  return Object.values(run.league?.rookieRights || {})
    .filter((right) => right.owner === owner).map((right) => right.player);
}

/** 已锁进未来届别、还没被选走的真人身份：选秀前不能绕过选秀签走任何时期版本。 */
export function lockedRealRookiePersons(run) {
  const persons = new Set();
  for (const pool of Object.values(run.draftClasses || {})) {
    for (const p of pool || []) if (p.realRookie) persons.add(personIdOf(p));
  }
  for (const p of run.offseason?.rookies || []) if (p.realRookie) persons.add(personIdOf(p));
  return persons;
}

export function canSignRealRookie(run, player, draftSlot) {
  const right = rookieRightsOf(run, player);
  if (right) {
    // 归属只在被选走/落选后登记；只有落选进自由市场的真人卡本身能被签。
    return right.player.id === player.id && right.owner === 'fa';
  }
  if (player.realRookie) return !!draftSlot;
  return !lockedRealRookiePersons(run).has(personIdOf(player));
}

const DIMS = ['off', 'def', 'play', 'reb', 'phys', 'clutch'];
// 真人沿用普通年龄段，技术接近本人巅峰时收敛；体能更早到平台。没有天选倍乘。
export function developRealRookie(p, nextAge, r) {
  const peak = BASE_CARDS_BY_ID[personIdOf(p)]?.r || ALL_BY_ID[p.id]?.r || p.r;
  const initial = ALL_BY_ID[p.id]?.r || p.r;
  const result = {};
  for (const key of DIMS) {
    const base = nextAge <= 25 ? 1.55 : nextAge <= 28 ? 0.45 : nextAge <= 31 ? -2.2 : nextAge <= 33 ? -3.4 : -4.8;
    const max = Math.max(initial[key] || 0, peak[key] || 0, p.r[key]);
    const move = base >= 0 && key === 'phys' && nextAge >= 23 ? base * 0.45 : base;
    const noise = (r() - 0.5) * 0.9;
    result[key] = clamp(p.r[key] + move + noise, 35, max);
  }
  return result;
}

// AI 真人以选秀权属档为准；市场名单是视图副本，不要给原队/同名时期卡重复扣伤停。
function syncMedicalCopy(run, right) {
  // Only the active owner's exact signed real card mirrors recovery; old tipoff/box/receipt objects are detached.
  if(usesOfficialCourt(run)){
    const contract=run.league?.contractLedger?.teams?.[right.owner]?.rows?.find(q=>q.teamId===right.owner&&
      q.cardId===right.player.id&&q.personId===personIdOf(right.player)&&q.player?.realRookie);
    if(contract)Object.assign(contract.player,{injury:right.player.injury||0,playHurt:false});
  }
  const row = run.league?.aiRosters?.[right.owner]?.find(p => p.id === right.player.id);
  if (row) Object.assign(row, { injury:right.player.injury || 0, playHurt:false });
}
export function recoverOpponentRookies(run, opponentId) {
  if (!opponentId) return;
  // In the signed-roster mode an ordinary card can also leave our team while
  // injured. Tick the actual current contract, not the frozen tipoff snapshot.
  // Real rookies remain owned by the rights ledger and are synchronized below.
  if(usesOfficialCourt(run))for(const row of run.league?.contractLedger?.teams?.[opponentId]?.rows||[]){
    const p=row.player;if(!p||p.realRookie||!(p.injury>0))continue;
    p.injury=Math.max(0,p.injury-1);p.playHurt=false;
  }
  for (const right of Object.values(run.league?.rookieRights || {})) {
    const p=right.player;
    if (right.owner!==opponentId || !p?.realRookie || !(p.injury>0)) continue;
    p.injury=Math.max(0,p.injury-1); p.playHurt=false;
    syncMedicalCopy(run,right);
  }
}

export function developTrackedRookies(run, shouldRetire) {
  const season = run.seasonNo || 1;
  for (const right of Object.values(run.league?.rookieRights || {})) {
    if (['me', 'draft', 'retired'].includes(right.owner)) continue;
    const p = right.player;
    if (p.lastLeagueDevelopment === season) continue;
    p.lastLeagueDevelopment = season;
    // 非本队没有逐场模拟完整赛程。已完成一个休赛期无需继续背着上季的伤停；不虚记出场。
    if (p.injury || p.playHurt) { p.injury=0; p.playHurt=false; syncMedicalCopy(run,right); }
    const r = rng((run.seed ^ (season * 2654435761) ^ hash(p.id)) >>> 0);
    p.age += 1;
    p.r = developRealRookie(p, p.age, r);
    p.overall = Math.round(overallOf(p.r) * 10) / 10;
    p.peakOvr = Math.max(p.overall, p.peakOvr || 0);
    const official=usesOfficialMarket(run);
    if (official) { /* wage and term remain those of the signed official contract */ }
    else if (right.owner === 'fa') p.contract = 0;
    else if ((p.contract || 1) > 1) p.contract -= 1;
    else {
      // 历史 AI 名单没有完整续约系统，这批真人到期先按公开能力用市场价续两年。
      p.contract = 2;
      p.price = Math.round(salaryOf(p) * 2) / 2;
    }
    const retired=shouldRetire(p,r);if(official)syncOfficialRookieGrowth(run,right,retired);
    if (retired) {
      right.owner = 'retired';
      run.retiredIds ||= [];
      if (!run.retiredIds.includes(p.id)) run.retiredIds.push(p.id);
    }
  }
}

export function pickDraftCandidate(slot, pool, log, team) {
  const mixed = pool.some((x) => x.realRookie);
  const score = (p) => {
    if (!mixed) return p.overall;
    const count = log.filter((q) => q.owner === slot.owner && q.pos === p.pos).length;
    // 阵容模板与本届已选位置对所有候选同样生效；不会因某个客户端是否刚打开交易页而改变选人。
    const prior = (team?.five || []).filter((en) => PRIMARY_POSITION.get(en) === p.pos).length;
    const need = prior ? 0 : 1.4;
    const growth = Math.max(0, Math.min(4, 22 - p.age)) * (slot.round === 1 ? 0.4 : 0.65);
    return p.overall + need + growth - Math.min(2, count) * 1.8;
  };
  const scored = pool.map((p) => ({ p, value: score(p) }));
  return scored.sort((a, b) => b.value - a.value || String(a.p.id).localeCompare(String(b.p.id)))[0]?.p;
}
