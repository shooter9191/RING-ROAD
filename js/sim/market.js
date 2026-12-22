// 市场估值：能力是即战力，年龄是未来。身价只决定工资，交易价还要看成长窗口。
import { hashStr } from '../ui/hash.js';
import { rng } from '../ui/dom.js';
import { isExpandedSeason, tradeWindowAfter } from './season-format.js';
import { overallOf, POS_CN, positionsOf } from './ratings.js';

export const GROWTH_END_AGE = 27;
export const TRADE_LIMIT = 3;

const tradesUsed = t => Number.isInteger(t?.count) ? t.count : t?.done ? 1 : 0;

/** 全季（常规赛 + 休赛期）共享 3 次交易。旧档的 done 只代表做过一次，折成已用 1 次。 */
export function ensureTrades(run) {
  if (!run.trades) run.trades = { done: false, offers: [], bought: [], count: 0, history: [] };
  const t = run.trades;
  if (!Number.isInteger(t.count)) t.count = tradesUsed(t);
  if (!Array.isArray(t.offers)) t.offers = [];
  if (!Array.isArray(t.bought)) t.bought = [];
  if (!Array.isArray(t.history)) t.history = [];
  if (t.schema !== 2) { t.offers = []; t.schema = 2; } // 旧版一口价报价不再沿用
  t.done = t.count >= TRADE_LIMIT;
  return t;
}

export function tradesLeft(run) {
  return Math.max(0, TRADE_LIMIT - ensureTrades(run).count);
}

export function tradeLimitReached(run) {
  return tradesLeft(run) <= 0;
}

/** 场数是已完成的常规赛，不是将要打的场次。交易桌、社媒与快进共用同一时点。 */
export function regularTradeWindow(run) {
  const opensAfter = tradeWindowAfter(run);
  const idx = run?.season?.idx ?? 0;
  const total = run?.season?.games?.length ?? 0;
  const inWindow = run?.phase === 'season' && idx >= opensAfter && idx < total;
  const available = run?.phase === 'season' && tradesUsed(run.trades) < TRADE_LIMIT;
  // 旧赛历可以保存自定义的快进停点；它从来不是提前交易的凭证。十五场以统一的 G7 为准。
  const marked = !isExpandedSeason(run) ? run?.season?.games?.findIndex(g => g.tradeAfter) : -1;
  const stop = marked >= 0 ? marked + 1 : opensAfter;
  return {
    opensAfter,
    inWindow, open: available && inWindow,
    nextStop: available && idx < stop && stop < total ? stop : total,
  };
}

export function spendTrade(run, incoming = [], record = null) {
  const t = ensureTrades(run);
  t.count += 1;
  for (const id of incoming) if (id && !t.bought.includes(id)) t.bought.push(id);
  if (record) t.history.push(record);
  t.done = t.count >= TRADE_LIMIT;
  return t;
}

/**
 * 修复 2026-12-18 线上短暂版本留下的存档：盲选时已写 age，导致 seedContracts 跳过合同。
 * 只认「原始 8 签、已打 1 季、合同掉到 0 且有到期报价」的人；按选秀签位重算应有年限。
 */
export function repairInitialContracts(run) {
  const off = run?.offseason;
  if (!off || !Array.isArray(off.expiring) || !off.expiring.length) return false;
  const bad = (run.roster || []).filter((p) => typeof p.contract === 'number' && p.contract <= 0
    && p.pickRound >= 1 && p.pickRound <= 8 && p.teamSeasons === 1 && p.resignPrice != null);
  if (!bad.length) return false;
  const r = rng((run.seed ^ 0x27d4eb2f) >>> 0);
  const left = {};
  for (let round = 1; round <= 8; round++) left[round] = (2 + Math.floor(r() * 3)) - 1;
  const fixed = new Set(bad.map((p) => p.id));
  for (const p of bad) {
    p.contract = left[p.pickRound];
    delete p.resignPrice;
  }
  off.expiring = off.expiring.filter((id) => !fixed.has(id));
  return true;
}

/** 选秀、盲选、补位与普通交易目标：能力越低越年轻，入队一律不超过 24 岁。 */
export function youngAgeOf(p) {
  const o = p.overall ?? overallOf(p.r);
  const base = 18 + Math.round(Math.max(0, Math.min(1, (o - 70) / 24)) * 6);
  return Math.max(18, Math.min(24, base));
}

/** 交易市场的老将年龄由卡牌身份决定，刷新市场不会改变。 */
export function veteranAgeOf(p) {
  return 30 + (hashStr(`${p.id || p.en || p.cn}:veteran`) % 4);
}

export function isVeteranTarget(p) {
  if (p.edition?.kind === 'rookie') return false;
  if (p.edition?.kind === 'veteran') return true;
  // 基础卡与没有明确阶段标记的手写版本保持原规则。
  return (p.overall ?? overallOf(p.r)) >= 85;
}

export function marketAgeOf(p) {
  if (p.edition?.kind === 'rookie') {
    const age = p.edition.age;
    return Number.isFinite(age) ? Math.max(18, Math.min(24, Math.round(age))) : 20;
  }
  return isVeteranTarget(p) ? veteranAgeOf(p) : youngAgeOf(p);
}

