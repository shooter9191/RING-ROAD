// 存档与流程：盲选、阵容、赛程、交易、季后赛，全部塞进一个可 JSON 化的对象。
// 随机数一律走 seeded rng，读档后重开会得到一样的牌。

import { openDirectory, bodiesUnchanged, hasInlineBodies, updateBody, writeEnvelope, clearEnvelope } from './save-body-store.js';
import { captureSigning } from './sim/signing-receipts.js';
import { rng, shuffle, clamp, randInt, pick } from './ui/dom.js';
import { POS_ORDER, scoutLine, identityClue, teamProfile, overallOf, fitFactor, positionsOf } from './sim/ratings.js';
import { LEGEND_TEAMS, CITIES, NICKNAMES, PALETTES } from './data/league.js';
import { seasonTeams } from './data/teams.js';
import { corePositions } from './data/systems.js';
import { filterPool } from './data/challenges.js';
import { personIdOf } from './data/player-editions.js';
import { paletteOf } from './data/chain-rewards.js';
import { KIT_KEY, earnedKits, kitArchive, validKitArchive } from './data/kit-collection.js';
import { simulateLeague, formSummary } from './sim/league-life.js';
import { rotateOpponents } from './sim/schedule-rotation.js';
import { entryAgeOf, repairInitialContracts, repairVeteranAges } from './sim/market.js';

export const CAP = 140;
export const ROSTER_SIZE = 8;
export const MIN_PRICE = 4;
export const SAVE_KEY = 'r2r.save';
export const RECORD_KEY = 'r2r.records';
export const SAVE_SLOT_LIMIT = 6;
export const SAVE_SLOT_IDS = Array.from({ length: SAVE_SLOT_LIMIT }, (_, i) => `s${i + 1}`);

/* ------------------------------------------------------------------ 选秀签位 */

// 八个签位固定顺序：一号位 → 五号位，然后替补内线 / 锋线 / 后卫。
// 每个签位只出同一个位置的牌，所以不可能再凑出八个分卫。
export const DRAFT_SLOTS = [
  { pos: 'PG', label: '控卫', short: '1号位' },
  { pos: 'SG', label: '分卫', short: '2号位' },
  { pos: 'SF', label: '小前', short: '3号位' },
  { pos: 'PF', label: '大前', short: '4号位' },
  { pos: 'C', label: '中锋', short: '5号位' },
  { pos: 'C', label: '替补中锋', short: '替补内线' },
  { pos: 'F', label: '替补前锋', short: '替补锋线' },
  { pos: 'G', label: '替补后卫', short: '替补后卫' },
];

// 身价档位：核心贵、绿叶中、板凳便宜（板凳也不能太寒酸，否则轮换一上来就崩）
export const BANDS = { core: [20, 99], green: [12, 20], bench: [4, 12] };
export const ROLE_CN = { core: '核心', green: '绿叶', bench: '板凳' };

export function slotAt(i) {
  return DRAFT_SLOTS[Math.min(i, DRAFT_SLOTS.length - 1)];
}

/** 这一签是核心、绿叶还是板凳：前两签必是核心，体系的核心位置也按核心开牌 */
export function slotRole(run, i = (run.draft && run.draft.idx) || 0) {
  if (i >= 5) return 'bench';
  if (i <= 1) return 'core';
  const core = corePositions(run.system);
  return core.includes(DRAFT_SLOTS[i].pos) ? 'core' : 'green';
}

/** 位置匹配：替补前锋可以是 PF/SF，替补后卫可以是 PG/SG；双位置球员两个位置都算。 */
export function posMatches(playerPos, slotPos) {
  const list = playerPos && typeof playerPos === 'object'
    ? positionsOf(playerPos)
    : String(playerPos || '').split('/').filter(Boolean);
  if (slotPos === 'F') return list.some((x) => x === 'PF' || x === 'SF');
  if (slotPos === 'G') return list.some((x) => x === 'PG' || x === 'SG');
  return list.includes(slotPos);
}

export function newRun({ mode = 'blind', seed = Date.now() } = {}) {
  const r = rng(seed);
  return {
    v: 1,
    version: '0.1.0',
    seed,
    runId: String(randInt(r, 100000, 999999)),
    onlineKeyId: newSaveToken(), // 联网成绩的稳定身份，导入/另存不改
    mode,
    phase: 'system',
    // 王朝：第几季、每季战绩、生涯累计
    seasonNo: 1,
    history: [],
    career: { w: 0, l: 0, titles: 0, seasons: 0 },
    offseason: null,
    baseCap: CAP,
    cap: CAP,
    team: {
      city: CITIES[0].name, cityEn: CITIES[0].en,
      name: NICKNAMES[0].name, nameEn: NICKNAMES[0].en, abbr: NICKNAMES[0].abbr,
      palette: PALETTES[0],
    },
    roster: [],
    draft: { idx: 0, round: 0, hand: [], rerolls: 3, used: [], revealed: false },
    lineup: { starters: [], bench: [] },
    system: null,
    systemLocked: false,
    training: { off: 0, def: 0, phys: 0, chem: 0 },
    trainingPoints: 6,
    season: { games: [], idx: 0, record: { w: 0, l: 0 }, log: [] },
    bracket: null,
    trades: { done: false, offers: [], bought: [] },
    modifiers: { starTraining: 0, secondSystem: false },
    // 每过一轮季后赛拿一次强化，对应原站「晋级后挑一张大牌」
    perks: { off: 0, def: 0, chem: 0, picked: [] },
    rewardPending: false,
    achievements: [],
    stats: { wins: 0, losses: 0, bestScore: 0, comeback: false, sweep: false },
    createdAt: Date.now(),
  };
}

