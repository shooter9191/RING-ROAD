// 球队评分：把 8 个人的六个维度、位置契合、默契、体系、训练
// 折算成一支球队的 off/def/play/reb/phys/clutch 与 pace。
// 所有界面上的「纸面实力」「本场强度」都从这里出，避免各算各的。

import { clamp } from '../ui/dom.js';
import { SYSTEM_BY_ID, checkSystem, systemFactor } from '../data/systems.js';
import { personalityOf, personalityPair } from '../data/personalities.js';
import { ALL_BY_ID } from '../data/player-editions.js';
import { SPACING_EDITIONS } from '../data/spacing-editions.js';

export const POS_ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
export const POS_CN = { PG: '控卫', SG: '分卫', SF: '小前', PF: '大前', C: '中锋' };

// 自动生成的年轻人按主位置配相邻位置；SG、SF、PF 轮换两种摇摆方向。
const ADJACENT_ALT = { PG: ['SG'], SG: ['PG', 'SF'], SF: ['SG', 'PF'], PF: ['SF', 'C'], C: ['PF'] };
export function altPositionFor(pos, key = 0) {
  const opts = ADJACENT_ALT[pos];
  if (!opts) return '';
  let n = typeof key === 'number' ? key : 0;
  if (typeof key === 'string') for (let i = 0; i < key.length; i++) n = (n * 31 + key.charCodeAt(i)) >>> 0;
  return opts[Math.abs(n) % opts.length];
}

/** 能打的位置：主位置 + 第二位置。旧档缺失时，历史球员补当前榜单的副位置，年轻人补相邻位置。 */
export function positionsOf(p) {
  if (Array.isArray(p)) return [...new Set(p.filter((x) => POS_ORDER.includes(x)))];
  if (!p || typeof p !== 'object') return [];
  const primary = p.pos;
  const savedAlt = POS_ORDER.includes(p.altPos) && p.altPos !== primary ? p.altPos : '';
  const alt = savedAlt || ALL_BY_ID[p.id]?.altPos || altPositionFor(primary, p.id ?? primary);
  return [...new Set([primary, alt].filter((x) => POS_ORDER.includes(x)))];
}

export function posLabel(p) {
  const list = positionsOf(p);
  return list.length > 1 ? list.join('/') : (p?.pos || list[0] || '');
}

/**
 * 位置契合度：主位置或第二位置都算全额。
 * 不在双位置里的格子按主位置的距离递减；第二位置不额外扩散“相邻”加成，避免双能位变成全场都能打。
 */
export function fitFactor(natural, slot) {
  if (!POS_ORDER.includes(slot)) return 0.9;
  if (natural && typeof natural === 'object') {
    const list = positionsOf(natural);
    if (list.includes(slot)) return 1;
    natural = list[0];
  }
  const a = POS_ORDER.indexOf(natural);
  const b = POS_ORDER.indexOf(slot);
  if (a < 0) return 0.9;
  const d = Math.abs(a - b);
  return [1, 0.93, 0.8, 0.64, 0.48][Math.min(d, 4)];
}

/** 球员个人综合（不含体系与默契），用于定身价与展示 */
export function overallOf(r) {
  return 0.30 * r.off + 0.24 * r.def + 0.13 * r.play + 0.11 * r.reb + 0.10 * r.phys + 0.12 * r.clutch;
}

/** 身价：由综合能力 + 荣誉决定，单位 M$。
 *  标定目标：池子中位约 14M，八个中位球员刚好顶到 120M 工资帽，
 *  想签一个超巨就必须在另外七个位置上省钱。 */
export function salaryOf(p) {
  const o = overallOf(p.r);
  const tiers = [
    [93, 30], [90, 25], [87, 21], [84, 17], [81, 13.5], [78, 10.5],
    [75, 8], [72, 6], [69, 4.5], [0, 3.5],
  ];
  let base = 3.5;
  for (const [min, v] of tiers) if (o >= min) { base = v; break; }
  const bonus = Math.min(2.5, (p.mvps || 0) * 0.7) + Math.min(1.5, (p.rings || 0) * 0.25) + Math.min(0.8, (p.allstars || 0) * 0.03);
  return Math.round((base + bonus) * 2) / 2;
}

/** 单张卡的球探区间：随机挑一个维度，给出 ±4 的区间 */
export const DIM_CN = { off: '得分', def: '防守', play: '组织', reb: '篮板', phys: '身体', clutch: '关键球' };

