// 王朝选秀只引入第一次登场的真人新秀时期，不改原卡或虚拟生成器。
import { ALL_PLAYERS, ALL_BY_ID, personIdOf } from '../data/player-editions.js';
import { EDITION_HISTORY } from '../data/edition-history.js';
import { isRankedRun } from '../data/challenges.js';
import { rng, shuffle } from '../ui/dom.js';

const DEBUT_AGES = new Map(ALL_PLAYERS.filter((p) => p.edition?.kind === 'rookie').flatMap((p) => {
  const age = EDITION_HISTORY[p.id]?.[3];
  return Number.isInteger(age) && age >= 18 && age <= 22 ? [[p, age]] : [];
}));

export function addRealRookies(run, virtualClass, lastSeason) {
  const nextSeason = (run.seasonNo || 1) + 1;
  if (!isRankedRun(run) || nextSeason > lastSeason || !run.league?.debut) return { rookies: virtualClass, added: [] };

  const debut = new Map();
  for (const p of ALL_PLAYERS) {
    const id = personIdOf(p);
    debut.set(id, Math.min(debut.get(id) ?? Infinity, run.league.debut[p.id] ?? 1));
  }
  const ineligible = new Set((run.roster || []).map(personIdOf));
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
