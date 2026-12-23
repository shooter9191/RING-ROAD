// 一次真实运动战出手的最小回放资料。只冻结上场球员与当时比分，不存回合队列或整份球队。
import { paletteOf } from '../data/chain-rewards.js';
import { matchUniforms } from '../data/uniforms.js';
import { shotLabel } from './game-milestones.js';

const scoreOf = score => score && ['us', 'them'].every(k => Number.isInteger(score[k]) && score[k] >= 0);
const positivePeriod = q => Number.isInteger(q) && q >= 1;
const realClock = c => Number.isFinite(c) && c >= 0;
const sideOf = side => side === 'us' || side === 'them';

function playerAtGame(p) {
  if (!p?.id || !p.cn) return null;
  // 仅留下像素人物外观和动作选择使用的字段；不从当前阵容、球星榜补人。
  const who = Object.fromEntries(['id','sourceId','personId','faceId','cn','en','era','pos','num']
    .filter(k => p[k] != null).map(k => [k,p[k]]));
  if (Array.isArray(p.traits)) who.traits = [...p.traits];
  if (p.r) who.r = Object.fromEntries(['off','def','phys','clutch'].filter(k => Number.isFinite(p.r[k])).map(k => [k,p.r[k]]));
  return who;
}

export function hasFinalAttempt(shot) {
  return !!(shot?.v === 1 && typeof shot.player?.cn === 'string' && shot.player.cn && shot.player.id
    && sideOf(shot.side) && positivePeriod(shot.q) && realClock(shot.clock)
    && ['make','miss'].includes(shot.kind) && [2,3].includes(shot.points) && scoreOf(shot.score));
}

export const replayAttemptOf = game => game?.replayBoardAttempt || game?.lastAttempt;

// 只在实际同场的人里选画面演员，不推断真实盯人、技术统计或防守贡献。
function stagedMatchup(player, five) {
  const positions = ['PG','SG','SF','PF','C'];
  const idx = positions.indexOf(player.pos);
  if (idx < 0) return null;
  return five.find(p => p.pos === player.pos) || five.find(p => p.altPos === player.pos)
    || five.find(p => positions.includes(p.pos) && Math.abs(positions.indexOf(p.pos) - idx) === 1);
}

export function finalAttemptSnapshot(game, run, team) {
  const shot = replayAttemptOf(game);
  if (!shot || !sideOf(shot.side) || !scoreOf(game.score) || !scoreOf(shot.score)) return null;
  const other = shot.side === 'us' ? 'them' : 'us';
  const player = playerAtGame(game.rosters?.[shot.side]?.find(p => p.id === shot.by));
  const roster = game.rosters?.[other] || [];
  const floor = shot.onCourt?.[other];
  const five = Array.isArray(floor) ? floor.map(id => roster.find(p => p.id === id)).filter(Boolean) : [];
  // 已知封盖者优先；有干扰记录但没有记录谁封盖时，不把干扰者画成封盖者。
  const points = shot.kind === 'make' ? shot.pts : shot.attempt;
  const fact = { v: 1, player, side: shot.side, q: shot.q, clock: shot.clock, kind: shot.kind,
    points, score: { us: shot.score.us, them: shot.score.them },
    blocked: shot.kind === 'miss' && !!(shot.blocked || /盖掉/.test(shot.text || '')) };
  if (!hasFinalAttempt(fact)) return null;
  const id = fact.blocked ? shot.blocker : shot.foulerId || shot.sigDefender;
  const defender = id && playerAtGame((Array.isArray(floor) ? five : roster).find(p => p.id === id));
  if (defender) fact.defender = defender;
  else if (!fact.blocked) {
    const actor = playerAtGame(stagedMatchup(player, five));
    if (actor) fact.stagedDefender = actor;
  }
  const opp = team || { name: game.oppName, abbr: game.oppAbbr, color: game.oppColor };
  fact.usAbbr = run?.team?.abbr || '我方';
  fact.themAbbr = opp.abbr || game.oppName || '对手';
  fact.label = shot.q >= 4 && shot.q === game.q ? shotLabel(shot, game.score) : '最后一次运动战出手';
  const kits = matchUniforms(run, paletteOf(run), opp, game.home);
  fact.uniforms = { us: kits.us, them: kits.them };
  return fact;
}

export function attemptTime(shot) {
  const sec = Math.ceil(shot.clock);
  return `${shot.q <= 4 ? '第 ' + shot.q + ' 节' : '加时 ' + (shot.q - 4)} · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
