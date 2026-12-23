// 比赛引擎：按球权推进的四节制，双方各五个在场球员。
// 不追求真实到每个战术，但要满足三件事：
//   1. 比分像一场 NBA（100-125 之间游走）
//   2. 轮换、体系、体能、战术克制都能被看出来
//   3. 最后两分钟有真正的悬念
//
// 数值口径：B 类起始值，靠 tools/calibrate.mjs 的无头批量模拟校准。

import { rng, clamp } from '../ui/dom.js';
import { hashStr } from '../ui/hash.js';
import { POS_ORDER, positionsOf, overallOf, injuryRotation, isResting, teamProfile } from './ratings.js';
import { homeMarketBoost, teamBuff, playerFormBuff } from './social.js';
import { opponentPlanFor, opponentTacticsFor } from '../data/scouting.js';
import { attackRoleOf } from './roles.js';
import { baseThreeTendency, tacticalThreeTendency } from './shot-tendency.js';
import { STEAL_KEYS, pressureBonus, pickShotContest } from './defensive-signatures.js';
import { ROTATION_SEATS, namedOpponentCard, rotationFits, isUsableOpponent } from './opponent-rotation.js';
import { markFourthReserves, preserveReserve } from './fourth-reserve.js';
import { isExpandedSeason } from './season-format.js';
import { startPracticeCapture, finishPracticeCapture } from './practice-capture.js';
import { recordAssist } from './assist-flow.js';
import { recordFivePossession } from './five-ledger.js';
import { observeDeficit } from './score-evidence.js';
import { challengePlayer } from './challenge-lineups.js';
import { personIdOf, playerName } from '../data/player-editions.js';
import { tacticSnapshot, recordTacticPossession, resetQuarterLedger } from './tactic-ledger.js';
import { signatureOf } from '../data/signatures.js';
import { ftRateOf } from '../data/ft-rates.js';
import { takeOffball, readOffball, offballText, offballSequence, roles as offballRoles } from './offball-call.js';
import { readPair, pairStyleLabel } from './pair-play.js';
import { takeZone, zoneTurnover, markZone, zoneSequence, zoneShotSignature } from './zone-read.js';
import { setCorePlan, applyCoreWindow, countCorePossession } from './core-rotation.js';
import { readTrap, trapPrefix } from './trap-read.js';
import { readLastDefense, trackDefensiveFoul, annotateLastDefense } from './last-defense.js';
import { glassPlan, glassReboundChance, afterDefensiveBoard, takeGlassOutlet, recordGlass } from './glass-plan.js';
import { shotContact, chargeShotFoul, canEnterFloor } from './foul-trouble.js';

import { beginSideline, resolveSideline, takeClockPress, pressRisk, pressTempo, rushElapsed, noteOpening } from './clock-press.js';

export const OFF_TACTICS = [
  { id: 'balanced', name: '内外结合', short: '平衡', desc: '该打哪打哪，不吃亏也不赚。' },
  { id: 'three', name: '三分轰炸', short: '三分', desc: '把出手全挪到三分线外，赌手感。' },
  { id: 'paint', name: '内线强攻', short: '强攻', desc: '一球一球往篮下砸，造犯规。' },
  { id: 'fast', name: '快攻转换', short: '快攻', desc: '抢下篮板就往前推，不落阵地。' },
  { id: 'iso', name: '巨星单打', short: '单打', desc: '把球给最强的那个，其他人拉开。' },
];

export const DEF_TACTICS = [
  { id: 'man', name: '人盯人', short: '盯人', desc: '最稳的选择，谁也不帮谁。' },
  { id: 'zone', name: '区域联防', short: '联防', desc: '收缩护框，放中距离和底角。' },
  { id: 'double', name: '包夹核心', short: '包夹', desc: '两人围住持球核心，逼他硬打或分给弱侧空位。' },
  { id: 'switch', name: '无限换防', short: '换防', desc: '破解挡拆，但容易被错位吃。' },
  { id: 'press', name: '全场紧逼', short: '紧逼', desc: '提速抢断，体能消耗大。' },
];

// 进攻战术 × 防守战术 的效率乘数（行=进攻，列=防守）
/** 关键两分钟的三种打法：每种都对应不同的对手防守，读对了才占便宜 */
export const CLUTCH_PLAYS = [
  {
    id: 'iso',
    name: '强吃错位',
    desc: '让最能单打的人连续持球，成败都在他手里。',
    mods: { man: 1.08, double: 1.14, zone: 0.92, switch: 1.0, press: 1.02 },
    tempo: 1,
    hint: '对面夹击时最好用',
  },
  {
    id: 'paint',
    name: '强攻篮下',
    desc: '往里砸，博犯规和二次进攻，节奏会慢下来。',
    mods: { man: 1.03, double: 0.94, zone: 1.1, switch: 1.06, press: 1.02 },
    tempo: 0.86,
    hint: '对面缩联防时最好用',
  },
  {
    id: 'three',
    name: '抢三分',
    desc: '每个回合都要三分，追分最快，也最容易被打反击。',
    mods: { man: 1.0, double: 1.03, zone: 0.95, switch: 1.0, press: 1.06 },
    tempo: 1.18,
    hint: '对面全场紧逼时最好用',
  },
];

export const CLUTCH_PLAY_BY_ID = Object.fromEntries(CLUTCH_PLAYS.map((p) => [p.id, p]));

export const MATRIX = {
  balanced: { man: 1.0, zone: 1.02, double: 0.98, switch: 1.0, press: 1.04 },
  three: { man: 1.01, zone: 1.14, double: 0.9, switch: 1.03, press: 1.05 },
  paint: { man: 1.03, zone: 0.93, double: 1.09, switch: 1.0, press: 0.87 },
  fast: { man: 1.01, zone: 1.09, double: 0.94, switch: 0.99, press: 1.12 },
  iso: { man: 1.07, zone: 0.95, double: 0.87, switch: 1.05, press: 0.94 },
};

// 战术不只改命中率，也改真实节奏：快攻少落阵地，紧逼把回合数拉起来。
const OFF_TEMPO = { balanced: 1, three: 0.98, paint: 1.05, fast: 0.9, iso: 1.06 };
const DEF_TEMPO = { man: 1, zone: 1.02, double: 1.02, switch: 1, press: 0.94 };

/** 从「挑战王朝」的快照造一个对手：名字、位置、能力都是别人那一季的原样 */
export function teamFromSnapshot(entry) {
  const ps = (entry.players || []).slice(0, 8);
  const players = ps.map((p, i) => ({
    ...challengePlayer({ ...p, cn:p.cn || `挑战球员 ${i + 1}` }, i, true),
    pos: p.pos || ROTATION_SEATS[i],
    r: { off: 70, def: 70, play: 70, reb: 70, phys: 70, clutch: 70, ...(p.r || {}) },
    num: p.num ?? i + 1,
    usage: i === 0 ? 1.5 : i < 5 ? 1 : 0.7,
  }));
  while (players.length < 8) {
    const i = players.length;
    players.push({
      id: 'c' + i,
      cn: `挑战球员 ${i + 1}`,
      pos: ROTATION_SEATS[i],
      r: { off: 70, def: 70, play: 70, reb: 70, phys: 70, clutch: 70 },
      num: i + 1,
      usage: i < 5 ? 1 : 0.7,
    });
  }
  const five = players.slice(0, 5);
  const avg = (k) => five.reduce((s, p) => s + p.r[k], 0) / five.length;
  const off = Math.round(avg('off'));
  const def = Math.round(avg('def'));
  const style = avg('play') >= avg('off') ? '传' : avg('reb') >= avg('off') ? '磨' : '单';
  return {
    name: entry.name || '挑战王朝',
    abbr: 'CHL',
    color: '#8a63c9',
    off, def,
    pace: clamp(99 + (avg('phys') - 78) * 0.25, 88, 114),
    style,
    players,
    star: players[0].cn,
    tactics: { off: styleToOffTactic(style), def: 'man' },
    snapshot: true,
  };
}

// 归属池由 activePool 按球队提供；只给够资格的真人新秀一个额外竞争席位。
function promoteOpponentRookie(players, pool) {
  const owns = pool.filter(p => p.realRookie && !p.injury && p.r);
  if (!owns.length) return;
  const seated = new Set(players.map(p => p.personId).filter(Boolean));
  const rookieIds = new Set(owns.map(p => p.id));
  for (const p of players) if (rookieIds.has(p.sourceId)) p.realRookie = true;
  const rookies = owns.filter(p => !seated.has(personIdOf(p)))
    .sort((a, b) => overallOf(b.r) - overallOf(a.r) || String(a.id).localeCompare(String(b.id)));
  const overlap = (a, b) => positionsOf(a).some(pos => positionsOf(b).includes(pos));
  const ascending = (a, b) => overallOf(a.p.r) - overallOf(b.p.r) || a.i - b.i;
  const seats = players.map((p, i) => ({ p, i }));
  for (const rookie of rookies) {
    const rating = overallOf(rookie.r);
    const starter = seats.filter(({ p, i }) => i > 0 && i < 5 && !p.realRookie && positionsOf(rookie).includes(POS_ORDER[i])).sort(ascending)[0];
    const reserves = seats.filter(({ p, i }) => i >= 5 && !p.realRookie).sort(ascending);
    // 生成的后场、侧翼、内线各有职责。无来源的角色席不是任意位置，真实持有人也不能挤掉唯一后卫。
    const matching = reserves.find(({p,i}) => p.rosterOrigin==='rotation' ? rotationFits(rookie,i,positionsOf) : overlap(rookie,p));
    const fitsStarter = seats.some(({ p, i }) => i < 5 && overlap(rookie, p));
    // 有同位置的替补，允许有一定能力差的新秀来争养成席。没有同位置替补时门槛更严格。
    const reserve = matching || reserves.find(({p})=>p.rosterOrigin==='named');
    const reserveFloor = reserve ? Math.max(matching ? 68 : 72, overallOf(reserve.p.r) - (matching ? 7 : 5)) : Infinity;
    const chosen = starter && rating >= Math.max(75, overallOf(starter.p.r) + 2) ? starter
      : fitsStarter && rating >= reserveFloor ? reserve : null;
    if (!chosen) continue;
    const { p, i } = chosen;
    players[i] = { ...p, sourceId: rookie.id, faceId: rookie.faceId, personId: personIdOf(rookie),
      en: rookie.en, era: rookie.era, cn: playerName(rookie), pos: rookie.pos, altPos: rookie.altPos,
      r: { ...rookie.r }, stats: rookie.stats, traits: rookie.traits, num: rookie.num ?? p.num, realRookie: true,
    };
    break;
  }
}

