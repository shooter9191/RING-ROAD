import {subsidyBuffText} from './trade-subsidy.js';
// 球队自媒体：粉丝、发帖、交易流言、球市等级与球星吸引力。
// 只读 run 的种子和赛季数据，所有结果都可重放；不碰比赛结果随机数。
import { rookieRightsOf, lockedRealRookiePersons } from './real-rookie-draft.js';
import { ALL_PLAYERS, personIdOf, playerName } from '../data/player-editions.js';
import { hashStr } from '../ui/hash.js';
import { overallOf, salaryOf } from './ratings.js';
import { personalityOf } from '../data/personalities.js';
import { tradeLimitReached, regularTradeWindow, entryAgeOf } from './market.js';
import { isExpandedSeason } from './season-format.js';

export const SOCIAL_BASE_FOLLOWERS = 40000;
export const SHORT_MODE_FOLLOWERS = 90000; // 单赛季 / 每日 / 每周：起步就接近地区劲旅，短局也吃得到球市效果
export const SOCIAL_POSTS_PER_SEASON = 4;

export const MARKET_TIERS = [
  { id: 0, name: '本地新军', min: 0, capBonus: 0, starSlots: 0, desc: '先把球馆坐满，再谈市场。' },
  { id: 1, name: '地区劲旅', min: 100000, capBonus: 1, starSlots: 0, desc: '周边城市开始穿你的球衣。' },
  { id: 2, name: '全国热门', min: 500000, capBonus: 2, starSlots: 1, desc: '每季会有一位球星愿意来投。' },
  { id: 3, name: '大球市', min: 2500000, capBonus: 3, starSlots: 2, desc: '自由市场和镜头都会往这里靠。' },
  { id: 4, name: '超级大球市', min: 10000000, capBonus: 4, starSlots: 3, desc: '超级明星开始主动递话。' },
];

const BASE_CAP = 140;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round1 = (v) => Math.round(v * 10) / 10;
const money = (v) => (Number.isInteger(round1(v)) ? String(round1(v)) : round1(v).toFixed(1));
const teamNameOf = (run) => run?.team?.name || '主队';
const seasonOf = (run) => run?.seasonNo || 1;

// 赛前喊话随机抽一种「下一场」球队加成：进攻 / 防守 / 节奏 / 默契
const HYPE_BUFFS = [
  { kind: 'off', label: '进攻', text: '下一场进攻 +4', off: 4 },
  { kind: 'def', label: '防守', text: '下一场防守 +6', def: 6 },
  { kind: 'tempo', label: '节奏', text: '下一场节奏 +16、进攻 +2', pace: 16, off: 2 },
  { kind: 'chem', label: '默契', text: '下一场全队手感 +0.12、防守 +2', form: 0.12, def: 2 },
];

// 受激将的四种性格：被点名批评后反而更来劲；其余性格会闹情绪。
const FIRES_UP = new Set(['leader', 'killer', 'hothead', 'enforcer']);
export function criticismFires(p) {
  return FIRES_UP.has(personalityOf(p).id);
}

/** 赛季最终走到哪一步：冠军 / 亚军 / 季后赛 / 没进季后赛 */
export function seasonFinish(run) {
  if (run?.champion) return 'champion';
  const madePlayoffs = !!run?.eliminated || (run?.season?.seed && run.season.seed <= 8)
    || (run?.bracket && (run.bracket.round ?? -1) >= 0);
  if (!madePlayoffs) return 'missed';
  const lastRound = (run?.bracket?.rounds?.length || 3) - 1;
  if (run?.eliminated && (run?.bracket?.round ?? -1) >= lastRound) return 'finals';
  return 'playoffs';
}

/** 当前季最后一场真实比赛。旧档缺季后赛战报时仅使用系列赛能证明的胜负，不猜比分。 */
export function latestSocialGame(run) {
  const season = seasonOf(run);
  const recaps = Array.isArray(run?.gameRecaps) ? run.gameRecaps : [];
  const playoff = recaps.find(g => g?.seasonNo === season && g.playoff);
  // 对比已打的系列赛场次，避免旧档缺最新比分时冒用旧战报。
  const rounds = run?.bracket?.rounds || [];
  for (let i = rounds.length - 1; i >= 0; i--) {
    const series = (rounds[i]?.series || []).find(s => s.a === 'me' || s.b === 'me');
    const us = series?.a === 'me' ? series.w?.a : series?.w?.b;
    const them = series?.a === 'me' ? series.w?.b : series?.w?.a;
    if (!Number.isInteger(us) || !Number.isInteger(them) || us + them <= 0) continue;
    if (playoff?.series?.roundIndex === i && playoff.series.gameNo === us + them) return playoff;
    // 缺单场日志：系列赛收官或至今全胜/全负时，末场胜负仍然明确。
    const win = series.done && series.winner ? series.winner === 'me'
      : them === 0 ? true : us === 0 ? false : null;
    return { playoff: true, win };
  }
  if (playoff) return playoff;
  const fixture = (run?.season?.games || []).filter(g => g?.result).at(-1);
  if (fixture) return { ...fixture.result, playoff: false };
  const regular = recaps.find(g => g?.seasonNo === season && !g.playoff);
  if (regular) return regular;
  return (run?.season?.gameLog || []).filter(g => g && (g.seasonNo == null || g.seasonNo === season)).at(-1) || null;
}

/** 最近一场（含季后赛）是否输了，用于批评加成和降薪意愿。 */
export function lastGameLost(run) {
  return latestSocialGame(run)?.win === false;
}

// 降薪谈判：沿用社媒 5 档，单名球员最高降幅与每季谈判名额见计划表
const SALARY_CUT_CAPS = [0, 0.02, 0.04, 0.07, 0.12];
const SALARY_CUT_SLOTS = [0, 1, 1, 2, 2];
const CUT_HARD_CAP = 0.15;

