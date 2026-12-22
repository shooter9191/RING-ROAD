// 球员时期版本：同一名球员的不同年代/球队版本。
// 基础数据仍在 players.js（POOL 保持 202 人的原始池）；这里只追加版本卡与时期文案。
import { POOL } from './players.js';
import { EDITION_HISTORY } from './edition-history.js';

/** 卡片的球员身份：版本卡指向基础球员 id，普通卡就是自己。 */
export function personIdOf(p) {
  return p?.personId || p?.id || '';
}

/** 同一名球员的性格/外观不随时期版本改变：用基础卡的年代。 */
export function personEraOf(p) {
  return p?.personEra || p?.era || '';
}

/** 非默认版本才需要显示的时期简称；经典卡不显示。 */
export function editionShort(p) {
  const e = p?.edition;
  if (!e) return '';
  const short = e.short || e.label || '';
  return short === '经典' ? '' : short;
}

/** 文本场合的名字：时期卡带「时期」，默认/经典卡保持原名。short 自带括号（如「暮年（推演）」）时内层改「·」防双层括号。 */
export function playerName(p) {
  const e = editionShort(p);
  return e ? `${p.cn}（${e.replace(/（/g, '·').replace(/）/g, '')}）` : (p?.cn || '');
}

/** 阵营里是否已经有这个人的其他版本（同一球馆默认一人一卡）。 */
export function hasPersonVersion(list, p) {
  const id = personIdOf(p);
  return (list || []).some((x) => personIdOf(x) === id);
}

function calcOverall(r) {
  return Math.round((0.30 * r.off + 0.24 * r.def + 0.13 * r.play + 0.11 * r.reb + 0.10 * r.phys + 0.12 * r.clutch) * 10) / 10;
}

// 与 js/sim/ratings.js 的 salaryOf 同口径（ratings 反过来 import 本文件，不能循环引用，故在此镜像一份，改阶梯时两处同步）。
function formulaSalary(r, honors) {
  const o = 0.30 * r.off + 0.24 * r.def + 0.13 * r.play + 0.11 * r.reb + 0.10 * r.phys + 0.12 * r.clutch;
  const tiers = [
    [93, 30], [90, 25], [87, 21], [84, 17], [81, 13.5], [78, 10.5],
    [75, 8], [72, 6], [69, 4.5], [0, 3.5],
  ];
  let base = 3.5;
  for (const [min, v] of tiers) if (o >= min) { base = v; break; }
  const bonus = Math.min(2.5, (honors.mvps || 0) * 0.7) + Math.min(1.5, (honors.rings || 0) * 0.25) + Math.min(0.8, (honors.allstars || 0) * 0.03);
  return Math.round((base + bonus) * 2) / 2;
}