/* ------------------------------------------------------------------ 盲选 */

/** 从池子里抽一张暗牌：身价带噪声，球探区间与身份线索都按种子生成 */
export function makeCard(run, pool, r, priceHint, decoyPool = pool) {
  const p = pick(r, pool);
  const noise = 0.84 + r() * 0.32; // ±16%
  let price = Math.round(clamp(p.salary * noise, MIN_PRICE, 52) * 2) / 2;
  // 指定价格时向下取整，别让四舍五入把「刚好买得起」变成买不起
  if (priceHint) price = Math.floor(Math.max(MIN_PRICE, priceHint) * 2) / 2;

  // 线索来源：档案/球探是可靠的，经纪人/社媒可能是烟雾弹
  const clueTruth = identityClue(p, r);
  const roll = r();
  const source = roll < 0.42
    ? { label: '联盟档案', trust: '高', falseChance: 0 }
    : roll < 0.72
      ? { label: '球探报告', trust: '中', falseChance: 0 }
      : roll < 0.9
        ? { label: '经纪人放风', trust: '低', falseChance: 0.45 }
        : { label: '社媒传闻', trust: '低', falseChance: 0.6 };

  let clue = clueTruth;
  let clueFake = false;
  if (source.falseChance && r() < source.falseChance && decoyPool) {
    const others = decoyPool.filter((x) => x.id !== p.id);
    if (others.length) {
      const decoy = pick(r, others);
      const fake = identityClue(decoy, r);
      if (fake !== clueTruth) { clue = fake; clueFake = true; }
    }
  }

  return {
    pid: p.id,
    price,
    noise,
    scout: scoutLine(p, r),
    clue,
    clueTruth,
    clueSource: source.label,
    clueTrust: source.trust,
    clueFake,
    clueVerified: false,
    clueResult: null,
  };
}

/**
 * 发一手牌：只出当前签位位置的球员，并按「核心 / 绿叶 / 板凳」档位出价。
 * 手上一定有一张现在买得起、签完还留得下底薪的牌。
 */
export function dealHand(run, pool) {
  const idx = run.draft.idx || 0;
  const slot = slotAt(idx);
  const role = slotRole(run, idx);
  const r = rng((run.seed ^ ((idx + 1) * 2654435761) ^ 0x9e3779b9) >>> 0);
  // 挑战模式会过滤选秀池（年代 / 无超巨）；已经退役的人也不会再被发到手上。
  // 开局盲选只出巅峰期（经典/手写巅峰）与新秀期卡，暮年推演卡不进盲选池
  // （交易市场、自由市场照常出现）；手写卡无 kind 标记且都是巅峰版本，保留。
  const gone = new Set(run.retiredIds || []);
  const usable = filterPool(run, pool).filter((p) => !gone.has(p.id) && p.edition?.kind !== 'veteran');
  // 同一球馆默认一人一卡：同一个人已经有版本在队里，就不再发他的其他时期。
  const rosterPersons = new Set(run.roster.map(personIdOf));
  const handPersons = new Set(run.draft.hand.map((c) => {
    const cp = pool.find((x) => x.id === c.pid);
    return cp ? personIdOf(cp) : c.pid;
  }));
  const avail = usable.filter((p) => !rosterPersons.has(personIdOf(p))
    && !handPersons.has(personIdOf(p)) && posMatches(p, slot.pos));
  if (!avail.length) { run.draft.hand = []; return []; }

  const slotsLeft = ROSTER_SIZE - run.roster.length;
  const capLeft = run.cap;
  const maxSpend = capLeft - (slotsLeft - 1) * MIN_PRICE;

  // 档位筛选，人数不够就往上下放宽（界面上要如实说明，别假装还是核心档）
  const band = BANDS[role];
  let cands = avail.filter((p) => p.salary >= band[0] && p.salary < band[1]);
  run.draft.widened = false;
  if (cands.length < 6) {
    cands = avail.filter((p) => p.salary >= band[0] * 0.65 && p.salary < Math.max(band[1], 99));
    run.draft.widened = true;
  }
  if (cands.length < 6) { cands = avail; run.draft.widened = true; }

  const chosen = [];
  const used = new Set();
  const push = (p, priceHint) => {
    chosen.push(makeCard(run, [p], r, priceHint, cands));
    used.add(personIdOf(p));
  };

  // 1) 先塞一张买得起的，避免一手全是买不起的牌（+0.5 是给四舍五入留的余量）
  const affordable = cands.filter((p) => p.salary * 1.16 + 0.5 <= maxSpend);
  if (affordable.length) {
    push(affordable[Math.floor(r() * affordable.length)]);
  } else {
    const cheapest = cands.slice().sort((a, b) => a.salary - b.salary)[0];
    push(cheapest, Math.max(MIN_PRICE, maxSpend));
  }

  // 2) 再抽四张
  for (const p of shuffle(r, cands)) {
    if (chosen.length >= 5) break;
    if (used.has(personIdOf(p))) continue;
    push(p);
  }
  if (chosen.length < 5) {
    for (const p of shuffle(r, avail)) {
      if (chosen.length >= 5) break;
      if (used.has(personIdOf(p))) continue;
      push(p);
    }
  }

  run.draft.hand = chosen;
  return chosen;
}