export function salaryCutInfo(run) {
  const s = ensureSocial(run);
  const tier = marketTierOf(run);
  const special = tier.id === 4 && (run?.career?.titles || 0) > 0;
  const capPct = Math.min(CUT_HARD_CAP, special ? CUT_HARD_CAP : (SALARY_CUT_CAPS[tier.id] || 0));
  const slots = SALARY_CUT_SLOTS[tier.id] || 0;
  const used = Math.max(0, s.cutUsedSlots || 0);
  return {
    tier, capPct, slots, used, left: Math.max(0, slots - used), special,
    voluntaryDone: s.voluntaryResolution?.season === seasonOf(run),
  };
}

function coreSalaryIds(run) {
  return new Set((run?.roster || []).slice().sort((a, b) => (b.price || 0) - (a.price || 0)).slice(0, 3).map((p) => p.id));
}

export function salaryCutEligibility(run, p, { ignorePhase = false } = {}) {
  if (!p) return { ok: false, reason: '不在名单里' };
  if (!ignorePhase && run?.phase !== 'offseason') return { ok: false, reason: '降薪谈判只在休赛期开放' };
  if (!(Number(p.contract) >= 1)) return { ok: false, reason: '合同年请走续约，不能重复降薪' };
  if (!(Number(p.price) > 0)) return { ok: false, reason: '薪资太低，不用谈' };
  if (!coreSalaryIds(run).has(p.id) && overallOf(p.r) < 86) return { ok: false, reason: '只谈队内薪资前三或核心球员' };
  if (p.salaryCut?.used) {
    return { ok: false, reason: p.salaryCut.failed ? '这份合同已经谈崩过' : '这份合同已经降过薪' };
  }
  return { ok: true, reason: '' };
}

/** 降薪意愿：性格、年龄、队龄、冠军、球市档位；确定性，可重放 */
export function salaryWillingness(run, p) {
  const tier = marketTierOf(run);
  const persona = personalityOf(p).id;
  const base = { leader: 26, calm: 16, professor: 12, enforcer: 6, killer: 2, joker: -4, hothead: -10, loner: -18 }[persona] || 0;
  const age = p.age || 26;
  let score = 24 + base + tier.id * 7 + (run?.career?.titles || 0) * 6 + Math.max(0, p.teamTitles || 0) * 4;
  if (age >= 33) score += 18;
  else if (age >= 30) score += 12;
  else if (age >= 27) score += 5;
  else if (age <= 23) score -= 10;
  if ((p.teamSeasons || 0) >= 4) score += 6;
  if (lastGameLost(run)) score -= 4;
  score = clamp(Math.round(score), 0, 100);
  const cap = salaryCutInfo(run).capPct;
  const raw = cap * Math.max(0, score - 30) / 70;
  const acceptPct = cap > 0 && score > 30
    ? Math.min(CUT_HARD_CAP, Math.max(0.01, Math.round(raw * 100) / 100))
    : 0;
  return { score, acceptPct, label: score >= 75 ? '愿意降' : score >= 55 ? '可以谈' : score >= 35 ? '不太愿意' : '基本没戏' };
}

export function salarySlotsLeft(run) {
  return salaryCutInfo(run).left;
}

function cutEntry(run, p, oldPrice, newPrice, pct, voluntary, failed) {
  const s = ensureSocial(run);
  const season = seasonOf(run);
  const entry = {
    id: `cut-${season}-${p.id}`,
    seasonNo: season,
    kind: 'salary',
    tone: failed ? 'hot' : 'good',
    title: failed ? `降薪谈崩：${p.cn}` : `${voluntary ? '主动降薪' : '降薪谈判'}：${p.cn} 同意降薪 ${Math.round(pct * 100)}%`,
    text: failed
      ? `${p.cn} 拒绝了降薪要求，更衣室气氛受到影响，这份合同本季不再谈。`
      : `${p.cn} 的年薪从 $${money(oldPrice)}M 降到 $${money(newPrice)}M，腾出 $${money(oldPrice - newPrice)}M 空间。`,
    comments: [],
    gain: 0,
    tag: '降薪谈判',
  };
  pushSeasonEntry(run, entry);
  return entry;
}

/** 手动谈判：pct 用小数（0.05 = 5%）；一次失败也会锁死这份合同 */
export function negotiateSalaryCut(run, playerId, pct) {
  const s = ensureSocial(run);
  const info = salaryCutInfo(run);
  const p = (run.roster || []).find((x) => x.id === playerId);
  const elig = salaryCutEligibility(run, p);
  if (!elig.ok) return { ok: false, msg: elig.reason };
  const req = Math.round(Number(pct) * 1000) / 1000;
  if (!(req > 0)) return { ok: false, msg: '先把降薪比例拉起来。' };
  if (req > info.capPct + 1e-9) return { ok: false, msg: `当前档位最多只能谈 ${Math.round(info.capPct * 100)}%。` };
  if (info.left <= 0) return { ok: false, msg: '本季降薪谈判名额用完了。' };
  const willing = salaryWillingness(run, p);
  const oldPrice = Number(p.price || 0);
  if (req <= willing.acceptPct + 1e-9) {
    const newPrice = Math.round(oldPrice * (1 - req) * 10) / 10;
    p.price = newPrice;
    p.salaryCut = { used: true, season: seasonOf(run), pct: req, oldPrice, failed: false, voluntary: false };
    s.cutUsedSlots = (s.cutUsedSlots || 0) + 1;
    const entry = cutEntry(run, p, oldPrice, newPrice, req, false, false);
    return { ok: true, price: newPrice, saved: Math.round((oldPrice - newPrice) * 10) / 10, entry, msg: `谈成了：${p.cn} 降薪 ${Math.round(req * 100)}%，本季省出 $${money(oldPrice - newPrice)}M` };
  }
  p.salaryCut = { used: true, season: seasonOf(run), pct: req, oldPrice, failed: true, voluntary: false };
  s.cutUsedSlots = (s.cutUsedSlots || 0) + 1;
  s.buffs.chem = { games: 2, chem: -1, label: '降薪谈崩' };
  const entry = cutEntry(run, p, oldPrice, oldPrice, req, false, true);
  return { ok: false, refused: true, entry, msg: `谈崩了：${p.cn} 不接受 ${Math.round(req * 100)}%，更衣室默契下降。` };
}

