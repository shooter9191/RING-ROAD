// 赛制：标准局 / 每日每周 / 挑战（条件链，只能盲选）/ 娱乐局（只能自选）。
// 每项都只影响「能不能选到谁 / 有多少钱」，不碰比赛引擎的数值。
import { loadChain, clearedStages } from './chain-rewards.js';
import { isRescueScenario, isExpandedSeason } from '../sim/season-format.js';
import { overallOf } from '../sim/ratings.js';
import { hashStr } from '../ui/hash.js';
import { ensureSocial, SOCIAL_BASE_FOLLOWERS, SHORT_MODE_FOLLOWERS } from '../sim/social.js';

const BASE_CAP = 140;
/** 王朝（含无期限标记的旧档）最多可打的赛季数。 */
export const DYNASTY_MAX_SEASONS = 15;

// 年代编码跟球员池一致：1960s / 1990s / 2010s …
const ERA_RANGES = {
  '60s-70s': ['1960s', '1970s'],
  '80s': ['1980s'],
  '90s': ['1990s'],
  '80s-90s': ['1980s', '1990s'],
  '00s': ['2000s'],
  '10s-20s': ['2010s', '2020s'],
};

// group：standard 标准局 / period 每日每周 / challenge 挑战（条件链，盲选）/ casual 娱乐局（自选）
export const CHALLENGES = [
  {
    id: 'standard',
    name: '标准局',
    tag: '标准',
    group: 'standard',
    desc: '盲选，一个王朝最多 15 季，按穹顶总分上王朝排行榜。工资帽 $140M，202 人全池随机发牌。',
    cap: BASE_CAP,
    level: '标准',
  },
  {
    id: 'daily',
    name: '每日挑战',
    tag: '随机',
    group: 'period',
    desc: '盲选，只打 1 季，按今日种子榜计分。每天一个固定种子 + 一条随机约束，同一套条件比分。',
    cap: BASE_CAP,
    daily: true,
    level: '每日',
  },
  {
    id: 'weekly',
    name: '每周冲刺',
    tag: '周赛',
    group: 'period',
    desc: '盲选，连打 5 季，按本周冲刺榜计分。一周一个固定种子，同一周的人用同一套条件。',
    cap: BASE_CAP,
    weekly: true,
    level: '每周',
  },
  // ---- 挑战：条件链（只能盲选），单赛季，通一关才开下一关 ----
  {
    id: 'chain-cap',
    name: '链一 · 紧箍咒',
    tag: '挑战',
    group: 'challenge',
    desc: '盲选 · 单赛季，拿冠军通关并解锁链二。工资帽 $110M，八个人怎么分这口饭。',
    cap: 110,
    level: '挑战',
  },
  {
    id: 'chain-nostar',
    name: '链二 · 没有超巨',
    tag: '挑战',
    group: 'challenge',
    desc: '盲选 · 单赛季，拿冠军通关并解锁链三。$110M + 86 分以上全部不出现：只能靠体系和深度赢球。',
    cap: 110,
    maxOvr: 85.9,
    requires: 'chain-cap',
    level: '更硬',
  },
  {
    id: 'chain-twin',
    name: '链三 · 双塔到底',
    tag: '挑战',
    group: 'challenge',
    desc: '盲选 · 单赛季，拿冠军通关并解锁链四。体系锁定「双塔内线」，工资帽 $120M。核心位置是大前和中锋，外线得靠捡。',
    cap: 120,
    system: 'twin-towers',
    requires: 'chain-nostar',
    level: '极端',
  },
  {
    id: 'chain-old',
    name: '链四 · 上古时代',
    tag: '挑战',
    group: 'challenge',
    desc: '盲选 · 单赛季，最后一关：拿冠军即通关。选秀池只剩 60–70 年代，$125M。没有三分，只有肌肉和内线。',
    cap: 125,
    era: '60s-70s',
    requires: 'chain-twin',
    level: '极端',
  },
  // ---- 娱乐局：只能自选，单赛季，夺冠算通关并点亮徽章 ----
  {
    id: 'free',
    name: '自由组队',
    tag: '娱乐',
    group: 'casual',
    free: true,
    desc: '自选 · 单赛季，夺冠算通关。$140M 全池自选，先把想要的体系组出来。',
    cap: BASE_CAP,
    level: '自选',
  },
  {
    id: 'tight-cap',
    name: '工资帽紧箍咒',
    tag: '娱乐',
    group: 'casual',
    free: true,
    desc: '自选 · 单赛季，夺冠算通关。工资帽砍到 $110M，同样的八个人，钱不够花了。',
    cap: 110,
    level: '自选',
  },
  {
    id: 'era-90s',
    name: '80–90 年代',
    tag: '娱乐',
    group: 'casual',
    free: true,
    desc: '自选 · 单赛季，夺冠算通关。选秀池只剩 80 和 90 年代的 52 个人。魔术师、乔丹、奥拉朱旺。',
    cap: BASE_CAP,
    era: '80s-90s',
    level: '自选',
  },
  {
    id: 'no-superstar',
    name: '无超巨',
    tag: '娱乐',
    group: 'casual',
    free: true,
    desc: '自选 · 单赛季，夺冠算通关。综合评分 86 以上的 36 个人一律不出现。只能靠体系和深度赢球。',
    cap: BASE_CAP,
    maxOvr: 85.9,
    level: '自选',
  },
];

export const CHALLENGE_BY_ID = Object.fromEntries(CHALLENGES.map((c) => [c.id, c]));