/** 买下手上第 i 张，记下他占的是第几个签位 */
export function pickCard(run, pool, i) {
  const card = run.draft.hand[i];
  if (!card) return { ok: false, msg: '没有这张牌' };
  const p = pool.find((x) => x.id === card.pid);
  if (!p) return { ok: false, msg: '球员不存在' };
  if (run.roster.some((x) => personIdOf(x) === personIdOf(p))) {
    return { ok: false, msg: '同一个球员只能保留一个时期版本' };
  }
  const idx = run.draft.idx || 0;
  if (run.cap - card.price < (ROSTER_SIZE - run.roster.length - 1) * MIN_PRICE) {
    return { ok: false, msg: `买下他只剩 ${Math.round((run.cap - card.price) * 10) / 10}M，填不满剩下 ${ROSTER_SIZE - run.roster.length - 1} 个名额` };
  }
  const slot = slotAt(idx);
  run.cap = Math.round((run.cap - card.price) * 10) / 10;
  run.roster.push({
    ...p,
    price: card.price,
    discount: Math.round((p.salary - card.price) * 10) / 10,
    slot: slot.pos,
    slotIndex: idx,
    role: slotRole(run, idx),
    pickRound: idx + 1,
    age: entryAgeOf(p),
    // 王朝字段一开始就得齐全，否则非冠军年 teamTitles 一直是 undefined（存档还会丢字段）
    teamSeasons: 0,
    teamPts: 0,
    teamReb: 0,
    teamAst: 0,
    teamTitles: 0,
    peakOvr: Math.round((p.overall || overallOf(p.r)) * 10) / 10,
    locked: false,
  });
  if (run.mode !== 'free') card.receipt = captureSigning(card, p, idx + 1, run.cap);
  run.draft.used.push(card);
  run.draft.hand = [];
  run.draft.idx = idx + 1;
  run.draft.round = run.draft.idx;
  if (run.draft.idx < ROSTER_SIZE) {
    dealHand(run, pool);
  } else {
    run.draft.revealed = true;
    run.phase = 'lineup';
    // 自选模式下名字一直是亮的，没必要再走一遍揭晓
    if (run.mode === 'free') run.revealDone = true;
  }
  return { ok: true, player: p, slot };
}

export function reroll(run, pool) {
  if (run.draft.rerolls <= 0) return false;
  // 限定年代时，同位置的所有候选可能已在手上。保留本手，不扣次数。
  const previous = run.draft.hand;
  if (!dealHand(run, pool).length) {
    run.draft.hand = previous;
    return false;
  }
  run.draft.rerolls--;
  return true;
}

/** 自动排首发：选秀时已经定好位置，按签位直接落位；老存档没有签位就走贪心兜底 */
export function autoLineup(run) {
  const bySlot = new Map();
  for (const p of run.roster) {
    if (typeof p.slotIndex === 'number') bySlot.set(p.slotIndex, p);
  }
  const starters = DRAFT_SLOTS.slice(0, 5).map((_, i) => {
    const p = bySlot.get(i);
    return p && run.roster.includes(p) ? p.id : null;
  }).filter(Boolean);

  if (starters.length < 5) {
    // 兜底：按契合度 + 能力贪心分配五个位置
    const pool = run.roster.filter((p) => !starters.includes(p.id));
    const used = new Set(starters);
    for (const pos of POS_ORDER) {
      if (starters.length >= 5) break;
      let best = null, bestScore = -1;
      for (const p of pool) {
        if (used.has(p.id)) continue;
        const fit = fitFactor(p, pos);
        const score = (p.r.off * 0.4 + p.r.def * 0.3 + p.r.play * 0.15 + p.r.reb * 0.15) * fit;
        if (score > bestScore) { bestScore = score; best = p; }
      }
      if (best) { starters.push(best.id); used.add(best.id); }
    }
  }

  const bench = run.roster.filter((p) => !starters.includes(p.id)).map((p) => p.id);
  run.lineup = { starters: starters.slice(0, 5), bench };
  return run.lineup;
}

/* ------------------------------------------------------------------ 赛程 */

/** 某一场比赛的对手种子：侦察页、快速模拟、正式打，必须用同一个 */
export function oppSeed(run, gIdx, playoff = false) {
  return (run.seed ^ ((playoff ? 999 : gIdx) * 2654435761)) >>> 0;
}

export function buildSchedule(run, rotation) {
  const r = rng((run.seed ^ 0x51ed2701 ^ ((run.seasonNo || 1) * 2246822519)) >>> 0);
  // 15 支联赛对手每档固定。首季照旧取 10 支，标准王朝换季后轮换。
  const seededTeams = shuffle(r, seasonTeams(run));
  const teams = rotation ? rotateOpponents(seededTeams, rotation) : seededTeams.slice(0, 10);
  const games = teams.map((t, i) => ({
    id: `g${i + 1}`,
    home: i % 2 === 0,
    oppId: t.id,
    oppName: t.name,
    oppAbbr: t.abbr,
    oppColor: t.color,
    // 第 6、10 场紧挨着上一场：背靠背，开局体力带伤
    b2b: i === 5 || i === 9,
    result: null, // { us, them, log }
  }));
  // 赛季中段插入交易窗口（第 5 场之后）
  const midIdx = 4;
  games[midIdx].tradeAfter = true;
  run.season = { games, idx: 0, record: { w: 0, l: 0 }, log: [] };
  return games;
}

