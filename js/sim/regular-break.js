import {matchesOfficialGame} from './official-court.js';
// 常规赛唯一一个节末停点随原存档一起写。临场引擎按 seed、实际钟/比分及球权计数取样；
// 保留整个比赛的 JSON 状态（含随机数偏移、轮换等新增状态），而非按比分重建一局。
import { regularGameSeed } from './regular-game-seed.js';

const clone = value => JSON.parse(JSON.stringify(value));
const validPoints = n => Number.isSafeInteger(n) && n >= 0;
const sides = ['us', 'them'];
function fixtureKey(run) {
  const f = run?.season?.games?.[run.season.idx];
  return f && !f.result && run.phase === 'season'
    ? JSON.stringify([run.runId, run.seed, run.seasonNo || 1, run.season.idx, f.oppId, !!f.home]) : null;
}

function validBoundary(g, run) {
  if (!g || g.stage !== 'break' || g.clock !== 0 || ![1,2,3].includes(g.q) ||
      g.seed !== regularGameSeed(run) || !Array.isArray(g.quarters) || g.quarters.length !== g.q ||
      !g.rotationStarters || !g.planBase || !g.run || !g.possession) return false;
  if(!matchesOfficialGame(run,g,run.season?.games?.[run.season.idx]?.oppId,{regularIndex:run.season.idx}))return false;
  return sides.every(side => {
    const ps = g.rosters?.[side], on = g.onCourt?.[side];
    if (!Array.isArray(ps) || ps.length < 5 || !Array.isArray(on) || on.length !== 5 ||
        !g.tactics?.[side] || !g.bonus?.[side] || !g.teamRating?.[side] ||
        !validPoints(g.score?.[side]) || !validPoints(g.timeouts?.[side]) ||
        g.quarters.some(q=>!validPoints(q?.[side])) ||
        g.quarters.reduce((n,q)=>n+q[side],0) !== g.score[side]) return false;
    const ids = new Set(ps.map(p=>p?.id));
    return ids.size === ps.length && new Set(on).size === 5 && on.every(id=>ids.has(id)) &&
      ps.every(p=>p?.r && g.state?.[p.id] && g.box?.[p.id]?.side === side) &&
      (side !== 'us' || (run.roster?.length === ids.size && run.roster.every(p=>ids.has(p.id))));
  });
}

export function makeRegularBreak(run, game, choices = {}) {
  const key = fixtureKey(run);
  if (!key || !validBoundary(game, run)) return null;
  // 只略过已经播过的上一批美术队列；裁判事实、投篮记录和两队各球员统计都保留。
  const { courtEvents, ...state } = game;
  return { v:1, key, game:clone(state), choices:clone(choices) };
}

export function regularBreakOf(run) {
  const cp = run?.regularBreak;
  return cp?.v === 1 && cp.key === fixtureKey(run) && validBoundary(cp.game, run) ? cp : null;
}

export function resumeRegularBreak(run) {
  const cp = regularBreakOf(run);
  // 不能把当前节的实时对象挂回已保存停点；否则下节中途退出会保存半个回合。
  return cp && { game:clone(cp.game), choices:clone(cp.choices || {}) };
}
