// 挑战链（四关）的非数值奖励：链环收藏、称号、球队皮肤、篮球皮肤、挑战码、铁链四连。
// 这里只写「收藏与外观」——没有任何 bonus / buff / cap / 概率 字段，也不改比赛与经营数值。
import { allowsOnlineForFormat } from '../sim/season-format.js';
import { overallOf } from '../sim/ratings.js';
import { loadNick } from '../ui/player.js';

export const CHAIN_KEY = 'r2r.chain.v1';
export const CHAIN_ORDER = ['chain-cap', 'chain-nostar', 'chain-twin', 'chain-old'];

/* ---------------- 四关的展品与奖励 ---------------- */

export const CHAIN_REWARDS = {
  'chain-cap': {
    id: 'chain-cap', index: 0, numeral: 'Ⅰ', short: '紧箍咒', stageName: '链一 · 紧箍咒',
    ringName: '紧箍环', ringColor: '#e8b23c', ringWord: '紧',
    title: 'cap', skin: 'cap', ball: 'cap',
    rule: '$110M 工资帽 · 盲选 8 人 · 单赛季夺冠',
    loreTitle: '八个人的一口饭',
    quote: '八个人，一口饭。饭不够，就没人能偷懒。',
  },
  'chain-nostar': {
    id: 'chain-nostar', index: 1, numeral: 'Ⅱ', short: '没有超巨', stageName: '链二 · 没有超巨',
    ringName: '无星环', ringColor: '#c9cfd6', ringWord: '民',
    title: 'nostar', skin: 'nostar', ball: 'nostar',
    rule: '$110M 工资帽 · 86 分以上不出现 · 盲选',
    loreTitle: '没有超巨的夏天',
    quote: '没有超巨的夜晚，体系就是超巨。',
  },
  'chain-twin': {
    id: 'chain-twin', index: 2, numeral: 'Ⅲ', short: '双塔到底', stageName: '链三 · 双塔到底',
    ringName: '双塔环', ringColor: '#49a3ad', ringWord: '塔',
    title: 'twin', skin: 'twin', ball: 'twin',
    rule: '$120M 工资帽 · 体系锁定双塔内线 · 盲选',
    loreTitle: '两座塔的影子',
    quote: '两座塔立起来，外线的风才吹得动。',
  },
  'chain-old': {
    id: 'chain-old', index: 3, numeral: 'Ⅳ', short: '上古时代', stageName: '链四 · 上古时代',
    ringName: '古木环', ringColor: '#b97a43', ringWord: '古',
    title: 'old', skin: 'old', ball: 'old',
    rule: '$125M 工资帽 · 选秀池只剩 60–70 年代 · 盲选',
    loreTitle: '旧木地板上的回声',
    quote: '没有三分线，只有肌肉、篮板和旧木地板。',
  },
};

/* ---------------- 称号（只能佩戴一个） ---------------- */

export const CHAIN_TITLES = {
  cap: { id: 'cap', name: '紧箍咒幸存者', desc: '链一通关：戴着 $110M 的紧箍咒拿了冠军。', from: 'chain-cap' },
  nostar: { id: 'nostar', name: '无超巨教头', desc: '链二通关：86 分以上一个不剩，照样夺冠。', from: 'chain-nostar' },
  twin: { id: 'twin', name: '双塔工程师', desc: '链三通关：用双塔内线把冠军拆出来。', from: 'chain-twin' },
  old: { id: 'old', name: '上古遗民', desc: '链四通关：在 60–70 年代活了下来。', from: 'chain-old' },
  master: { id: 'master', name: '链上宗师', desc: '四关全通：四枚链环合而为一。' },
  iron: { id: 'iron', name: '铁链不坏', desc: '铁链四连：四关连打，一环没松。' },
  echo: { id: 'echo', name: '回响猎手', desc: '用挑战码攻克至少两道不同的关卡。' },
};
export const TITLE_LIST = Object.values(CHAIN_TITLES);

/* ---------------- 球队皮肤（纯配色 + 球场滤镜） ---------------- */