/**
 * 入队/入市赋龄（盲选、种子合同、自由市场新登场、大球市球星）：
 * 时期卡按时期算——暮年卡 30–33 岁（与交易市场同口径，不用卡面 35–40 岁免得入队即退役），
 * 新秀卡用卡面年龄夹 18–24；经典卡与手写无 kind 的版本保持 youngAgeOf 原样，
 * 不跟着 marketAgeOf 把 85+ 经典卡抬到 30 多岁（衰退/退役节奏不变）。不消耗随机数。
 */
export function entryAgeOf(p) {
  if (p.edition?.kind === 'veteran') return veteranAgeOf(p);
  if (p.edition?.kind === 'rookie') {
    const age = p.edition.age;
    return Number.isFinite(age) ? Math.max(18, Math.min(24, Math.round(age))) : youngAgeOf(p);
  }
  return youngAgeOf(p);
}

/**
 * 存量存档迁移：旧版本把暮年推演卡按年轻人赋龄入队（22 岁还涨球）。
 * 只修名单与休赛期自由市场里 age<30 的暮年卡（kind 标记或 -veteran 后缀），
 * 修正为 veteranAgeOf；经典/新秀卡与合同一概不动。幂等：修完 ≥30 不再触发。
 */
export function repairVeteranAges(run) {
  if (!run || typeof run !== 'object') return false;
  let changed = false;
  const lists = [run.roster, run.offseason?.fa];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const p of list) {
      const veteran = p?.edition?.kind === 'veteran' || String(p?.id || '').endsWith('-veteran');
      if (veteran && typeof p.age === 'number' && p.age < 30) {
        p.age = veteranAgeOf(p);
        changed = true;
      }
    }
  }
  return changed;
}

/** 还能涨球的赛季数（到 27 岁为止；26–27 岁只剩小幅成长）。 */
export function growthYears(age) {
  return Math.max(0, GROWTH_END_AGE - (Number(age) || 0));
}

export function growthLabel(age) {
  const years = growthYears(age);
  if (!years) return '即战力 · 成长期已过';
  return `还有 ${years} 年成长期`;
}

// 起始值（Posture B）：数据来自本游戏 1.105^能力 × 年龄系数；用 80→85 的交易与
// 多季账本回归校准。年龄越大折价越快，给「拿未来换现在」标出代价。
const AGE_VALUE = [
  1.40, 1.34, 1.28, 1.23, 1.18, 1.13, 1.08, 1.04, 1.00, 0.95, 0.88,
  0.80, 0.72, 0.65, 0.58, 0.52, 0.46, 0.40, 0.34, 0.28, 0.22,
];

export function ageMultiplier(age) {
  const a = Math.max(18, Math.min(38, Number(age) || 24));
  const lo = Math.floor(a) - 18;
  const hi = Math.min(AGE_VALUE.length - 1, lo + 1);
  const k = a - Math.floor(a);
  return AGE_VALUE[lo] * (1 - k) + AGE_VALUE[hi] * k;
}

/** 一张球员卡的交易价值；只读公开信息：当前能力、年龄、位置，不偷看隐藏成长。 */
export function playerTradeValue(p) {
  const o = p.overall ?? overallOf(p.r);
  const age = p.age ?? marketAgeOf(p);
  return Math.pow(1.105, o - 70) * ageMultiplier(age);
}

// 无公开比赛时首轮起价一致；次轮保持原价，不按顺位或届别调价。
export const PICK_VALUE = { 1: 1.25, 2: 0.42 };

export function pickTradeValue(pick, market) {
  if (pick?.round !== 1 || !market) return PICK_VALUE[pick?.round] || 0;
  const number = market.draftYear === pick.year && market.numbers.get(`1:${pick.orig}`);
  if (Number.isInteger(number) && number >= 1 && number <= 16) return (185 - (number - 1) * 8) / 100;
  const form = market.standings.get(pick.orig); // 原队决定签位；易主不重估。
  if (!form || !(form.w + form.l)) return PICK_VALUE[1];
  const games = form.w + form.l;
  const far = pick.year > market.season + 1;
  const signal = (form.l - form.w) / (games + 4); // 一场胜负不等于提前锁定顺位。
  // 远期少信本季战绩，也折掉等待成本；同一队在顺位都未定时，不会因为战绩好反而远期更贵。
  const discount = far ? 0.15 * games / (games + 4) : 0;
  return Math.round((PICK_VALUE[1] - discount + 0.60 * signal * (far ? 0.85 : 1)) * 100) / 100;
}

/** 换入目标打哪个位置最合适：先看首发缺口，再看现有位置契合。 */
export function recommendedSlot(p, needs = []) {
  const eligible = positionsOf(p);
  const natural = eligible[0] || p?.pos;
  if (!eligible.length) eligible.push(natural);
  const direct = needs.find((x) => eligible.includes(x));
  if (direct) return direct;
  const order = ['PG', 'SG', 'SF', 'PF', 'C'];
  const dist = (slot) => Math.min(...eligible.map((x) => Math.abs(order.indexOf(slot) - order.indexOf(x))));
  return needs.slice().sort((a, b) => dist(a) - dist(b))[0] || natural;
}

export function needLabel(pos) {
  return `${POS_CN[pos] || pos} ${pos}`;
}