// 只有手写版本的球员在这里填时期资料；其余球员自动获得一个「经典」默认版本。
const BASE_META = {
  p099: {
    label: '骑士一期', short: '骑士 09', season: '2008-09', age: 24, team: 'CLE',
    tagline: '把天赋带到联盟第一。',
    intro: '24 岁的勒布朗第一次拿到常规赛 MVP，把骑士带到 66 胜 16 负的队史最佳战绩。飞起来像要把篮筐拆下来，跳投还带着点生涩，但整支球队的每个回合都从他手里出发。',
    highlights: [
      '2008-09 常规赛 MVP（生涯第 1 座）',
      '场均 28.4 分 7.6 篮板 7.2 助攻 1.7 抢断 1.1 盖帽',
      '骑士 66 胜 16 负，联盟第一',
      '东决惜败魔术，属于他的时代刚刚开头',
    ],
  },
  p074: {
    label: '公牛初潮', short: '公牛 89', season: '1988-89', age: 26, team: 'CHI',
    tagline: '26 岁的乔丹，还在用身体写前传。',
    intro: '1988-89 赛季的乔丹是防守球员里的得分王：场均 32.5 分 8 助攻 2.9 抢断，季后赛对骑士投出那记“The Shot”。此时的他离六冠还很远，但第一步已经快到没人敢退半步。',
    highlights: [
      '1988-89 场均 32.5 分 8.0 篮板 8.0 助攻 2.9 抢断',
      '得分王 + 一阵一防',
      '季后赛首轮 G5 压哨绝杀骑士（The Shot）',
      '还没拿到第一枚戒指，个人能力已到顶点',
    ],
  },
  p100: {
    label: '单核曼巴', short: '湖人 06', season: '2005-06', age: 27, team: 'LAL',
    tagline: '一个人，把得分当成呼吸。',
    intro: '2005-06 赛季的科比场均 35.4 分，对猛龙单场 81 分、对小牛三节 62 分。湖人阵容并不豪华，但每个夜晚都能看见他用后仰、突破和三分把球队拽回比赛。',
    highlights: [
      '2005-06 得分王（场均 35.4 分）',
      '2006 年 1 月 22 日对猛龙砍下 81 分（当时历史第二）',
      '对小牛三节 62 分，比对方全队高 1 分',
      '首轮对太阳 G4，常规时间追平、加时压哨绝杀',
    ],
  },
  p075: {
    label: '紫金巅峰', short: '湖人 00', season: '1999-00', age: 28, team: 'LAL',
    tagline: '篮筐以下，归他管。',
    intro: '1999-00 赛季的奥尼尔拿下常规赛和总决赛 MVP，并与邓肯共享全明星 MVP，湖人开启三连冠。他的打法没有秘密——接球、转身、把人和球一起按进篮筐，但全联盟还是没人拦得住。',
    highlights: [
      '1999-00 常规赛 MVP + 总决赛 MVP',
      '场均 29.7 分 13.6 篮板 3.0 盖帽，命中率 57.4%',
      '湖人三连冠的第一冠',
      '总决赛对步行者场均 38 分 16.7 篮板',
    ],
  },
  p127: {
    label: '全票 MVP', short: '勇士 16', season: '2015-16', age: 28, team: 'GSW',
    tagline: '重新发明三分线。',
    intro: '2015-16 赛季的库里全票当选 MVP，投进历史纪录的 402 记三分，勇士拿到 73 胜 9 负。他的比赛像开了加速键：还没过中线，防守人已经开始后退。',
    highlights: [
      '2015-16 全票 MVP（历史唯一）',
      '单季 402 记三分，场均 30.1 分 6.7 助攻 2.1 抢断',
      '勇士 73 胜 9 负，历史单季胜场纪录',
      '180 俱乐部：50.4% / 45.4% / 90.8%',
    ],
  },
  p128: {
    label: '雷霆死神', short: '雷霆 14', season: '2013-14', age: 25, team: 'OKC',
    tagline: '七尺身高，后卫手感。',
    intro: '2013-14 赛季的杜兰特在威少缺阵时扛起雷霆，场均 32 分拿下得分王和 MVP。他的干拔没有前摇，出手点高到防守人只能抬头看球飞过。',
    highlights: [
      '2013-14 常规赛 MVP + 得分王',
      '场均 32.0 分 7.4 篮板 5.5 助攻',
      '当季连续 41 场得分 25+',
      '雷霆 59 胜 23 负，西部第二',
    ],
  },
};