/** 休赛期主动降薪报价（每季最多一个；接受不占谈判名额） */
export function voluntarySalaryCutOffer(run) {
  const s = ensureSocial(run);
  const season = seasonOf(run);
  if (s.voluntaryResolution?.season === season) return null;
  if (!['offseason', 'result'].includes(run?.phase)) return null;
  const info = salaryCutInfo(run);
  if (info.capPct <= 0) return null;
  const cands = (run.roster || []).filter((p) => salaryCutEligibility(run, p).ok)
    .map((p) => ({ p, w: salaryWillingness(run, p) }))
    .filter((x) => x.w.score >= 55)
    .sort((a, b) => b.w.score - a.w.score || String(a.p.id).localeCompare(String(b.p.id)));
  if (!cands.length) return null;
  const top = cands[0];
  const prob = 28 + info.tier.id * 12 + (run.champion ? 12 : 0) + Math.max(0, run?.career?.titles || 0) * 4;
  if (hashStr(`${run.seed ?? 0}:${season}:voluntary-cut`) % 100 >= prob) return null;
  const pct = Math.min(info.capPct, Math.max(0.01, Math.round(top.w.acceptPct * 100) / 100));
  return {
    playerId: top.p.id, cn: playerName(top.p), pct,
    saved: Math.round((top.p.price || 0) * pct * 10) / 10,
    willingness: top.w.score,
  };
}

export function resolveVoluntaryCut(run, accept) {
  const s = ensureSocial(run);
  const offer = voluntarySalaryCutOffer(run);
  if (!offer) return { ok: false, msg: '现在没有主动降薪报价。' };
  const p = (run.roster || []).find((x) => x.id === offer.playerId);
  if (!p) return { ok: false, msg: '球员已经不在名单里。' };
  s.voluntaryResolution = { season: seasonOf(run), accepted: !!accept, playerId: offer.playerId };
  if (!accept) return { ok: true, accepted: false, msg: `婉拒了 ${p.cn} 的主动降薪，不扣默契。` };
  const oldPrice = Number(p.price || 0);
  const newPrice = Math.round(oldPrice * (1 - offer.pct) * 10) / 10;
  p.price = newPrice;
  p.salaryCut = { used: true, season: seasonOf(run), pct: offer.pct, oldPrice, failed: false, voluntary: true };
  const entry = cutEntry(run, p, oldPrice, newPrice, offer.pct, true, false);
  return { ok: true, accepted: true, price: newPrice, saved: Math.round((oldPrice - newPrice) * 10) / 10, entry, msg: `${p.cn} 主动降薪 ${Math.round(offer.pct * 100)}%，每季省出 $${money(oldPrice - newPrice)}M` };
}

function fmtCount(v) {
  if (v >= 100000000) return `${money(v / 100000000)} 亿`;
  if (v >= 10000) return `${money(v / 10000)} 万`;
  return String(Math.round(v));
}

export function fmtFans(n) {
  return `${fmtCount(Number.isFinite(n) ? n : 0)} 粉丝`;
}

export function ensureSocial(run) {
  if (!run) return null;
  const s = run.social || (run.social = {});
  if (!Number.isFinite(s.followers) || s.followers < 0) s.followers = SOCIAL_BASE_FOLLOWERS;
  if (!Number.isFinite(s.posts)) s.posts = 0;
  if (!Number.isFinite(s.seasonPosts)) s.seasonPosts = 0;
  if (s.postSeason !== seasonOf(run)) {
    s.postSeason = seasonOf(run);
    s.seasonPosts = 0;
  }
  if (!Array.isArray(s.feed)) s.feed = [];
  // 旧版结算会误清次数，回填只能数四种付费动态；总结、降薪与自动播报都免费。
  if (s.settledSeason === s.postSeason) {
    const current = s.feed.filter(it => it?.seasonNo === s.postSeason);
    const paid = current.filter(it => ['hype', 'support', 'criticize', 'rumor'].includes(it.kind)).length;
    const legacyUsed = current.filter(it => it.kind !== 'season').length;
    const complete = s.feed.length < 20 || s.feed.at(-1)?.seasonNo < s.postSeason;
    // 旧版还可能将 free 项误加到已用次数；仅在完整本季记录能说明多算时退回额度。
    if (s.postQuotaRepairedSeason !== s.postSeason && complete && legacyUsed > paid && s.seasonPosts <= legacyUsed) {
      s.seasonPosts = Math.min(SOCIAL_POSTS_PER_SEASON, paid);
    } else {
      s.seasonPosts = Math.max(s.seasonPosts, Math.min(SOCIAL_POSTS_PER_SEASON, paid));
    }
    s.postQuotaRepairedSeason = s.postSeason;
  }
  if (!s.rumorReplies || typeof s.rumorReplies !== 'object') s.rumorReplies = {};
  // 发帖带来的短期效果：下一场球队进攻、球员手感、本季交易折扣
  if (!s.buffs || typeof s.buffs !== 'object') s.buffs = {};
  const b = s.buffs;
  if (!b.team || !(b.team.games > 0)) b.team = null;
  // 旧档的喊话 buff 只有进攻一项，补成新结构
  if (b.team && !b.team.kind) {
    b.team.kind = 'off';
    b.team.off = b.team.off || 4;
    b.team.text = b.team.text || '下一场进攻 +4';
  }
  if (!b.players || typeof b.players !== 'object') b.players = {};
  for (const [id, v] of Object.entries(b.players)) if (!v || !(v.games > 0)) delete b.players[id];
  if (!b.chem || !(b.chem.games > 0)) b.chem = null;
  if (!b.trade || b.trade.season !== seasonOf(run) || !(b.trade.discount > 0)) b.trade = null;
  if (!Number.isFinite(s.settledSeason)) s.settledSeason = 0;
  if (!Number.isFinite(s.wrapSeason)) s.wrapSeason = 0;
  if (!Number.isFinite(s.lastGain)) s.lastGain = 0;
  if (s.cutSeason !== seasonOf(run)) {
    s.cutSeason = seasonOf(run);
    s.cutUsedSlots = 0;
    s.voluntaryResolution = null;
  }
  if (!Number.isFinite(s.cutUsedSlots)) s.cutUsedSlots = 0;
  if (typeof s.guideSeen !== 'boolean') s.guideSeen = false;
  return s;
}

