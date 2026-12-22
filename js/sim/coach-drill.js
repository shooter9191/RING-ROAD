// 教学专用的一次进攻：只创建临时比赛。没有存档/结算、成就、网络或排行榜入口。
import { POOL, POOL_BY_ID } from '../data/players.js';
import { findTeam } from '../data/teams.js';
import { coachRead, opponentTacticsFor } from '../data/scouting.js';
import { teamProfile } from './ratings.js';
import { CLUTCH_PLAYS, DEF_TACTICS, clockText, createGame, makeOpponent, simulate } from './engine.js';

const SEED = 6096; // 固定训练局面，重试可以对比选择，不是可以重掷的赛季比赛。
const FIVE = ['p127', 'p109', 'p108', 'p101', 'p049']; // 教学阵容，不是历史球队
const LEADS = ['p127', 'p049']; // 同一次练习，让两位风格相反的球员争取球权
const START = { us: 98, them: 100, clock: 18 };

function freshGame() {
  const roster = FIVE.map((id) => structuredClone(POOL_BY_ID[id]));
  const profile = teamProfile({ roster, lineup: { starters: FIVE, bench: [] }, system: 'system' });
  const opponent = makeOpponent(findTeam('ch2004'), POOL.filter((p) => !FIVE.includes(p.id)), SEED);
  const g = createGame({ profile, opponent, seed: SEED });
  g.q = 4;
  g.clock = START.clock;
  g.score = { us: START.us, them: START.them };
  g.clutchStarted = true;
  g.tactics.them = opponentTacticsFor(g.oppPlanId, g.score.us - g.score.them);
  return g;
}

export function drillBrief() {
  const g = freshGame();
  const read = coachRead(g.oppPlanId, g.seed, 0);
  const est = opponentTacticsFor(read.guessId, g.score.us - g.score.them);
  return {
    score: `${START.us} : ${START.them}`, clock: clockText(START.clock), opponent: g.oppName,
    read: `助教估计对面会用${DEF_TACTICS.find((t) => t.id === est.def).name}，只是判断，还没亮牌。`,
    plays: CLUTCH_PLAYS.map(({ id, name, desc }) => ({ id, name, desc })),
    leads: LEADS.map((id) => ({ id, name: POOL_BY_ID[id].cn, pos: POOL_BY_ID[id].pos })),
  };
}

export function playDrill(playId, leadId) {
  const plan = CLUTCH_PLAYS.find((p) => p.id === playId);
  if (!plan || !LEADS.includes(leadId)) return null;
  const g = freshGame();
  // 和临场关键回合相同：主攻人获得更多球权，而不是指定谁必定出手。
  g.clutch = { play: plan.id, shooterId: leadId, tempo: plan.tempo };
  g.tactics.us.off = plan.id;
  simulate(g, { stopAtClutch: false, maxPossessions: 1 });
  const ev = g.courtEvents.at(-1);
  const player = g.rosters.us.find((p) => p.id === ev?.by);
  const delta = g.score.us - START.us;
  const result = delta === 0 ? '这一攻没得分' : g.score.us > g.score.them ? '这一攻反超' : g.score.us === g.score.them ? '这一攻追平' : '这一攻缩小分差';
  const focus = POOL_BY_ID[leadId].cn;
  const action = ev?.kind === 'to' ? '处理球' : ev?.kind === 'ft' ? '走上罚球线' : '出手';
  const insight = player
    ? `你让${focus}主攻。实际由${player.cn}${action}；点名会倾斜球权，不是把投篮锁给某一个人。`
    : '战术决定球队更想得到哪种机会，并不保证指定球员出手。';
  return { result, score: `${g.score.us} : ${g.score.them}`, clock: clockText(ev?.clock ?? Math.max(0, g.clock)),
    play: plan.name, report: ev?.text || '本次进攻结束。', insight, points: delta };
}