/** 对手的八人名单：优先用真实球员；名字不在池子里的位置，从同位置的池子里补人 */
export function makeOpponent(team, pool, seed) {
  const r = rng(seed);
  // 已签补位合同只进指定席位，不能在其他球队/随机补位池重复抽到。
  const contracts = pool.filter(p => Number.isInteger(p.summerSeat) && p.summerTeam === team.id && !p.traded);
  if (contracts.length) pool = pool.filter(p => !contracts.includes(p));
  const names = (team.five || []).slice(0, 8);
  const base = (team.off + team.def) / 2;
  const usedPersons = new Set();
  const players = [];
  for (let i = 0; i < 8; i++) {
    // 同一个人不能占两个位置（不同时期版本也算同一个人）
    let found = namedOpponentCard(team, pool, names[i], usedPersons, personIdOf);
    const named = !!found;
    if (found) usedPersons.add(personIdOf(found));
    const slotPos = ROTATION_SEATS[i];
    // 名字对不上就按位置从池子里挑一个没用过的真人——别再叫「角色球员 N」
    if (!found) {
      const cands = pool.filter((p) => rotationFits(p, i, positionsOf) && isUsableOpponent(p) && !usedPersons.has(personIdOf(p)) && p.overall >= base - 12 && !p.edition?.estimated);
      const alt = cands.length ? cands[Math.floor(r() * cands.length)] : null;
      if (alt) { found = alt; usedPersons.add(personIdOf(alt)); }
    }
    const drift = i === 0 ? 0 : i < 5 ? -8 : -13;
    const jitter = () => (r() - 0.5) * 5;
    const dims = found
      ? { ...found.r }
      : {
          off: clamp(base + drift + jitter(), 45, 98),
          def: clamp(base + drift + jitter(), 45, 98),
          play: clamp(base + drift - 2 + jitter(), 40, 98),
          reb: clamp(base + drift - 1 + jitter(), 40, 98),
          phys: clamp(base + drift + jitter(), 45, 98),
          clutch: clamp(base + drift + (i === 0 ? 4 : 0) + jitter(), 40, 98),
        };
    players.push({
      id: 'o' + i, rosterOrigin: named ? 'named' : 'rotation',
      // 比赛用席位编号隔离同名对手，美术资源用原始球员编号。
      sourceId: found?.id, faceId: found?.faceId,
      personId: found ? personIdOf(found) : undefined,
      en: found?.en,
      era: found?.era,
      cn: found ? playerName(found) : `角色球员 ${i + 1}`,
      pos: found ? found.pos : slotPos, altPos: found?.altPos,
      r: dims, stats: found?.stats, traits: found?.traits,
      num: found ? found.num : 5 + i * 3,
      usage: i === 0 ? 1.55 : i < 5 ? 1 : 0.7,
    });
  }

  promoteOpponentRookie(players, pool);
  for (const p of contracts) {
    const i = p.summerSeat, old = players[i];
    if (i < 5 || !old || old.realRookie || names[i] || players.some(x => x.sourceId === p.id)) continue;
    players[i] = { ...old, sourceId:p.id, personId:personIdOf(p), en:p.en, cn:p.cn, faceId:p.faceId, num:p.num,
      pos:p.pos, altPos:p.altPos, era:p.era, r:{...p.r}, traits:p.traits, stats:p.stats, rosterOrigin:'contract' };
  }
  // 评级对齐：榜上写「防守 96」就该在场上打出 96，而不是首发平均 84。
  // 只调整攻防两维，其他维度保持球员本色。
  const starters = players.slice(0, 5);
  const avg = (k) => starters.reduce((s, p) => s + p.r[k], 0) / starters.length;
  const dOff = clamp(team.off - avg('off'), -12, 12);
  const dDef = clamp(team.def - avg('def'), -12, 12);
  for (let i = 0; i < players.length; i++) {
    const k = i < 5 ? 1 : 0.5;
    players[i].r.off = clamp(players[i].r.off + dOff * k, 40, 99);
    players[i].r.def = clamp(players[i].r.def + dDef * k, 40, 99);
  }

  return {
    name: team.name, abbr: team.abbr, color: team.color,
    off: team.off, def: team.def, pace: team.pace, style: team.style,
    players, star: players[0].cn,
    tactics: { off: styleToOffTactic(team.style), def: 'man' },
  };
}

function styleToOffTactic(style) {
  return ({ 快: 'fast', 投: 'three', 磨: 'balanced', 单: 'iso', 传: 'balanced' })[style] || 'balanced';
}

/* ---------------------------------------------------------------- 建局 */

export function createGame({ run, profile, opponent, home = false, seed = 1, plan = null, fatigue = 0 }) {
  // 临场、快模和直接调用引擎全部经过同一套伤停规则。
  // 季后赛不改存档里的首发，只换本场阵容并重新计算体系、默契和纸面实力。
  const rotation = injuryRotation(profile.starters, profile.bench);
  if (rotation.subs.length) {
    profile = run?.lineup && run?.roster
      ? teamProfile({ ...run, lineup: { ...run.lineup,
        starters: rotation.starters.map(p => p.id), bench: rotation.bench.map(p => p.id) } })
      : { ...profile, ...rotation };
  }
  const r = rng(seed);
  // 对手的隐藏赛前计划：同一场重开和快进都算出同一个，不消耗比赛随机数
  const oppPlan = opponentPlanFor(seed, opponent.style || '磨');
  const oppStart = opponentTacticsFor(oppPlan.id, 0, plan?.id || null);
  // 带伤上阵：能力按 82% 算（没人替的时候只能这样硬扛，不能满血）
  const dims = (p) => {
    if (!p.injury) return p.r;
    const out = {};
    for (const k of Object.keys(p.r)) out[k] = Math.round(p.r[k] * 0.82 * 10) / 10;
    return out;
  };
  const ours = (profile.starters || []).map((p) => ({
    id: p.id, ...(p.sourceId ? {sourceId:p.sourceId} : {}), personId: personIdOf(p), faceId: p.faceId, cn: playerName(p), pos: p.pos, altPos: p.altPos, r: dims(p), num: p.num, traits: p.traits, stats: p.stats, usage: 1, injured: !!p.injury, resting: isResting(p),
  }));
  const bench = (profile.bench || []).map((p) => ({
    id: p.id, ...(p.sourceId ? {sourceId:p.sourceId} : {}), personId: personIdOf(p), faceId: p.faceId, cn: playerName(p), pos: p.pos, altPos: p.altPos, r: dims(p), num: p.num, traits: p.traits, stats: p.stats, usage: 0.85, injured: !!p.injury, resting: isResting(p),
  }));

  const game = {
    seed,
    home,
    injurySubs: rotation.subs,
    ...(!isExpandedSeason(run) ? { assistFlow: { us:[], them:[] }, endDefenseFouls: {q:0,all:0,late:0} } : {}),
    q: 1,
    clock: 720,
    stage: 'playing', // playing | break | clutch | final
    score: { us: 0, them: 0 }, maxUsDeficit: 0,
    quarters: [],
    cur: { us: 0, them: 0 },
    timeouts: { us: 3, them: 3 },
    tactics: {
      us: { off: 'balanced', def: 'man' },
      them: { off: oppStart.off, def: oppStart.def },
    },
    momentum: 0,
    run: { us: 0, them: 0 },
    teamRating: {
      us: { off: profile.ratings.off, def: profile.ratings.def, pace: profile.pace, system: profile.system.id, chem: profile.chem },
      them: { off: opponent.off, def: opponent.def, pace: opponent.pace },
    },
    rosters: {
      us: [...ours, ...bench],
      them: opponent.players,
    },
    // 体系 / 默契 / 训练点只作用在球队层面，这里折算成对命中率的小幅加成。
    // 对手不享受这种加成：他们的实力就是他们球员的实力。
    bonus: { us: { off: 0, def: 0 }, them: { off: 0, def: 0 } },
    onCourt: {
      us: [...ours, ...bench].slice(0, 5).map((p) => p.id),
      them: opponent.players.slice(0, 5).map((p) => p.id),
    },
    state: {},
    box: {},
    log: [],
    oppName: opponent.name,
    oppAbbr: opponent.abbr,
    oppColor: opponent.color,
    oppStyle: opponent.style,
    clutchStarted: false,
    possession: { us: 0, them: 0 },
    posCount: 0,
    // 赛前部署（侦察页选的那一条）与「这一节主打谁」
    plan: plan || null,
    planMods: (plan && plan.mods) || {},
    oppPlanId: oppPlan.id,
    oppPlanName: oppPlan.name,
    oppPlanMods: oppPlan.mods || {},
    oppPlan,
    focus: null,
    matchup: null,
  };

  // 赛前喊话抽到的下一场加成（进攻 / 防守 / 节奏 / 默契），只作用在我们身上
  const tb = run ? teamBuff(run) : null;
  for (const side of ['us', 'them']) {
    for (const p of game.rosters[side]) {
      // 背靠背：全队开局带疲劳（只影响我们，对手是「养着的」传奇队）
      const start = side === 'us' ? 1 - (fatigue || 0) : 1;
      game.state[p.id] = {
        stamina: start,
        // 社媒发帖带来的球员手感（力挺 + / 批评 -），只作用在我们自己人身上
        form: clamp(0.5 + (r() - 0.5) * 0.5 + ((p.r.clutch || 70) - 70) / 220
          + (side === 'us' && run ? playerFormBuff(run, p.id) + ((tb && tb.form) || 0) : 0), 0, 1),
        hot: 0,
      };
      game.box[p.id] = {
        pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0,
        orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0, sec: 0,
        side,
      };
    }
  }

  // 体系 / 默契 / 训练点折算成对命中率的小幅加成；位置错位已经在个人评分里扣过了
  game.bonus.us = {
    // 主场加成：基础 +1.2，球市每级再 +0.6；赛前喊话再按抽到的类型给下一场加成
    off: (profile.bonus?.off || 0) + (home ? homeMarketBoost(run) : 0) + ((tb && tb.off) || 0),
    def: (profile.bonus?.def || 0) + ((tb && tb.def) || 0),
    // 体系其余维度：篮板、组织、关键、体能、默契、空间五外的三分倾向
    reb: profile.bonus?.reb || 0,
    play: profile.bonus?.play || 0,
    clutch: profile.bonus?.clutch || 0,
    phys: profile.bonus?.phys || 0,
    chem: profile.bonus?.chem || 0,
    three: profile.bonus?.three || 0,
  };
  game.bonus.them = { off: home ? 2.3 : 3.5, def: 0 };
  if (tb && tb.pace) game.teamRating.us.pace += tb.pace;

  // 赛前部署：只改这一场的球队加成，不进长期数值；节间可换部署，所以先记一份基线
  game.planBase = {
    usOff: game.bonus.us.off, usDef: game.bonus.us.def,
    themOff: game.bonus.them.off, themDef: game.bonus.them.def,
    usPace: game.teamRating.us.pace, themPace: game.teamRating.them.pace,
  };
  game.rotationStarters = ours.map(p => p.id);
  setCorePlan(game, run?.coreRotation);
  applyPlans(game);
  markFourthReserves(game, run);
  return game;
}

function addPlanEffect(game, plan, side) {
  const e = plan?.effect;
  if (!e) return;
  const other = side === 'us' ? 'them' : 'us';
  game.bonus[side].off += e[side]?.off || 0;
  game.bonus[side].def += e[side]?.def || 0;
  game.bonus[other].off += e[other]?.off || 0;
  game.bonus[other].def += e[other]?.def || 0;
  if (e.pace) {
    game.teamRating.us.pace += e.pace / 2;
    game.teamRating.them.pace += e.pace / 2;
  }
}

function applyPlans(game) {
  const b = game.planBase;
  if (!b) return;
  game.bonus.us.off = b.usOff; game.bonus.us.def = b.usDef;
  game.bonus.them.off = b.themOff; game.bonus.them.def = b.themDef;
  game.teamRating.us.pace = b.usPace; game.teamRating.them.pace = b.themPace;
  addPlanEffect(game, game.plan, 'us');
  addPlanEffect(game, game.oppPlan, 'them');
}

/** 节间/暂停换赛前部署：可传 null 取消当前部署；下一段比赛立刻生效 */
export function setGamePlan(game, plan) {
  game.plan = plan || null;
  game.planMods = (plan && plan.mods) || {};
  applyPlans(game);
  return game.plan;
}

/** 节间/暂停指定谁去防对面核心；只在该防守人仍在场时生效，换下去就失效 */
export function setMatchup(game, oppId, usId) {
  if (!oppId || !usId) { game.matchup = null; return null; }
  const opp = game.rosters.them.find((p) => p.id === oppId);
  const us = game.rosters.us.find((p) => p.id === usId);
  if (!opp || !us) return game.matchup || null;
  game.matchup = { oppId, usId };
  return game.matchup;
}

/* ---------------------------------------------------------------- 工具 */

