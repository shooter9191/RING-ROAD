import { playClutchShot } from './court-pixel.js';
import { paletteOf } from '../data/chain-rewards.js';
import { matchUniforms } from '../data/uniforms.js';
import { playerFace } from './photo.js';

import { shotLabel } from '../sim/game-milestones.js';
export { shotLabel };

export async function replayFinalShot(game, run, team) {
  const shot = game.lastAttempt;
  if (!shot) return;
  const { side, by, kind } = shot;
  const other = side === 'us' ? 'them' : 'us';
  const player = game.rosters[side].find(p => p.id === by);
  if (!player) return;
  const defense = game.rosters[other];
  const defender = defense.find(p => p.id === shot.blocker) || defense.find(p => game.onCourt[other].includes(p.id));
  const uniforms = matchUniforms(run, paletteOf(run), team, game.home);
  const colors = { us: uniforms.us.base, them: uniforms.them.base };
  const score = shot.score || game.score;
  try {
    return await playClutchShot({
      player, defender, side, made: kind === 'make', blocked: shot.blocked || /盖掉/.test(shot.text || ''),
      portrait: playerFace(player, { cls: 'pc-portrait', num: false, lazy: false, uniform:uniforms[side] }),
      points: shot.pts || shot.attempt || 2,
      label: shotLabel(shot, game.score),
      usAbbr: run.team?.abbr || 'MAM', themAbbr: team?.abbr || (game.oppName || 'OPP').slice(0, 3),
      usScore: score.us, themScore: score.them,
      color: colors[side], oppColor: colors[other],
      uniform: uniforms[side], oppUniform: uniforms[other],
      clock: shot.clock,
    });
  } catch { /* 回放失败不阻断比赛结算 */ }
}