const ALT_SPECS = [
  {
    base: 'p099', id: 'p099-heat13', label: '热火巅峰', short: '热火 13', season: '2012-13',
    age: 28, team: 'MIA', num: 6, era: '2010s', era_cn: '10 年代',
    stats: { ppg: 26.8, rpg: 8, apg: 7.3, spg: 1.7, bpg: 0.9 },
    r: { off: 99, def: 97, play: 96, reb: 88, phys: 99, clutch: 97 },
    traits: ['全能锋线', '攻防一体'],
    blurb: '迈阿密的两连冠核心，能顶中锋、能持球推进，投篮效率来到生涯巅峰。',
    tagline: '从天赋，到答案。',
    intro: '2012-13 赛季的勒布朗不再只是靠身体冲筐：56.5% 的命中率、40.6% 的三分，加上从一号位防到五号位的换防，他把“全能”变成了实打实的冠军。',
    highlights: [
      '2012-13 常规赛 MVP（生涯第 4 座）',
      '2012、2013 两连冠 + 两连 FMVP',
      '总决赛 G7 中投与三分收割马刺',
      '常规赛 56.5% 命中率、40.6% 三分',
    ],
    salary: 34.5,
  },
  {
    base: 'p099', id: 'p099-lakers20', label: '湖人控场', short: '湖人 20', season: '2019-20',
    age: 35, team: 'LAL', num: 23, era: '2010s', era_cn: '10 年代',
    stats: { ppg: 25.3, rpg: 7.8, apg: 10.2, spg: 1.2, bpg: 0.5 },
    r: { off: 96, def: 94, play: 99, reb: 86, phys: 94, clutch: 97 },
    traits: ['持球大核', '关键先生'],
    blurb: '35 岁的控场大师，用传球和阅读比赛把湖人送回王座，更衣室里的话比扣篮更有分量。',
    tagline: '不飞了，但整座球场还归他管。',
    intro: '2019-20 赛季的勒布朗拿到生涯第一座助攻王，35 岁依然场均 25+7+10。他不再每个回合都冲到篮下，而是用挡拆、错位和提前一拍的传球，把湖人送进园区冠军。',
    highlights: [
      '2019-20 助攻王（场均 10.2 次）',
      '湖人第 17 冠 + 个人第 4 冠、第 4 次 FMVP',
      '季后赛在泡泡园区完成冠军收官',
      '35 岁仍是球队第一组织核心',
    ],
    salary: 31.5,
  },
  {
    base: 'p074', id: 'p074-bulls96', label: '公牛王朝', short: '公牛 96', season: '1995-96',
    age: 33, team: 'CHI', num: 23, era: '1990s', era_cn: '90 年代',
    stats: { ppg: 30.4, rpg: 6.6, apg: 4.3, spg: 2.2, bpg: 0.5 },
    r: { off: 99, def: 97, play: 92, reb: 79, phys: 96, clutch: 99 },
    traits: ['中距离大师', '关键先生'],
    blurb: '72 胜，第一次三连冠之后的第二次开场。后仰还在，杀气更沉。',
    tagline: '72 胜，只是回来收账。',
    intro: '1995-96 赛季的乔丹带着 72 胜 10 负回归王座，包揽常规赛 MVP、得分王和总决赛 MVP。第一次三连冠之后，他把自己的进攻磨成了一套几乎没有多余动作的中距离课程。',
    highlights: [
      '1995-96 常规赛 72 胜 10 负（当时历史第一）',
      '第 4 座 MVP，得分王 + 双一阵',
      '常规赛 30.4 分，总决赛再拿 FMVP',
      '用中距离把球队的进攻变成一门手艺',
    ],
    salary: 34.5,
  },
  {
    base: 'p100', id: 'p100-lakers09', label: '独自封王', short: '湖人 09', season: '2008-09',
    age: 30, team: 'LAL', num: 24, era: '2000s', era_cn: '00 年代',
    stats: { ppg: 26.8, rpg: 5.2, apg: 4.9, spg: 1.5, bpg: 0.4 },
    r: { off: 97, def: 94, play: 88, reb: 76, phys: 95, clutch: 99 },
    traits: ['关键先生', '中距离大师'],
    blurb: '奥尼尔离开之后，第一次独自把冠军举过头顶，曼巴的证明赛季。',
    tagline: '没有鲨鱼，也能自己掀浪。',
    intro: '2008-09 赛季的科比带着湖人拿到 65 胜，并在总决赛击败魔术，拿到离开奥尼尔之后的第一座总冠军和第一座 FMVP。他的出手选择更成熟，但最后一攻依然只认自己的手感。',
    highlights: [
      '2008-09 总冠军 + 首次 FMVP',
      '常规赛 65 胜 17 负，西部第一',
      '总决赛场均 32.4 分 5.6 篮板 7.4 助攻',
      '对魔术的系列赛，把关键球打成日常',
    ],
    salary: 32.5,
  },
  {
    base: 'p075', id: 'p075-magic95', label: '魔术超人', short: '魔术 95', season: '1994-95',
    age: 23, team: 'ORL', num: 32, era: '1990s', era_cn: '90 年代',
    stats: { ppg: 29.3, rpg: 11.4, apg: 2.7, spg: 1.1, bpg: 2.4 },
    r: { off: 98, def: 94, play: 79, reb: 98, phys: 99, clutch: 88 },
    traits: ['内线霸主', '运动天赋'],
    blurb: '奥兰多的年轻超人，抢下篮板就能自己推快攻，篮筐在他面前像玩具。',
    tagline: '奥兰多的篮筐，先学会低头。',
    intro: '1994-95 赛季的奥尼尔只有 23 岁，已经拿到得分王并把魔术带进总决赛。他抢下后场篮板就能自己推反击，整座球馆跟着他一起跑——这是重量与速度不讲道理的组合。',
    highlights: [
      '1994-95 得分王（场均 29.3 分）',
      '生涯第 3 次全明星 + 最佳阵容二阵',
      '带领魔术队史首次杀入总决赛',
      '把力量、速度和娱乐性揉成一个时代的开场',
    ],
    salary: 32.5,
  },
  {
    base: 'p127', id: 'p127-warriors22', label: '王者归来', short: '勇士 22', season: '2021-22',
    age: 33, team: 'GSW', num: 30, era: '2020s', era_cn: '20 年代',
    stats: { ppg: 25.5, rpg: 5.2, apg: 6.3, spg: 1.3, bpg: 0.4 },
    r: { off: 98, def: 88, play: 96, reb: 72, phys: 91, clutch: 97 },
    traits: ['三分核弹', '无球跑动'],
    blurb: '34 岁，重新把勇士带回山顶。跑动、牵制和三分还在，打脸所有说不行的声音。',
    tagline: '还是那个 30 号，又回来了。',
    intro: '2021-22 赛季开始前，没人把勇士放进争冠名单。库里用场均 25.5 分和一轮又一轮无球跑动把球队拖进总决赛，并在第六场拿下生涯第一座 FMVP。',
    highlights: [
      '2021-22 总冠军 + 个人首座 FMVP',
      '总决赛场均 31.2 分 6.0 篮板 5.0 助攻',
      '2021-22 常规赛 25.5 分 6.3 助攻',
      '前一年附加赛出局，次年夺冠',
    ],
    salary: 33,
  },
  {
    base: 'p128', id: 'p128-warriors17', label: '金州复仇', short: '勇士 17', season: '2016-17',
    age: 28, team: 'GSW', num: 35, era: '2010s', era_cn: '10 年代',
    stats: { ppg: 25.1, rpg: 8.3, apg: 4.8, spg: 1.6, bpg: 1.6 },
    r: { off: 99, def: 92, play: 86, reb: 83, phys: 94, clutch: 99 },
    traits: ['无解干拔', '中距离大师'],
    blurb: '去了最会传球的球队，然后在总决赛用最无解的干拔完成复仇。',
    tagline: '最顺的路，用最无解的跳投走完。',
    intro: '2016-17 赛季的杜兰特来到勇士，常规赛 53.7% 命中率、37.5% 三分，总决赛面对骑士场均 35.2 分拿下 FMVP。他的身高和出手点，让“空位”这个词变得不重要。',
    highlights: [
      '2016-17 总冠军 + FMVP',
      '总决赛场均 35.2 分 8.2 篮板 5.4 助攻',
      '常规赛 53.7% 命中率、37.5% 三分',
      '七尺身高，在对位人头顶完成投篮',
    ],
    salary: 31.5,
  },
];