export const CHAIN_SKINS = {
  cap: {
    id: 'cap', stage: 'chain-cap', name: '紧箍红金', overlay: 'cap',
    desc: '链一皮肤：$110M 的紧箍咒配色，红金战袍。',
    palette: { primary: '#c8402e', secondary: '#f2c14e' },
  },
  nostar: {
    id: 'nostar', stage: 'chain-nostar', name: '无超巨黑白', overlay: 'nostar',
    desc: '链二皮肤：没有超巨，只有黑白分明的体系。',
    palette: { primary: '#c9cfd6', secondary: '#20242b' },
  },
  twin: {
    id: 'twin', stage: 'chain-twin', name: '双塔青金', overlay: 'twin',
    desc: '链三皮肤：两座塔立着，青金配色。',
    palette: { primary: '#3b8791', secondary: '#d7a35a' },
  },
  old: {
    id: 'old', stage: 'chain-old', name: '上古木纹', overlay: 'old',
    desc: '链四皮肤：60–70 年代的旧木地板和暖黄灯光。',
    palette: { primary: '#b06a35', secondary: '#f0d9b5' },
  },
  full: {
    id: 'full', stage: 'full', name: '链环金', overlay: 'full',
    desc: '四关全通：四枚链环合成的金色。',
    palette: { primary: '#e8b64a', secondary: '#2b2114' },
  },
};
export const SKIN_LIST = Object.values(CHAIN_SKINS);

/* ---------------- 篮球皮肤（只改球的颜色和花纹，不改任何命中/数值） ---------------- */

export const CHAIN_BALLS = {
  classic: {
    id: 'classic', stage: null, name: '经典橙', desc: '默认的橙色篮球。',
    colors: { base: '#e07a2f', seam: '#8f4318', hi: 'rgba(255,214,170,.9)', outline: '#1a0e07' },
  },
  cap: {
    id: 'cap', stage: 'chain-cap', name: '金箍球', desc: '链一篮球：金色球面，红色球缝。',
    colors: { base: '#f2b23c', seam: '#a03c2a', hi: '#fff1c9', outline: '#3a1a0c' },
  },
  nostar: {
    id: 'nostar', stage: 'chain-nostar', name: '水泥球', desc: '链二篮球：没有星味的水泥灰。',
    colors: { base: '#b9bec4', seam: '#4d535b', hi: '#f5f7fa', outline: '#23272d' },
  },
  twin: {
    id: 'twin', stage: 'chain-twin', name: '双塔橙', desc: '链三篮球：深橙色，双塔配色。',
    colors: { base: '#e6612a', seam: '#5c2310', hi: '#ffd0b0', outline: '#200c05' },
  },
  old: {
    id: 'old', stage: 'chain-old', name: '老皮球', desc: '链四篮球：旧皮革和手缝球线。',
    colors: { base: '#a3662f', seam: '#3c2315', hi: '#e8c298', outline: '#1c0e06' },
  },
  full: {
    id: 'full', stage: 'full', name: '链环金球', desc: '四关全通：金球黑缝，链环的颜色。',
    colors: { base: '#f6d36b', seam: '#6e5313', hi: '#fff7dc', outline: '#2a1f08' },
  },
};
export const BALL_LIST = Object.values(CHAIN_BALLS);

const DEFAULT_PALETTE = { primary: '#f2b23c', secondary: '#1b1f27' };

/* ---------------- 状态 ---------------- */

export function emptyChain() {
  return {
    v: 1,
    stages: {},
    activeTitle: null,
    activeSkin: null,
    activeBall: 'classic',
    chosen: { title: false, skin: false, ball: false },
    gauntlet: { active: false, next: 0, cleared: [], wins: 0, tries: 0, broken: false, brokenAt: null, startedAt: null, completedAt: null },
    echoes: [],
  };
}

function iso(now = new Date()) {
  return now.toISOString();
}

/** 把 ISO/时间戳按本机时区转成 YYYY-MM-DD（展品/特刊/年鉴展示用；存档里仍存 ISO）。 */
export function localDay(value) {
  if (value == null || value === '') return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim());
    return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
  }
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