export function socialFollowers(run) {
  return Number.isFinite(run?.social?.followers) ? run.social.followers : SOCIAL_BASE_FOLLOWERS;
}

export function marketTierOf(run, followers = socialFollowers(run)) {
  let tier = MARKET_TIERS[0];
  for (const t of MARKET_TIERS) if (followers >= t.min) tier = t;
  return tier;
}

export function socialCapBonus(run) {
  return marketTierOf(run).capBonus;
}

export function capLimit(run) {
  const base = Number.isFinite(run?.baseCap) && run.baseCap > 0 ? run.baseCap : BASE_CAP;
  // 本季支线的预算也要经得起交易、签约及休赛期的重算；换季换掉 season 时归零。
  const storyBonus = run?.season?.storyCapBonus;
  return round1(base + socialCapBonus(run) + (Number.isFinite(storyBonus) ? storyBonus : 0));
}

/** 球市等级带来的续约 / 自由球员折扣：每级 1%，最高 4% */
export function marketDiscount(run) {
  return marketTierOf(run).id * 0.01;
}

/** 主场进攻加成：基础 +1.2，球市每级再 +0.6（最高 3.6） */
export function homeMarketBoost(run) {
  return 1.2 + marketTierOf(run).id * 0.6;
}

/** 发帖后的短期效果（引擎、交易与界面共用） */
export function teamBuff(run) {
  const s = ensureSocial(run);
  return s.buffs.team || null;
}

export function playerFormBuff(run, playerId) {
  const s = ensureSocial(run);
  const b = s.buffs.players[playerId];
  return b ? b.form : 0;
}

export function tradeDiscount(run) {
  const s = ensureSocial(run);
  return s.buffs.trade ? s.buffs.trade.discount : 0;
}

/** 不吃这一套的批评会拖累下一场全队默契。 */
export function teamChemBuff(run) {
  const b = run?.social?.buffs?.chem;
  return b && b.games > 0 ? b.chem || 0 : 0;
}

/** 每打完一场，消耗一次「下一场」类效果；交易折扣按季过期，赛季结算不会清掉 */
export function consumeGameBuffs(run) {
  const s = ensureSocial(run);
  const b = s.buffs;
  if (b.team) {
    b.team.games -= 1;
    if (b.team.games <= 0) b.team = null;
  }
  for (const [id, v] of Object.entries(b.players)) {
    v.games -= 1;
    if (v.games <= 0) delete b.players[id];
  }
  if (b.chem) {
    b.chem.games -= 1;
    if (b.chem.games <= 0) b.chem = null;
  }
}

export function marketSummary(run) {
  const s = ensureSocial(run);
  const followers = s.followers;
  const tier = marketTierOf(run, followers);
  const idx = MARKET_TIERS.findIndex((t) => t.id === tier.id);
  const next = MARKET_TIERS[idx + 1] || null;
  const progress = next ? clamp((followers - tier.min) / (next.min - tier.min), 0, 1) : 1;
  // 球市热度估算：给球员看“粉丝带来了什么”，实际经营收益体现在工资帽加成里。
  const attendancePct = Math.min(100, Math.round(66 + tier.id * 5 + (next ? progress * 4 : 6)));
  const gateM = round1(1.5 + tier.id * 1.2 + (next ? progress * 1.5 : 1.8));
  return {
    followers,
    tier,
    next,
    progress,
    attendancePct,
    gateM,
    capLimit: capLimit(run),
    capBonus: tier.capBonus,
    discount: marketDiscount(run),
    homeBoost: homeMarketBoost(run),
    shortMode: run?.shortMode === true,
    buffs: s.buffs,
    postsLeft: Math.max(0, SOCIAL_POSTS_PER_SEASON - s.seasonPosts),
    seasonPosts: s.seasonPosts,
    lastGain: s.lastGain || 0,
  };
}

function tierMul(tier) {
  return 1 + tier.id * 0.15;
}

// 按当前球市计算，按钮预览与实际发帖共用。
export function postGains(run) {
  const fans = socialFollowers(run);
  const factor = tierMul(marketTierOf(run, fans)) * (run?.shortMode === true ? 2 : 1);
  const gain = (pct, floor, mult = 1) => Math.round(Math.max(floor, fans * pct) * mult * factor / 100) * 100;
  return {
    hype: gain(0.07, 5000),
    support: gain(0.06, 4800),
    criticize: gain(0.09, 6000),
    wrap: (() => {
      const finish = seasonFinish(run);
      if (finish === 'champion') return gain(0.30, 30000, 1.5);
      if (finish === 'finals') return gain(0.18, 16000, 1.25);
      if (finish === 'playoffs') return gain(0.15, 10000);
      return gain(0.12, 8000);
    })(),
    rumor: { 高: gain(0.045, 4200, 1.3), 中: gain(0.045, 4200, 1.1), 低: gain(0.045, 4200, 0.9) },
  };
}