const BASE_BY_ID = Object.fromEntries(POOL.map((p) => [p.id, p]));

// 经典卡有意不填 age：王朝入队年龄走 youngAgeOf（24 岁封顶）、交易市场走 marketAgeOf，
// 填入真实巅峰年龄会改变衰退/退役节奏；真实年龄只在 EDITION_HISTORY 里供图鉴展示。
function defaultEdition(p) {
  return {
    id: p.id, personId: p.id, label: '经典', short: '经典', season: p.peak || '',
    age: p.age ?? null, team: (p.teams || [])[0] || '', num: p.num,
    tagline: '', intro: p.blurb || '', highlights: [],
  };
}

const BASE_CARDS = POOL.map((p) => {
  const meta = BASE_META[p.id];
  const edition = meta ? { ...defaultEdition(p), ...meta } : defaultEdition(p);
  return { ...p, ...(meta?.age != null ? { age: meta.age } : {}), personId: p.id, personEra: p.era, edition };
});

const ALT_CARDS = ALT_SPECS.map((spec) => {
  const base = BASE_BY_ID[spec.base];
  if (!base) return null;
  const r = { ...spec.r };
  return {
    ...base,
    id: spec.id,
    personId: base.id,
    personEra: base.era,
    era: spec.era || base.era,
    era_cn: spec.era_cn || base.era_cn,
    teams: [spec.team],
    num: spec.num,
    age: spec.age,
    peak: spec.season,
    stats: { ...spec.stats },
    r,
    traits: [...(spec.traits || base.traits || [])],
    blurb: spec.blurb || base.blurb,
    salary: spec.salary ?? base.salary,
    overall: calcOverall(r),
    edition: {
      id: spec.id, personId: base.id, label: spec.label, short: spec.short,
      season: spec.season, age: spec.age, team: spec.team, num: spec.num,
      tagline: spec.tagline || '', intro: spec.intro || '', highlights: [...(spec.highlights || [])],
    },
  };
}).filter(Boolean);