function normStage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const roster = Array.isArray(raw.roster) ? raw.roster.filter((p) => p && p.id) : [];
  const rec = raw.record && typeof raw.record === 'object' ? raw.record : { w: 0, l: 0 };
  return {
    clearedAt: typeof raw.clearedAt === 'string' ? raw.clearedAt : iso(),
    lastClearAt: typeof raw.lastClearAt === 'string' ? raw.lastClearAt : (typeof raw.clearedAt === 'string' ? raw.clearedAt : iso()),
    seed: Number.isFinite(Number(raw.seed)) ? Number(raw.seed) : null,
    manager: String(raw.manager || '匿名经理').slice(0, 24),
    team: {
      city: String(raw.team?.city || '').slice(0, 16),
      name: String(raw.team?.name || '').slice(0, 16),
      abbr: String(raw.team?.abbr || '').slice(0, 6),
      palette: raw.team?.palette && typeof raw.team.palette === 'object'
        ? { primary: String(raw.team.palette.primary || DEFAULT_PALETTE.primary), secondary: String(raw.team.palette.secondary || DEFAULT_PALETTE.secondary) }
        : null,
    },
    record: { w: Math.max(0, Math.round(Number(rec.w) || 0)), l: Math.max(0, Math.round(Number(rec.l) || 0)) },
    condition: String(raw.condition || ''),
    title: String(raw.title || ''),
    quote: String(raw.quote || ''),
    roster: roster.map((p) => ({ id: String(p.id), cn: String(p.cn || ''), pos: String(p.pos || ''), num: Number.isFinite(Number(p.num)) ? Number(p.num) : null, ovr: Number.isFinite(Number(p.ovr)) ? Number(p.ovr) : null })),
    clearCount: Math.max(1, Math.round(Number(raw.clearCount) || 1)),
  };
}

function sanitize(raw) {
  const base = emptyChain();
  if (!raw || typeof raw !== 'object') return base;
  const chain = base;
  for (const id of CHAIN_ORDER) {
    const st = normStage(raw.stages?.[id]);
    if (st) chain.stages[id] = st;
  }
  const full = isChainComplete(chain);
  const g = raw.gauntlet && typeof raw.gauntlet === 'object' ? raw.gauntlet : {};
  chain.gauntlet = {
    active: !!g.active && full,
    next: Math.min(3, Math.max(0, Math.round(Number(g.next) || 0))),
    cleared: Array.isArray(g.cleared) ? g.cleared.filter((x) => CHAIN_ORDER.includes(x)) : [],
    wins: Math.max(0, Math.round(Number(g.wins) || 0)),
    tries: Math.max(0, Math.round(Number(g.tries) || 0)),
    broken: !!g.broken,
    brokenAt: CHAIN_ORDER.includes(g.brokenAt) ? g.brokenAt : null,
    startedAt: typeof g.startedAt === 'string' ? g.startedAt : null,
    completedAt: typeof g.completedAt === 'string' ? g.completedAt : null,
  };
  chain.echoes = (Array.isArray(raw.echoes) ? raw.echoes : [])
    .filter((e) => e && typeof e.code === 'string')
    .slice(0, 20)
    .map((e) => ({
      code: e.code,
      stage: CHAIN_ORDER.includes(e.stage) ? e.stage : (parseChainCode(e.code)?.stageId || null),
      won: !!e.won,
      at: typeof e.at === 'string' ? e.at : iso(),
      manager: String(e.manager || '匿名经理').slice(0, 24),
      team: { city: String(e.team?.city || '').slice(0, 16), name: String(e.team?.name || '').slice(0, 16), abbr: String(e.team?.abbr || '').slice(0, 6) },
      record: { w: Math.max(0, Math.round(Number(e.record?.w) || 0)), l: Math.max(0, Math.round(Number(e.record?.l) || 0)) },
      attempts: Math.max(1, Math.round(Number(e.attempts) || 1)),
    }));
  // 先恢复 stages/gauntlet/echoes，再校验已解锁的称号与外观（铁链不坏、回响猎手也靠这两块解锁）
  const titles = unlockedTitles(chain).map((t) => t.id);
  chain.activeTitle = titles.includes(raw.activeTitle) ? raw.activeTitle : null;
  const skins = unlockedSkins(chain).map((s) => s.id);
  chain.activeSkin = skins.includes(raw.activeSkin) ? raw.activeSkin : null;
  const balls = unlockedBalls(chain).map((b) => b.id);
  chain.activeBall = balls.includes(raw.activeBall) ? raw.activeBall : 'classic';
  chain.chosen = { title: !!raw.chosen?.title, skin: !!raw.chosen?.skin, ball: !!raw.chosen?.ball };
  return chain;
}

