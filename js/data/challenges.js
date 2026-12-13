// 挑战模式：给同一套玩法换一组约束，用来当难度档位。
// 每项都只影响「能不能选到谁 / 有多少钱」，不碰比赛引擎的数值。
import { overallOf } from '../sim/ratings.js';

const BASE_CAP = 140;

// 年代编码跟球员池一致：1960s / 1990s / 2010s …
const ERA_RANGES = {
  '60s-70s': ['1960s', '1970s'],
  '80s': ['1980s'],
  '90s': ['1990s'],
  '80s-90s': ['1980s', '1990s'],
  '00s': ['2000s'],
  '10s-20s': ['2010s', '2020s'],
};

export const CHALLENGES = [
  {
    id: 'standard',
    name: '标准局',
    tag: '标准',
    desc: '工资帽 $140M，202 人全池随机发牌。',
    cap: BASE_CAP,
    level: '标准',
  },
  {
    id: 'tight-cap',
    name: '工资帽紧箍咒',
    tag: '限制',
    desc: '工资帽砍到 $110M。同样的八个人，钱不够花了。',
    cap: 110,
    level: '困难',
  },
  {
    id: 'era-90s',
    name: '80–90 年代',
    tag: '年代',
    desc: '选秀池只剩 80 和 90 年代的 52 个人。魔术师、乔丹、奥拉朱旺。',
    cap: BASE_CAP,
    era: '80s-90s',
    level: '换味',
  },
  {
    id: 'no-superstar',
    name: '无超巨',
    tag: '限制',
    desc: '综合评分 86 以上的 36 个人一律不出现。只能靠体系和深度赢球。',
    cap: BASE_CAP,
    maxOvr: 85.9,
    level: '困难',
  },
  {
    id: 'daily',
    name: '每日挑战',
    tag: '随机',
    desc: '每天一个固定种子 + 一条随机约束，同一套条件下比分。',
    cap: BASE_CAP,
    daily: true,
    level: '随机',
  },
  {
    id: 'weekly',
    name: '每周冲刺',
    tag: '周赛',
    desc: '一周一个固定种子，5 季冲刺。同一周的人用同一套条件。',
    cap: BASE_CAP,
    weekly: true,
    level: '周赛',
  },
  // ---- 条件链：一条规则一套打法，通一关才开下一关 ----
  {
    id: 'chain-cap',
    name: '链一 · 紧箍咒',
    tag: '链',
    desc: '工资帽 $110M，八个人怎么分这口饭。通关（拿冠军）解锁链二。',
    cap: 110,
    level: '困难',
  },
  {
    id: 'chain-nostar',
    name: '链二 · 没有超巨',
    tag: '链',
    desc: '$110M + 86 分以上全部不出现：只能靠体系和深度赢球。',
    cap: 110,
    maxOvr: 85.9,
    requires: 'chain-cap',
    level: '更硬',
  },
  {
    id: 'chain-twin',
    name: '链三 · 双塔到底',
    tag: '链',
    desc: '体系锁定「双塔内线」，工资帽 $120M。核心位置是大前和中锋，外线得靠捡。',
    cap: 120,
    system: 'twin-towers',
    requires: 'chain-nostar',
    level: '极端',
  },
  {
    id: 'chain-old',
    name: '链四 · 上古时代',
    tag: '链',
    desc: '选秀池只剩 60–70 年代，$125M。没有三分，只有肌肉和内线。',
    cap: 125,
    era: '60s-70s',
    requires: 'chain-twin',
    level: '极端',
  },
];

export const CHALLENGE_BY_ID = Object.fromEntries(CHALLENGES.map((c) => [c.id, c]));