/** 联盟排名：15 支传奇队互相之间真的打一遍（圆桌法排赛程），
 *  每场只有一个赢家，胜负总数是自洽的；玩家的 10 场是额外的。
 *  已打的轮次跟着玩家走，排名表才会随赛季推进变化。 */
export function simulateStandings(run) {
  const rounds = Math.max(0, Math.min(10, run.season.idx || 0));
  const teams = seasonTeams(run);
  const strength = Object.fromEntries(teams.map((t) => [t.id, (t.off + t.def) / 2]));

  // 活联盟：每轮状态会波动，连胜/连败也会带一点势头
  const { rec, formOf } = simulateLeague(teams, strength, run.seed, rounds, run.seasonNo || 1);

  let myRating = 0;
  try { myRating = teamProfile(run).overall; } catch (e) { myRating = 0; }

  const rows = teams.map((t) => ({
    id: t.id, name: t.name, color: t.color,
    w: rec[t.id].w, l: rec[t.id].l, rating: strength[t.id], me: false,
    form: formOf[t.id],
  }));
  const myLast5 = [];
  let myStreak = 0;
  for (const g of run.season.games || []) {
    if (!g.result) continue;
    const win = !!g.result.win;
    myLast5.push(win ? 'w' : 'l');
    if (myLast5.length > 5) myLast5.shift();
    myStreak = win ? (myStreak > 0 ? myStreak + 1 : 1) : (myStreak < 0 ? myStreak - 1 : -1);
  }
  rows.push({
    id: 'me', name: `${run.team.city}${run.team.name}`, color: paletteOf(run).primary,
    w: run.season.record.w, l: run.season.record.l, rating: myRating, me: true,
    form: myLast5.length ? formSummary(myLast5, myStreak) : null,
  });
  rows.sort((a, b) => (b.w - b.l) - (a.w - a.l) || (b.rating || 0) - (a.rating || 0));
  return rows.map((row, i) => ({ ...row, seed: i + 1 }));
}

/** 常规赛结束：算排名，决定进季后赛还是收摊。
 *  赛季页和比赛页都走这一份，别各写一套。 */
export function finalizeRegular(run) {
  const rows = simulateStandings(run);
  run.season.standings = rows;
  const me = rows.find((r) => r.me);
  run.season.seed = me ? me.seed : 99;
  run.phase = run.season.seed <= 8 ? 'playoffs' : 'result';
  return rows;
}

/* ------------------------------------------------------------------ 存档 */

// v1 单档读入 s1；v2 小库保留单键，大多槽保存在 v3 目录和独立正文里。
function validRun(s) {
  return !!s && s.v === 1 && Array.isArray(s.roster) && typeof s.seed === 'number'
    && Number.isFinite(s.seed) && !!s.team && !!s.season && !!s.lineup;
}

function emptySaves() {
  return { v: 2, activeId: null, slots: [] };
}