function onCourtOf(game, side) {
  return game.onCourt[side]
    .map((id) => game.rosters[side].find((p) => p.id === id))
    .filter(Boolean);
}

function staminaAvg(game, side) {
  const list = onCourtOf(game, side);
  return list.reduce((s, p) => s + game.state[p.id].stamina, 0) / Math.max(1, list.length);
}

function defStrength(game, side) {
  const list = onCourtOf(game, side);
  return list.reduce((s, p) => s + p.r.def, 0) / Math.max(1, list.length);
}

function rebStrength(game, side) {
  const list = onCourtOf(game, side);
  return list.reduce((s, p) => s + p.r.reb, 0) / Math.max(1, list.length);
}

function usageWeights(game, side) {
  const list = onCourtOf(game, side);
  const base = list.map((p) => {
    const st = game.state[p.id];
    const iso = game.tactics[side].off === 'iso' ? (p.r.off / 60) : 1;
    // 「这一节主打谁」只是球权倾斜，不加命中——喂对了手热的人是赚，喂错了是亏
    const focus = side === 'us' && game.focus === p.id ? 1.35 : 1;
    // 关键两分钟：指定的那个人多拿球，但不整场无限开火
    const clutchFocus = side === 'us' && game.clutch && game.clutch.shooterId === p.id ? 1.6 : 1;
    const w = Math.pow(p.r.off / 60, 1.7) * profileOf(p).usage * (0.55 + p.r.play / 300) * (0.65 + st.form * 0.7) * (p.usage || 1) * iso * focus * clutchFocus;
    return Math.max(0.05, w);
  });
  const totalBase = base.reduce((a, b) => a + b, 0);
  if (!totalBase) return base;
  // 角色球权：先按角色乘权重，再单队归一化回原总球权，不让全队出手凭空变多
  let w = base.map((b, i) => b * attackRoleOf(list[i]).usage);
  // 单人软上限 30%：超出的部分分给其余人
  for (let pass = 0; pass < 4; pass++) {
    const total = w.reduce((a, b) => a + b, 0);
    const cap = total * 0.3;
    let excess = 0;
    const free = [];
    for (let i = 0; i < w.length; i++) {
      if (w[i] > cap) { excess += w[i] - cap; w[i] = cap; }
      else free.push(i);
    }
    if (excess <= 1e-9 || !free.length) break;
    const freeSum = free.reduce((a, i) => a + w[i], 0);
    if (freeSum <= 0) break;
    for (const i of free) w[i] += excess * (w[i] / freeSum);
  }
  const sumW = w.reduce((a, b) => a + b, 0) || totalBase;
  return w.map((x) => x * (totalBase / sumW));
}

/* 数据画像：出手/篮板/助攻/抢断/盖帽倾向按真实峰值数据走，
   罗德曼少得分多篮板、库里多三分、佩顿多抢断，数据单遮住名字能认人。 */
function profileOf(p) {
  const st = p.stats || {};
  return {
    usage: clamp((st.ppg || 18) / 24, 0.45, 1.35),
    reb: clamp((st.rpg || 6) / 7, 0.35, 2.4),
    ast: clamp((st.apg || 3) / 4, 0.3, 2.6),
    stl: st.spg ? clamp(st.spg / 1.4, 0.3, 2.2) : clamp((p.r.def - 60) / 25, 0.3, 1.6),
    blk: st.bpg ? clamp(st.bpg / 1.4, 0.3, 2.6) : clamp((p.r.def - 60) / 25, 0.3, 1.6),
  };
}
/* 化学反应：得分点+组织者+篮板手+防守者+射手齐全才顺；
   多个持球大核挤在一起反而互相抢球。 */
function chemistryAdj(list) {
  const has = (fn) => list.some(fn);
  let score = 0;
  if (has((p) => (p.stats?.ppg || 0) >= 24)) score++;
  if (has((p) => (p.stats?.apg || 0) >= 6)) score++;
  if (has((p) => (p.stats?.rpg || 0) >= 10)) score++;
  if (has((p) => p.r.def >= 92)) score++;
  if (has((p) => (p.traits || []).some((t) => /三分|射手/.test(t)))) score++;
  const ballDominant = list.filter((p) => (p.stats?.ppg || 0) >= 27 && (p.stats?.apg || 0) >= 5).length;
  return (score - 3) * 0.002 - Math.max(0, ballDominant - 2) * 0.006;
}
function sigUsed(game, p) { return game.sigCount?.[p.id] || 0; }
// 招牌技持续效果按总球权计时（posCount 每节清零，不能拿来算跨节持续）
const sigTick = (game) => (game.possession?.us || 0) + (game.possession?.them || 0);
function sigFire(game, p, cap = 2) {
  if (sigUsed(game, p) >= cap) return false;
  (game.sigCount ||= {})[p.id] = sigUsed(game, p) + 1;
  return true;
}

function weightedPick(r, list, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let x = r() * total;
  for (let i = 0; i < list.length; i++) {
    x -= weights[i];
    if (x <= 0) return list[i];
  }
  return list[list.length - 1];
}

