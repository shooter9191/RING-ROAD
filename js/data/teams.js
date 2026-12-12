// 对手注册表：每年随机从「历年冠军」里抽 15 支当这个赛季的对手。
// 一季之内固定（同 seed + 同赛季号 → 同一批队），换季就换一批。

import { rng, shuffle } from '../ui/dom.js';
import { CHAMPION_TEAMS } from './champions.js';
import { LEGEND_TEAMS } from './league.js';

/** 本赛季的 15 支对手（按种子和赛季号固定） */
export function seasonTeams(run) {
  const r = rng((run.seed ^ 0x2545f491 ^ ((run.seasonNo || 1) * 2654435761)) >>> 0);
  return shuffle(r, CHAMPION_TEAMS).slice(0, 15);
}

/** 按 id 找队：冠军优先，找不到再找那 15 支手工传奇队 */
export function findTeam(id) {
  return CHAMPION_TEAMS.find((t) => t.id === id) || LEGEND_TEAMS.find((t) => t.id === id) || null;
}