export function scoutLine(p, rnd) {
  const dims = ['off', 'def', 'play', 'reb', 'phys', 'clutch'];
  // 让球探报告偏向这个位置最值得看的一维（跟原站一个思路：只覆盖最该看的那一维）
  const focus = { PG: 'play', SG: 'off', SF: 'off', PF: 'reb', C: 'reb' }[p.pos] || 'off';
  const dim = rnd() < 0.55 ? focus : dims[Math.floor(rnd() * dims.length)];
  const v = p.r[dim];
  const lo = clamp(v - 4, 30, 96);
  const hi = clamp(v + 4, 34, 99);
  return { dim, lo, hi, html: `${DIM_CN[dim]} <b>${lo}–${hi}</b>` };
}

function identityClues(p) {
  return [
    `${p.era_cn || eraCn(p.era)}`,
    p.rings > 0 ? `${p.rings} 次夺冠` : '从未夺冠',
    (p.teams || []).slice(0, 2).join(' / ') || '—',
    `#${p.num}`,
  ];
}

/** 身份线索：时代 / 冠军数 / 效力过的球队 / 球衣号，随机取一条。 */
export function identityClue(p, rnd) {
  const pool = identityClues(p);
  return pool[Math.floor(rnd() * pool.length)];
}

const TEAM_ALIASES = { PHX: 'PHO', BRK: 'BKN', CHO: 'CHA' };
const clueTeam = abbr => TEAM_ALIASES[abbr] || abbr;

/** 对照这张时期卡，而非和随机抽中的一条真线索比字面。球队简称可以只列其中一支。 */
export function matchesIdentityClue(p, clue) {
  if (!p || typeof clue !== 'string' || !clue) return false;
  if (identityClues(p).includes(clue)) return true;
  if (!/^[A-Z]{2,3}(?: \/ [A-Z]{2,3})*$/.test(clue)) return false;
  const teams = (p.teams || []).map(clueTeam);
  return clue.split(' / ').every(abbr => teams.includes(clueTeam(abbr)));
}

export function eraCn(era) {
  return ({
    '1960s': '60 年代', '1970s': '70 年代', '1980s': '80 年代',
    '1990s': '90 年代', '2000s': '00 年代', '2010s': '10 年代', '2020s': '20 年代',
  })[era] || era;
}

/** 五外只看本卡的外线投射，不读组织、总评或同一人的其他版本。虚拟球员也能凭投射标签入选。 */
export function isShooter(p) {
  return SPACING_EDITIONS.has(p?.id)
    || (p?.traits || []).some((t) => /三分|射手|空间内线|空间四号|超远射程/.test(t));
}

/** 体系门槛统计：全队 8 人平均（和界面文案「全队均值」一致，不再按首发加权）。 */
export function gateStats(roster) {
  const list = Array.isArray(roster) ? roster : [];
  const dims = ['off', 'def', 'play', 'reb', 'phys', 'clutch'];
  const avg = {};
  for (const d of dims) {
    const sum = list.reduce((s, p) => s + ((p.r && p.r[d]) || 0), 0);
    avg[d] = list.length ? sum / list.length : 0;
  }
  return {
    avg,
    shooters: list.filter(isShooter).length,
    stars: list.filter((p) => (p.r?.off ?? 0) >= 90).length,
    bigs: list.filter((p) => positionsOf(p).some((x) => x === 'PF' || x === 'C') && (p.r?.reb ?? 0) >= 80).length,
    picked: list.length,
  };
}

/** 给选秀/阵容/体系页用的门槛进度（按当前已选球员估算；选满 8 人后与结算口径一致）。 */
export function gateProgress(run) {
  const sys = SYSTEM_BY_ID[run?.system] || SYSTEM_BY_ID.system;
  const stats = gateStats(run?.roster || []);
  const gate = checkSystem(sys, stats);
  const factor = systemFactor(sys, gate);
  const pct = Math.round(factor * 100);
  const picked = stats.picked;
  let text = '无门槛';
  if (sys.req) {
    const { key, min, avg: isAvg, count } = sys.req;
    if (isAvg) {
      const dimName = { off: '得分', def: '防守', play: '组织', reb: '篮板', phys: '体能', clutch: '关键球' }[key] || key;
      text = `全队${dimName}均值 ${(stats.avg[key] || 0).toFixed(1)} / ${min}`;
    } else if (key === 'shooters') text = `射手 ${stats.shooters} / ${min} 名`;
    else if (key === 'star') text = `火力≥90 ${stats.stars} / ${min} 名`;
    else if (key === 'bigs') text = `篮板≥80 的内线 ${stats.bigs} / ${min} 名`;
  }
  return {
    ok: gate.ok, factor, pct, text,
    label: sys.req?.label || '无门槛',
    kind: sys.req ? (sys.req.avg ? 'avg' : 'count') : 'none',
    picked, ready: picked >= 8,
    note: gate.note,
  };
}