function hashOf(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function clampRating(v) {
  return Math.max(45, Math.min(99, Math.round(v)));
}

function scaleStat(v, factor) {
  return Math.round(v * factor * 10) / 10;
}

// 真人分时期标定：历史场均用于参考，不直接换算游戏能力。
const EDITION_RATING_OVERRIDES = {
  "p002-rookie": { off: 92, def: 88, play: 73, reb: 97, phys: 96, clutch: 79 }, // 新秀 MVP：内线主攻
  "p004-rookie": { off: 88, def: 79, play: 95, reb: 78, phys: 92, clutch: 85 }, // 保留组织后卫
  "p004-veteran": { off: 89, def: 80, play: 96, reb: 76, phys: 82, clutch: 95 }, // 暮年主攻改组织，维持总评
  "p012-rookie": { off: 69, def: 83, play: 72, reb: 98, phys: 90, clutch: 76 }, // 新秀 MVP 的篮板
  "p023-veteran": { off: 82, def: 65, play: 66, reb: 68, phys: 71, clutch: 79 }, // 末年仍有 19.2 分，改副攻
  "p025-rookie": { off: 94, def: 91, play: 76, reb: 96, phys: 96, clutch: 84 },
  "p025-veteran": { off: 87, def: 87, play: 75, reb: 86, phys: 77, clutch: 90 },
  "p028-rookie": { off: 77, def: 88, play: 77, reb: 94, phys: 67, clutch: 75 }, // 新秀护框及篮板
  "p040-rookie": { off: 84, def: 54, play: 66, reb: 54, phys: 72, clutch: 72 }, // 新秀主力得分手，改副攻
  "p047-rookie": { off: 89, def: 79, play: 95, reb: 82, phys: 96, clutch: 87 },
  "p047-veteran": { off: 89, def: 85, play: 99, reb: 83, phys: 88, clutch: 99 }, // 暮年保留组织，不调位置；篮板不高于本人巅峰 83
  "p049-rookie": { off: 83, def: 92, play: 70, reb: 94, phys: 90, clutch: 78 }, // 新秀最佳防守二阵与护框
  "p054-rookie": { off: 81, def: 87, play: 63, reb: 89, phys: 88, clutch: 73 }, // 新秀内线防守
  "p076-rookie": { off: 89, def: 92, play: 69, reb: 95, phys: 92, clutch: 77 },
  "p081-rookie": { off: 79, def: 91, play: 57, reb: 90, phys: 83, clutch: 71 }, // 护框与篮板
  "p082-rookie": { off: 70, def: 97, play: 60, reb: 95, phys: 90, clutch: 65 }, // 新秀场均 3 帽，护框与篮板
  "p083-rookie": { off: 76, def: 79, play: 77, reb: 83, phys: 81, clutch: 63 }, // 新秀策应与护框；防守不高于本人巅峰 79
  "p088-rookie": { off: 83, def: 69, play: 69, reb: 56, phys: 83, clutch: 77 }, // 新秀得分手，改副攻
  "p096-rookie": { off: 67, def: 64, play: 90, reb: 61, phys: 79, clutch: 69 }, // 组织而非蓝领
  "p101-rookie": { off: 90, def: 95, play: 77, reb: 96, phys: 94, clutch: 85 },
  "p101-veteran": { off: 84, def: 94, play: 78, reb: 92, phys: 80, clutch: 89 }, // 暮年从进攻与体能转移到防守
  "p133-rookie": { off: 85, def: 80, play: 97, reb: 62, phys: 84, clutch: 85 }, // 新秀组织，保留身价档
  "p137-rookie": { off: 82, def: 90, play: 65, reb: 88, phys: 74, clutch: 69 }, // 新秀短样本仅补护框
  "p156-rookie": { off: 83, def: 56, play: 63, reb: 76, phys: 87, clutch: 62 }, // 短样本只补内线终结
  "p180-rookie": { off: 82, def: 61, play: 66, reb: 62, phys: 79, clutch: 63 }, // 新秀主力得分手，改副攻
  "p184-rookie": { off: 75, def: 89, play: 62, reb: 87, phys: 84, clutch: 66 }, // 护框，保留空间型角色
  "p188-rookie": { off: 71, def: 87, play: 58, reb: 81, phys: 75, clutch: 64 }, // 空间型中锋补护框
  "p194-rookie": { off: 82, def: 56, play: 61, reb: 52, phys: 89, clutch: 64 }, // 新秀主力得分手，改副攻
};

function estimatedArchiveIntro(kind, record) {
  const section = kind === 'rookie' ? '新秀赛季' : '所收录联盟的生涯末季';
  if (!record) return '未核实' + section + '及其效力球队；本卡为游戏推演，不是历史赛季记录。';
  const [, season, league,, teams] = record;
  return section + '：' + season + ' · ' + league + ' · ' + teams.join(' / ')
    + (teams.length > 1 ? '（该季多队合计）' : '') + '。赛季与球队有记录；游戏能力和场均仍是推演值。';
}
// 其余球员补齐新秀/暮年两张推演卡；巅峰卡仍是现有基础卡或手写时期卡。
function generatedCard(base, kind, team, age) {
  const rookie = kind === 'rookie';
  const id = `${base.id}-${rookie ? 'rookie' : 'veteran'}`;
  const jitter = (hashOf(`${base.id}-${kind}`) % 5) - 2;
  const d = rookie
    ? { off: 10, def: 12, play: 9, reb: 4, phys: 2, clutch: 12 }
    : { off: 6, def: 9, play: 5, reb: 6, phys: 12, clutch: 2 };
  const r = {};
  for (const key of Object.keys(d)) r[key] = clampRating(base.r[key] - d[key] + jitter);
  const factor = rookie
    ? { ppg: 0.6, rpg: 0.76, apg: 0.76, spg: 0.78, bpg: 0.78 }
    : { ppg: 0.8, rpg: 0.9, apg: 0.9, spg: 0.85, bpg: 0.85 };
  const stats = {};
  for (const key of Object.keys(factor)) stats[key] = scaleStat(base.stats?.[key] || 0, factor[key]);
  // 有真实赛季数据的，模拟场均向真实值靠拢取中点（六维不动）：暮年 ×0.8 对真实末季太宽容，
  // 引擎出手倾向直接读场均得分，虚高会让暮年卡抢出手像巅峰期；新秀端同理补回出手倾向。
  // 未统计项（null）保留推演值；中点不高于本人巅峰场均，守住推演卡低于巅峰的规矩。
  const history = EDITION_HISTORY[id];
  if (history) {
    const real = history[5];
    ['ppg', 'rpg', 'apg', 'spg', 'bpg'].forEach((key, i) => {
      if (typeof real[i] === 'number') {
        stats[key] = Math.min(base.stats?.[key] || 0, Math.round(((stats[key] + real[i]) / 2) * 10) / 10);
      }
    });
  }
  // 卡面年龄用真实该季年龄（数据现成在 EDITION_HISTORY），没有的维持公式年龄。
  const cardAge = typeof history?.[3] === 'number' ? history[3] : age;
  const originalOverall = calcOverall(r);
  Object.assign(r, EDITION_RATING_OVERRIDES[id]);
  const overall = calcOverall(r);
  // 盲选身价沿用原档位与出卡分布，但名气溢价封顶：不超过按能力定价的公式价 +4M，
  // 免得超巨新秀/暮年卡花巅峰的钱买八折的货；常规球市估价仍读取实战能力。
  const proportionalSalary = Math.max(1, Math.round(base.salary * (originalOverall / (base.overall || originalOverall)) * 2) / 2);
  const salary = Math.min(proportionalSalary, formulaSalary(r, base) + 4);
  const label = rookie ? '新秀时期（推演）' : '暮年时期（推演）';
  const short = rookie ? '新秀（推演）' : '暮年（推演）';
  const tagline = rookie ? '还没到巅峰，先把天赋带上场。' : '速度慢了半拍，脑子还快一步。';
  // 球衣/引擎的球队字段不改；档案只陈述该赛季来源确实列出的球队，不从球员球队数组猜首末站。
  const intro = estimatedArchiveIntro(kind, history);
  const highlights = [];
  return {
    ...base,
    id,
    personId: base.id,
    personEra: base.era,
    teams: team ? [team] : [],
    num: base.num,
    age: cardAge,
    peak: '',
    stats,
    r,
    traits: [...(base.traits || [])],
    blurb: intro,
    salary,
    overall,
    edition: {
      id, personId: base.id, kind, estimated: true,
      label, short, season: '', age: cardAge, team, num: base.num,
      tagline, intro, highlights,
    },
  };
}

const HAND_CARDS = [...BASE_CARDS, ...ALT_CARDS];
const BY_PERSON = HAND_CARDS.reduce((map, card) => {
  if (!map[card.personId]) map[card.personId] = [];
  map[card.personId].push(card);
  return map;
}, {});
// 史实只用于图鉴，不覆盖参与比赛、选秀和存档的时期卡字段。
export function editionStatLine(p) {
  const record = EDITION_HISTORY[p.id];
  if (!record) return { label: '模拟场均', stats: p.stats };
  const [id, season, league, age, teams, [ppg, rpg, apg, spg, bpg]] = record;
  return {
    label: teams.length > 1 ? '赛季场均（合计）' : '赛季场均',
    season, league, age, teams, stats: { ppg, rpg, apg, spg, bpg },
    number: p.id === 'p100' ? 8 : undefined,
    source: `https://www.basketball-reference.com/players/${id[0]}/${id}.html`,
  };
}

// 历史展示专用；不改变存档身份、薪资、球风年代或比赛用数据。跨十年赛季按开季年份归档。
export function archiveEra(p) {
  const season = EDITION_HISTORY[p.id]?.[1] || (!p.edition?.estimated && p.edition?.season);
  return typeof season === 'string' && /^\d{4}[-–]\d{2,4}$/.test(season) ? Math.floor(parseInt(season, 10) / 10) * 10 + 's' : '';
}
export function archiveProse(p) {
  const card = ALL_BY_ID[p.id] || p; // 已有存档可能还带旧的首末站推断文字：显示当前资料，不写回。
  const era = card.edition || {};
  if (era.estimated) return { bio: estimatedArchiveIntro(era.kind, EDITION_HISTORY[card.id]), tagline: era.tagline || '', intro: '', highlights: [] };
  return { bio: card.blurb || '', tagline: era.tagline || '', intro: era.intro && era.intro !== card.blurb ? era.intro : '', highlights: era.highlights || [] };
}

export function archiveEditionLabel(p) {
  if (EDITION_HISTORY[p.id] && p.edition?.kind === 'rookie') return '新秀赛季';
  if (EDITION_HISTORY[p.id] && p.edition?.kind === 'veteran') return '生涯末季';
  return editionShort(p) || '经典';
}

const GENERATED_CARDS = [];
for (const p of POOL) {
  const existing = BY_PERSON[p.id] || [];
  if (existing.length >= 3) continue;
  const teams = (p.teams || []).filter(Boolean);
  const first = teams[0] || '';
  const last = teams[teams.length - 1] || first;
  const ages = existing.map((c) => c.edition?.age ?? c.age).filter((a) => typeof a === 'number');
  const rookieAge = 19 + (hashOf(`${p.id}-age`) % 2);
  const veteranAge = Math.min(40, Math.max(35, Math.round(ages.length ? Math.max(...ages) : 30) + 4 + (hashOf(`${p.id}-vetage`) % 3)));
  if (existing.length === 2) {
    const usedTeams = new Set(existing.map((c) => c.edition?.team).filter(Boolean));
    if (last && !usedTeams.has(last)) GENERATED_CARDS.push(generatedCard(p, 'veteran', last, veteranAge));
    else GENERATED_CARDS.push(generatedCard(p, 'rookie', first, rookieAge));
  } else {
    GENERATED_CARDS.push(generatedCard(p, 'rookie', first, rookieAge));
    GENERATED_CARDS.push(generatedCard(p, 'veteran', last, veteranAge));
  }
}

/** 全部可上场的卡：202 张基础卡 + 7 张手写时期卡 + 其余推演时期卡（每人共 3 张）。旧数据/旧种子仍用 POOL。 */
export const ALL_PLAYERS = [...HAND_CARDS, ...GENERATED_CARDS];
export const ALL_BY_ID = Object.fromEntries(ALL_PLAYERS.map((p) => [p.id, p]));
export const BASE_CARDS_BY_ID = Object.fromEntries(BASE_CARDS.map((p) => [p.id, p]));

/** 按球员身份分组：第一位是默认版本，后面是追加时期。 */
export const PERSON_EDITIONS = ALL_PLAYERS.reduce((map, p) => {
  const id = personIdOf(p);
  if (!map[id]) map[id] = [];
  map[id].push(p);
  return map;
}, {});

export function editionsOf(personId) {
  return PERSON_EDITIONS[personId] || [];
}

export function editionOf(p) {
  return p?.edition || defaultEdition(p || {});
}
