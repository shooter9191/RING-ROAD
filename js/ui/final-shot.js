import { playClutchShot } from './court-pixel.js';

// 按投篮方视角判断。严禁把追分球、罚球后的上一球或加时前的出手说成绝杀。
export function shotLabel(shot, score) {
  const own = shot.side === 'us';
  const lead = (score.us - score.them) * (own ? 1 : -1);
  if (shot.kind === 'make') {
    if (lead > 0 && lead <= shot.pts && !shot.andOne) {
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
  if (!shot || shot.q < 4 || shot.q !== game.q || shot.clock > 120 || shot.kind === 'ft') return;
  const { side, by, kind } = shot;
  const other = side === 'us' ? 'them' : 'us';
  const player = game.rosters[side].find(p => p.id === by);
  if (!player) return;
  const defender = game.rosters[other].find(p => game.onCourt[other].includes(p.id));
  const colors = { us: run.team?.palette?.primary || '#f2b23c', them: team?.color || '#3d6fb5' };
  const dark = { us: run.team?.palette?.dark || '#8c5a1f', them: '#1f3d69' };
  try {
    return await playClutchShot({
      player, defender, side, made: kind === 'make', blocked: /盖掉/.test(shot.text || ''),
      points: shot.pts || shot.attempt,
      label: shotLabel(shot, game.score),
      usAbbr: run.team?.abbr || 'MAM', themAbbr: team?.abbr || (game.oppName || 'OPP').slice(0, 3),
      usScore: game.score.us, themScore: game.score.them,
      color: colors[side], dark: dark[side], oppColor: colors[other], oppDark: dark[other],
      clock: shot.clock,
    });
  } catch { /* 回放失败不阻断比赛结算 */ }
}
