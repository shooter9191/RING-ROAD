// 球队评分：把 8 个人的六个维度、位置契合、默契、体系、训练
// 折算成一支球队的 off/def/play/reb/phys/clutch 与 pace。
// 所有界面上的「纸面实力」「本场强度」都从这里出，避免各算各的。

import { clamp } from '../ui/dom.js';
import { SYSTEM_BY_ID, checkSystem } from '../data/systems.js';
import { personalityOf, personalityPair } from '../data/personalities.js';

export const POS_ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
export const POS_CN = { PG: '控卫', SG: '分卫', SF: '小前', PF: '大前', C: '中锋' };

/** 位置契合度：相邻位置只掉一点，跨越整条线掉得狠 */
export function fitFactor(natural, slot) {
  const a = POS_ORDER.indexOf(natural);
  const b = POS_ORDER.indexOf(slot);
  if (a < 0 || b < 0) return 0.9;
  const d = Math.abs(a - b);
  return [1, 0.965, 0.92, 0.86, 0.8][Math.min(d, 4)];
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

/** 身份线索：时代 / 冠军数 / 效力过的球队 / 球衣号，随机取一条 */
export function identityClue(p, rnd) {
  const pool = [
    `${p.era_cn || eraCn(p.era)}`,
    p.rings > 0 ? `${p.rings} 次夺冠` : '从未夺冠',
    (p.teams || []).slice(0, 2).join(' / ') || '—',
    `#${p.num}`,
  ];
  return pool[Math.floor(rnd() * pool.length)];
}

export function eraCn(era) {
  return ({
    '1960s': '60 年代', '1970s': '70 年代', '1980s': '80 年代',
    '1990s': '90 年代', '2000s': '00 年代', '2010s': '10 年代', '2020s': '20 年代',
  })[era] || era;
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
      const f = fitFactor(p.pos, slot);
      num += p.r[d] * f; den += 1;
    });
    for (const p of bench) { num += p.r[d] * 0.24; den += 0.24; }
    avg[d] = den ? num / den : 60;
  }

  // 体系：门槛没到只吃一部分
  const sys = SYSTEM_BY_ID[run.system] || SYSTEM_BY_ID.system;
  const gate = checkSystem(sys, {
    avg,
    shooters: roster.filter((p) => (p.traits || []).some((t) => /三分|射手/.test(t))).length,
    stars: roster.filter((p) => p.r.off >= 90).length,
    bigs: roster.filter((p) => (p.pos === 'PF' || p.pos === 'C') && p.r.reb >= 80).length,
  });
  const sysFactor = gate.ok ? 1 : (sys.partial ?? 0.5);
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
  const bonus = {
    off: (eff.off || 0) + (tr.off || 0) * 1.1 + chem * 0.18,
    def: (eff.def || 0) + (tr.def || 0) * 1.1,
  };

  return {
    ratings, avg, overall, chem, chemDetail, gate, system: sys, pace, bonus,
    starters, bench,
    shooters: roster.filter((p) => (p.traits || []).some((t) => /三分|射手/.test(t))).length,
    stars: roster.filter((p) => p.r.off >= 90).length,
    bigs: roster.filter((p) => (p.pos === 'PF' || p.pos === 'C') && p.r.reb >= 80).length,
    missing: missingPositions(starters),
  };
}

export function missingPositions(starters) {
  const have = new Set(starters.map((p) => p.pos));
  return POS_ORDER.filter((p) => !have.has(p));
}

/** 默契明细：同队、同时代、球权冲突、位置重叠 */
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
  // 首发位置重叠
  const starters = (lineup?.starters || []).map((id) => roster.find((p) => p.id === id)).filter(Boolean);
  const seen = {};
  for (const p of starters) {
    seen[p.pos] = (seen[p.pos] || 0) + 1;
    if (seen[p.pos] === 2) {
      total -= 0.9;
      notes.push({ kind: 'bad', text: `首发有两个 ${POS_CN[p.pos]}，位置重叠`, v: -0.9 });
    }
  }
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