export function loadChain() {
  try {
    const raw = JSON.parse(localStorage.getItem(CHAIN_KEY) || 'null');
    return sanitize(raw);
  } catch (e) {
    return emptyChain();
  }
}

export function saveChain(chain) {
  try { localStorage.setItem(CHAIN_KEY, JSON.stringify(chain)); return true; } catch (e) { return false; }
}

/* ---------------- 解锁表 ---------------- */

export function isChainStage(id) {
  return CHAIN_ORDER.includes(id);
}

export function isChainComplete(chain) {
  return CHAIN_ORDER.every((id) => !!chain.stages[id]);
}

export function clearedStages(chain) {
  return CHAIN_ORDER.filter((id) => !!chain.stages[id]);
}

export function echoWins(chain) {
  return new Set((chain.echoes || []).filter((e) => e.won).map((e) => e.code)).size;
}

export function unlockedTitles(chain) {
  const out = [];
  for (const id of CHAIN_ORDER) {
    if (chain.stages[id]) out.push(CHAIN_TITLES[CHAIN_REWARDS[id].title]);
  }
  if (isChainComplete(chain)) out.push(CHAIN_TITLES.master);
  if ((chain.gauntlet?.wins || 0) > 0) out.push(CHAIN_TITLES.iron);
  if (echoWins(chain) >= 2) out.push(CHAIN_TITLES.echo);
  return out.filter(Boolean);
}

export function unlockedSkins(chain) {
  const out = [];
  for (const id of CHAIN_ORDER) {
    if (chain.stages[id]) out.push(CHAIN_SKINS[CHAIN_REWARDS[id].skin]);
  }
  if (isChainComplete(chain)) out.push(CHAIN_SKINS.full);
  return out.filter(Boolean);
}

export function unlockedBalls(chain) {
  const out = [CHAIN_BALLS.classic];
  for (const id of CHAIN_ORDER) {
    if (chain.stages[id]) out.push(CHAIN_BALLS[CHAIN_REWARDS[id].ball]);
  }
  if (isChainComplete(chain)) out.push(CHAIN_BALLS.full);
  return out.filter(Boolean);
}

export function activeTitle(chain) {
  return chain.activeTitle ? CHAIN_TITLES[chain.activeTitle] || null : null;
}

export function activeSkin(chain) {
  return chain.activeSkin ? CHAIN_SKINS[chain.activeSkin] || null : null;
}

export function activeBall(chain) {
  return CHAIN_BALLS[chain.activeBall] || CHAIN_BALLS.classic;
}

/** 佩戴/更换称号；传 null 卸下。返回是否生效。 */
export function setActiveTitle(chain, id) {
  if (id == null) {
    chain.activeTitle = null;
    chain.chosen.title = true;
    saveChain(chain);
    return true;
  }
  if (!unlockedTitles(chain).some((t) => t.id === id)) return false;
  chain.activeTitle = id;
  chain.chosen.title = true;
  saveChain(chain);
  return true;
}

/** 换球队皮肤；传 null 恢复本队配色。返回是否生效。 */
export function setActiveSkin(chain, id) {
  if (id == null) {
    chain.activeSkin = null;
    chain.chosen.skin = true;
    saveChain(chain);
    return true;
  }
  if (!unlockedSkins(chain).some((s) => s.id === id)) return false;
  chain.activeSkin = id;
  chain.chosen.skin = true;
  saveChain(chain);
  return true;
}

/** 换篮球皮肤；'classic' 是默认。返回是否生效。 */
export function setActiveBall(chain, id) {
  if (!CHAIN_BALLS[id] || !unlockedBalls(chain).some((b) => b.id === id)) return false;
  chain.activeBall = id;
  chain.chosen.ball = true;
  saveChain(chain);
  return true;
}