// 独立于比赛种子；同种子挑战重开也是不同的一局。每次写盘更换修订号。
function newSaveToken() {
  return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2);
}
function legacySaveToken(entry) {
  // 未带修订号的旧档在不同标签必须得到相同标识，不能每次读取都随机。
  return 'old-' + saveChecksum(entry.id, [{
    updatedAt: entry.updatedAt || 0, run: entry.run,
  }], []);
}
function stampLegacy(entry) {
  if (!entry.run.saveInstanceId || !entry.run.saveRevision) {
    const token = legacySaveToken(entry);
    entry.run.saveInstanceId ||= token;
    entry.run.saveRevision ||= token;
  }
}
const reservations = new WeakMap();
const saveFailures = new WeakMap();
const saveContinuations = new WeakMap();
let saveFailureListener = null;
export function onSaveFailure(listener) { saveFailureListener = listener; }
export function pendingSaveFailure(run) { return run && saveFailures.get(run); }
export function discardPendingSave(run) { saveFailures.delete(run); saveContinuations.delete(run); }
export function afterDurableSave(run, callback) {
  if (!pendingSaveFailure(run)) { callback(); return; }
  saveContinuations.set(run, callback);
}
function failSave(run, reason, activate, notify) {
  if (!notify) return false;
  const failure = { reason, activate };
  saveFailures.set(run, failure);
  // UI 仅为当前进行中的存档阻塞操作；新开局 / 后台上传另行处理。
  try { saveFailureListener?.(run, failure); } catch (e) { console.error(e); }
  return false;
}
function observed(data, raw) {
  Object.defineProperty(data, '__observedRaw', { value: raw, enumerable: false });
  return data;
}
function stillCurrent(data) { return bodiesUnchanged(localStorage, data) && localStorage.getItem(SAVE_KEY) === data.__observedRaw; }
function writeSaves(data, baseline = data, compactOnly = false) { writeEnvelope(localStorage, SAVE_KEY, data, baseline, stillCurrent, newSaveToken, compactOnly); }
function normalizeStoredRun(run, id, updatedAt) {
  if (!validRun(run)) throw new Error('Invalid slot data');
  run.slotId = id;
  stampLegacy({ id, updatedAt, run });
  repairVeteranAges(run);
  return run;
}
// localStorage 不提供原子 CAS；在写入前再检查原值，尽量缩小跨标签同时写入的窗口。
function readSaves({ strict = false, lazy = false } = {}) {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw === null || raw === undefined) return observed(emptySaves(), raw);
    const data = JSON.parse(raw);
    if (data?.v === 3) return observed(openDirectory(localStorage, SAVE_KEY, data, {
      ids: SAVE_SLOT_IDS, strict, lazy, normalize: normalizeStoredRun,
    }), raw);
    if (data?.v === 2 && Array.isArray(data.slots)) {
      const kept = [];
      for (const e of data.slots) {
        if (!e || !SAVE_SLOT_IDS.includes(e.id) || !validRun(e.run) || kept.some((x) => x.id === e.id)) {
          if (strict) throw new Error('Invalid slot data');
          continue;
        }
        normalizeStoredRun(e.run, e.id, e.updatedAt);
        e.updatedAt = Number.isFinite(e.updatedAt) ? e.updatedAt : 0;
        kept.push(e);
      }
      kept.sort((a, b) => SAVE_SLOT_IDS.indexOf(a.id) - SAVE_SLOT_IDS.indexOf(b.id));
      data.slots = kept;
      if (!kept.some((e) => e.id === data.activeId)) {
        data.activeId = [...kept].sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id || null;
      }
      return observed(data, raw);
    }
    if (!validRun(data)) throw new Error('Invalid save');
    repairInitialContracts(data);
    repairVeteranAges(data);
    data.slotId = 's1';
    const migrated = { v: 2, activeId: 's1', slots: [{ id: 's1', updatedAt: Number(data.createdAt) || 0, run: data }] };
    stampLegacy(migrated.slots[0]);
    let observedRaw = raw;
    try {
      if (localStorage.getItem(SAVE_KEY) === raw) {
        const migratedRaw = JSON.stringify(migrated);
        localStorage.setItem(SAVE_KEY, migratedRaw);
        observedRaw = migratedRaw;
      }
    } catch (e) { /* 写满也先让玩家进旧档 */ }
    return observed(migrated, observedRaw);
  } catch (e) {
    if (strict) throw e;
    return emptySaves();
  }
}

/** 为新局预留槽位：优先第一个空槽；显式指定覆盖时沿用所选槽。 */
export function reserveSaveSlot(run, { replaceSlot = null } = {}) {
  try {
    const data = readSaves({ strict: true });
    const id = replaceSlot && SAVE_SLOT_IDS.includes(replaceSlot)
      ? replaceSlot
      : SAVE_SLOT_IDS.find((x) => !data.slots.some((e) => e.id === x));
    if (!id) return null;
    const previous = data.slots.find((e) => e.id === id)?.run;
    reservations.set(run, { id, instance: previous?.saveInstanceId, revision: previous?.saveRevision });
    run.slotId = id;
    return id;
  } catch (e) { return null; }
}

/** 只读槽位列表（固定槽号顺序，附当前激活标记）。 */
export function listSaveSlots({ strict = false } = {}) {
  const data = readSaves({ strict });
  return data.slots.map((e) => ({ ...e, active: e.id === data.activeId, run: e.run }));
}

/** 存档写回该 run 所属的槽；游标切换不会串档。 */
export function saveState(run, { activate = true, notify = true } = {}) {
  if (!validRun(run)) return false;
  try {
    const data = readSaves({ strict: true, lazy: true });
    const reserved = reservations.get(run);
    const id = reserved?.id || (SAVE_SLOT_IDS.includes(run.slotId) ? run.slotId
      : SAVE_SLOT_IDS.find((x) => !data.slots.some((e) => e.id === x)));
    if (!id) return failSave(run, 'full', activate, notify);
    const at = data.slots.findIndex((e) => e.id === id);
    const previous = data.slots[at];
    const current = previous?.run;
    const same = (a, b) => current?.saveInstanceId === a && current?.saveRevision === b;
    if (reserved) {
      // 新局确认覆盖与实际持久化之间，其他标签可能改动该槽。
      if (!same(reserved.instance, reserved.revision)) return failSave(run, 'conflict', activate, notify);
    } else if (!same(run.saveInstanceId, run.saveRevision)) {
      return failSave(run, 'conflict', activate, notify);
    }
    const saveInstanceId = reserved || !run.saveInstanceId ? newSaveToken() : run.saveInstanceId;
    const saveRevision = newSaveToken();
    const entry = { id, updatedAt: Date.now(), run: { ...run, slotId: id, saveInstanceId, saveRevision } };
    const keepCursor = data.activeId && (!activate || data.activeId === id);
    const savedBody = !reserved && keepCursor && updateBody(localStorage, SAVE_KEY, previous, entry, data, stillCurrent);
    if (!savedBody) {
      if (at >= 0) data.slots[at] = entry;
      else data.slots.push(entry);
      data.slots.sort((a, b) => SAVE_SLOT_IDS.indexOf(a.id) - SAVE_SLOT_IDS.indexOf(b.id));
      if (activate || !data.activeId) data.activeId = id;
      writeSaves(data);
    } else if (hasInlineBodies(data)) {
      // 本槽已经安全落盘。若还有大旧槽未搬，利用可用余量继续分槽，不改变刚保存的结果。
      try { writeSaves(data, data, true); } catch { /* 下次再试 */ }
    }
    // 只有成功写入后，才更新内存修订号；失败可以原样重试。
    Object.assign(run, { slotId: id, saveInstanceId, saveRevision });
    reservations.delete(run);
    saveFailures.delete(run);
    const continuation = saveContinuations.get(run);
    saveContinuations.delete(run);
    if (continuation) queueMicrotask(continuation);
    return true;
  } catch (e) {
    return failSave(run, 'storage', activate, notify);
  }
}