function postBlockReason(run, kind = 'post') {
  if (kind === 'wrap') return '';
  const s = ensureSocial(run);
  if (s.seasonPosts >= SOCIAL_POSTS_PER_SEASON) return `本季 ${SOCIAL_POSTS_PER_SEASON} 次发帖用完了，下一季会刷新。`;
  return '';
}

// 球市升级立刻兑现工资帽加成，不用等到下一季重算。
function applyTierCap(run, before, after) {
  if (!before || !after || after.id <= before.id) return;
  if (!Number.isFinite(run.cap)) return;
  run.cap = Math.round((run.cap + after.capBonus - before.capBonus) * 10) / 10;
  // 休赛期名单已生成。升级只补差额，不重复刷新已经签走的球星。
  const off = run.offseason;
  if (off) {
    for (const p of run.roster || []) if (off.expiring?.includes(p.id)) delete p.resignPrice;
    const added = after.starSlots - before.starSlots;
    if (added > 0 && off.fa) off.fa.unshift(...marketStarFreeAgents(run, off.fa).slice(0, added));
  }
}

function pushEntry(run, data, { free = false } = {}) {
  const s = ensureSocial(run);
  const beforeTier = marketTierOf(run, s.followers);
  const entry = {
    id: `post-${seasonOf(run)}-${s.posts}`,
    seasonNo: seasonOf(run),
    kind: data.kind || 'hype',
    tone: data.tone || 'normal',
    title: data.title,
    text: data.text,
    comments: data.comments || [],
    gain: data.gain || 0,
    tag: data.tag || '',
  };
  s.posts += 1;
  if (!free) s.seasonPosts += 1;
  s.followers = Math.max(0, Math.round(s.followers + entry.gain));
  applyTierCap(run, beforeTier, marketTierOf(run, s.followers));
  s.lastGain = entry.gain;
  s.feed.unshift(entry);
  s.feed = s.feed.slice(0, 20);
  return entry;
}

function pushSeasonEntry(run, entry) {
  const s = ensureSocial(run);
  s.feed.unshift(entry);
  s.feed = s.feed.slice(0, 20);
}

function saltOf(run, s, salt) {
  return `${run?.seed ?? 0}:${seasonOf(run)}:${s.posts}:${salt}`;
}

function pickFrom(run, s, salt, arr) {
  if (!arr?.length) return '';
  return arr[hashStr(saltOf(run, s, salt)) % arr.length];
}

function pickComments(run, s, salt, bank, n = 2) {
  const out = [];
  const len = bank.length;
  for (let i = 0; i < len * 2 && out.length < n; i += 1) {
    const line = bank[hashStr(saltOf(run, s, `${salt}:${i}`)) % len];
    if (!out.includes(line)) out.push(line);
  }
  return out;
}

export function postHype(run) {
  const s = ensureSocial(run);
  const blocked = postBlockReason(run);
  if (blocked) return { ok: false, msg: blocked };
  const team = teamNameOf(run);
  const nextGame = run.season?.games?.[run.season?.idx];
  const opp = nextGame?.oppName || '下一个对手';
  const options = [
    { title: '赛前喊话：把声音带进下一场', text: `下一场${opp}，${team}已经准备好了。球迷们，球馆见，把客场也变成紫色。` },
    { title: '训练结束，明天见', text: `${team}今天加练到最后一个球。明天不管对面是谁，我们都要把强度打满。` },
    { title: '这面墙，留给每个主场', text: `从第一场到现在，${team}的每个人都在为这座城市打球。下一场，继续把这面墙站满。` },
    { title: '幕后：录像室亮到很晚', text: `教练组把${opp}的每个回合都剪了一遍。明天你会看到一个更有准备的${team}。` },
    { title: '球迷开放日', text: `${team}把明天赛前热身开放给球迷。带上孩子，带上嗓子，一起把主场点燃。` },
  ];
  const pick = options[hashStr(saltOf(run, s, 'hype')) % options.length];
  const gain = postGains(run).hype;
  const comments = pickComments(run, s, 'hype-comments', [
    '这波必须去现场', '球员们看到这条了吗', '主场见，票已经买好', '已转发，冲！',
    '对面的球迷也来看看', '这条文案比上一条有劲',
  ]);
  const entry = pushEntry(run, { kind: 'hype', title: pick.title, text: pick.text, comments, gain, tag: '赛前' });
  // 赛前喊话：从进攻 / 防守 / 节奏 / 默契里随机抽一种下一场加成（按种子固定，打完一场消耗）
  const pickBuff = HYPE_BUFFS[hashStr(saltOf(run, s, 'hype-buff')) % HYPE_BUFFS.length];
  s.buffs.team = { games: 1, label: '赛前喊话', ...pickBuff };
  return { ok: true, gain, entry, buf: pickBuff, msg: `发出去了，涨了 ${fmtFans(gain)}；${pickBuff.text}` };
}