/** 玩家手动改本队配色时，卸下链上皮肤（回到自定义配色）。 */
export function clearActiveSkin(chain) {
  if (!chain.activeSkin) return false;
  chain.activeSkin = null;
  chain.chosen.skin = true;
  saveChain(chain);
  return true;
}

/** 建队页手动改队色时调用：读当前链、卸下皮肤。 */
export function dropActiveSkin() {
  return clearActiveSkin(loadChain());
}

/* ---------------- 外观读取（给渲染层用） ---------------- */

/** 当前生效的球队配色：链上皮肤优先，否则本队配色。 */
export function paletteOf(run) {
  let chain = null;
  try { chain = loadChain(); } catch (e) { chain = null; }
  const skin = chain ? activeSkin(chain) : null;
  if (skin?.palette) return { primary: skin.palette.primary, secondary: skin.palette.secondary };
  const p = run?.team?.palette;
  if (p && (p.primary || p[0])) return { primary: p.primary || p[0], secondary: p.secondary || p[1] || DEFAULT_PALETTE.secondary };
  return { ...DEFAULT_PALETTE };
}

/** 当前篮球皮肤的颜色表（默认经典橙）。 */
export function ballColorsOf(chain) {
  const c = chain || loadChain();
  return CHAIN_BALLS[c?.activeBall]?.colors || CHAIN_BALLS.classic.colors;
}

/** 图鉴/年鉴用：每个球员在哪些链关的通关阵容里出现过。 */
export function chainUsedPlayers(chain) {
  const map = {};
  for (const id of CHAIN_ORDER) {
    const st = chain.stages[id];
    if (!st) continue;
    for (const p of st.roster || []) {
      if (!p.id) continue;
      (map[p.id] = map[p.id] || []).push(id);
    }
  }
  return map;
}

export function chainSummary(chain) {
  const cleared = clearedStages(chain);
  return {
    cleared,
    count: cleared.length,
    total: CHAIN_ORDER.length,
    complete: isChainComplete(chain),
    title: activeTitle(chain),
    skin: activeSkin(chain),
    ball: activeBall(chain),
    titles: unlockedTitles(chain),
    skins: unlockedSkins(chain),
    balls: unlockedBalls(chain),
    echoes: chain.echoes || [],
    echoWins: echoWins(chain),
    gauntlet: chain.gauntlet,
    usedPlayers: chainUsedPlayers(chain),
  };
}

/* ---------------- 挑战码：同一关、同一个选秀种子 ---------------- */

export function chainCodeOf(stageId, seed) {
  const idx = CHAIN_ORDER.indexOf(stageId);
  const n = Number(seed);
  if (idx < 0 || !Number.isFinite(n)) return null;
  return `RR${idx + 1}-${Math.trunc(n).toString(36).toUpperCase()}`;
}

/** 已通关的关才发码：用那一关通关时记下的选秀种子。 */
export function codeForStage(chain, stageId) {
  const st = chain.stages[stageId];
  if (!st || st.seed == null) return null;
  return chainCodeOf(stageId, st.seed);
}

/** 解析玩家输入的挑战码；不合法返回 null。容许大小写、空格和横线变体。 */
export function parseChainCode(input) {
  const raw = String(input || '').trim();
  const m = raw.match(/^RR\s*([1-4])\s*[-–—:_ ]?\s*([0-9A-Za-z]{1,10})$/i);
  if (!m) return null;
  const stageId = CHAIN_ORDER[Number(m[1]) - 1];
  const seed = parseInt(m[2], 36);
  if (!stageId || !Number.isFinite(seed) || seed < 0) return null;
  const code = chainCodeOf(stageId, seed);
  if (!code) return null;
  return { stageId, seed, code };
}

/* ---------------- 铁链四连（四关连打） ---------------- */

/** 四关全通后才能开铁链；返回铁链下一关的 id，或 null。 */
export function startGauntlet(chain, now = new Date()) {
  if (!isChainComplete(chain)) return null;
  const g = chain.gauntlet;
  if (!g.active) {
    g.active = true;
    g.next = 0;
    g.cleared = [];
    g.broken = false;
    g.brokenAt = null;
    g.startedAt = iso(now);
    g.completedAt = null;
  }
  saveChain(chain);
  return CHAIN_ORDER[g.next] || null;
}