/** 与其他标签冲突时只允许另存空槽；绝不覆盖它的存档。 */
export function recoverSaveToEmptySlot(run) {
  const previousId = run.slotId;
  if (!reserveSaveSlot(run)) return false;
  if (saveState(run)) return true;
  reservations.delete(run);
  run.slotId = previousId;
  return false;
}

/** 读取当前槽；v1 单档先迁入 v2，v3 目录优先只读活动正文。 */
export function loadState() {
  try {
    // 只读恢复完好槽；残损信封不能写回，避免把被过滤的记录覆盖。
    const data = readSaves({ lazy: true });
    const active = data.slots.find(e => e.id === data.activeId);
    for (const entry of [active, ...data.slots.filter(e => e !== active)]) {
      if (!entry) continue;
      try {
        const run = entry.run; // 大多槽只读当前正文；损坏时尝试下一个完好槽，不写回
        run.slotId = entry.id;
        repairInitialContracts(run);
        repairVeteranAges(run);
        return run;
      } catch { /* 保留残损槽，继续找可恢复的进度 */ }
    }
    return null;
  } catch (e) {
    return null;
  }
}

/** 切换当前槽并返回该档。 */
export function activateSaveSlot(id) {
  try {
    const data = readSaves({ strict: true });
    const entry = data.slots.find((e) => e.id === id);
    if (!entry) return null;
    if (data.activeId !== id) {
      data.activeId = id;
      entry.updatedAt = Date.now();
      entry.run.slotId = id;
      writeSaves(data);
    }
    repairInitialContracts(entry.run);
    return entry.run;
  } catch (e) {
    return null;
  }
}

/** 删除单个槽；删除的是当前槽时，自动切到最近保存的剩余槽。 */
export function deleteSaveSlot(id, expectedRevision) {
  try {
    const data = readSaves({ strict: true });
    const at = data.slots.findIndex((e) => e.id === id);
    if (at < 0 || (expectedRevision !== undefined && data.slots[at].run.saveRevision !== expectedRevision)) return false;
    data.slots.splice(at, 1);
    if (data.activeId === id) {
      data.activeId = [...data.slots].sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id || null;
    }
    writeSaves(data);
    return true;
  } catch (e) {
    return false;
  }
}

export function clearSave() {
  try { clearEnvelope(localStorage, SAVE_KEY, SAVE_SLOT_IDS); } catch (e) { /* ignore */ }
}

/* ---------------------------------------------------------- 存档导出/导入 */

// 导出文件格式：全部 6 槽打包（空槽 run 为 null 如实记录），带简单校验和防文件损坏。
export const SAVE_EXPORT_FORMAT = 'ring-road-saves';
export const SAVE_EXPORT_FORMAT_VERSION = 2;