export function postPlayerTake(run, playerId, mode = 'support') {
  const s = ensureSocial(run);
  const blocked = postBlockReason(run);
  if (blocked) return { ok: false, msg: blocked };
  const p = (run.roster || []).find((x) => x.id === playerId);
  if (!p) return { ok: false, msg: '他没在名单里。' };
  const team = teamNameOf(run);
  const ovr = Math.round(overallOf(p.r));
  const criticize = mode === 'criticize';
  const persona = personalityOf(p);
  const fired = criticize && criticismFires(p);
  const options = criticize ? [
    { title: `点名批评：${p.cn}该给个交代`, text: `上一场${p.cn}的表现没达到${team}的标准。不是黑他，是希望下一场看到一个更硬的回应。` },
    { title: `说句重话：${p.cn}要醒醒了`, text: `${p.cn}，${ovr} 综合不是拿来站底角的。下一场把侵略性拿出来，不然社交媒体不会替你兜着。` },
  ] : [
    { title: `力挺${p.cn}：他值得更多信任`, text: `${p.cn}（${p.pos}，综合 ${ovr}）最近承受了不少声音。球队和球迷都站在你这边，下一场继续放开打。` },
    { title: `把球给${p.cn}`, text: `他是${team}最可靠的${p.pos}之一。下一场关键时刻，把球交到${p.cn}手里，我们一起承担。` },
  ];
  const pick = options[hashStr(saltOf(run, s, `${mode}-${playerId}`)) % options.length];
  const gain = postGains(run)[criticize ? 'criticize' : 'support'];
  const comments = pickComments(run, s, `${mode}-comments-${playerId}`, criticize ? [
    '说得太客气了', '这场确实得背锅', '希望他自己看到', '别光说，下一场防下来', '有批评才有进步',
  ] : [
    `${p.cn}加油！`, '他值得！', '下一场看他爆发', '这才叫球队文化', '家人团建，懂了', '别给压力太大',
  ]);
  const entry = pushEntry(run, {
    kind: criticize ? 'criticize' : 'support',
    tone: criticize ? 'hot' : 'good',
    title: pick.title,
    text: pick.text,
    comments,
    gain,
    tag: criticize ? '批评' : '力挺',
  });
  // 力挺：下一场起 2 场手感 +0.25；批评：受激将 3 场 +0.3，普通但刚输球/低迷 2 场 +0.1，其余 2 场 -0.2 并扣默契
  const lost = lastGameLost(run);
  if (!criticize) {
    s.buffs.players[playerId] = { games: 2, form: 0.25, label: '力挺' };
  } else if (fired) {
    s.buffs.players[playerId] = { games: 3, form: 0.3, label: '激将', fired: true };
  } else if (lost) {
    s.buffs.players[playerId] = { games: 2, form: 0.1, label: '批评·低迷回应', fired: false };
    s.buffs.chem = { games: 2, chem: -1, label: '批评后遗症' };
  } else {
    s.buffs.players[playerId] = { games: 2, form: -0.2, label: '批评', fired: false };
    s.buffs.chem = { games: 2, chem: -1, label: '批评后遗症' };
  }
  const effectMsg = !criticize
    ? `${p.cn}（${persona.name}）接下来 2 场手感 +0.25`
    : fired
      ? `${p.cn}（${persona.name}）受激将：点名批评反而来劲，接下来 3 场手感 +0.3`
      : lost
        ? `${p.cn}（${persona.name}）刚输球后愿意回应：接下来 2 场手感 +0.1，但更衣室默契 -1`
        : `${p.cn}（${persona.name}）不吃这一套：接下来 2 场手感 -0.2、全队默契 -1`;
  return {
    ok: true, gain, entry, persona, fired,
    msg: `发出去了，涨了 ${fmtFans(gain)}；${effectMsg}`,
  };
}

export function supportPlayer(run, playerId) {
  return postPlayerTake(run, playerId, 'support');
}

export function criticizePlayer(run, playerId) {
  return postPlayerTake(run, playerId, 'criticize');
}

export function postSeasonWrap(run) {
  const s = ensureSocial(run);
  if (!(run.champion || run.offseason || ['result', 'offseason', 'legacy'].includes(run.phase))) {
    return { ok: false, msg: '赛季还没结束，先专注下一场。' };
  }
  const season = seasonOf(run);
  if (s.wrapSeason === season) return { ok: false, msg: '这一季的总结已经发过了。' };
  const team = teamNameOf(run);
  const rec = run.season?.record || { w: 0, l: 0 };
  const champion = !!run.champion;
  const gain = postGains(run).wrap;
  const title = champion ? `${team}，冠军！` : `赛季收工，谢谢每一个你`;
  const text = champion
    ? `第 ${season} 季，${team}把冠军奖杯留在了这座城市。谢谢每一个在深夜刷新比分的球迷，这段路是你们一起走完的。`
    : `第 ${season} 季结束，${team}常规赛 ${rec.w} 胜 ${rec.l} 负。不完美，但我们知道下一步该往哪里走。下季见。`;
  const comments = pickComments(run, s, 'wrap-comments', champion ? [
    '冠军！这座城今夜无眠', '我就知道可以', '奖杯游街安排上', '谢谢球队，谢谢球迷',
  ] : [
    '下季再来', '休赛期补强！', '已经很拼了', '等一个更完整的赛季', '管理层该出手了',
  ], 3);
  const entry = pushEntry(run, { kind: 'wrap', tone: champion ? 'gold' : 'normal', title, text, comments, gain, tag: '赛季总结' }, { free: true });
  s.wrapSeason = season;
  return { ok: true, gain, entry, msg: `赛季总结已发出，涨了 ${fmtFans(gain)}` };
}