export function gauntletStage(chain) {
  if (!chain.gauntlet?.active) return null;
  return CHAIN_ORDER[chain.gauntlet.next] || null;
}

export function abandonGauntlet(chain) {
  const g = chain.gauntlet;
  g.active = false;
  g.next = 0;
  g.cleared = [];
  g.broken = false;
  g.brokenAt = null;
  saveChain(chain);
}

/* ---------------- 记录一次挑战结果 ---------------- */

function snapshot(run, id) {
  const rec = run.season?.record || { w: 0, l: 0 };
  const roster = (run.roster || []).map((p) => ({
    id: String(p.id),
    cn: String(p.cn || ''),
    pos: String(p.pos || ''),
    num: Number.isFinite(Number(p.num)) ? Number(p.num) : null,
    ovr: Number.isFinite(Number(p.overall)) ? Math.round(Number(p.overall)) : Math.round(overallOf(p.r || {})),
  }));
  const team = run.team || {};
  return {
    clearedAt: iso(),
    lastClearAt: iso(),
    seed: Number.isFinite(Number(run.seed)) ? Number(run.seed) : null,
    manager: loadNick() || '匿名经理',
    team: {
      city: String(team.city || ''),
      name: String(team.name || ''),
      abbr: String(team.abbr || ''),
      palette: team.palette ? { primary: team.palette.primary || team.palette[0] || DEFAULT_PALETTE.primary, secondary: team.palette.secondary || team.palette[1] || DEFAULT_PALETTE.secondary } : null,
    },
    record: { w: Math.max(0, Math.round(Number(rec.w) || 0)), l: Math.max(0, Math.round(Number(rec.l) || 0)) },
    condition: CHAIN_REWARDS[id].rule,
    title: CHAIN_TITLES[CHAIN_REWARDS[id].title].name,
    quote: CHAIN_REWARDS[id].quote,
    roster,
    clearCount: 1,
  };
}

function rewardIdList(chain) {
  const titles = unlockedTitles(chain).map((t) => t.id);
  const skins = unlockedSkins(chain).map((s) => s.id);
  const balls = unlockedBalls(chain).map((b) => b.id);
  return { titles, skins, balls };
}

/**
 * 结果页调用：记录链环、自动解锁并佩戴（未手动选过时）、挑战码回响、铁链推进。
 * 只写 localStorage 的链上收藏与 run.chainResultLogged 标记，不改任何比赛/经营数值。
 * 返回事件对象；非挑战链返回 null。
 */