function saveChecksum(activeId, slots, kits) {
  const text = JSON.stringify({ activeId, slots, kits });
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** 把当前全部 6 个槽打包成可下载的导出对象（深拷贝，改它不影响存档）。 */
export function exportSaveData() {
  const data = readSaves({ strict: true });
  const byId = new Map(data.slots.map((e) => [e.id, e]));
  const slots = SAVE_SLOT_IDS.map((id) => {
    const entry = byId.get(id);
    return entry
      ? { id, updatedAt: entry.updatedAt || 0, run: JSON.parse(JSON.stringify(entry.run)) }
      : { id, updatedAt: null, run: null };
  });
  const activeId = slots.some((s) => s.id === data.activeId && s.run) ? data.activeId : null;
  const kits = [...kitArchive()];
  return {
    format: SAVE_EXPORT_FORMAT,
    formatVersion: SAVE_EXPORT_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    activeId,
    slots,
    kits,
    checksum: saveChecksum(activeId, slots, kits),
  };
}

// 只打包一份未写盘的 run；导入界面会明确提示该文件将替换全部槽。
export function exportUnsavedRun(run) {
  const id = SAVE_SLOT_IDS.includes(run.slotId) ? run.slotId : 's1';
  const slots = SAVE_SLOT_IDS.map(slot => slot === id
    ? { id, updatedAt: Date.now(), run: JSON.parse(JSON.stringify(run)) }
    : { id: slot, updatedAt: null, run: null });
  const kits = [...kitArchive()];
  return { format: SAVE_EXPORT_FORMAT, formatVersion: SAVE_EXPORT_FORMAT_VERSION,
    exportedAt: new Date().toISOString(), activeId: id, slots, kits,
    checksum: saveChecksum(id, slots, kits) };
}
function saveFingerprint(data) {
  return JSON.stringify(data.slots.map(e => [e.id, e.run.saveInstanceId, e.run.saveRevision]));
}

/**
 * 只校验不写入：解析导出文件文本，返回 { ok, error?, payload?, imported, overwritten }。
 * 任一槽结构不对就整份拒绝，绝不部分导入。校验口径与读档共用 validRun。
 */
export function parseSaveExport(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return { ok: false, error: '文件不是有效的 JSON，导入已取消，现有存档没有动。' }; }
  if (!data || typeof data !== 'object' || data.format !== SAVE_EXPORT_FORMAT) {
    return { ok: false, error: '这不是《冠军之路》的存档文件，导入已取消，现有存档没有动。' };
  }
  if (data.formatVersion !== 1 && data.formatVersion !== SAVE_EXPORT_FORMAT_VERSION) {
    return { ok: false, error: '存档文件版本对不上（可能来自更新的游戏版本），导入已取消，现有存档没有动。' };
  }
  if (data.formatVersion === 1 ? data.kits !== undefined : !validKitArchive(data.kits)) {
    return { ok:false, error:'球衣收藏数据有误，现有存档没有动。' };
  }
  if (!Array.isArray(data.slots) || data.slots.length > SAVE_SLOT_LIMIT) {
    return { ok: false, error: '存档文件里的槽位数据不完整，导入已取消，现有存档没有动。' };
  }
  const seen = new Set();
  const slots = [];
  for (const s of data.slots) {
    if (!s || typeof s !== 'object' || !SAVE_SLOT_IDS.includes(s.id) || seen.has(s.id)) {
      return { ok: false, error: '存档文件里的槽位编号不对，导入已取消，现有存档没有动。' };
    }
    seen.add(s.id);
    if (s.run === null || s.run === undefined) {
      slots.push({ id: s.id, updatedAt: null, run: null });
      continue;
    }
    if (!validRun(s.run)) {
      return { ok: false, error: `存档文件里 ${s.id} 槽的数据损坏，导入已取消，现有存档没有动。` };
    }
    const run = JSON.parse(JSON.stringify(s.run));
    run.slotId = s.id;
    slots.push({ id: s.id, updatedAt: Number.isFinite(s.updatedAt) ? s.updatedAt : 0, run });
  }
  // 缺失的槽按空槽处理，补齐 6 槽再验校验和（导出文件恒为 6 槽）。
  for (const id of SAVE_SLOT_IDS) {
    if (!seen.has(id)) slots.push({ id, updatedAt: null, run: null });
  }
  slots.sort((a, b) => SAVE_SLOT_IDS.indexOf(a.id) - SAVE_SLOT_IDS.indexOf(b.id));
  const occupied = slots.filter((s) => s.run);
  const activeId = occupied.some((s) => s.id === data.activeId) ? data.activeId : (occupied[0]?.id || null);
  if (typeof data.checksum !== 'string' || data.checksum !== saveChecksum(data.activeId ?? null, data.slots.length === SAVE_SLOT_LIMIT
    ? SAVE_SLOT_IDS.map((id) => data.slots.find((s) => s.id === id))
    : slots, data.kits)) {
    return { ok: false, error: '存档文件校验和对不上，文件可能损坏或被改过，导入已取消，现有存档没有动。' };
  }
  let current;
  try { current = readSaves({ strict: true }); }
  catch { return { ok: false, error: '无法读取现有存档，导入已取消。' }; }
  return {
    ok: true,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    imported: occupied.length,
    overwritten: current.slots.length,
    payload: { activeId, expectedStorage: saveFingerprint(current), kits:data.kits || [], slots: occupied.map((s) => ({ id: s.id, updatedAt: s.updatedAt || 0, run: s.run })) },
  };
}

/** 写入 parseSaveExport 校验通过的 payload，整体替换 6 槽；写失败时原存档保持不变。 */
export function importSaveData(payload) {
  if (!payload || !Array.isArray(payload.slots)) return { ok: false, error: '没有可导入的存档数据。' };
  const { kits = [] } = payload;
  if (!validKitArchive(kits)) return { ok:false, error:'球衣收藏数据有误，现有存档没有动。' };
  const seen = new Set();
  for (const s of payload.slots) {
    if (!s || !SAVE_SLOT_IDS.includes(s.id) || !validRun(s.run) || seen.has(s.id)) {
      return { ok: false, error: '存档数据校验没通过，导入已取消，现有存档没有动。' };
    }
    seen.add(s.id);
  }
  const slots = payload.slots
    .map((s) => {
      const run = JSON.parse(JSON.stringify(s.run));
      run.slotId = s.id;
      run.saveInstanceId = newSaveToken();
      run.saveRevision = newSaveToken();
      return { id: s.id, updatedAt: Number.isFinite(s.updatedAt) ? s.updatedAt : Date.now(), run };
    })
    .sort((a, b) => SAVE_SLOT_IDS.indexOf(a.id) - SAVE_SLOT_IDS.indexOf(b.id));
  const activeId = slots.some((s) => s.id === payload.activeId) ? payload.activeId : (slots[0]?.id || null);
  try {
    const current = readSaves({ strict: true });
    if (payload.expectedStorage !== undefined && saveFingerprint(current) !== payload.expectedStorage) {
      return { ok: false, error: '其他标签页已更新存档，请重新选择导入文件并确认。' };
    }
    // 先合并收藏，槽位写入失败时还原原来的收藏。
    const before = localStorage.getItem(KIT_KEY);
    const archive = kitArchive();
    const size = archive.size;
    for (const id of kits) archive.add(id);
    for (const id of earnedKits(slots.map(s=>s.run))) archive.add(id);
    if (archive.size > size) localStorage.setItem(KIT_KEY, JSON.stringify([...archive]));
    try {
      writeSaves({ v: 2, activeId, slots }, current);
    } catch (error) {
      if (archive.size > size) {
        if (before === null) localStorage.removeItem(KIT_KEY);
        else localStorage.setItem(KIT_KEY,before);
      }
      throw error;
    }
  } catch (e) {
    return { ok: false, error: '写入失败，请检查浏览器存储空间，现有存档没有动。' };
  }
  return { ok: true, imported: slots.length, activeId };
}

