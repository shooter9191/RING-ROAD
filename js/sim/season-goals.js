// 只保存目标和领奖凭据。进度直接从常规赛赛果推算，季后赛不会计入。
import { overallOf } from './ratings.js';

export const GOALS = [
  {
    id: 'wins', name: '稳扎稳打', target: 4, bonus: 2,
    rule: '拿下 4 场胜利', hit: ({ us, them }) => us > them,
  },
  {
    id: 'attack', name: '火力全开', target: 4, bonus: 3,
    rule: '4 场得分至少 120', hit: ({ us }) => us >= 120,
  },
  {
    id: 'defense', name: '铜墙铁壁', target: 3, bonus: 4,
    rule: '3 场失分不超过 105', hit: ({ them }) => them <= 105,
  },
];

export const SKILLS = { off: '进攻', def: '防守', clutch: '关键球' };

export function selectGoal(run, id) {
  const { season } = run;
  if (run.phase !== 'season' || season.idx || !GOALS.some((g) => g.id === id)) return false;
  season.goal = { id };
  return true;
}

export function goalProgress(season) {
  const goal = GOALS.find((g) => g.id === season.goal?.id);
  if (!goal) return null;
  const marks = season.games.map(({ result }) => result ? goal.hit(result) : null);
  const count = marks.filter(Boolean).length;
  const remaining = season.games.length - season.idx;
  return {
    goal, marks, count, remaining, earned: count >= goal.target,
    missed: count + remaining < goal.target, reward: season.goal.reward,
  };
}

export function goalFeedback(season) {
  const p = goalProgress(season);
  if (!p || p.reward || !season.idx) return '';
  const { goal, marks, count } = p;
  if (p.earned) {
    if (!marks[season.idx - 1] || count > goal.target) return '';
    return `${goal.name}达成！${p.remaining ? '常规赛页' : '赛季结算页'}可领个人特训 +${goal.bonus}`;
  }
  if (p.missed) return '';
  return `${goal.name} ${count}/${goal.target} · 本场${marks[season.idx - 1] ? '达标' : '未达标'}`;
}

export function claimTraining(run, playerId, skill) {
  if (!['season', 'result'].includes(run.phase) || run.offseason) return null;
  const progress = goalProgress(run.season);
  if (!progress?.earned || progress.reward || !Object.hasOwn(SKILLS, skill)) return null;
  const player = run.roster.find((p) => p.id === playerId);
  const before = player?.r[skill];
  if (!Number.isFinite(before) || before >= 99) return null;
  const after = Math.min(99, before + progress.goal.bonus);
  // 首次选秀时球员与历史池共用 r，不可直接修改其中的字段。
  player.r = { ...player.r, [skill]: after };
  player.overall = Math.round(overallOf(player.r) * 10) / 10;
  player.peakOvr = Math.max(player.peakOvr || 0, player.overall);
  const reward = { playerId, name: player.cn, skill, before, after };
  run.season.goal.reward = reward;
  return reward;
}