export function recordChainResult(run, champion = false, now = new Date()) {
  const id = run?.challenge?.id;
  if (!isChainStage(id) || !run || !allowsOnlineForFormat(run)) return null;
  const chain = loadChain();
  const before = rewardIdList(chain);
  const events = {
    stageId: id,
    stageName: CHAIN_REWARDS[id].stageName,
    firstClear: false,
    reClear: false,
    fullClear: false,
    newRewards: [],
    title: null,
    skin: null,
    ball: null,
    echo: null,
    gauntlet: null,
  };

  if (champion) {
    if (!chain.stages[id]) {
      chain.stages[id] = snapshot(run, id);
      events.firstClear = true;
    } else {
      chain.stages[id].clearCount = (chain.stages[id].clearCount || 1) + 1;
      chain.stages[id].lastClearAt = iso(now);
      events.reClear = true;
    }
  }

  // 挑战码：同一关同一选秀种子；只记一次结果（run.chainResultLogged 防止重复渲染重复记）
  if (run.chainCode && !run.chainResultLogged) {
    const parsed = parseChainCode(run.chainCode);
    if (parsed) {
      const prev = chain.echoes.find((e) => e.code === parsed.code);
      const team = run.team || {};
      if (prev) {
        const was = prev.won;
        prev.won = prev.won || champion;
        prev.at = iso(now);
        prev.attempts = (prev.attempts || 1) + 1;
        if (!was && champion) {
          prev.manager = loadNick() || '匿名经理';
          prev.team = { city: String(team.city || ''), name: String(team.name || ''), abbr: String(team.abbr || '') };
          prev.record = { w: Math.round(Number(run.season?.record?.w) || 0), l: Math.round(Number(run.season?.record?.l) || 0) };
        }
        events.echo = { code: parsed.code, stageId: parsed.stageId, won: prev.won, firstWin: !was && champion };
      } else {
        chain.echoes.unshift({
          code: parsed.code,
          stage: parsed.stageId,
          won: !!champion,
          at: iso(now),
          manager: loadNick() || '匿名经理',
          team: { city: String(team.city || ''), name: String(team.name || ''), abbr: String(team.abbr || '') },
          record: { w: Math.round(Number(run.season?.record?.w) || 0), l: Math.round(Number(run.season?.record?.l) || 0) },
          attempts: 1,
        });
        chain.echoes = chain.echoes.slice(0, 20);
        events.echo = { code: parsed.code, stageId: parsed.stageId, won: !!champion, firstWin: !!champion };
      }
      run.chainResultLogged = true;
    }
  }

  // 铁链四连：记下一关 / 通关 / 断了
  if (run.chainGauntlet && !run.chainGauntlet._logged && !run.chainResultLogged) {
    const g = chain.gauntlet;
    const index = Math.min(3, Math.max(0, Math.round(Number(run.chainGauntlet.index) || 0)));
    if (champion) {
      if (index >= 3) {
        g.active = false;
        g.next = 0;
        g.cleared = [];
        g.wins = (g.wins || 0) + 1;
        g.completedAt = iso(now);
        g.broken = false;
        g.brokenAt = null;
        events.gauntlet = { done: true, index, stageId: id, wins: g.wins };
      } else {
        g.active = true;
        g.next = index + 1;
        g.cleared = [...new Set([...(g.cleared || []), id])];
        events.gauntlet = { done: false, broken: false, index, next: g.next, nextStage: CHAIN_ORDER[g.next] };
      }
    } else {
      g.active = false;
      g.next = 0;
      g.cleared = [];
      g.tries = (g.tries || 0) + 1;
      g.broken = true;
      g.brokenAt = id;
      events.gauntlet = { broken: true, done: false, index, stageId: id };
    }
    run.chainResultLogged = true;
  }

  // 没手动选过外观时，自动换上最新解锁的；全通则换全套链环金。
  if (!chain.chosen.title) {
    if (events.gauntlet?.done) chain.activeTitle = 'iron';
    else if (isChainComplete(chain)) chain.activeTitle = 'master';
    else if (champion) chain.activeTitle = CHAIN_REWARDS[id].title;
  }
  if (!chain.chosen.skin) {
    if (isChainComplete(chain)) chain.activeSkin = 'full';
    else if (champion) chain.activeSkin = CHAIN_REWARDS[id].skin;
  }
  if (!chain.chosen.ball) {
    if (isChainComplete(chain)) chain.activeBall = 'full';
    else if (champion) chain.activeBall = CHAIN_REWARDS[id].ball;
  }
  const after = rewardIdList(chain);
  const added = (key, map) => after[key].filter((x) => !before[key].includes(x)).map((x) => ({ kind: key.slice(0, -1), id: x, name: map[x]?.name || x }));
  events.newRewards = [
    ...added('titles', CHAIN_TITLES),
    ...added('skins', CHAIN_SKINS),
    ...added('balls', CHAIN_BALLS).filter((r) => r.id !== 'classic'),
  ];
  events.fullClear = !before.titles.includes('master') && after.titles.includes('master');
  events.title = activeTitle(chain);
  events.skin = activeSkin(chain);
  events.ball = activeBall(chain);

  saveChain(chain);
  return events;
}

/** 给挑战卡片/陈列柜用的一行奖励说明。 */
export function stageRewardLine(stageId) {
  const r = CHAIN_REWARDS[stageId];
  if (!r) return '';
  return `链环${r.numeral}「${r.ringName}」· 称号「${CHAIN_TITLES[r.title].name}」· 皮肤「${CHAIN_SKINS[r.skin].name}」· 篮球「${CHAIN_BALLS[r.ball].name}」`;
}

export function nextStageOf(chain) {
  return CHAIN_ORDER.find((id) => !chain.stages[id]) || null;
}