function makeOfferRumor(run, offer, index) {
  const season = seasonOf(run);
  const outPs = (offer.giveIds || [offer.giveId]).map((id) => (run.roster || []).find((p) => p.id === id)).filter(Boolean);
  const ai = run.league?.aiRosters?.[offer.fromId] || [];
  const getPs = offer.getIds
    ? offer.getIds.map((id) => ai.find((p) => p.id === id)
      || (offer.getPlayer?.id === id ? offer.getPlayer : ALL_PLAYERS.find((p) => p.id === id))).filter(Boolean)
    : [offer.getPlayer || ALL_PLAYERS.find((p) => p.id === offer.getPid)].filter(Boolean);
  if (!outPs.length || !getPs.length) return null;
  const outP = outPs[0];
  const pickCount = (offer.getPickIds || []).length;
  const extraPicks = pickCount ? `外加 ${pickCount} 个选秀签` : '';
  const roll = hashStr(`${run.seed ?? 0}:${season}:rumor:${index}:${offer.id}`) % 100;
  const trust = roll < 45 ? '高' : roll < 78 ? '中' : '低';
  const source = trust === '高' ? '球队跟队记者' : trust === '中' ? '联盟消息人士' : '匿名球探';
  const delta = Number(offer.delta) || 0;
  const deltaText = delta > 0
    ? `还要多吃 $${money(Math.abs(delta))}M 工资`
    : delta < 0 ? `能省下 $${money(Math.abs(delta))}M 工资` : '工资正好对平';
  return {
    id: `offer-${season}-${index}-${offer.id || offer.giveId}`,
    kind: 'offer',
    source,
    trust,
    headline: `${offer.fromName || '对手'} 想要 ${outPs.map(playerName).join('、')}`,
    text: `${source}透露：${offer.fromName || '对手'}愿意用 ${getPs.map(playerName).join('、')}${extraPicks} 换 ${outPs.map(playerName).join('、')}，${deltaText}。`,
    playerName: outP.cn,
    pos: outP.pos,
    asking: `${getPs.map((p) => `${playerName(p)}（综合 ${Math.round(overallOf(p.r))}）`).join('、')}${extraPicks ? ' + ' + extraPicks : ''}`,
    replyLine: trust === '高' ? '报价我们收到了，会在窗口关闭前评估。' : trust === '中' ? '还在谈，等消息。' : '只是流言，专注下一场。',
  };
}

function makePreviewRumor(run, p, index, windowText) {
  const season = seasonOf(run);
  const roll = hashStr(`${run.seed ?? 0}:${season}:rumor-preview-trust:${index}:${p.id}`) % 100;
  const trust = roll < 40 ? '高' : roll < 75 ? '中' : '低';
  const source = trust === '高' ? '球队跟队记者' : trust === '中' ? '联盟消息人士' : '匿名球探';
  const pos = p.pos;
  return {
    id: `preview-${season}-${index}`,
    kind: 'preview',
    source,
    trust,
    headline: `${playerName(p)} 的名字出现在流言里`,
    text: `${source}：${playerName(p)}（${pos}，综合 ${Math.round(overallOf(p.r))}）还没有确定下家；${windowText}，多队在打听价格。`,
    playerName: p.cn,
    pos,
    asking: `身价约 $${money(salaryOf(p))}M`,
    replyLine: trust === '高' ? '我们在关注他的情况。' : '目前没有更多可以透露的。',
  };
}

export function getRumors(run, offers = null) {
  const s = ensureSocial(run);
  const season = seasonOf(run);
  const regular = regularTradeWindow(run);
  const marketOpen = regular.open || (run.phase === 'offseason' && !tradeLimitReached(run));
  if (Array.isArray(offers) && offers.length && (!isExpandedSeason(run) || marketOpen)) {
    return offers.map((o, i) => makeOfferRumor(run, o, i)).filter(Boolean).map((r) => ({
      ...r,
      replied: s.rumorReplies[r.id] || null,
    }));
  }
  const taken = new Set((run.roster || []).map(personIdOf));
  const retired = new Set(run.retiredIds || []);
  const expanded = isExpandedSeason(run);
  const open = expanded ? marketOpen : !!run.trades?.offers?.length
    || (run.season?.idx >= regular.opensAfter && !tradeLimitReached(run));
  let windowText = open ? '交易窗口已经打开' : `第 ${regular.opensAfter} 场之后交易窗口会打开`;
  if (expanded && !open) {
    if (tradeLimitReached(run)) windowText = '本季交易额度已用完';
    else if (run.season?.idx >= regular.opensAfter || ['playoffs', 'result', 'legacy'].includes(run.phase)) {
      windowText = '常规赛交易窗口已关闭';
    }
  }
  const cands = ALL_PLAYERS
    .filter((p) => !rookieRightsOf(run, p) && !taken.has(personIdOf(p)) && !retired.has(personIdOf(p)) && !retired.has(p.id)
      && (run.league?.debut?.[personIdOf(p)] ?? 1) <= season
      && (run.league?.until?.[personIdOf(p)] ?? 50) >= season)
    .sort((a, b) => overallOf(b.r) - overallOf(a.r) || String(a.id).localeCompare(String(b.id)))
    .slice(0, 24)
    .sort((a, b) => hashStr(`${run.seed ?? 0}:${season}:rumor-preview:${a.id}`) - hashStr(`${run.seed ?? 0}:${season}:rumor-preview:${b.id}`));
  return cands.slice(0, 3).map((p, i) => {
    const rumor = makePreviewRumor(run, p, i, windowText);
    return { ...rumor, replied: s.rumorReplies[rumor.id] || null };
  });
}

export function respondRumor(run, rumor) {
  const s = ensureSocial(run);
  if (!rumor?.id) return { ok: false, msg: '没有可回应的流言。' };
  if (s.rumorReplies[rumor.id]) return { ok: false, msg: '这条流言你已经回应过了。' };
  const blocked = postBlockReason(run);
  if (blocked) return { ok: false, msg: blocked };
  const gains = postGains(run).rumor;
  const gain = gains[rumor.trust] ?? gains.低;
  const entry = pushEntry(run, {
    kind: 'rumor',
    tone: 'normal',
    title: `回应流言：${rumor.playerName || '球队动态'}`,
    text: `球队官方回应：${rumor.replyLine || '现在只专注下一场。'}`,
    comments: pickComments(run, s, `rumor-comments-${rumor.id}`, [
      '官方终于开口了', '这波回应很硬', '所以交易到底来不来', '等窗口关闭见分晓', '记者又赢了',
    ]),
    gain,
    tag: rumor.trust === '高' ? '高可信' : rumor.trust === '中' ? '中等可信' : '低可信',
  });
  s.rumorReplies[rumor.id] = { seasonNo: seasonOf(run), gain };
  // 回应流言：本季交易谈判时对方承担 8% 薪资（换进来的人按 92% 计）
  s.buffs.trade = { season: seasonOf(run), discount: 0.08, label: '流言回应' };
  return { ok: true, gain, entry, msg: `回应已发出，涨了 ${fmtFans(gain)}；${subsidyBuffText(run,'本季交易谈判 -8% 薪资')}` };
}