/** 休养伤员不参与轮换；健康球员优先，主动带伤上场的球员可以填空。 */
export function isResting(p) {
  return !!p?.injury && !p.playHurt;
}

/** 只计算本场首发轮换，不写存档。无人可替才保留必要的应急伤员。 */
export function injuryRotation(starters = [], bench = []) {
  const first = starters.slice();
  const reserve = bench.slice();
  const subs = [];
  for (let i = 0; i < first.length; i++) {
    const p = first[i];
    if (!p || !isResting(p)) continue;
    const slot = POS_ORDER[i] || p.pos;
    const candidates = reserve.filter(x => x && !isResting(x));
    candidates.sort((a, b) => Number(!!a.injury) - Number(!!b.injury) || fitFactor(b, slot) - fitFactor(a, slot));
    const next = candidates[0];
    if (!next) continue;
    reserve.splice(reserve.indexOf(next), 1);
    reserve.push(p);
    first[i] = next;
    subs.push({ out: p.cn, in: next.cn });
  }
  return { starters: first, bench: reserve, subs };
}

/**
 * 计算球队档案
 * @param {object} run  存档对象，需要 roster / lineup / system / training
 * @returns profile
 */
export function teamProfile(run) {
  const roster = run.roster || [];
  const byId = new Map(roster.map((p) => [p.id, p]));
  const starters = (run.lineup.starters || []).map((id) => byId.get(id)).filter(Boolean);
  const bench = (run.lineup.bench || []).map((id) => byId.get(id)).filter(Boolean);

  const dims = ['off', 'def', 'play', 'reb', 'phys', 'clutch'];
  const avg = {};
  for (const d of dims) {
    let num = 0, den = 0;
    starters.forEach((p, i) => {
      const slot = POS_ORDER[i] || p.pos;
      const f = fitFactor(p, slot);
      num += p.r[d] * f; den += 1;
    });
    for (const p of bench) { num += p.r[d] * 0.24; den += 0.24; }
    avg[d] = den ? num / den : 60;
  }

  // 体系：门槛按「全队均值 / 标签」判定；没到门槛按达成比例生效（最低 partial），不再一破门槛砍半
  const sys = SYSTEM_BY_ID[run.system] || SYSTEM_BY_ID.system;
  const gs = gateStats(roster);
  const gate = checkSystem(sys, gs);
  const sysFactor = systemFactor(sys, gate);
  const perks = run.perks || { off: 0, def: 0, chem: 0 };
  const eff = {};
  for (const [k, v] of Object.entries(sys.effect || {})) eff[k] = v * sysFactor;
  eff.off = (eff.off || 0) + (perks.off || 0);
  eff.def = (eff.def || 0) + (perks.def || 0);
  eff.chem = (eff.chem || 0) + (perks.chem || 0);

  // 默契：球员之间的默契 + 体系自带的默契 + 晋级奖励
  const chemDetail = chemistryDetail(roster, run.lineup);
  const chemDebuff = run?.social?.buffs?.chem;
  const chem = clamp(
    chemDetail.total + (eff.chem || 0) + (chemDebuff && chemDebuff.games > 0 ? chemDebuff.chem || 0 : 0),
    -8, 18,
  );

  // 训练
  const tr = run.training || { off: 0, def: 0, phys: 0, chem: 0 };
  const ratings = {};
  for (const d of dims) {
    let v = avg[d];
    if (d === 'off') v += eff.off || 0;
    if (d === 'def') v += eff.def || 0;
    if (d === 'play') v += eff.play || 0;
    if (d === 'reb') v += eff.reb || 0;
    if (d === 'phys') v += (eff.phys || 0) + (tr.phys || 0) * 1.1;
    if (d === 'clutch') v += eff.clutch || 0;
    if (d === 'off') v += (tr.off || 0) * 1.1;
    if (d === 'def') v += (tr.def || 0) * 1.1;
    if (d === 'play') v += chem * 0.25 + (tr.chem || 0) * 0.8;
    ratings[d] = clamp(v, 40, 99);
  }
  ratings.clutch = clamp(ratings.clutch + chem * 0.12, 40, 99);

  const overall = clamp(overallOf(ratings), 40, 99);
  const pace = clamp(99 + (eff.pace || 0) + (ratings.phys - 78) * 0.22, 88, 114);

  // 只把「体系 + 训练 + 默契」带来的增量单独拎出来，供比赛引擎使用。
  // 位置错位的惩罚已经体现在球员个人评分里，不能在这里重复计算。
  // 现在六个维度都真的进引擎：off/def 命中率、reb 前场篮板、play 失误/助攻/出手质量、
  // clutch 最后两分钟、phys 体能消耗、chem 失误/助攻；three 只给空间五外。
  const bonus = {
    off: (eff.off || 0) + (tr.off || 0) * 1.1 + chem * 0.18,
    def: (eff.def || 0) + (tr.def || 0) * 1.1,
    reb: eff.reb || 0,
    play: eff.play || 0,
    clutch: eff.clutch || 0,
    phys: eff.phys || 0,
    // 默契对失误/助攻的新增落点只吃体系给的 chem；球员性格/训练那部分默契仍通过 bonus.off 生效，避免双重放大
    chem: eff.chem || 0,
    three: sys.id === 'pace-space' ? 0.12 * sysFactor : 0,
  };

  return {
    ratings, avg, overall, chem, chemDetail, gate: { ...gate, factor: sysFactor }, system: sys, pace, bonus,
    starters, bench,
    shooters: gs.shooters,
    stars: gs.stars,
    bigs: gs.bigs,
    missing: missingPositions(starters),
  };
}

