// 收藏仅保存在当前浏览器，所有王朝共用。成绩来自比赛记录，存档只保留穿着选择。
export const SPECIAL_KITS = [
  { id: 'crown', name: '首冠黑金', goal: '拿下总冠军', cut: 'west', base: '#161b25', trim: '#f6ba44', num: '#ffe196', neck: 'split', pants: 'regular', print: 'shadow' },
  { id: 'trio', name: '王朝三冠', goal: '同一王朝连续三季夺冠', cut: 'show', base: '#492077', trim: '#ffd56a', num: '#fff3d1', neck: 'v', pants: 'regular', print: 'border' },
  { id: 'perfect', name: '不败白金', goal: '常规赛 10 胜 0 负', cut: 'east', base: '#fffbeb', trim: '#bc8124', num: '#173349', neck: 'round', pants: 'short', print: 'solid' },
  { id: 'stripe', name: '九六暗纹', goal: '正式比赛击败 96 公牛', cut: 'wind', base: '#98162e', trim: '#151a27', num: '#fff9ee', neck: 'round', pants: 'long', print: 'border' },
];

const KEY = 'r2r.kit-collection.v1';
const perfect = (w,l) => w === 10 && l === 0;
const bulls = id => id === 'ch1996' || id === 'chi96';

export function kitProgress(run = {}) {
  const years = new Set();
  const { w,l } = run.season?.record || {};
  let undefeated = perfect(w,l);
  for (const season of Array.isArray(run.history) ? run.history : []) {
    if (season?.champion && Number.isInteger(season.seasonNo)) years.add(season.seasonNo);
    if (perfect(season?.w,season?.l)) undefeated = true;
  }
  // 休赛期的 history 可能已包含本季，按季号去重。不同局之间不能拼连冠。
  if (run.champion) years.add(run.seasonNo || 1);
  let streak = 0;
  for (const y of years) {
    const length = years.has(y-1) ? (years.has(y-2) ? 3 : 2) : 1;
    streak = Math.max(streak,length);
  }
  const games = Array.isArray(run.season?.games) ? run.season.games : [];
  const stripe = Object.entries(run.rivalries || {}).some(([id, row]) => bulls(id) && row?.w > 0)
    || games.some(g => bulls(g?.oppId) && g.result?.win === true);
  return { crown: years.size > 0 || run.career?.titles > 0, trio: streak === 3, perfect: undefeated, stripe, streak };
}

export function collectedKits() {
  try {
    const old = JSON.parse(localStorage.getItem(KEY) || '[]');
    return new Set(SPECIAL_KITS.filter(k => Array.isArray(old) && old.includes(k.id)).map(k => k.id));
  } catch { return new Set(); }
}

// 总冠军和全胜可由旧的单季结算补回。连冠只能用王朝编年史，不能按队名猜。
export function collectKits(runs, records = [], achievements = []) {
  const have = collectedKits();
  const before = new Set(have);
  for (const run of runs) {
    const progress = kitProgress(run);
    for (const {id} of SPECIAL_KITS) if (progress[id]) have.add(id);
  }
  if (Array.isArray(achievements) && achievements.includes('champion')) have.add('crown');
  for (const r of records) {
    if (r?.champion) have.add('crown');
    if (perfect(r?.wins, r?.losses)) have.add('perfect');
  }
  const fresh = SPECIAL_KITS.filter(k => have.has(k.id) && !before.has(k.id));
  let stored = true;
  if (fresh.length) {
    try { localStorage.setItem(KEY, JSON.stringify([...have])); }
    catch { stored = false; }
  }
  return { have, fresh, stored };
}
