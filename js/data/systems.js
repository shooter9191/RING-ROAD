// 七套体系：选秀之前先定体系，它会告诉你这支队的「核心位置」，
// 选秀时的核心位会开更高一档的牌。凑不齐阵容门槛只吃一半效果。
//
// 数值口径（见 docs/NUMBERS.md）：B 类起始值，靠无头模拟校准。
// 每项加成作用在球队评分（1 分 ≈ 1 个赛季净胜分级别的小幅影响）。

export const SYSTEMS = [
  {
    id: 'run-gun',
    name: '跑轰七秒',
    en: 'RUN & GUN',
    tag: '节奏',
    core: ['PG', 'SG'],
    desc: '抢下篮板就往前推，不落阵地。回合数堆上去，火力换体能。',
    effect: { off: 3.5, pace: 9, def: -3, phys: 2 },
    req: { key: 'phys', label: '全队体能均值 ≥ 76', min: 76, avg: true },
    partial: 0.55,
    blurb: '第四节掉速之前，先把分差拉开。',
    style: '快',
  },
  {
    id: 'twin-towers',
    name: '双塔内线',
    en: 'TWIN TOWERS',
    tag: '内线',
    core: ['PF', 'C'],
    desc: '两个大个子同时站在禁区，篮板和护框直接碾过去。',
    effect: { reb: 8, def: 3, off: -1, pace: -5 },
    req: { key: 'bigs', label: '队内至少 2 名篮板 ≥ 80 的内线（PF/C）', min: 2, count: true },
    partial: 0.5,
    blurb: '篮板赢了，比赛就赢了一半。',
    style: '磨',
  },
  {
    id: 'grit',
    name: '铁血防守',
    en: 'GRIT & GRIND',
    tag: '防守',
    core: ['C', 'PF'],
    desc: '每个回合都把对手拖进泥地里。进攻丑一点没关系。',
    effect: { def: 7, off: -2.5, pace: -6, phys: 1 },
    req: { key: 'def', label: '全队防守均值 ≥ 78', min: 78, avg: true },
    partial: 0.55,
    blurb: '让对面得分不过百，你只需要多得一分。',
    style: '磨',
  },
  {
    id: 'pace-space',
    name: '空间五外',
    en: 'PACE & SPACE',
    tag: '三分',
    core: ['SG', 'SF'],
    desc: '五个人都站到三分线外，把禁区清空。手感来了就是雨。',
    effect: { off: 5, play: 2, pace: 5, reb: -4 },
    req: { key: 'shooters', label: '队内至少 2 名射手（三分标签或组织 ≥ 80）', min: 2, count: true },
    partial: 0.5,
    blurb: '空位出来了，球进不进是另一回事。',
    style: '投',
  },
  {
    id: 'iso',
    name: '巨星单打',
    en: 'ISO BALL',
    tag: '球权',
    core: ['SG', 'SF'],
    desc: '把球给最强的那个，剩下四个人拉开。简单，但只有一种解法。',
    effect: { off: 4, clutch: 7, play: -4, chem: -3 },
    req: { key: 'star', label: '队内至少 1 名火力 ≥ 90 的球员', min: 1, count: true },
    partial: 0.5,
    blurb: '把最后两分钟交给那个人，输赢都认。',
    style: '单',
  },
  {
    id: 'motion',
    name: '动态进攻',
    en: 'MOTION',
    tag: '团队',
    core: ['PG', 'SF'],
    desc: '不停传导、不停跑位。人人都能出手，人人都得跑。',
    effect: { play: 6, chem: 6, off: 1, phys: -2 },
    req: { key: 'play', label: '全队组织均值 ≥ 76', min: 76, avg: true },
    partial: 0.55,
    blurb: '球动人动，防守就永远慢半拍。',
    style: '传',
  },
  {
    id: 'system',
    name: '学院派',
    en: 'THE SYSTEM',
    tag: '执行',
    core: ['PG', 'PF'],
    desc: '没有特权球员，只有正确的选择。稳，也不容易崩。',
    effect: { play: 2, def: 2, chem: 8, off: -1 },
    req: null,
    partial: 1,
    blurb: '每晚都做对的事，七场之后你就赢了。',
    style: '稳',
  },
];

export const SYSTEM_BY_ID = Object.fromEntries(SYSTEMS.map((s) => [s.id, s]));

/** 判断体系门槛是否达成，返回 { ok, ratio, note } */
export function checkSystem(system, profile) {
  if (!system.req) return { ok: true, ratio: 1, note: '无条件' };
  const { key, min, avg, count } = system.req;
  if (avg) {
    const v = profile.avg?.[key] ?? 0;
    const ok = v >= min;
    return { ok, ratio: ok ? 1 : Math.max(0.4, v / min), note: `全队平均 ${Math.round(v)}` };
  }
  if (count) {
    const v = key === 'shooters' ? profile.shooters : key === 'star' ? profile.stars : key === 'bigs' ? profile.bigs : 0;
    const ok = v >= min;
    return { ok, ratio: ok ? 1 : Math.max(0.4, v / min), note: `目前 ${v} / ${min}` };
  }
  return { ok: true, ratio: 1, note: '' };
}

/** 体系的核心位置（选秀核心位的依据） */
export function corePositions(systemId) {
  return (SYSTEM_BY_ID[systemId] || SYSTEM_BY_ID.system).core || [];
}