/** 每日挑战：种子固定到「今天」，约束由日期哈希决定 */
export function dailyChallenge(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const key = Number(`${y}${m}${d}`);
  const seed = (key * 2654435761) >>> 0;
  const pool = [
    { cap: 110, label: '工资帽 $110M' },
    { era: '80s-90s', label: '只能选 80–90 年代' },
    { era: '10s-20s', label: '只能选 2010 年以后' },
    { maxOvr: 85.9, label: '没有超巨（86 以上不出场）' },
    { cap: 120, era: '00s', label: '$120M + 00 年代' },
  ];
  const pick = pool[key % pool.length];
  return {
    ...CHALLENGE_BY_ID.daily,
    seed,
    cap: pick.cap || BASE_CAP,
    era: pick.era || null,
    maxOvr: pick.maxOvr || null,
    dailyKey: `${y}-${m}-${d}`,
    period: 'daily',
    sprint: 1,
    dailyLabel: pick.label,
    desc: `今天的条件：${pick.label}。${y}-${m}-${d} 种子，人人一样。`,
  };
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s).length; i++) {
    h ^= String(s).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** ISO 周：2026-W50 */
function isoWeek(now = new Date()) {
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear();
  const start = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil((((d - start) / 86400000) + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** 每周冲刺：一周固定种子，打 5 季，按 5 季总成绩上每周榜 */
export function weeklyChallenge(now = new Date()) {
  const key = isoWeek(now);
  const seed = hashStr(key);
  const pool = [
    { cap: 120, label: '工资帽 $120M' },
    { era: '90s', label: '只能选 90 年代' },
    { era: '00s', label: '只能选 00 年代' },
    { maxOvr: 87.9, label: '没有 88 分以上超巨' },
    { cap: 130, era: '10s-20s', label: '$130M + 2010 年以后' },
  ];
  const pick = pool[seed % pool.length];
  return {
    ...CHALLENGE_BY_ID.weekly,
    seed,
    cap: pick.cap || BASE_CAP,
    era: pick.era || null,
    maxOvr: pick.maxOvr || null,
    weeklyKey: key,
    period: 'weekly',
    sprint: 5,
    weeklyLabel: pick.label,
    desc: `本周条件：${pick.label}。${key} 种子，打 5 季，按 5 季总成绩上每周榜。`,
  };
}

/** 把挑战写进这一局 */
export function applyChallenge(run, challenge) {
  const ch = { ...challenge };
  run.challenge = {
    id: ch.id,
    name: ch.name,
    level: ch.level,
    desc: ch.desc,
    dailyLabel: ch.dailyLabel || null,
    weeklyLabel: ch.weeklyLabel || null,
    requires: ch.requires || null,
    period: ch.period || null,
    dailyKey: ch.dailyKey || null,
    weeklyKey: ch.weeklyKey || null,
    sprint: ch.sprint || null,
  };
  run.period = ch.period
    ? { type: ch.period, key: ch.dailyKey || ch.weeklyKey, sprint: ch.sprint || 1 }
    : null;
  run.periodPosted = run.periodPosted || {};
  run.baseCap = ch.cap || BASE_CAP;
  run.cap = run.baseCap;
  if (ch.seed) run.seed = ch.seed;
  // 体系锁定：跳过体系选择页，直接用这一套
  run.forcedSystem = ch.system || null;
  if (ch.system) run.system = ch.system;
  run.draftFilter = {
    era: ch.era || null,
    maxOvr: ch.maxOvr || null,
  };
  return run;
}

/* ---------------- 条件链：通关记录 ---------------- */

const CLEAR_KEY = 'r2r.cleared';

export function loadCleared() {
  try {
    const arr = JSON.parse(localStorage.getItem(CLEAR_KEY) || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

export function markCleared(id) {
  const set = loadCleared();
  if (!id || set.has(id)) return set;
  set.add(id);
  try { localStorage.setItem(CLEAR_KEY, JSON.stringify([...set])); } catch (e) { /* 忽略 */ }
  return set;
}

/** 这一关解锁了没有：没有 requires 或者前置已通关 */
export function isUnlocked(ch, cleared = loadCleared()) {
  if (!ch.requires) return true;
  return cleared.has(ch.requires);
}

/** 当前选秀池允许的球员 */
export function filterPool(run, pool) {
  const f = run.draftFilter;
  if (!f) return pool;
  let out = pool;
  if (f.era) {
    const names = ERA_RANGES[f.era] || [];
    out = out.filter((p) => names.includes(p.era));
  }
  if (f.maxOvr) {
    out = out.filter((p) => (p.overall ?? overallOf(p.r)) <= f.maxOvr);
  }
  return out;
}