export function clockText(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function isClutchTime(game) {
  return game.q >= 4 && game.clock <= 180 && Math.abs(game.score.us - game.score.them) <= 9;
}

/* ---------------------------------------------------------------- 单次球权 */

function simPossession(game, side, r, replay, tickClock) {
  const before = replay.beforeDefense || tacticSnapshot(game, side);
  const ev = simPossessionCore(game, side, r, replay, tickClock);
  if (ev) {
    chargeShotFoul(game, side, ev);
    recordTacticPossession(game, side, before);
    ev.seq = possessionSequence(game, side, ev);
  }
  return ev;
}

function simPossessionCore(game, side, r, replay, tickClock) {
  const other = side === 'us' ? 'them' : 'us';
  const off = onCourtOf(game, side);
  const def = onCourtOf(game, other);
  if (!off.length || !def.length) return null;

  const settled = replay.outlet?.mode === 'set';
  const tacOff = settled ? 'balanced' : game.tactics[side].off;
  const tacDef = game.tactics[other].def;
  const glass = glassPlan(game, side, off);
  const calls = replay.clockPress;
  const early = replay.outlet?.mode === 'run' || !!calls.liveBreak;
  const opening = ev => noteOpening(replay.outlet?.mode === 'run' ? { ...ev, runout: replay.outlet.from, text: '抢下后板推反击，' + ev.text }
    : settled ? { ...ev, setDefense:true, text:'退防已落位，转入阵地；'+ev.text } : ev, calls);
  const tacticMod = (MATRIX[tacOff] && MATRIX[tacOff][tacDef]) || 1;
  const pair = replay.clockPressPriority ? null : readPair(game, side, off);
  const offball = takeOffball(game, side, off, def, replay, pair);
  const zone = takeZone(game, side, off, def, replay, pair || offball, r);
  const pairEvent = pair ? {
    handlerId: pair.handler.id, partnerId: pair.partner.id, style: pair.style,
    label: `${pair.handler.cn} 与 ${pair.partner.cn} 挡拆 · ${pairStyleLabel(pair.style)}`,
  } : null;

  // 体能：体系 phys 只影响体力消耗速度（+2 = 少掉 2% 体力），不改单次命中
  const physFactor = (side) => 1 - clamp((game.bonus?.[side]?.phys || 0) * 0.01, -0.2, 0.2);
  const physOff = physFactor(side);
  const physDef = physFactor(other);
  for (const p of off) {
    const st = game.state[p.id];
    st.stamina = clamp(st.stamina - (0.0058 + (game.tactics[side].def === 'press' ? 0.0018 : 0)) * physOff, 0.45, 1);
    game.box[p.id].sec += 14;
  }
  for (const p of def) {
    const st = game.state[p.id];
    st.stamina = clamp(st.stamina - (0.0054 + (game.tactics[other].def === 'press' ? 0.0018 : 0)) * physDef, 0.45, 1);
    game.box[p.id].sec += 14;
  }

  const defAvg = defStrength(game, other);
  const stam = staminaAvg(game, side);

  // 组织/默契：少失误、多助攻、出手质量略好（体系效果的落点）
  const bPlay = game.bonus?.[side]?.play || 0;
  const bChem = game.bonus?.[side]?.chem || 0;
  const toProb = clamp(
    0.11 + pressureBonus(def, tacDef === 'press') + (tacDef === 'press' ? 0.034 : 0) - (tacOff === 'iso' ? 0.018 : 0) + (tacOff === 'fast' ? 0.016 : 0)
      - bPlay * 0.0015 - bChem * 0.0008
      + (pair ? clamp((82 - pair.handler.r.play) * 0.001, -0.018, 0.035) : 0),
    0.055, 0.19,
  );
  // 紧逼仅管后场推进，前板后二次组织绝不再收取一次长传风险。
  const press = calls.press;
  const turnover = (culprit, call = null, canUseDefSig = true, pressed = false, interceptor = null) => {
    game.box[culprit.id].to++;
    if (pressed && r() < (press.mode === 'long' ? .56 : .22))
      return { kind:'to',side,by:culprit.id,deadBall:true,text:'球传出边线，对手发界外球' };
    const stealer = interceptor || weightedPick(r, def, def.map((p) => Math.pow(p.r.def / 60, 2) * profileOf(p).stl));
    game.box[stealer.id].stl++;
    if (pressed) game.pressTransition = {side:other,q:game.q,pos:game.posCount+1,from:stealer.id};
    const stealSig = signatureOf(stealer);
    const gloveSig = canUseDefSig && STEAL_KEYS.has(stealSig?.key) && sigFire(game, stealer);
    // 蝙蝠侠领防抢断后直接推快攻：下一回合小幅加成（不再重复报招牌技）
    if (gloveSig && stealSig.key === 'pippen_lock') {
      (game.sigFastBuff ||= {})[other] = { amt: 0.03, until: sigTick(game) + 3 };
      game.momentum = clamp(game.momentum + (other === 'us' ? 0.3 : -0.3), -1, 1);
    }
    return { kind: 'to', side, by: culprit.id, stealerId: stealer.id, ...(call ? { pair: call } : {}), sig: gloveSig ? stealSig.name : null,
      text: gloveSig ? stealSig.line : `${culprit.cn} 失误，${stealer.cn} 抢断` };
  };
  if (r() < clamp(toProb + pressRisk(press) + (zone?.risk || 0), .035, .27)) {
    if (zone) {
      const loss=zoneTurnover(zone,r);
      return opening(markZone(turnover(loss.culprit,null,true,false,loss.stealer),zone,loss.stage));
    }
    const culprit = (press && off.find(p => p.id === press.handlerId)) || pair?.handler || offball?.passer || weightedPick(r, off, usageWeights(game, side));
    const ev = turnover(culprit, press ? null : pairEvent, true, !!press);
    if (offball) {
      ev.offball = {...offball.cast,route:'broken'};
      ev.text = offballText(offball,'broken') + ev.text;
    }
    return opening(ev);
  }
  const offballLook = offball && readOffball(offball,r);

  // 同一球权可连续摘板。每次投失摘板都推进比赛时钟；只有钟响才能以进攻板收尾。
  let putbackBy = null; // 摩西·马龙摘下前场板，下一投就是他的补篮
  let defenseSpent = false; // 同一球权的前板续投、干扰后封盖不能再扣第二次防守招牌
  for (let attemptNo = 1; ; attemptNo++) {
    if (attemptNo === 3) {
      // 前两次机会的随机流与旧规则一致；额外续攻使用本球权的独立流，不借下个球权的掷点。
      r = rng(hashStr(`offensive-rebound|${game.seed}|${game.q}|${game.posCount}|${side}`));
    }
    // 原有第一次前板快速补投保留；再抢下的球重新组织，可以被真实抢断，但不能无故丢球。
    if (attemptNo > 2) replay.lastWasPutback = !!putbackBy;
    if (attemptNo > 2 && !putbackBy && r() < toProb) {
      const ballHandler = off.find(p => p.id === replay.boards.at(-1).by);
      return turnover(ballHandler, null, !defenseSpent);
    }
    const clutch = isClutchTime(game);
    const pairShot = attemptNo === 1 ? pairEvent : null;
    const drawn = attemptNo === 1 ? offballLook : null;
    const z = attemptNo === 1 ? zone : null;
    // 有关键打法时保留指定终结分配；否则长传落点就是第一投的真实终结人。
    const pressFinish = attemptNo === 1 && !pairShot && !game.clutch && press?.mode === 'long'
      ? off.find(p => p.id === press.outletId) : null;
    const first = z?.fin || drawn?.first || pressFinish || (pairShot ? pair.partner
      : putbackBy && off.includes(putbackBy) ? putbackBy : weightedPick(r, off,
        early && attemptNo === 1 ? usageWeights(game, side).map((w, i) =>
          w * clamp((off[i].r.phys + off[i].r.off - 85) / 75, .45, 1.65)) : usageWeights(game, side)));
    // 点名挡拆有明确的持球手与终结人；前板续投也不是新的首攻，不再触发包夹。
    const trap = attemptNo === 1 && !pairShot && !drawn && !z && !early ? readTrap(game, side, off, def, first, r) : null;
    const outletPass = trap?.decision === 'pass';
    const shooter = outletPass ? off.find(p => p.id === trap.outletId) : first;
    const isPutback = shooter === putbackBy;
    putbackBy = null;
    const st = game.state[shooter.id];

    let threeBias = 0;
    if (game.teamRating[side]?.system === 'pace-space') threeBias += (game.bonus?.[side]?.three ?? 0.12);
    if (tacOff === 'three') threeBias += 0.32;
    if (tacOff === 'paint') threeBias -= 0.22;
    // 收缩护框：对面被迫在外线出手
    if (side === 'them') threeBias += game.planMods?.themThree || 0;
    if (side === 'us') threeBias += game.oppPlanMods?.themThree || 0;
    if ((game.wagUntil?.[side] || 0) > (game.posCount || 0)) threeBias += 0.10;
    if (attemptNo === 1 && replay.endDefense?.arc) threeBias -= .085;
    const threeProb = tacticalThreeTendency(baseThreeTendency(shooter), threeBias);
    const isThree = z ? z.three : drawn?.three != null ? drawn.three : pairShot ? pairShot.style === 'pop' : !isPutback && r() < threeProb;

    // 不改接球人的真实出手倾向。被放掉的内线若选择外弹投三分，落位、战报要一起跟出手走。
    if (outletPass && isThree && trap.lane === 'cut') trap.lane = 'space';
    const noteTrap = ev => {
      const shot = drawn ? { ...ev, offball:drawn.event, text:offballText(offball,drawn.event.route)+ev.text }
        : trap ? { ...ev, trap, text: trapPrefix(trap, off) + ev.text } : ev;
      return attemptNo === 1 ? opening(markZone(shot,z)) : shot;
    };
    const base = isThree ? 0.356 : 0.512;
    // 三分大队真的更会投三分：这让「收缩护框」对付射手队时变成赌博
    const sharp = side === 'them' && game.oppStyle === '投' && isThree ? 0.012 : 0;
    const skill = (shooter.r.off - 76) * 0.0024 + (isThree ? (shooter.r.play - 76) * 0.0008 : 0)
      + (game.bonus?.[side]?.off || 0) * 0.0026 + sharp + bPlay * 0.0006;
    // 防守加成换算成对手命中率的折扣。系数比进攻略低：这是进攻年代。
    // 指定对位：核心出手时多算一点主防人的防守；主防人被换下就回到全队平均防守
    let defValue = defAvg;
    if (side === 'them' && game.matchup?.oppId === shooter.id) {
      const md = def.find((p) => p.id === game.matchup.usId);
      if (md) defValue = defAvg * 0.4 + md.r.def * 0.6;
    }
    if (z) defValue = defAvg*.45 + z.cover.r.def*.55;
    const defAdj = (defValue - 76) * 0.0028 + (game.bonus?.[other]?.def || 0) * 0.0018;
    const fatigue = (1 - stam) * 0.1;
    const formAdj = (st.form - 0.5) * 0.08;
    const hotAdj = st.hot * 0.026;
    const clutchAdj = clutch ? (shooter.r.clutch - 78) * 0.0011 : 0;
    // 体系关键：只在最后两分钟生效
    const teamClutch = clutch ? (game.bonus?.[side]?.clutch || 0) * 0.0009 : 0;
    // 势头：连续得分的一方命中率略升，另一方略降（±1.2%）
    const momentumAdj = game.momentum * (side === 'us' ? 1 : -1) * 0.012;
    const offballQuality = drawn ? ({curl:.008, cut:.022, reset:-.042}[drawn.event.route]) : 0;
    let makeProb = base + offballQuality + skill - defAdj - fatigue + formAdj + hotAdj + clutchAdj + teamClutch + momentumAdj
      + (outletPass ? 0.025 : trap ? -0.035 : 0)
      - (attemptNo > 1 ? 0.02 : 0);
    if (attemptNo === 1) {
      if (calls.rush) makeProb -= press?.mode==='support' ? .113 : .085; // 后场双接再抢投，留给第一投的准备时间更少。
      if (pressFinish) makeProb += .068; // 穿过紧逼才兑现先到前场的机会。
      if (calls.liveBreak) makeProb += .043;
    }
    if (attemptNo === 1 && replay.endDefense?.arc) makeProb += isThree ? -.065 : .042;
    makeProb += chemistryAdj(off);
    const inside = z ? z.event.read==='big-up' : !isThree && (drawn?.event.route==='cut' || isPutback || pairShot?.style === 'roll' || tacOff === 'paint' || ['C', 'PF'].includes(shooter.pos));
    const contest = !defenseSpent && pickShotContest(game, side, z ? [z.cover] : def, shooter, isThree, inside);
    const defSig = contest && sigFire(game, contest.player, contest.cap) ? contest.sig : null;
    const contact = () => z ? {id:z.cover.id,role:'联防补位'} : shotContact(game,side,off,def,shooter,
      {contestId:defSig ? contest.player.id : null, trap, pair:pairShot, inside, attempt:attemptNo});
    if (defSig) { makeProb -= contest.cut; defenseSpent = true; }
    // 第三批·非出手型：三双引擎的团队加成、长传/飞猪的快攻加成、组织者喂球。
    // 助攻型同队叠加封顶：团队加成 + 单次喂球加成合计不超过 6 个百分点，
    // 且一个回合只报一个招牌技（pendingSig 在场时出手型不再叠触发）。
    let pendingSig = null;
    let sigAndOne = 0;
    const tick = sigTick(game);
    const teamBuff = game.sigTeamBuff?.[side];
    const buffAmt = teamBuff && tick < teamBuff.until ? teamBuff.amt : 0;
    if (buffAmt) makeProb += buffAmt;
    if (attemptNo === 1) {
      const fastBuff = game.sigFastBuff?.[side];
      if (fastBuff) { delete game.sigFastBuff[side]; if (tick <= fastBuff.until) makeProb += fastBuff.amt; }
      const fast = game.sigFast?.[side];
      if (fast) {
        delete game.sigFast[side];
        const fp = off.find((p) => p.id === fast.playerId);
        if (fp && (!pressFinish || fp.id===press.handlerId || fp===pressFinish) && (!trap || (fp === first && (outletPass || fast.key === 'barkley_coast'))) && tick <= fast.until && r() < 0.6 && sigFire(game, fp)) {
          makeProb += fast.key === 'barkley_coast' && shooter.id === fp.id ? 0.08 : 0.06;
          if (fast.key === 'barkley_coast') game.momentum = clamp(game.momentum + (side === 'us' ? 0.4 : -0.4), -1, 1);
          pendingSig = signatureOf(fp);
        }
      }
    }
    if (!pendingSig && !z) {
      const oscar = off.find((p) => signatureOf(p)?.key === 'oscar_engine');
      const ob = oscar && game.box[oscar.id];
      const oscarReady = ob && [ob.pts >= 15, ob.orb + ob.drb >= 6, ob.ast >= 6].filter(Boolean).length >= 2;
      // 包夹出球已经有确定的传球人，不能另让一个没碰球的人发动「喂球」招牌。
      const canFeed = p => p.id !== shooter.id && (!drawn || (drawn.event.route!=='reset' && p===offball.passer)) && (!pressFinish || p.id===press.handlerId) && (!trap || (outletPass && p.id === trap.coreId));
      const stockton = off.find(p => signatureOf(p)?.key === 'stockton_pnr' && canFeed(p));
      const nashMate = off.find(p => signatureOf(p)?.key === 'nash_wind' && canFeed(p));
      if (oscarReady && r() < 0.15 && sigFire(game, oscar)) {
        (game.sigTeamBuff ||= {})[side] = { amt: Math.min(0.015, buffAmt + 0.01), until: tick + 14 };
        makeProb += Math.max(0, 0.05 - buffAmt) * 0.3;
        pendingSig = signatureOf(oscar);
      } else if (stockton && tacOff === 'balanced' && r() < 0.1 && sigFire(game, stockton)) {
        makeProb += Math.max(0, 0.05 - buffAmt);
        pendingSig = signatureOf(stockton);
      } else if (nashMate && (tacOff === 'balanced' || tacOff === 'fast') && r() < 0.1 && sigFire(game, nashMate)) {
        makeProb += Math.max(0, 0.05 - buffAmt);
        pendingSig = signatureOf(nashMate);
      }
    }
    const sig = signatureOf(shooter);
    let sigFired = null;
    if (sig && !pendingSig && zoneShotSignature(z,sig.key)) {
      const late = game.q >= 4 && game.clock <= 24 && Math.abs(game.score.us - game.score.them) <= 3;
      const millerTime = game.q >= 4 && game.clock <= 60 && game.score[side] < game.score[other];
      if (sig.key === 'skyhook' && !isThree && r() < 0.25 && sigFire(game, shooter)) { makeProb += 0.10; sigFired = sig; }
      else if (sig.key === 'oneleg' && !isThree && (tacDef === 'press' || tacDef === 'double') && sigFire(game, shooter)) { makeProb += 0.09; sigFired = sig; }
      else if (sig.key === 'dreamshake' && !isThree && r() < 0.2 && sigFire(game, shooter)) { makeProb += 0.11; sigFired = sig; }
      else if (sig.key === 'deepthree' && isThree && r() < 0.18 && sigFire(game, shooter)) { makeProb += 0.07; sigFired = sig; }
      else if (sig.key === 'crossover' && tacOff === 'iso' && r() < 0.25 && sigFire(game, shooter)) { makeProb += 0.09 + (trap?.decision === 'hold' ? 0.035 : 0); sigFired = sig; }
      else if (sig.key === 'fadeaway' && late && sigFire(game, shooter, 1)) { makeProb += 0.14; sigFired = sig; }
      else if (sig.key === 'millertime' && isThree && millerTime && sigFire(game, shooter, 1)) { makeProb += 0.15; sigFired = sig; }
      else if (sig.key === 'bankshot' && !isThree && sigFire(game, shooter)) { makeProb += 0.03 - formAdj - momentumAdj; sigFired = sig; }
      else if (sig.key === 'kd_pullup' && trap?.decision === 'hold' && sigFire(game, shooter)) { makeProb += 0.115; sigFired = sig; }
      else if (sig.key === 'stepback' && isThree && r() < 0.22 && sigFire(game, shooter)) { makeProb += 0.08; sigFired = sig; }
      else if (sig.key === 'kyrie_layup' && !isThree && tacOff === 'fast' && sigFire(game, shooter)) { makeProb += 0.10; sigFired = sig; }
      else if (sig.key === 'eurostep' && !isThree && r() < 0.2 && sigFire(game, shooter)) { makeProb += 0.08; sigFired = sig; }
      else if (sig.key === 'tmac_streak' && st.hot >= 0.5 && sigFire(game, shooter)) { makeProb += 0.12; sigFired = sig; }
      else if (sig.key === 'carter_dunk' && !isThree && tacOff === 'fast' && sigFire(game, shooter)) { makeProb += 0.08; game.momentum = clamp(game.momentum + (side === 'us' ? 0.5 : -0.5), -1, 1); sigFired = sig; }
      else if (sig.key === 'yao_spin' && !isThree && tacOff === 'paint' && sigFire(game, shooter)) { makeProb += 0.09; sigFired = sig; }
      else if (sig.key === 'logo_shot' && isThree && r() < 0.12 && sigFire(game, shooter)) { makeProb += 0.11; sigFired = sig; }
      else if (sig.key === 'ray_three' && isThree && r() < 0.25 && sigFire(game, shooter)) { makeProb += 0.08; sigFired = sig; }
      else if (sig.key === 'kg_roar' && !isThree && r() < 0.15 && sigFire(game, shooter)) { makeProb += 0.06; game.momentum = clamp(game.momentum + (side === 'us' ? 0.5 : -0.5), -1, 1); sigFired = sig; }
      // 第三批·出手型：张伯伦/伯德/欧文是最贵一档，触发率比前两批低一档
      else if (sig.key === 'wilt_hundred' && !isThree && r() < 0.08 && sigFire(game, shooter)) { makeProb += 0.04; sigAndOne = 0.35; sigFired = sig; }
      else if (sig.key === 'bird_talk' && isThree && game.q >= 4 && game.score[side] <= game.score[other] && sigFire(game, shooter, 1)) { makeProb += 0.1; sigFired = sig; }
      else if (sig.key === 'west_logo' && late && sigFire(game, shooter, 1)) { makeProb += 0.13; sigFired = sig; }
      else if (sig.key === 'drj_glide' && !isThree && tacOff === 'fast' && r() < 0.15 && sigFire(game, shooter)) { makeProb += 0.08; sigAndOne = 0.25; game.momentum = clamp(game.momentum + (side === 'us' ? 0.5 : -0.5), -1, 1); sigFired = sig; }
      else if (sig.key === 'mailman_roll' && !isThree && (tacOff === 'balanced' || tacOff === 'paint') && r() < 0.1 && sigFire(game, shooter)) { makeProb += 0.05; sigFired = sig; }
      else if (sig.key === 'moses_putback' && isPutback && sigFire(game, shooter)) { makeProb += 0.1; sigFired = sig; }
      else if (sig.key === 'giannis_euro' && !isThree && tacOff === 'fast' && r() < 0.2 && sigFire(game, shooter)) { makeProb += 0.07; sigAndOne = 0.35; sigFired = sig; }
      else if (sig.key === 'nash_wind' && (tacOff === 'balanced' || tacOff === 'fast') && r() < 0.18 && sigFire(game, shooter)) { makeProb += 0.07; sigFired = sig; }
      else if (sig.key === 'isiah_smile' && !isThree && tacOff === 'iso' && r() < 0.22 && sigFire(game, shooter)) { makeProb += 0.07 + (trap?.decision === 'hold' ? 0.035 : 0); sigFired = sig; }
      else if (sig.key === 'mchale_fridge' && !isThree && (tacOff === 'paint' || tacOff === 'balanced') && r() < 0.2 && sigFire(game, shooter)) { makeProb += 0.08; sigFired = sig; }
      else if (sig.key === 'ewing_mid' && !isThree && r() < 0.18 && sigFire(game, shooter)) { makeProb += 0.07; sigFired = sig; }
      else if (sig.key === 'cp3_mismatch' && !isThree && tacOff === 'balanced' && r() < (tacDef === 'switch' ? 0.35 : 0.06) && sigFire(game, shooter)) { makeProb += 0.09; sigFired = sig; }
      // 第四批·出手型：强度对齐前三批中位（约 +0.04~0.07），绝杀型限 1 次；
      // 触发用回合计数门控，不额外消耗比赛随机流，避免扰动既有种子平衡
      else if (sig.key === 'gervin_roll' && !isThree && sigTick(game) % 6 === 0 && sigFire(game, shooter)) { makeProb += 0.06; sigFired = sig; }
      else if (sig.key === 'nique_dunk' && !isThree && tacOff === 'fast' && sigFire(game, shooter)) { makeProb += 0.08; game.momentum = clamp(game.momentum + (side === 'us' ? 0.3 : -0.3), -1, 1); sigFired = sig; }
      else if (sig.key === 'drexler_glide' && !isThree && tacOff === 'fast' && sigTick(game) % 5 === 0 && sigFire(game, shooter)) { makeProb += 0.06; sigFired = sig; }
      else if (sig.key === 'pierce_truth' && game.clock <= 120 && game.q >= 4 && Math.abs(game.score.us - game.score.them) <= 6 && sigFire(game, shooter, 1)) { makeProb += 0.08; sigFired = sig; }
      else if (sig.key === 'westbrook_rush' && !isThree && tacOff === 'fast' && sigTick(game) % 5 === 1 && sigFire(game, shooter)) { makeProb += 0.06; sigAndOne = 0.2; sigFired = sig; }
      else if (sig.key === 'tatum_pullup' && sigTick(game) % 10 === 0 && sigFire(game, shooter)) { makeProb += 0.05; sigFired = sig; }
      else if (sig.key === 'butler_hard' && game.q >= 4 && sigFire(game, shooter, 1)) { makeProb += 0.05; sigFired = sig; }
      else if (sig.key === 'sga_snake' && !isThree && (tacOff === 'iso' || tacOff === 'balanced') && sigTick(game) % 6 === 1 && sigFire(game, shooter)) { makeProb += 0.06; sigAndOne = 0.2; sigFired = sig; }
      else if (sig.key === 'embiid_post' && !isThree && tacOff === 'paint' && sigTick(game) % 5 === 2 && sigFire(game, shooter)) { makeProb += 0.06; sigAndOne = 0.25; sigFired = sig; }
      else if (sig.key === 'ad_lob' && !isThree && (isPutback || sigTick(game) % 10 === 0) && sigFire(game, shooter)) { makeProb += 0.07; sigFired = sig; }
    }
    makeProb = clamp(makeProb * Math.pow(tacticMod, 0.55), 0.16, 0.82);

    // 关键两分钟：选的打法要对着对面的防守才有效
    if (clutch && side === 'us' && game.clutch?.play) {
      const plan = CLUTCH_PLAY_BY_ID[game.clutch.play];
      const mod = plan?.mods?.[tacDef] ?? 1;
      makeProb = clamp(makeProb * mod, 0.12, 0.82);
    }

    if (r() < makeProb) {
      game.box[shooter.id].fga++;
      if (isThree) game.box[shooter.id].tpa++;
      const pts = isThree ? 3 : 2;
      // 命中之后只有「and-1」这一种罚球，几率小；「2+2」的四分打基本不存在
      const powerSig = (!z || inside) && ['powerdunk','wade_step'].includes(signatureOf(shooter)?.key) && !isThree && r() < 0.3 && sigFire(game, shooter);
      const andOne = !isThree && r() < (powerSig ? 0.5 : sigAndOne || 0.06);
      game.box[shooter.id].fgm++;
      if (isThree) game.box[shooter.id].tpm++;
      game.score[side] += pts;
      game.cur[side] += pts;
      game.box[shooter.id].pts += pts;
      st.hot = clamp(st.hot + 0.25, -1, 1);
      game.state[shooter.id].form = clamp(st.form + 0.02, 0, 1);

      let text = sigFired ? sigFired.line : pendingSig ? `${pendingSig.line}，${shooter.cn} 把球放进` : powerSig ? signatureOf(shooter).line : `${shooter.cn} ${isThree ? '三分命中' : '拿下两分'}`;
      let passerId = null; let passSigName = null;
      const assistChance = clamp(0.58 + bPlay * 0.008 + bChem * 0.004, 0.35, 0.85);
      if (z) {
        const passer=z.dish ? z.hub : z.entry;
        passerId=passer.id;
        game.box[passerId].ast++;
        text += '（'+passer.cn+' 助攻）';
        const key=signatureOf(passer)?.key;
        if (!sigFired && !powerSig && !defSig && (key==='magic_pass' || (key==='jokic_hub' && z.dish)) && sigFire(game,passer)) passSigName=signatureOf(passer).name;
      } else if (drawn) {
        // 回传后由发起人持球重打，不给最后一次安全回传记助攻。
        if (drawn.event.route !== 'reset') {
          passerId = offball.passer.id;
          game.box[passerId].ast++;
          text += '（'+offball.passer.cn+' 助攻）';
        }
      } else if (outletPass) {
        passerId = trap.coreId;
        game.box[passerId].ast++;
        const passSig = signatureOf(first);
        if (!pendingSig && ['magic_pass','jokic_hub'].includes(passSig?.key) && sigFire(game, first)) passSigName = passSig.name;
        text += `（${first.cn} 助攻）`;
      } else if (pairShot) {
        passerId = pairShot.handlerId;
        game.box[passerId].ast++;
        text += `（${pair.handler.cn} 助攻）`;
      } else if (pressFinish) {
        passerId = press.handlerId;
        game.box[passerId].ast++;
        text += '（' + press.handlerName + ' 助攻）';
      } else if (!trap && r() < assistChance) {
        const others = off.filter((p) => p.id !== shooter.id);
        if (others.length) {
          const passer = weightedPick(r, others, others.map((p) => Math.max(1, p.r.play - 55) * profileOf(p).ast));
          game.box[passer.id].ast++;
          const passSig = !pendingSig && ['magic_pass','jokic_hub'].includes(signatureOf(passer)?.key) && sigFire(game, passer);
          if (passSig) passSigName = signatureOf(passer).name;
          text = passSig ? signatureOf(passer).line : text + `（${passer.cn} 助攻）`;
          passerId = passer.id;
        }
      }
      if (andOne) {
        game.box[shooter.id].fta += 1;
        let made = 0;
        if (r() < ftRateOf(shooter)) made = 1;
        game.box[shooter.id].ftm += made;
        game.box[shooter.id].pts += made;
        game.score[side] += made;
        game.cur[side] += made;
        text += '，加罚';
      }
      if (isThree) st.hot = clamp(st.hot + 0.2, -1, 1);
      const attackSig = pendingSig?.name || passSigName || (sigFired || (powerSig ? signatureOf(shooter) : null))?.name;
      if (!attackSig && defSig) text += `（迎着${contest.player.cn}的干扰投进）`;
      return noteTrap({ kind: 'make', side, pts, andOne, ...(andOne ? { contact: contact() } : {}), by: shooter.id, passerId, ...(pairShot ? { pair: pairShot } : {}),
        sig: attackSig || defSig?.name || null, ...(!attackSig && defSig ? { sigDefender: contest.player.id } : {}), text });
    }

    game.state[shooter.id].form = clamp(st.form - 0.008, 0, 1);
    st.hot = clamp(st.hot - 0.18, -1, 1);

    // 投失也可能被犯规：两次罚球（这是真实比赛罚球的主要来源）
    if (!isThree && r() < 0.14) {
      game.box[shooter.id].fta += 2;
      let made = 0;
      for (let k = 0; k < 2; k++) if (r() < ftRateOf(shooter)) made++;
      game.box[shooter.id].ftm += made;
      game.box[shooter.id].pts += made;
      game.score[side] += made;
      game.cur[side] += made;
      const ftSig = sigFired || pendingSig;
      return noteTrap({ kind: 'ft', side, pts: made, by: shooter.id, contact:contact(), ...(pairShot ? { pair: pairShot } : {}), sig: ftSig?.name || defSig?.name || null,
        ...(!ftSig && defSig ? { sigDefender: contest.player.id } : {}),
        text: `${ftSig ? ftSig.line + '，' : ''}${shooter.cn} 投篮被犯规，两罚 ${made === 2 ? '全中' : made === 1 ? '一中' : '不中'}` });
    }

    // 真正投失才算出手；上面的投篮犯规两罚不占 FGA。
    game.box[shooter.id].fga++;
    if (isThree) game.box[shooter.id].tpa++;

    // 篮板：体系篮板加成影响前场篮板概率（我方 +，对面 -）
    if (glass) (game.glassUsed ||= {})[side] = true; // 只有带着这项布置真实拼过板才进战报。
    const bReb = (game.bonus?.[side]?.reb || 0) - (game.bonus?.[other]?.reb || 0);
    const orbProb = clamp(0.26 + (rebStrength(game, side) - rebStrength(game, other)) * 0.004 + bReb * 0.005, 0.12, 0.42);
    let board = null;
    if (r() < glassReboundChance(orbProb, glass)) {
      const active = glass ? off.filter(p => glass.weights[p.id] !== 0) : off;
      const rebounder = weightedPick(r, active, active.map((p) => p.r.reb * profileOf(p).reb * (glass?.weights[p.id] ?? 1)));
      // 连续前板后，内线在篮下抢回的球可就地补篮，不凭空交给未接球的外线射手。
      if ((attemptNo >= 2 && inside && ['PF','C'].includes(rebounder.pos))
        || (['moses_putback','ad_lob'].includes(signatureOf(rebounder)?.key) && sigUsed(game, rebounder) < 2)) putbackBy = rebounder;
      board = { kind: 'orb', side, by: rebounder.id, shotBy: shooter.id, attempt: isThree ? 3 : 2,
        ...(defSig ? { sig: defSig.name, sigDefender: contest.player.id } : {}),
        text: `${shooter.cn} 投失，${rebounder.cn} 摘下前场篮板` };
    } else {
      const saver = off.find((p) => signatureOf(p)?.key === 'save' && glass?.weights[p.id] !== 0);
      if (saver && attemptNo === 1 && r() < 0.12 && sigFire(game, saver)) {
        board = { kind: 'orb', side, by: saver.id, shotBy: shooter.id, attempt: isThree ? 3 : 2, sig: '平行救球',
          text: signatureOf(saver).line };
      }
    }
    if (board) {
      game.box[board.by].orb++;
      const clock = tickClock(true);
      board = noteTrap({ ...board, ...(pairShot ? { pair: pairShot } : {}), clock });
      replay.boards.push(board);
      if (clock <= 0) return board;
      continue;
    }
    const rebounder = weightedPick(r, def, def.map((p) => p.r.reb * profileOf(p).reb));
    game.box[rebounder.id].drb++;
    afterDefensiveBoard(game, side, glass, rebounder, attemptNo);
    const rebKey = signatureOf(rebounder)?.key;
    if ((rebKey === 'barkley_coast' || rebKey === 'kidd_outlet') && sigUsed(game, rebounder) < 2) {
      (game.sigFast ||= {})[other] = { key: rebKey, playerId: rebounder.id, until: sigTick(game) + 3 };
    }
    let text = defSig ? `${defSig.line}，${shooter.cn} 出手不中` : (sigFired || pendingSig) ? `${(sigFired || pendingSig).line}，可惜没进，${rebounder.cn} 保护篮板` : `${shooter.cn} ${isThree ? '三分不中' : '投篮不中'}，${rebounder.cn} 保护篮板`;
    let blocker = null, blockSig = null;
    const closeDef = z ? [z.cover] : def;
    const admiral = closeDef.some((p) => signatureOf(p)?.key === 'admiral_block');
    if (!isThree && sigFired?.key !== 'skyhook' && r() < (admiral && ['C', 'PF'].includes(shooter.pos) ? 0.3 : 0.22)) {
      blocker = weightedPick(r, closeDef, closeDef.map((p) => Math.pow(p.r.def / 60, 2) * profileOf(p).blk));
      game.box[blocker.id].blk++;
      const wag = !defenseSpent && ['fingerwag','bigben','chase_block','admiral_block','howard_beast','wemby_block'].includes(signatureOf(blocker)?.key) && sigFire(game, blocker);
      if (wag && !['admiral_block','wemby_block'].includes(signatureOf(blocker).key)) (game.wagUntil ||= {})[side] = (game.posCount || 0) + 3;
      if (wag) blockSig = signatureOf(blocker);
      text = blockSig ? blockSig.line : `${shooter.cn} 出手被 ${blocker.cn} 盖掉`;
    }
    return noteTrap({
      kind: 'miss', side, attempt: isThree ? 3 : 2, by: shooter.id, rebounder: rebounder.id, text, ...(pairShot ? { pair: pairShot } : {}),
      blocked: !!blocker, blocker: blocker ? blocker.id : null, blockerName: blocker ? blocker.cn : '',
      sig: blockSig?.name || defSig?.name || sigFired?.name || pendingSig?.name || null,
      sigDefender: blockSig ? blocker.id : defSig ? contest.player.id : null,
    });
  }
}

/**
 * 一个回合的 5v5 走位脚本：只依赖本场种子和当前回合，不消耗比赛结果用的随机数。
 * 画面按它演传球、挡拆、空切，快速模拟仍直接跳过。
 */
function possessionSequence(game, side, ev) {
  if (!ev || !ev.by) return null;
  const off = onCourtOf(game, side);
  if (!off.length) return null;
  const other = side === 'us' ? 'them' : 'us';
  const byId = (id) => off.find((p) => p.id === id);
  const shooter = byId(ev.by) || off[0];
  const n = hashStr(`${game.seed}|${game.q}|${Math.round(game.clock * 10)}|${side}|${ev.kind}|${ev.by}|${game.possession.us}-${game.possession.them}`);
  const rr = rng(n);
  const byPlay = off.slice().sort((a, b) => b.r.play - a.r.play);
  const offTactic = ev.runout ? 'fast' : ev.setDefense ? 'balanced' : game.tactics[side]?.off || 'balanced';
  const defTactic = game.tactics[other]?.def || 'man';
  let handler = (offTactic === 'iso' ? shooter : byPlay[0]) || shooter;
  if (!handler) handler = shooter;
  const steps = [];
  const add = (type, extra = {}) => { if (steps.length < 5) steps.push({ type, ...extra }); };
  const others = off.filter((p) => p.id !== shooter.id && p.id !== handler.id);
  const relay = others.find((p) => positionsOf(p).some((x) => x === 'SG' || x === 'SF')) || others[0] || null;
  const big = off.find((p) => p.id !== shooter.id && positionsOf(p).some((x) => x === 'C' || x === 'PF'));
  const wing = off.find((p) => p.id !== shooter.id && p.id !== handler.id && positionsOf(p).some((x) => x === 'SG' || x === 'SF'));
  const meta = { side, handler: handler.id, shooter: shooter.id, off: offTactic, def: defTactic };

  if (ev.zoneRead) return zoneSequence(ev,meta,rr()<.5?-1:1);
  if (ev.offball) return offballSequence(ev,meta,rr()<.5?-1:1);
  if (ev.pressBreak && !ev.pair && !ev.trap) {
    const p=ev.pressBreak, steps=[], finish=ev.shotBy||ev.by;
    if (ev.kind !== 'to') {
      steps.push({type:'pass',from:p.handlerId,to:p.outletId});
      let from=p.outletId;
      if (ev.passerId && ev.passerId!==from && !(ev.passerId===p.handlerId && finish===p.outletId)) {
        steps.push({type:'pass',from,to:ev.passerId});from=ev.passerId;
      }
      if (from !== finish) steps.push({type:'pass',from,to:finish});
      steps.push({type:'shot',by:finish,pts:ev.attempt || (ev.kind==='make'?ev.pts:2),made:ev.kind==='make',ft:ev.kind==='ft',block:!!ev.blocked});
    } else steps.push({type:'to',by:ev.by});
    return {...meta,handler:p.handlerId,shooter:finish,off:p.mode==='long'?'fast':'balanced',steps,pressBreak:p,...(ev.deadBall?{deadBall:true}:{})};
  }
  if (ev.trap) {
    const t = ev.trap, by = ev.shotBy || ev.by;
    return { ...meta, def: 'double', handler: t.coreId, shooter: by, trap: t, flank: rr() < 0.5 ? -1 : 1,
      play: t.decision === 'pass' ? 'trap_outlet' : 'trap_hold',
      steps: [
        ...(t.decision === 'pass' ? [{ type: 'pass', from: t.coreId, to: t.outletId }] : []),
        { type: 'shot', by, pts: ev.attempt || (ev.kind === 'make' ? ev.pts : 2), made: ev.kind === 'make', ft: ev.kind === 'ft', block: !!ev.blocked },
      ] };
  }
  if (ev.pair) {
    const { handlerId, partnerId, style } = ev.pair;
    const pairMeta = { ...meta, handler: handlerId, pair: ev.pair };
    const screen = { type: 'screen', by: partnerId, for: handlerId };
    if (ev.kind === 'to') return { ...pairMeta, steps: [screen, { type: 'to', by: handlerId }] };
    return { ...pairMeta, flank: rr() < 0.5 ? -1 : 1, play: style === 'pop' ? 'called_pop' : 'called_roll', steps: [
      screen, { type: 'pass', from: handlerId, to: partnerId },
      { type: 'shot', by: partnerId, pts: ev.attempt || (style === 'pop' ? 3 : 2), made: ev.kind === 'make', ft: ev.kind === 'ft', block: !!ev.blocked },
    ] };
  }
  if (ev.kind === 'to') {
    if (shooter.id !== handler.id) add('pass', { from: handler.id, to: shooter.id });
    add('to', { by: ev.by });
    return { ...meta, steps };
  }

  // 先让无球的人动起来：不同进攻战术的无球起手式不一样。
  if (offTactic === 'fast') {
    add('run', { by: handler.id });
    if (wing && wing.id !== handler.id) add('run', { by: wing.id });
  } else if (offTactic === 'iso') {
    add('clear', { by: shooter.id });
    if (wing) add('cut', { by: wing.id, weak: true });
  } else if (offTactic === 'three') {
    add('screen', { by: big ? big.id : (relay ? relay.id : handler.id), for: shooter.id });
    if (wing) add('cut', { by: wing.id, weak: true });
  } else if (offTactic === 'paint') {
    add('screen', { by: big ? big.id : (relay ? relay.id : handler.id), for: shooter.id });
    if (relay) add('cut', { by: relay.id });
  } else if (wing) {
    // 内外结合：无球空切 + 内线提上掩护，球不一定马上到出手人手里。
    add('cut', { by: wing.id, weak: true });
    if (big && big.id !== handler.id && big.id !== shooter.id) {
      add('screen', { by: big.id, for: shooter.id });
    }
  } else if (big) {
    add('screen', { by: big.id, for: shooter.id });
  }

  if (shooter.id !== handler.id) {
    if (relay && relay.id !== shooter.id && rr() < 0.62) {
      add('pass', { from: handler.id, to: relay.id });
      add('pass', { from: relay.id, to: shooter.id });
    } else {
      add('pass', { from: handler.id, to: shooter.id });
    }
  } else if (offTactic === 'paint' || offTactic === 'fast') {
    add('drive', { by: shooter.id });
  } else if (offTactic === 'balanced' && relay && rr() < 0.45) {
    add('pass', { from: shooter.id, to: relay.id });
  }
  steps.length = Math.min(steps.length, 5);
  steps.push({
    type: 'shot',
    by: shooter.id,
    pts: ev.pts || ev.attempt || 2,
    made: ev.kind === 'make',
    kind: ev.kind,
    block: !!ev.blocked || /盖掉/.test(ev.text || ''),
    ft: ev.kind === 'ft',
  });
  // 使用转播专用随机数，不改变出手、比分和胜负。
  const variant = Math.floor(rr() * 6);
  const flank = rr() < 0.5 ? -1 : 1;
  const playPool = {
    balanced: ['spain', 'elevator', 'ucla', 'fake_dho', 'stagger', 'flex', 'handoff', 'highlow', 'zip', 'flare', 'give', 'twist', 'blob', 'slob', 'ato_quick', 'overload', 'floppy', 'zoom', 'weave', 'double_screen', 'counter_curl', 'ram', 'short_roll', 'early'],
    three: ['elevator', 'hammer', 'stagger', 'ucla', 'handoff', 'highlow', 'flare', 'zip', 'fake_dho', 'give', 'floppy', 'weave', 'zoom', 'overload', 'double_screen', 'counter_curl', 'slob', 'early'],
    paint: ['spain', 'highlow', 'hammer', 'backdoor', 'drag', 'slip', 'handoff', 'ucla', 'twist', 'slob', 'short_roll', 'ram', 'double_screen', 'overload', 'ato_quick', 'weave', 'counter_curl'],
    fast: ['drag', 'alley', 'hammer', 'flex', 'backdoor', 'handoff', 'zip', 'give', 'slip', 'early', 'ato_quick', 'ram', 'short_roll', 'weave', 'overload', 'blob'],
    iso: ['iso', 'fake_dho', 'backdoor', 'handoff', 'flare', 'slip', 'give', 'zoom', 'counter_curl', 'early', 'short_roll', 'ato_quick', 'weave', 'overload'],
  }[offTactic] || ['spain', 'ucla', 'fake_dho', 'handoff', 'give'];
  let play = playPool[Math.floor(rr() * playPool.length)];
  if (game.lastPlay === play && playPool.length > 1) {
    play = playPool[(playPool.indexOf(play) + 1) % playPool.length];
  }
  game.lastPlay = play;
  return { ...meta, steps, variant, flank, play };
}

/* ---------------------------------------------------------------- 推进 */

export function simulate(game, { stopAtClutch = true, stopAtFoul = false, stopAtSideline = false, untilClock = null, maxPossessions = Infinity } = {}) {
  const events = [];
  const courtEvents = [];
  game.courtEvents = courtEvents;
  if (game.stage === 'foul' || game.stage === 'sideline') return events; // 决策期间反复按键不多走一球或重播旧球。
  const onCourtNow = () => ({ us: [...game.onCourt.us], them: [...game.onCourt.them] });
  const emit = (ev) => {
    if (ev) { ev.clock ??= game.clock; ev.q = game.q; ev.onCourt ||= onCourtNow(); events.push(ev); }
  };
  const pace = (game.teamRating.us.pace + game.teamRating.them.pace) / 2;
  const secPer = 2880 / (pace * 2);
  let guard = 0;

  while (game.clock > 0 && guard++ < 500) {
    if (untilClock !== null && game.clock <= untilClock) break;
    if (stopAtSideline && beginSideline(game)) return events;
    // 球权的基础随机流按同一基准时间/比分取样。第二个前板以后的额外攻段各自取样，
    // 它真得的分和真花的秒都保留，但不重抽其后所有本无关的球权。战术/追分判断始终用场上真值。
    const extra = game._renewalRngOffset;
    const drawScoreKey = game.score.us * 31 + game.score.them * 17 - (extra?.scoreKey || 0);
    const drawClock = game.clock + (extra?.q === game.q ? extra.seconds : 0);
    const r = rng((game.seed ^ (game.q * 7919) ^ drawScoreKey
      ^ Math.round(drawClock * 7) ^ ((game.posCount || 0) * 104729)) >>> 0);
    applyCoreWindow(game, substitute);
    const practice = startPracticeCapture(game, game.possession.us <= game.possession.them);
    const side = nextSide(game);
    countCorePossession(game, side);
    // The common foul, its shots and any same-side continuation remain one possession.
    const beforeDefense = game.lastDefensePlan && side === 'them' && game.q>=4 && game.clock<=8
      ? tacticSnapshot(game,side) : null;
    const originalScore = game.score[side];
    const endDefense = readLastDefense(game,side,substitute);
    const openingFoul = endDefense?.ev;
    if (openingFoul && endDefense.continues) {
      emit(openingFoul); courtEvents.push(openingFoul);
    }
    const terminal = openingFoul && !endDefense.continues;
    const playingFive = onCourtNow();
    const beforeShot = game.score[side];
    observeDeficit(game);
    const clockPress = takeClockPress(game,side,side === 'us' && game.pressResponse && game.tactics.them.def === 'press' ? onCourtOf(game,side) : []);
    const replay = { boards: [], outlet: takeGlassOutlet(game, side), clockPress, clockPressPriority:clockPress.priority, endDefense, beforeDefense };
    const beforeClock = game.clock;
    const other = side === 'us' ? 'them' : 'us';
    // 卡片写的是节奏倍率，而非耗时倍率；主动抢三分不能把对手的出手时间一并缩短。
    const tempoMod = (replay.outlet?.mode === 'run' ? .63 : replay.outlet?.mode === 'set' ? 1 : OFF_TEMPO[game.tactics[side]?.off] || 1)
      * (DEF_TEMPO[game.tactics[other]?.def] || 1) / (side === 'us' ? game.clutch?.tempo || 1 : 1);
    const entryTempo = pressTempo(clockPress);
    let remaining = beforeClock;
    const tickClock = (board = false) => {
      // secPer 是整个球权（含一次快速补投）的平均时间，不是每次投篮的用时。
      // 沿用原第一波进攻的随机判定与总时长。首次前板的时刻只在此总时长内单独分配，
      // 不提前消耗决定下一投的随机数；反复摘板续攻才另开最多14秒的钟。
      if (clockPress.rush) {
        remaining = rushElapsed(game,replay.boards.length,beforeClock,remaining,board,replay.lastWasPutback);
        game.clock = remaining;
        return remaining;
      }
      if (board && replay.boards.length === 0) {
        const tempoSec = secPer * tempoMod * entryTempo;
        const early = Math.min(beforeClock, 24, tempoSec * 0.82);
        const late = Math.min(beforeClock, 24, tempoSec * 1.18);
        const rr = rng((game.seed ^ (game.q * 31337) ^ ((game.posCount + 1) * 104723)) >>> 0);
        // 接近节末须提前出手；不足0.3秒时只留一次即时终结，不虚构接球后再投。
        const used = beforeClock <= 0.3 ? beforeClock : Math.max(late - 14, early * (0.6 + rr() * 0.3));
        remaining = Math.max(0, beforeClock - used);
        if (remaining === 0) game.clock = 0;
        return remaining;
      }
      if (replay.boards.length <= 1) {
        const target = Math.min(24, secPer * (0.82 + r() * 0.36) * tempoMod * entryTempo);
        const end = Math.max(0, beforeClock - target, replay.boards.length ? remaining - 14 : 0);
        if (board && replay.boards.length === 1 && end > 0) {
          // 两次前板意味着这一攻有多次短补投。把本球权剩余的时长留给这些尝试，
          // 而不是每多记一次真实出手就又扣掉一整个常规进攻。若第二板已在节末则不能续。
          replay.budgetEnd = end;
          remaining = Math.max(0, remaining - Math.min(14, Math.max(0.3, (remaining - end) / 2)));
        } else remaining = end;
      } else {
        // 就地补篮至少一个动作，重新传出组织至少包含出球与终结；特别长的篮板争抢可超出原预算。
        const minAction = replay.lastWasPutback ? 1 : 3;
        const left = Math.max(0, remaining - replay.budgetEnd);
        const seconds = Math.min(14, Math.max(minAction, board ? left / 2 : left));
        remaining = Math.max(0, remaining - seconds);
      }
      game.clock = remaining;
      return remaining;
    };
    const ev = terminal ? openingFoul : simPossession(game, side, r, replay, tickClock);
    if (terminal) recordTacticPossession(game,side,beforeDefense);
    if (!ev) break;
    if (stopAtSideline && side === 'us' && game.tactics.them.def === 'press') game.seenPressQ = game.q;
    if (!terminal && ev.kind !== 'orb') tickClock(); // 抢到前板时已走钟；若正好节末，不再出手。
    if (!terminal) trackDefensiveFoul(game,ev,game.clock);
    if (endDefense) {
      const first = openingFoul || replay.boards[0] || ev;
      annotateLastDefense(first,endDefense);
      (game.lastDefenseRecap ||= []).push({q:game.q,clock:first.clock ?? game.clock,text:first.text});
    }
    if (replay.budgetEnd != null) {
      const ext = game._renewalRngOffset ||= { scoreKey: 0, q: game.q, seconds: 0 };
      if (ext.q !== game.q) { ext.q = game.q; ext.seconds = 0; }
      ext.scoreKey += (game.score[side] - beforeShot) * (side === 'us' ? 31 : 17);
      ext.seconds += Math.max(0, replay.budgetEnd - game.clock);
    }
    observeDeficit(game);
    ev.onCourt ||= playingFive; // 真实参赛十人，结算完两本账才允许替换。
    // 若点名的第一投投失后抢到前板，记原投，不能把后续补篮算作无球战术得分。
    const drawnEvent = ev.offball ? ev : replay.boards.find(b=>b.offball);
    if (drawnEvent) game.lastOffball = { text:drawnEvent.text, q:game.q, clock:drawnEvent.clock ?? game.clock };
    const zoneEvent = ev.zoneRead ? ev : replay.boards.find(b=>b.zoneRead);
    if (zoneEvent) game.lastZoneRead = {text:zoneEvent.text,q:game.q,clock:zoneEvent.clock ?? game.clock};
    const pointsThisPossession = game.score[side] - beforeShot;
    recordFivePossession(game, playingFive.us, side, game.score[side] - originalScore);
    recordAssist(game.assistFlow, ev);
    recordGlass(game, side, replay.boards.length + (openingFoul?.offensiveBoard ? 1 : 0), pointsThisPossession, replay.outlet);
    const playedSec = beforeClock - game.clock;
    for (const side2 of ['us', 'them']) {
      for (const pid of game.onCourt[side2]) game.box[pid].sec += playedSec - (terminal ? 0 : 14);
    }
    // 文字播报会筛掉普通投失，终场镜头必须在筛选之前单独记下；
    // 不限定最后两分钟，保证每场都能回放最后一球。
    if (ev.kind === 'orb') {
      game.replayBoardAttempt = null;
      game.lastAttempt = {
        kind: 'miss', side: ev.side, by: ev.shotBy, attempt: ev.attempt || 2,
        onCourt: ev.onCourt, sigDefender: ev.sigDefender,
        text: ev.text, q: game.q, clock: Math.max(0, game.clock), score: { ...game.score },
      };
    } else if (ev.kind === 'make' || ev.kind === 'miss') {
      game.replayBoardAttempt = null;
      // 只回放运动战出手，比分停在这一投之后，排除加罚和后续罚球。
      const score = { ...game.score, [side]: beforeShot + (ev.pts || 0) };
      game.lastAttempt = { ...ev, q: game.q, clock: Math.max(0, game.clock), score };
    } else if (replay.boards.length) {
      const board = replay.boards.at(-1);
      // 只修回放/战报，沿用原有的绝杀判奖与比赛记账。后续无运动战出手的回合不能清掉它。
      game.replayBoardAttempt = { kind: 'miss', side, by: board.shotBy, attempt: board.attempt,
        sigDefender: board.sigDefender, onCourt: ev.onCourt, q: game.q, clock: board.clock,
        score: { ...game.score, [side]: beforeShot } };
    }
    // 临场画面要看每个回合，不只是文字播报里留下的进球和失误。
    // 救球先于二次出手；连续前板也要保留最后一次投失。
    for (const board of replay.boards) {
      // 单个普通前板不挤进精选；连续前板须能看到完整顺序。节末最后一板只播一次。
      if (board !== ev && replay.boards.length < 2 && !board.sig && !board.trap && !board.pair && !board.offball && !board.zoneRead && !board.lastDefense && !board.runout && !board.pressBreak && !board.twoForOne && !board.pressCounter) continue;
      const attempt = { ...board, kind: 'miss', by: board.shotBy, offensiveBoard: board.by };
      courtEvents.push({ ...attempt, seq: possessionSequence(game, side, attempt), onCourt: onCourtNow(), q: game.q });
      if (board !== ev) emit(board);
    }
    if (['make', 'miss', 'ft', 'to'].includes(ev.kind)) {
      courtEvents.push({ ...ev, onCourt: ev.onCourt, clock: ev.clock ?? Math.max(0,game.clock), q: game.q });
    }
    // 每 18 个回合让电脑自己调整一次轮换；按本节累计，保证逐回合临场与整节快进一致
    game.posCount = (game.posCount || 0) + 1;
    if (!terminal && ev.foulSub) substitute(game, ev.foulSub.side, ev.foulSub.out, ev.foulSub.in);
    if (game.posCount % 18 === 0) {
      if (ev.foulSub?.side !== 'them') autoSubs(game, 'them');
      if ((game.autoManageUs || game.coreRotation) && ev.foulSub?.side !== 'us') autoSubs(game, 'us');
    }

    // 连续得分 / 势头：8 分以上的连续得分形成势头，对方得分时断掉
    if (ev.kind === 'make') {
      game.run[side] += ev.pts;
      game.run[side === 'us' ? 'them' : 'us'] = 0;
      if (game.run[side] >= 8) game.momentum = side === 'us' ? 1 : -1;
      else if (game.momentum === (side === 'us' ? -1 : 1)) game.momentum = 0;
      emit(ev);
      if (events.length > 5) events.shift();
    } else if (ev.kind === 'orb') {
      emit(ev);
    } else {
      game.run[side] = 0;
      if (ev.kind === 'to' || ev.kind === 'ft' || ev.sig || ev.pair || ev.trap || ev.offball || ev.zoneRead || ev.lastDefense || ev.pressBreak || ev.twoForOne || ev.pressCounter) emit(ev);
    }

    finishPracticeCapture(game, practice, ev, replay.boards);
    const fourth = ev.foulCount===4 ? ev : openingFoul?.foulCount===4 ? openingFoul : null;
    const foulDecision = stopAtFoul && fourth?.side==='them' && game.clock>0 && game.onCourt.us.includes(fourth.foulerId);
    if (stopAtClutch && game.q === 4 && !game.clutchStarted && game.clock <= 180 && Math.abs(game.score.us - game.score.them) <= 9) {
      game.clutchStarted = true;
      game.stage = 'clutch';
      emit({ kind: 'clutch', text: '最后三分钟，双方分差在 9 分以内。' });
      if (!foulDecision) return events;
    }
    if (foulDecision) {
      game.foulDecision = { id:fourth.foulerId, resume:game.stage };
      game.stage = 'foul';
      return events;
    }
    if (guard >= maxPossessions) break;
  }

  if (game.clock <= 0) {
    game.quarters.push({ ...game.cur });
    game.cur = { us: 0, them: 0 };
    if (game.q >= 4) {
      if (game.score.us === game.score.them) {
        game.q++;
        game.clock = 300;
        game.posCount = 0;
        game.stage = 'playing';
        clearPeriodCalls(game);
        resetQuarterLedger(game);
        emit({ kind: 'clutch', text: `打平，进入第 ${game.q - 4} 个加时。` });
        return events;
      }
      game.stage = 'final';
    } else {
      game.stage = 'break';
    }
  }
  return events;
}

function nextSide(game) {
  const p = game.possession;
  if (p.us <= p.them) { game.possession = { us: p.us + 1, them: p.them }; return 'us'; }
  game.possession = { us: p.us, them: p.them + 1 };
  return 'them';
}

// 关键打法把当节的常规进攻临时覆盖，节末切回原战术；之后手动改过的常规战术不倒退。
export function setClutchPlay(game, id, shooterId) {
  const plan = CLUTCH_PLAY_BY_ID[id];
  if (!plan) return;
  game.clutch = { play: id, shooterId, tempo: plan.tempo, priorOff: game.clutch?.priorOff || game.tactics.us.off };
  game.tactics.us.off = id;
}

function clearPeriodCalls(game) {
  delete game.pressTransition;
  delete game.rushPossession;
  delete game.glassOutlet;
  if (game.clutch?.priorOff && game.tactics.us.off === game.clutch.play) game.tactics.us.off = game.clutch.priorOff;
  game.clutch = null;
  game.clutchStarted = false;
  game.focus = null;
  game.pairCall = null;
  delete game.offballCall;
  delete game.zoneCall;
}

export function nextQuarter(game) {
  if (game.stage === 'final') return;
  game.q += 1;
  game.clock = game.q >= 5 ? 300 : 720;
  game.stage = 'playing';
  clearPeriodCalls(game);
  game.posCount = 0;
  game.momentum = 0;
  game.run = { us: 0, them: 0 };
  for (const side of ['us', 'them']) {
    for (const p of game.rosters[side]) {
      const st = game.state[p.id];
      const onCourt = game.onCourt[side].includes(p.id);
      st.stamina = clamp(st.stamina + (onCourt ? 0.14 : 0.3), 0.45, 1);
    }
  }
  // 对手按隐藏计划和当前比分做确定性调整：临场与快进同一条路
  game.oppTacticChange = null;
  if (game.oppPlanId) {
    const from = { off: game.tactics.them.off, def: game.tactics.them.def };
    const t = opponentTacticsFor(game.oppPlanId, game.score.us - game.score.them, game.plan?.id || null);
    game.tactics.them = { ...game.tactics.them, off: t.off, def: t.def };
    if (from.off !== t.off || from.def !== t.def) {
      game.oppTacticChange = { changed: true, from, to: { off: t.off, def: t.def } };
    }
  }
  resetQuarterLedger(game);
}

export function substitute(game, side, outId, inId) {
  const arr = game.onCourt[side];
  const i = arr.indexOf(outId);
  if (i < 0) return false;
  if (arr.includes(inId)) return false;
  const incoming = game.rosters[side].find(p => p.id === inId);
  if (!canEnterFloor(game,side,incoming)) return false;
  delete game.pressTransition;
  delete game.glassOutlet; // 换人发生在死球，不沿用换人前的奔袭机会。
  if (side==='us' && offballRoles.some(k=>game.offballCall?.[k]===outId)) delete game.offballCall;
  if (side==='us' && game.zoneCall?.hubId===outId) delete game.zoneCall;
  arr[i] = inId;
  return true;
}

/** 自动轮换：把场上体力最低的一个换下去 */
export function autoSubs(game, side) {
  const arr = game.onCourt[side];
  const coreIds = side === 'us' ? game.coreRotation?.plan?.ids || [] : [];
  const protectedIds = coreIds.some(id => game.box[id]?.pf >= 6) ? [] : coreIds;
  const bench = game.rosters[side].filter(p => canEnterFloor(game,side,p) && !preserveReserve(game,p) && !protectedIds.includes(p.id) && (!protectedIds.length || !p.injured));
  if (!bench.length) return [];
  // 已挤进对方板凳的新秀，前半场有合适对位和体力时给第一次轮换。
  if (side === 'them' && game.q >= 2 && game.q <= 3) {
    for (const rookie of bench.filter(p => p.realRookie && game.box[p.id]?.sec === 0 && game.state[p.id].stamina >= 0.8)) {
      const compatible = arr.map(id => game.rosters[side].find(p => p.id === id))
        .filter(p => positionsOf(p).some(pos => positionsOf(rookie).includes(pos)))
        .sort((a, b) => game.state[a.id].stamina - game.state[b.id].stamina);
      const out = compatible[0];
      if (out && game.state[out.id].stamina < 0.92 && substitute(game, side, out.id, rookie.id)) return [{ out: out.cn, in: rookie.cn }];
    }
  }
  const weakest = arr.filter(id => !protectedIds.includes(id))
    .map((id) => ({ id, st: game.state[id].stamina }))
    .sort((a, b) => a.st - b.st)[0];
  if (!weakest || weakest.st > 0.62) return [];
  const outP = game.rosters[side].find((p) => p.id === weakest.id);
  // 自动换人先要真的换上更有体力的人。保留体力消耗、节间恢复、双核保护和手动换人的原规则。
  const last = game.lastAutoSwap?.[side];
  const fresh = bench.filter(p => {
    const gain = game.state[p.id].stamina - weakest.st;
    if (gain <= 1e-8) return false; // 同一屏连点不能在同样疲劳的两人之间来回翻。
    const reverse = last && last.q === game.q && game.posCount - last.at <= 18
      && last.out === p.id && last.in === weakest.id;
    // 下一检查点就推翻上一换：只有体能已明显反转（约一轮18回合消耗）才有意义。
    return !reverse || gain >= 0.10;
  });
  const samePos = fresh.filter(p => positionsOf(p).some(x => positionsOf(outP).includes(x)));
  const cand = (samePos.length ? samePos : fresh)
    .sort((a, b) => (b.r.def + b.r.off) - (a.r.def + a.r.off))[0];
  if (!cand) return [];
  if (!substitute(game, side, weakest.id, cand.id)) return [];
  (game.lastAutoSwap ||= {})[side] = { q: game.q, at: game.posCount, out: weakest.id, in: cand.id };
  return [{ out: outP.cn, in: cand.cn }];
}

export function timeout(game, side) {
  if (game.timeouts[side] <= 0) return false;
  delete game.pressTransition;
  delete game.glassOutlet; // 死球后两边已落位，不再借上一球的转换窗口。
  game.timeouts[side]--;
  const other = side === 'us' ? 'them' : 'us';
  game.run[other] = 0;
  game.momentum = 0;
  for (const p of onCourtOf(game, side)) {
    game.state[p.id].stamina = clamp(game.state[p.id].stamina + 0.07, 0.45, 1);
  }
  return true;
}

export function setTactic(game, side, kind, id) {
  if (kind === 'off') {
    game.tactics[side].off = id;
    if (side === 'us' && game.clutch) game.clutch.priorOff = id;
  }
  else game.tactics[side].def = id;
}

export function simulateFull(game) {
  if (game.stage === 'sideline') resolveSideline(game);
  game.autoManageUs = true;
  game.events = [];
  game.highlightEvents = [];
  let guard = 0;
  while (game.stage !== 'final' && guard++ < 10) {
    if (game.stage === 'break') nextQuarter(game);
    const evs = simulate(game, { stopAtClutch: false });
    if (Array.isArray(evs)) game.events.push(...evs);
    if (Array.isArray(game.courtEvents)) game.highlightEvents.push(...game.courtEvents);
    if (game.stage === 'break') nextQuarter(game);
  }
  return game;
}

export function winner(game) {
  if (game.score.us === game.score.them) return 'tie';
  return game.score.us > game.score.them ? 'us' : 'them';
}

export function boxRows(game, side) {
  return game.rosters[side]
    .map((p) => ({ p, b: game.box[p.id] }))
    .filter((x) => x.b.sec > 0)
    .sort((a, b) => b.b.pts - a.b.pts);
}

export { onCourtOf, staminaAvg, isClutchTime };
