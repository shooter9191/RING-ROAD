import {recordSeasonLength} from '../sim/season-record-length.js';
import { allowsOnlineForFormat, regularSeasonLength } from '../sim/season-format.js';
// 所有王朝共用解锁记录与历史款星标，个人设计随各自的球队保存。
export const SPECIAL_KITS = [
  { id: 'crown', name: '首冠黑金', goal: '拿下总冠军', cut: 'west', base: '#161b25', trim: '#f6ba44', num: '#ffe196', neck: 'split', pants: 'regular', print: 'shadow' },
  { id: 'trio', name: '王朝三冠', goal: '同一王朝连续三季夺冠', cut: 'show', base: '#492077', trim: '#ffd56a', num: '#fff3d1', neck: 'v', pants: 'regular', print: 'border' },
  { id: 'perfect', name: '不败白金', goal: '完整常规赛全胜（旧制10场／新制15场）', cut: 'east', base: '#fffbeb', trim: '#bc8124', num: '#173349', neck: 'round', pants: 'short', print: 'solid' },
  { id: 'stripe', name: '九六暗纹', goal: '正式比赛击败 96 公牛', cut: 'wind', base: '#98162e', trim: '#151a27', num: '#fff9ee', neck: 'round', pants: 'long', print: 'border' },
  { id: 'dawn', name: '破晓橙光', goal: '赢下 1 场常规赛', cut: 'fire', base: '#a72d19', trim: '#ffb43f', num: '#fff7d5', neck: 'round', pants: 'regular', print: 'solid' },
  { id: 'tide', name: '湾区潮汐', goal: '正式比赛击败 17 勇士', cut: 'west', base: '#073e63', trim: '#4de2d4', num: '#f0ffff', neck: 'v', pants: 'long', print: 'solid' },
  { id: 'pine', name: '五季青松', goal: '同一王朝完成 5 个赛季', cut: 'east', base: '#114537', trim: '#bde689', num: '#fff4c9', neck: 'split', pants: 'short', print: 'solid' },
  { id: 'orbit', name: '穹顶星轨', goal: '退役 1 件球衣', cut: 'wind', base: '#251f50', trim: '#c2a6ff', num: '#fffaff', neck: 'round', pants: 'regular', print: 'solid' },
];

export const KIT_KEY = 'r2r.kit-collection.v1';
// Local honors remain available for a genuine unified dynasty, including a 10→15 survivor.
// This is deliberately not an online-ranking permission.
const kitEligible=r=>allowsOnlineForFormat(r)||r?.seasonFormat==='unified15'&&recordSeasonLength(r)===15&&
  (r.seasonFormatHistory?.length===1||r.seasonFormatHistory?.length===2)&&
  (r.seasonFormatHistory.length===1?r.seasonFormatHistory[0]?.format==='unified15':
    r.seasonFormatHistory[0]?.format==='legacy10'&&r.seasonFormatHistory[1]?.format==='unified15');
const perfect = (w,l,goal = 10) => w === goal && l === 0;

export function kitProgress(run = {}) {
  const years = new Set();
  const { w,l } = run.season?.record || {};
  const target = regularSeasonLength(run);
  const actual=run.season?.games;
  let undefeated = perfect(w,l,target) && (run.seasonFormat!=='unified15' || Array.isArray(actual) &&
    actual.length===target && actual.every(g=>g?.result?.win===true && (g.result.us===undefined&&g.result.them===undefined ||
      Number.isFinite(g.result.us)&&Number.isFinite(g.result.them)&&g.result.us>g.result.them)));
  const history = Array.isArray(run.history) ? run.history : [];
  for (const season of history) {
    if (season?.champion && Number.isInteger(season.seasonNo)) years.add(season.seasonNo);
    if (perfect(season?.w,season?.l,recordSeasonLength(run,season?.seasonNo))) undefeated = true;
  }
  // 休赛期的 history 可能已包含本季，按季号去重。不同局之间不能拼连冠。
  if (run.champion) years.add(run.seasonNo || 1);
  let streak = 0;
  for (const y of years) {
    const length = years.has(y-1) ? (years.has(y-2) ? 3 : 2) : 1;
    streak = Math.max(streak,length);
  }
  const games = Array.isArray(run.season?.games) ? run.season.games : [];
  const beat = (...ids) => ids.some(id => run.rivalries?.[id]?.w > 0)
    || games.some(g => ids.includes(g?.oppId) && g.result?.win === true);
  const seasons = Math.max(run.career?.seasons || 0, new Set(history.map(h=>h?.seasonNo).filter(Number.isInteger)).size);
  return {
    crown: years.size > 0 || run.career?.titles > 0, trio: streak === 3, perfect: undefeated,
    stripe: beat('ch1996','chi96'), tide: beat('ch2017','gsw17'),
    dawn: w > 0 || run.career?.w > 0 || history.some(h=>h?.w>0) || games.some(g=>g?.result?.win === true),
    pine: seasons >= 5, orbit: run.retiredJerseys?.length > 0 || run.legacy?.rafters?.length > 0 || history.some(h=>h?.jerseys?.length > 0),
    streak, seasons,
  };
}

function knownKit(id) {
  return typeof id === 'string' && (SPECIAL_KITS.some(k=>k.id === id) || /^(19[6-9]\d|20[01]\d|202[0-5])-(主场|客场|备用)$/.test(id));
}

export function validKitArchive(ids) {
  return Array.isArray(ids) && ids.every(knownKit) && new Set(ids).size === ids.length;
}

export function kitArchive() {
  try {
    const old = JSON.parse(localStorage.getItem(KIT_KEY) || '[]');
    return new Set(Array.isArray(old) ? old.filter(knownKit) : []);
  } catch { return new Set(); }
}

export function collectedKits(archive = kitArchive()) {
  return new Set(SPECIAL_KITS.filter(k => archive.has(k.id)).map(k => k.id));
}

export function starKit(id, on) {
  if (!knownKit(id) || !id.includes('-')) return false;
  const items = kitArchive();
  if (on) items.add(id);
  else items.delete(id);
  try { localStorage.setItem(KIT_KEY, JSON.stringify([...items])); return true; }
  catch { return false; }
}

export function earnedKits(runs) {
  const earned = new Set();
  for (const run of runs) {
    if (!kitEligible(run)) continue;
    const progress = kitProgress(run);
    for (const {id} of SPECIAL_KITS) if (progress[id]) earned.add(id);
  }
  return earned;
}

// 总冠军和全胜可由旧的单季结算补回。连冠只能用王朝编年史，不能按队名猜。
export function collectKits(runs, records = [], achievements = []) {
  const archive = kitArchive();
  const have = collectedKits(archive);
  for (const id of earnedKits(runs)) have.add(id);
  if (Array.isArray(achievements) && achievements.includes('champion')) have.add('crown');
  for (const r of records) {
    if (!kitEligible(r)) continue;
    if (r?.champion) have.add('crown');
    if (r?.wins > 0) have.add('dawn');
    const archivedLength=r?.competitionFormat==='unified15'&&!r.seasonFormat&&!r.seasonFormatHistory?15:recordSeasonLength(r,r?.seasonNo);
    if (perfect(r?.wins, r?.losses,archivedLength)) have.add('perfect');
  }
  const fresh = SPECIAL_KITS.filter(k => have.has(k.id) && !archive.has(k.id));
  let stored = true;
  if (fresh.length) {
    for (const kit of fresh) archive.add(kit.id);
    try { localStorage.setItem(KIT_KEY, JSON.stringify([...archive])); }
    catch { stored = false; }
  }
  return { have, fresh, stored };
}
