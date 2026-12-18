// 赛前侦察：把对手的阵容和打法摊开，再给三个「赛前部署」让玩家做一次真正的选择。
import { hashStr } from '../ui/hash.js';

const STYLE_TIP = {
  快: { text: '节奏快，转换进攻多', warn: '放他们跑起来会被打穿' },
  投: { text: '三分比重高，空间拉开', warn: '收缩护框等于送空位' },
  磨: { text: '半场绞杀，回合数少', warn: '跟他们对磨，比分会很难看' },
  单: { text: '单打多，依赖核心', warn: '夹击核心是有效的' },
  传: { text: '传导多，助攻高', warn: '包夹会被传导打穿' },
};

/** 赛前部署：作用在比赛引擎的球队加成上 */
export const PLANS = [
  {
    id: 'lock-star',
    name: '死守核心',
    desc: '全场夹击对方第一得分点，赌其余人手冷。代价是自己的进攻会变钝。',
    effect: { us: { off: -1 }, them: { off: -3.5 } },
    hint: '对方依赖单打时最有效',
  },
  {
    id: 'pack-paint',
    name: '收缩护框',
    desc: '放外线、收禁区。他们会在外面投更多三分。',
    effect: { us: { def: 2.5 }, them: { off: 1 } },
    // 真正的代价：对面出手更多三分（打内线队很好用，打射手队是自杀）
    mods: { themThree: 0.12 },
    hint: '对面三分比重低时最有效',
  },
  {
    id: 'run-and-gun',
    name: '提速对攻',
    desc: '把回合数拉起来。两边都能多打几个回合——谁更强，谁更赚。',
    effect: { us: { off: 2.5 }, them: { off: 2.5 }, pace: 5 },
    hint: '纸面强于对手时最合适',
  },
];

export const PLAN_BY_ID = Object.fromEntries(PLANS.map((p) => [p.id, p]));

/**
 * 生成一份对手侦察报告
 * @param {object} team 传奇队（含 five / style / off / def）
 * @param {object[]} players makeOpponent 造出来的八人
 * @param {object} profile 我方球队档案（用来标「相对强弱」）
 */
export function scoutReport(team, players, profile) {
  const five = players.slice(0, 5);
  const stars = five
    .map((p) => ({ p, score: p.r.off * 0.6 + p.r.play * 0.15 + p.r.clutch * 0.25 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const style = STYLE_TIP[team.style] || STYLE_TIP['磨'];
  const gap = (team.off + team.def) / 2 - (profile?.overall ?? 80);
  const edge = gap >= 5 ? '明显强于我们' : gap >= 2 ? '略强于我们' : gap > -2 ? '与我们相当' : gap > -5 ? '略弱于我们' : '明显弱于我们';
  const balance = team.off - team.def;
  const shape = balance >= 4 ? '攻强守弱' : balance <= -4 ? '守强攻弱' : '攻守均衡';
  return { five, stars, style, edge, shape, gap };
}

// 推荐表按 tools/plan-check.mjs 的实测结果来（每种风格谁最优就推谁）
const RECO = {
  快: { id: 'lock-star', why: '转换得分多，先掐掉他们的第一点' },
  投: { id: 'run-and-gun', why: '射手队怕体力，把节奏拉起来对攻' },
  磨: { id: 'pack-paint', why: '半场绞杀，收禁区让他们只能在外面投' },
  单: { id: 'lock-star', why: '单打多，夹到核心身上他们就没招了' },
  传: { id: 'pack-paint', why: '传导多，收禁区让球往外线走' },
};

/** 根据对手打法推荐一条赛前部署（只是提示，玩家可以不听） */
export function recommendPlan(report, team) {
  const r = RECO[team.style];
  if (r) return r;
  const gap = report.stars.length > 1 ? report.stars[0].score - report.stars[1].score : 20;
  if (gap >= 12) return { id: 'lock-star', why: '他们太依赖那一个核心' };
  return { id: 'pack-paint', why: '先收住禁区，逼他们在外线解决' };
}

/** 教练组：等级由社媒档位决定，只提高“解读对手”的准确度，不加球队能力 */
export const COACH_LEVELS = [
  { id: 0, name: '临时教练组', acc: 0.30, candidates: 3, confidence: '只看出大概' },
  { id: 1, name: '助教团队', acc: 0.45, candidates: 3, confidence: '参考级' },
  { id: 2, name: '录像分析师', acc: 0.62, candidates: 2, confidence: '较可信' },
  { id: 3, name: '战术教练组', acc: 0.82, candidates: 2, confidence: '高可信' },
  { id: 4, name: '冠军智囊团', acc: 0.95, candidates: 1, confidence: '几乎确定' },
];

export function coachStaffForTier(tierId) {
  return COACH_LEVELS[Math.max(0, Math.min(COACH_LEVELS.length - 1, Number(tierId) || 0))];
}

/** 对手每场的隐藏比赛计划：种子 + 风格决定，不消耗比赛随机数 */
export function opponentPlanFor(seed, style) {
  const byStyle = { 快: 'run-and-gun', 投: 'pack-paint', 磨: 'pack-paint', 单: 'lock-star', 传: 'run-and-gun' };
  const preferred = byStyle[style] || 'pack-paint';
  const roll = hashStr(`${seed}:${style}:opp-plan`) % 10;
  const id = roll < 6 ? preferred : PLANS[hashStr(`${seed}:${style}:opp-plan-alt`) % PLANS.length].id;
  return PLAN_BY_ID[id] || PLANS[0];
}

/** 对手计划的落位与节间调整（按比分，确定性的，快进和临场同一条路） */
export function opponentTacticsFor(planId, diff = 0) {
  const base = {
    'lock-star': { off: 'iso', def: 'double' },
    'pack-paint': { off: 'paint', def: 'zone' },
    'run-and-gun': { off: 'fast', def: 'man' },
  }[planId] || { off: 'balanced', def: 'man' };
  if (diff <= -8) return { off: 'three', def: 'press' }; // 对面落后 8 分：抢三分 + 紧逼
  if (diff >= 8) return { off: 'paint', def: 'zone' }; // 对面领先 8 分：压节奏 + 联防
  return base;
}

/** 教练组解读：低等级会看错；高等级候选更少、更准。确定性，可重放。 */
export function coachRead(planId, seed, level = 0) {
  const staff = COACH_LEVELS[Math.max(0, Math.min(COACH_LEVELS.length - 1, Number(level) || 0))];
  const truePlan = PLAN_BY_ID[planId] || PLANS[0];
  const hitRoll = hashStr(`${seed}:coach:${staff.id}`) % 100;
  const wrongs = PLANS.filter((p) => p.id !== truePlan.id);
  const guess = hitRoll < staff.acc * 100 || !wrongs.length
    ? truePlan
    : wrongs[hashStr(`${seed}:coach:wrong:${staff.id}`) % wrongs.length] || truePlan;
  const others = PLANS.filter((p) => p.id !== guess.id)
    .sort((a, b) => hashStr(`${seed}:coach:cand:${a.id}`) - hashStr(`${seed}:coach:cand:${b.id}`));
  const candidates = [guess, ...others].slice(0, Math.max(1, staff.candidates));
  return {
    staff,
    guessId: guess.id,
    guessName: guess.name,
    confidence: staff.confidence,
    candidates: candidates.map((p) => ({ id: p.id, name: p.name, desc: p.desc })),
    correct: guess.id === truePlan.id,
  };
}