/* ---------------- 赛制规则 ----------------
   标准局（盲选 + 标准）= 唯一的王朝/排行榜局，最多 15 季；
   每日 1 季、每周 5 季 = 盲选短赛程，上各自的种子榜，打完即结束；
   挑战（条件链）= 盲选、单赛季，夺冠通关并解锁下一关；
   娱乐局（自由组队 / 紧箍咒 / 年代 / 无超巨）= 自选、单赛季，夺冠算通关，不上任何榜。 */

const CASUAL_IDS = new Set(['free', 'tight-cap', 'era-90s', 'no-superstar']);
const CHAIN_IDS = new Set(['chain-cap', 'chain-nostar', 'chain-twin', 'chain-old']);

export function runKind(run) {
  if (run?.period?.type === 'daily') return 'daily';
  if (run?.period?.type === 'weekly') return 'weekly';
  if (run?.mode === 'free' || run?.challenge?.free === true || CASUAL_IDS.has(run?.challenge?.id)) return 'casual';
  if (run?.challenge?.id && run.challenge.id !== 'standard') return 'challenge';
  return 'standard';
}

/** 只有标准局（且不是被改过的旧档单季局）上王朝排行榜 */
export function isRankedRun(run) {
  return runKind(run) === 'standard' && run?.singleSeason !== true;
}

/** 新开的单赛季局（娱乐局 / 挑战）；旧档没有这个标记，照常打完 */
export function singleSeasonRun(run) {
  return run?.singleSeason === true;
}

/** 可以兑现选秀签的最后一季。无短局标记的旧王朝仍按 15 季。 */
export function lastPlayableSeason(run) {
  if (run?.period) return Math.min(DYNASTY_MAX_SEASONS, run.period.sprint || 1);
  return singleSeasonRun(run) ? 1 : DYNASTY_MAX_SEASONS;
}

/** 结算后还能不能进休赛期继续打王朝 */
export function canContinueDynasty(run) {
  if (run?.period) return (run.seasonNo || 1) < (run.period.sprint || 1);
  return !singleSeasonRun(run);
}

/** 结果页 / 开局页上显示的玩法名字 */
export function runLabel(run) {
  if (isExpandedSeason(run)) return isRescueScenario(run) ? '救火经理挑战' : '15 场实验王朝';
  const kind = runKind(run);
  if (kind === 'standard') return '标准局';
  if (kind === 'daily') return '每日挑战';
  if (kind === 'weekly') return '每周冲刺';
  if (kind === 'challenge') return run?.challenge?.name || '挑战';
  return CASUAL_IDS.has(run?.challenge?.id) ? run.challenge.name : '自由组队';
}

const SINGLE_BADGES = {
  free: '自由组队冠军',
  'tight-cap': '紧箍咒冠军',
  'era-90s': '年代冠军',
  'no-superstar': '无超巨冠军',
  'chain-cap': '链一通关',
  'chain-nostar': '链二通关',
  'chain-twin': '链三通关',
  'chain-old': '链四通关',
};

/** 单赛季局冠军对应的徽章；每日/每周和标准局没有 */
export function singleBadge(run) {
  if (run?.period) return null;
  const id = run?.challenge?.id;
  if (run?.mode === 'free' || CASUAL_IDS.has(id)) {
    const bid = CASUAL_IDS.has(id) ? id : 'free';
    return { id: bid, name: SINGLE_BADGES[bid] };
  }
  if (CHAIN_IDS.has(id)) return { id, name: SINGLE_BADGES[id] };
  return null;
}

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
    desc: `今天的条件：${pick.label}。${y}-${m}-${d} 种子，人人一样。盲选，只打 1 季，按今日种子榜计分。`,
  };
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
    desc: `本周条件：${pick.label}。${key} 种子，盲选，打 5 季，按 5 季总成绩上每周榜。`,
  };
}

/** 把挑战写进这一局 */
export function applyChallenge(run, challenge) {
  const ch = { ...challenge };
  // 赛制定死选人方式：娱乐局只能自选，标准局 / 每日每周 / 挑战只能盲选；入口传错也在这里纠正
  if (ch.free) run.mode = 'free';
  else if (run.mode === 'free') run.mode = 'blind';
  run.challenge = {
    id: ch.id,
    name: ch.name,
    level: ch.level,
    desc: ch.desc,
    free: !!ch.free,
    group: ch.group || 'standard',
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
  // 标准局以外：单赛季（每日 1 季 / 每周 5 季按 sprint 走），起步球市更高、发帖涨粉 ×2，别让社媒在短局里纯装饰
  const short = run.mode === 'free' || !!ch.period || ch.id !== 'standard';
  run.shortMode = short;
  run.singleSeason = short && !ch.period;
  if (short) {
    const s = ensureSocial(run);
    if (s.followers === SOCIAL_BASE_FOLLOWERS) s.followers = SHORT_MODE_FOLLOWERS;
  }
  return run;
}

/* ---------------- 条件链：通关记录 ---------------- */

const CLEAR_KEY = 'r2r.cleared';

export function loadCleared() {
  const set = new Set(clearedStages(loadChain()));
  try {
    const arr = JSON.parse(localStorage.getItem(CLEAR_KEY) || '[]');
    if (Array.isArray(arr)) for (const id of arr) set.add(id);
  } catch (e) { /* 已入柜的挑战仍有凭据 */ }
  return set;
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

/** 「无超巨」限制进入玩家球队的评分；年代条件则明确只约束选秀池。 */
export function withinSigningRating(run, player) {
  const max = run?.draftFilter?.maxOvr;
  return max == null || (player.overall ?? overallOf(player.r)) <= max;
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
    out = out.filter((p) => withinSigningRating(run, p));
  }
  return out;
}