/* ------------------------------------------------------------------ 数据统计 */

const STAT_FIELDS = ['pts', 'reb', 'ast', 'stl', 'blk', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'sec'];

function blankStatRow(name, pos, team) {
  const row = { gp: 0, name: name || '', pos: pos || '', team: team || '' };
  for (const f of STAT_FIELDS) row[f] = 0;
  return row;
}

function addBox(target, key, b, meta) {
  if (!target || !b) return;
  const row = target[key] || (target[key] = blankStatRow(meta.name, meta.pos, meta.team));
  if (meta.team) row.team = meta.team;
  if (meta.name) row.name = meta.name;
  if (b.sec > 0) row.gp += 1;
  row.pts += b.pts || 0;
  // 引擎的 box 里篮板分成 orb/drb
  row.reb += (b.orb || 0) + (b.drb || 0);
  row.ast += b.ast || 0;
  row.stl += b.stl || 0;
  row.blk += b.blk || 0;
  row.fgm += b.fgm || 0;
  row.fga += b.fga || 0;
  row.tpm += b.tpm || 0;
  row.tpa += b.tpa || 0;
  row.ftm += b.ftm || 0;
  row.fta += b.fta || 0;
  row.sec += b.sec || 0;
}

/** 把一场比赛的技术统计并进本局累计（本队 + 对手，对手按队名区分） */
export function accumulateBox(run, box, rosters, oppLabel) {
  if (!box || !rosters) return;
  const st = run.stats || (run.stats = {});
  st.players = st.players || {};
  st.league = st.league || {};
  for (const p of rosters.us || []) {
    addBox(st.players, p.id, box[p.id], { name: p.cn, pos: p.pos, team: '' });
  }
  for (const p of rosters.them || []) {
    addBox(st.league, `opp:${oppLabel}:${p.cn}`, box[p.id], { name: p.cn, pos: p.pos, team: oppLabel });
  }
}

/** 比分累计：场均得分 / 失分 */
export function accumulateTeam(run, us, them) {
  const st = run.stats || (run.stats = {});
  st.team = st.team || { pts: 0, opp: 0, games: 0 };
  st.team.pts += us;
  st.team.opp += them;
  st.team.games += 1;
}

function averages(row) {
  const g = Math.max(1, row.gp);
  return {
    gp: row.gp,
    ppg: row.pts / g,
    rpg: row.reb / g,
    apg: row.ast / g,
    spg: row.stl / g,
    bpg: row.blk / g,
    mpg: row.sec / g / 60,
    fg: row.fga ? row.fgm / row.fga : 0,
    tp: row.tpa ? row.tpm / row.tpa : 0,
  };
}

/** 本队球员的赛季场均（顺序跟着 roster 走，再按场均得分排） */
export function playerAverages(run) {
  const stats = run.stats?.players || {};
  return (run.roster || []).map((p) => {
    const row = stats[p.id];
    return { p, ...averages(row || blankStatRow(p.cn, p.pos, '')) };
  }).sort((a, b) => b.ppg - a.ppg);
}

/** 对手球员的得分榜：常规赛每个对手只碰一次，所以按累计得分排，场次写在旁边 */
export function leagueLeaders(run, limit = 10) {
  const league = run.stats?.league || {};
  return Object.values(league)
    .filter((r) => r.gp > 0)
    .map((r) => ({ name: r.name, pos: r.pos, team: r.team, pts: r.pts, ...averages(r) }))
    .sort((a, b) => b.pts - a.pts)
    .slice(0, limit);
}

export function pushRecord(rec) {
  try {
    const raw = localStorage.getItem(RECORD_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return false;
    // 记录已提交但写活动档失败时，恢复/重进结算不会产生重复历史。
    if (rec.archiveKey && list.some(r => r?.archiveKey === rec.archiveKey)) return true;
    list.unshift(rec);
    localStorage.setItem(RECORD_KEY, JSON.stringify(list.slice(0, 80)));
    return true;
  } catch (e) { return false; }
}

export function loadRecords() {
  try {
    const raw = localStorage.getItem(RECORD_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

/** 冠军榜：花的钱越少越靠前 */
export function championBoard(limit = 8) {
  return loadRecords()
    .filter((r) => r.champion)
    .sort((a, b) => (a.spent ?? 999) - (b.spent ?? 999))
    .slice(0, limit);
}

/** 常规赛战绩榜：胜率优先，其次胜场 */
export function recordBoard(limit = 8) {
  const rate = (r) => {
    const total = (r.wins || 0) + (r.losses || 0);
    return total ? (r.wins || 0) / total : -1;
  };
  return loadRecords()
    .filter((r) => ((r.wins || 0) + (r.losses || 0)) > 0)
    .sort((a, b) => rate(b) - rate(a) || (b.wins || 0) - (a.wins || 0))
    .slice(0, limit);
}
