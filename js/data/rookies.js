// 虚拟球员：选秀新秀 + 补位自由球员。
// 名字用中文音译风格，跟真实球员区分开；评分走钟形分布，偶尔出一个天才。

import { assignFaces } from './virtual-face.js';
import { rng, clamp, pick } from '../ui/dom.js';
import { overallOf, salaryOf, altPositionFor } from '../sim/ratings.js';
import { youngAgeOf } from '../sim/market.js';

const FIRST = [
  '贾马尔', '德里克', '马库斯', '泰瑞斯', '卡梅隆', '布兰登', '贾登', '特雷', '科尔', '达柳斯',
  '伊桑', '卢卡斯', '诺亚', '迈尔斯', '德文', '杰伦', '阿马里', '凯尔', '塞德里克', '奥利弗',
  '米切尔', '格兰特', '韦斯利', '科尔比', '肖恩', '特伦特', '马奎斯', '埃尔文', '贾斯汀', '肯德里克',
  '洛伦佐', '安德烈', '雷吉', '文森特', '多米尼克', '萨姆', '内特', '埃里克', '泰隆', '布伦特',
  '朱利安', '哈维尔', '昆汀', '罗恩', '科尔顿', '贾斯珀', '迈卡', '奥兰多', '德肖恩', '雷米',
  '以利亚', '卡尔文', '布莱斯', '贾里德', '特奥', '拉马尔', '丹泽尔', '科尔曼', '艾萨克', '诺兰',
];

const LAST = [
  '沃克', '库珀', '布鲁克斯', '里德', '桑德斯', '卡特', '海耶斯', '福斯特', '班克斯', '温斯洛',
  '霍利斯', '巴恩斯', '克莱顿', '惠特克', '布兰查德', '洛根', '佩恩', '斯莱特', '莫顿', '昆恩',
  '诺里斯', '塔克', '道森', '基恩', '兰伯特', '霍顿', '梅森', '费舍尔', '兰多夫', '利文斯顿',
  '奥斯本', '格里芬', '诺瓦克', '普拉特', '西蒙斯', '韦尔奇', '阿什福德', '巴克利', '康纳利', '杜兰',
  '哈灵顿', '布伦南', '凯恩', '莫里森', '帕森斯', '罗兰', '谢尔顿', '塔特姆', '沃恩', '艾弗里',
  '布洛克', '查普曼', '德雷克', '埃尔德里奇', '弗莱彻', '加德纳', '霍华德', '杰克曼', '基廷', '拉姆齐',
];

const POS_BIAS = {
  PG: { play: 12, off: 2, def: -3, reb: -14, phys: -3, clutch: 2 },
  SG: { play: 2, off: 10, def: -1, reb: -7, phys: 1, clutch: 4 },
  SF: { play: 0, off: 5, def: 4, reb: 0, phys: 4, clutch: 2 },
  PF: { play: -6, off: 1, def: 5, reb: 9, phys: 4, clutch: -1 },
  C: { play: -10, off: -1, def: 8, reb: 15, phys: 5, clutch: -3 },
};

// 虚拟新人同样带一个相邻第二位置；按序号轮换，SG/SF、PF/C 这类摇摆人也会出现。
function withAltPos(p, i) {
  const alt = altPositionFor(p.pos, i);
  if (alt) p.altPos = alt;
  return p;
}

// 位置偏置加权到综合评分上会不一样（大个子的防守/篮板权重高），
// 这里把每个位置的加权偏移减掉，保证各位置出天才的概率一样。
const DIM_W = { off: 0.30, def: 0.24, play: 0.13, reb: 0.11, phys: 0.10, clutch: 0.12 };
function biasShift(pos) {
  const b = POS_BIAS[pos];
  return Object.keys(DIM_W).reduce((s, k) => s + (b[k] || 0) * DIM_W[k], 0);
}

const TRAITS = [
  { name: '三分射手', max: 0.18 },
  { name: '防守尖兵', max: 0.14 },
  { name: '篮板机器', max: 0.12 },
  { name: '组织核心', max: 0.1 },
  { name: '关键先生', max: 0.1 },
  { name: '铁人', max: 0.08 },
];

function norm(r) {
  // 近似标准正态
  let s = 0;
  for (let i = 0; i < 3; i++) s += r();
  return (s - 1.5) / 0.7;
}

/**
 * 取一个名字。同名既不能出现在同一届里，也不能出现在整个王朝里——
 * 多季下来会发几百个新秀，光靠「姓·名」的组合一定会撞名，所以最后用「二世 / 三世」兜底。
 * 已用过的名字存在 run.virtualNameMap 里（普通对象，能跟着存档序列化）。
 */