export function missingPositions(starters) {
  const have = new Set(starters.flatMap(positionsOf));
  return POS_ORDER.filter((p) => !have.has(p));
}

/** 首发五个格子的位置体检：哪里没人、哪里错位超过 10%，交易页据此推荐补强位置。 */
export function lineupAssessment(run) {
  const roster = run?.roster || [];
  const ids = run?.lineup?.starters || [];
  const slots = POS_ORDER.map((slot, i) => {
    const p = roster.find((x) => x.id === ids[i]) || null;
    return { slot, player: p, fit: p ? fitFactor(p, slot) : 0 };
  });
  const needs = slots.filter((x) => !x.player || x.fit < 0.9).map((x) => x.slot);
  // 双能位可以合法地补另一个位置，不再按主位置重复扣默契。
  return { slots, needs, duplicates: [] };
}

/** 默契明细：同队、同时代、球权冲突、双能位补缺 */
export function chemistryDetail(roster, lineup) {
  const notes = [];
  let total = 0;
  const pairs = [];
  for (let i = 0; i < roster.length; i++) {
    for (let j = i + 1; j < roster.length; j++) pairs.push([roster[i], roster[j]]);
  }
  for (const [a, b] of pairs) {
    const fit = personalityPair(personalityOf(a), personalityOf(b));
    if (fit.v) {
      total += fit.v;
      notes.push({ kind: fit.v > 0 ? 'good' : 'bad', text: fit.text, v: fit.v });
    }
    const shared = (a.teams || []).filter((t) => (b.teams || []).includes(t));
    if (shared.length) {
      total += 1.15;
      notes.push({ kind: 'good', text: `${a.cn} 与 ${b.cn} 曾在 ${shared[0]} 共事`, v: 1.15 });
    }
    if (a.era === b.era) {
      total += 0.55;
    }
    if (a.r.off >= 88 && b.r.off >= 88 && a.r.play >= 72 && b.r.play >= 72) {
      total -= 1.5;
      notes.push({ kind: 'bad', text: `${a.cn} 与 ${b.cn} 都是持球大核，球权要打架`, v: -1.5 });
    }
  }
  // 首发覆盖：双能位可以补缺；被硬放到双位置之外仍会扣“缺位置”的默契。
  const starters = (lineup?.starters || []).map((id) => roster.find((p) => p.id === id)).filter(Boolean);
  const missing = missingPositions(starters);
  if (missing.length) {
    total -= 1.1 * missing.length;
    notes.push({ kind: 'bad', text: `首发缺少${missing.map((m) => POS_CN[m]).join('、')}`, v: -1.1 * missing.length });
  }
  // 保持列表明细可读：好的最多 4 条，坏的优先
  const good = notes.filter((n) => n.kind === 'good').slice(0, 4);
  const bad = notes.filter((n) => n.kind === 'bad');
  return { total, notes: [...bad, ...good] };
}
