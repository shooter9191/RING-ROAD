import { playClutchShot } from './court-pixel.js';
import { paletteOf } from '../data/chain-rewards.js';
import { matchUniforms } from '../data/uniforms.js';
import { playerFace } from './photo.js';

// 按投篮方视角判断。严禁把追分球、罚球后的上一球或加时前的出手说成绝杀。
export function shotLabel(shot, score) {
  const own = shot.side === 'us';
  const atShot = shot.score || score;
  const lead = (atShot.us - atShot.them) * (own ? 1 : -1);
  const scoredLater = atShot.us !== score.us || atShot.them !== score.them;
  if (shot.kind === 'make') {
    if (lead === 0) return '追平比分';
    if (lead > 0 && lead <= shot.pts && !shot.andOne && !scoredLater) {
      if (shot.clock <= 1) return own ? '绝杀' : '被绝杀';
      return own ? '制胜一球' : '对手制胜球';
    }
    return lead < 0 ? '追分命中' : '终场前命中';
  }
  if (lead < 0 && -lead <= shot.attempt) return -lead === shot.attempt ? '追平未果' : '反超未果';
  return '最后一投';
}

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