function makeName(r, used, run) {
  const seen = run ? (run.virtualNameMap || (run.virtualNameMap = {})) : null;
  const tryUse = (cn) => {
    if (used.has(cn)) return false;
    if (seen && seen[cn]) return false;
    used.add(cn);
    if (seen) seen[cn] = 1;
    return true;
  };
  for (let i = 0; i < 80; i++) {
    const cn = `${pick(r, FIRST)}·${pick(r, LAST)}`;
    if (tryUse(cn)) return cn;
  }
  // 组合用完了：加世代后缀，保证整个王朝里不重名
  const base = `${pick(r, FIRST)}·${pick(r, LAST)}`;
  const GEN = ['二世', '三世', '四世', '五世', '六世'];
  for (let g = 0; g < 60; g++) {
    const cn = `${base}${GEN[g % GEN.length]}`;
    if (tryUse(cn)) return cn;
  }
  const fallback = `${base}${Math.floor(r() * 900 + 100)}`;
  used.add(fallback);
  if (seen) seen[fallback] = 1;
  return fallback;
}

/** 无名小卒：$0 合同、综合 60 的落选秀。钱花光时用它把名单凑满，避免卡死。 */
export function makeWalkOn(run, pos = 'SF') {
  const season = run?.seasonNo || 1;
  const n = ((run?.walkOnSeq || 0) + 1);
  if (run) run.walkOnSeq = n;
  const r = rng((run?.seed ^ 0x1b873593 ^ (season * 40503) ^ (n * 2654435761)) >>> 0);
  const used = new Set();
  const dims = {
    off: 60, def: 60, play: 60, reb: 60, phys: 60, clutch: 60,
  };
  const p = {
    id: `wo${season}-${n}`,
    cn: makeName(r, used, run),
    en: `WalkOn ${n}`,
    pos,
    num: 1 + Math.floor(r() * 54),
    age: youngAgeOf({ overall: 60 }),
    r: dims,
    traits: [],
    peak: `${2026 + season}`,
    era: 'walkon',
    era_cn: '落选秀',
    teams: '',
    rings: 0, mvps: 0, allstars: 0,
    blurb: '没人要的落选秀，能上场跑战术就行。',
    walkOn: true,
  };
  p.overall = Math.round(overallOf(p.r) * 10) / 10;
  p.salary = 0;
  withAltPos(p, n);
  assignFaces(run, [p], run?.offseason?.fa);
  return p;
}

/** 隐藏的成长系数：报告永远测不出来，只给一个「发育档位」的模糊说法 */
function growthOf(r, phenom) {
  return phenom ? 2.2 + r() * 0.6 : 0.8 + r() * 1.4;
}

/**
 * 生成一届新秀
 * @param {object} run 当前局（用 seed + seasonNo 固定）
 * @param {number} n 人数
 */
