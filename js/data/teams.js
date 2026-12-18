// 联盟对手注册表：每局从「历年冠军」里固定抽 15 支球队。
// 跨季保持同一批队，选秀签位与未来资产才有稳定的东家；每季赛程、状态和新人仍会变。

import { rng, shuffle } from '../ui/dom.js';
import { CHAMPION_TEAMS } from './champions.js';
import { LEGEND_TEAMS } from './league.js';

/** 本局的 15 支对手（按种子固定，不随赛季轮换） */
export function seasonTeams(run) {
  const r = rng((run.seed ^ 0x2545f491) >>> 0);
  return shuffle(r, CHAMPION_TEAMS).slice(0, 15);
}

/** 按 id 找队：冠军优先，找不到再找那 15 支手工传奇队 */
export function findTeam(id) {
  return CHAMPION_TEAMS.find((t) => t.id === id) || LEGEND_TEAMS.find((t) => t.id === id) || null;
}