export function advanceSocialSeason(run) {
  const s = ensureSocial(run);
  const season = seasonOf(run);
  if (s.settledSeason >= season) {
    return { skipped: true, gain: 0, tier: marketTierOf(run, s.followers) };
  }
  const beforeTier = marketTierOf(run, s.followers);
  const rec = run.season?.record || { w: 0, l: 0 };
  const total = Math.max(1, (rec.w || 0) + (rec.l || 0));
  const winPct = (rec.w || 0) / total;
  const champion = !!run.champion;
  const madePlayoffs = champion || !!run.eliminated || (run.season?.seed && run.season.seed <= 8) || (run.bracket && (run.bracket.round ?? -1) >= 0);
  const posts = Math.min(SOCIAL_POSTS_PER_SEASON, s.seasonPosts || 0);
  // 涨粉跟着战绩和发帖走；摆烂会掉粉（没进季后赛且胜率不到 35%）
  const slump = !champion && !madePlayoffs && winPct < 0.35;
  const rate = clamp(
    0.05 + winPct * 0.16 + (champion ? 0.2 : madePlayoffs ? 0.04 : 0) + posts * 0.02 + beforeTier.id * 0.012 - (slump ? 0.16 : 0),
    -0.08, 0.6,
  );
  let gain = Math.round(s.followers * rate);
  if (champion) gain += Math.round(Math.max(12000, s.followers * 0.04) * (1 + beforeTier.id * 0.15));
  let next = Math.max(0, s.followers + gain);
  if (gain < 0) next = Math.max(next, beforeTier.min); // 等级不掉，最多跌回本级门槛
  gain = next - s.followers;
  s.followers = next;
  const afterTier = marketTierOf(run, s.followers);
  applyTierCap(run, beforeTier, afterTier);
  s.lastGain = gain;
  s.settledSeason = season;
  const title = champion
    ? `第 ${season} 季：冠军之夜`
    : `第 ${season} 季：${rec.w || 0} 胜 ${rec.l || 0} 负`;
  const text = champion
    ? `冠军带来的不只是奖杯，还有整座城市的关注。球队社媒一夜涨了 ${fmtFans(gain)}。`
    : gain < 0
      ? `${rec.w || 0} 胜 ${rec.l || 0} 负的赛季结束了。成绩不好，球队社媒掉了 ${fmtFans(-gain)} 粉丝，休赛期得把场子找回来。`
      : `${rec.w || 0} 胜 ${rec.l || 0} 负的赛季结束了。休赛期从 ${fmtFans(gain)} 新球迷开始，下一季继续经营这座城。`;
  const comments = [];
  if (champion) comments.push('冠军吸粉是真的', '游街！游街！');
  else if (winPct >= 0.5) comments.push('战绩还行，继续攒粉', '休赛期看操作');
  else comments.push('这季就当攒经验了', '下季把球馆坐满');
  pushSeasonEntry(run, {
    id: `season-${season}`,
    seasonNo: season,
    kind: 'season',
    tone: champion ? 'gold' : 'normal',
    title,
    text,
    comments,
    gain,
    tag: afterTier.id > beforeTier.id ? `升级：${afterTier.name}` : '赛季结算',
  });
  return { skipped: false, gain, tier: afterTier, beforeTier, rate, champion };
}

export function marketStarFreeAgents(run, fa = []) {
  const s = ensureSocial(run);
  const tier = marketTierOf(run, s.followers);
  if (!tier.starSlots) return [];
  const season = seasonOf(run);
  const taken = new Set([...(run.roster || []), ...(fa || [])].map(personIdOf));
  const retired = new Set(run.retiredIds || []);
  const locked = lockedRealRookiePersons(run);
  const candidates = ALL_PLAYERS
    .filter((p) => !taken.has(personIdOf(p)) && !retired.has(personIdOf(p)) && !retired.has(p.id)
      && !locked.has(personIdOf(p)) && !rookieRightsOf(run, p)
      && (run.league?.debut?.[p.id] ?? 1) <= season
      && (run.league?.until?.[p.id] ?? 50) >= season
      && overallOf(p.r) >= 83)
    .sort((a, b) => overallOf(b.r) - overallOf(a.r) || String(a.id).localeCompare(String(b.id)));
  const shortlistSize = Math.min(20, Math.max(tier.starSlots * 4, 8));
  const bySeed = (a, b) => hashStr(`${run.seed ?? 0}:${season}:star:${a.id}`) - hashStr(`${run.seed ?? 0}:${season}:star:${b.id}`);
  const shortlist = candidates.slice(0, shortlistSize).sort(bySeed);
  // 维持原先短名单的排序和种子，某人的第二时期不占第二个名额；
  // 极端情况下短名单不够，再从余下的合格人选补满。
  const chosen = new Set();
  const pool = [];
  for (const p of [...shortlist, ...candidates.slice(shortlistSize)]) {
    const id = personIdOf(p);
    if (chosen.has(id)) continue;
    chosen.add(id);
    pool.push(p);
    if (pool.length >= tier.starSlots) break;
  }
  return pool.map((p) => ({
    ...p,
    r: { ...p.r },
    salary: Math.round(salaryOf(p) * 2) / 2,
    overall: round1(overallOf(p.r)),
    age: entryAgeOf(p),
    fa: true,
    marketStar: true,
    marketNote: `${tier.name}：愿意听报价`,
  }));
}