export function makeRookieClass(run, n = 40, extra = []) {
  const season = run.seasonNo || 1;
  const r = rng((run.seed ^ 0x9d2c5680 ^ (season * 2654435761)) >>> 0);
  const used = new Set();
  const list = [];
  // 球探标记机制：一届只标一个「天选之子」。
  // 真货大约每 4 届才出一个；就算出了，球探也只有 60% 能标对人（标错就是看走眼）。
  // 所以被标的人可能真是十年一遇，也可能只是个普通新秀——球队得花三年去验证。
  const hasReal = r() < 0.27;
  const phenomIdx = hasReal ? Math.floor(r() * n) : -1;
  const scoutHits = hasReal ? r() < 0.6 : false;
  for (let i = 0; i < n; i++) {
    const pos = ['PG', 'SG', 'SF', 'PF', 'C'][i % 5];
    if (i === phenomIdx) {
      const low = 58 + r() * 7;
      const ceiling = 100 + Math.floor(r() * 7);
      const pb = POS_BIAS[pos];
      const pshift = biasShift(pos);
      const pj = () => (r() - 0.5) * 5;
      // 真货的「体检」是真的好看：身体和关键球爆表，技术全是毛坯。
      // 这是留给你识破球探的线索——会看的人能从体测里挑出真货。
      const dims = {
        off: clamp(low + pb.off - pshift + pj() - 5, 40, 99),
        def: clamp(low + pb.def - pshift + pj(), 40, 99),
        play: clamp(low + pb.play - pshift + pj() - 5, 40, 99),
        reb: clamp(low + pb.reb - pshift + pj(), 40, 99),
        phys: clamp(low + pb.phys - pshift + pj() + 34, 40, 99),
        clutch: clamp(low + pb.clutch - pshift + pj() + 20, 40, 99),
      };
      const phenom = {
        id: `rk${season}-${i}`,
        cn: makeName(r, used, run),
        en: `Phenom ${season}`,
        pos,
        num: 1 + Math.floor(r() * 54),
        age: 18 + Math.floor(r() * 2),
        r: dims,
        traits: [],
        peak: `${2026 + season}`,
        era: 'rookie',
        era_cn: '新秀',
        teams: '',
        rings: 0, mvps: 0, allstars: 0,
        blurb: '球探报告只有一页：身体天赋十年一遇，技术全是毛坯。上限没人测得准。',
        rookie: true,
        phenom: true,
        ceiling,
        growth: Math.round(growthOf(r, true) * 100) / 100,
        scout: null,
      };
      withAltPos(phenom, i);
      phenom.overall = Math.round(overallOf(phenom.r) * 10) / 10;
      phenom.salary = Math.round(salaryOf(phenom) * 10) / 10;
      list.push(phenom);
      continue;
    }
    // 钟形：大部分 62-78；每届还有几个「十年一遇」的天才，最高能到 90
    const bell = norm(r);
    const elite = r() < 0.05;
    const overall = elite
      ? clamp(83 + r() * 7, 83, 90)
      : clamp(70 + bell * 6.5, 52, 82);
    const b = POS_BIAS[pos];
    const shift = biasShift(pos);
    const j = () => (r() - 0.5) * 4;
    const dims = {
      off: clamp(overall + b.off - shift + j(), 40, 99),
      def: clamp(overall + b.def - shift + j(), 40, 99),
      play: clamp(overall + b.play - shift + j(), 40, 99),
      reb: clamp(overall + b.reb - shift + j(), 40, 99),
      phys: clamp(overall + b.phys - shift + j(), 40, 99),
      clutch: clamp(overall + b.clutch - shift + j(), 40, 99),
    };
    const traits = [];
    for (const t of TRAITS) if (r() < t.max) traits.push(t.name);
    const p = {
      id: `rk${season}-${i}`,
      cn: makeName(r, used, run),
      en: `Rookie ${i + 1}`,
      pos,
      num: 1 + Math.floor(r() * 54),
      age: 19 + Math.floor(r() * 4),
      r: dims,
      traits,
      peak: `${2026 + season}`,
      era: 'rookie',
      era_cn: '新秀',
      teams: '',
      rings: 0, mvps: 0, allstars: 0,
      blurb: '选秀大会上的新鲜面孔。',
      rookie: true,
      growth: Math.round(growthOf(r, false) * 100) / 100,
      scout: null,
    };
    withAltPos(p, i);
    p.overall = Math.round(overallOf(p.r) * 10) / 10;
    p.salary = Math.round(salaryOf(p) * 10) / 10;
    list.push(p);
  }
  // 球探标记：每届只标一个人——标对人就是真货，标错人就是个普通新秀
  const realPhenom = list.find((p) => p.phenom);
  const mark = (p, real) => {
    p.scout = 'phenom';
    p.traits = ['天选之子'].concat(p.traits.filter((t) => t !== '天选之子'));
    p.blurb = real
      ? '球探报告只有一页：身体天赋十年一遇，技术全是毛坯。上限没人测得准。'
      : '球探说他像十年一遇，也有人说他只是个普通新秀。';
  };
  if (realPhenom && scoutHits) {
    mark(realPhenom, true);
  } else {
    // 看走眼：球探挑了一个不起眼的普通新秀当成天选之子
    const mid = list.filter((p) => !p.phenom && p.overall >= 60 && p.overall <= 74);
    const pool = mid.length ? mid : list.filter((p) => !p.phenom);
    if (pool.length) mark(pool[Math.floor(r() * pool.length)], false);
  }
  assignFaces(run, list, extra);
  return list.sort((a, b) => b.overall - a.overall);
}

/** 补位用的自由球员：可塑的年轻人，能力中段，价格比新秀贵 */
export function makeFreeAgents(run, n = 6, extra = []) {
  const season = run.seasonNo || 1;
  const r = rng((run.seed ^ 0x85ebca6b ^ (season * 3266489917)) >>> 0);
  const used = new Set();
  const list = [];
  for (let i = 0; i < n; i++) {
    const pos = ['PG', 'SG', 'SF', 'PF', 'C'][i % 5];
    const overall = clamp(70 + norm(r) * 5, 62, 82);
    const b = POS_BIAS[pos];
    const shift = biasShift(pos);
    const j = () => (r() - 0.5) * 4;
    const dims = {
      off: clamp(overall + b.off - shift + j(), 40, 99),
      def: clamp(overall + b.def - shift + j(), 40, 99),
      play: clamp(overall + b.play - shift + j(), 40, 99),
      reb: clamp(overall + b.reb - shift + j(), 40, 99),
      phys: clamp(overall + b.phys - shift + j(), 40, 99),
      clutch: clamp(overall + b.clutch - shift + j(), 40, 99),
    };
    const p = {
      id: `fa${season}-${i}`,
      cn: makeName(r, used, run),
      en: `Free Agent ${i + 1}`,
      pos,
      num: 1 + Math.floor(r() * 54),
      r: dims,
      traits: r() < 0.3 ? [pick(r, TRAITS).name] : [],
      peak: `${2026}`,
      era: 'fa',
      era_cn: '自由球员',
      teams: '',
      rings: 0, mvps: 0, allstars: 0,
      blurb: '还没找到机会的年轻自由球员，给足球权还能涨。',
      fa: true,
    };
    withAltPos(p, i);
    p.overall = Math.round(overallOf(p.r) * 10) / 10;
    p.salary = Math.round(salaryOf(p) * 10) / 10;
    p.age = youngAgeOf(p);
    list.push(p);
  }
  assignFaces(run, list, extra);
  return list.sort((a, b) => b.overall - a.overall);
}
