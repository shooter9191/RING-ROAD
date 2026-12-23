import { POS_ORDER, positionsOf } from './ratings.js';
import { medicalRestriction, preserveReserve } from './fourth-reserve.js';
import { hashStr } from '../ui/hash.js';

const opposite = s => s === 'us' ? 'them' : 'us';
const byPos = (a,b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos);

// 球场的五个防守任务是互斥的，即便两个球员主位置相同。点名防守时互换任务，而非两人守同一个人。
export function floorCoverage(game, side, off, def) {
  const offense = [...off].sort(byPos), defense = [...def].sort(byPos);
  if (side === 'them' && game.matchup) {
    const i = offense.findIndex(p => p.id === game.matchup.oppId);
    const j = defense.findIndex(p => p.id === game.matchup.usId);
    if (i >= 0 && j >= 0 && defense[i]) [defense[i],defense[j]] = [defense[j],defense[i]];
  }
  return {offense,defense};
}

// 只据本次出手的对位、换防、夹击与真实干扰选接触者，不看犯规数、也不从整队随机指派。
export function shotContact(game, side, off, def, shooter, {contestId, trap, pair, inside, attempt = 1}) {
  const {offense,defense} = floorCoverage(game,side,off,def);
  const guardOf = id => defense[offense.findIndex(p=>p.id===id)];
  const primary = guardOf(shooter.id) || defense[0];
  const by = id => def.find(p=>p.id===id);
  const pack = (p, role) => ({ id:p.id, role });
  const contest = by(contestId);
  if (contest) return pack(contest,contest.id===primary.id?'主防':'协防');
  const contactDraw = hashStr([game.seed,game.q,game.posCount,attempt,shooter.id,'contact'].join('|'));
  // 同一阵容也有从两翼或底线切入的攻筐，按这次实际进攻线路轮到近侧内线，不让全队最好内线包办补位。
  const helpOnLane = candidates => {
    const mids = candidates.filter(p=>positionsOf(p).some(pos=>['C','PF'].includes(pos)));
    const cover = mids.length ? mids : candidates;
    return cover.length ? cover[Math.floor(contactDraw/3) % cover.length] : null;
  };
  if (trap?.decision === 'hold' && shooter.id === trap.coreId) {
    const close = contactDraw % 2 === 0 ? by(trap.helperId) : by(trap.primaryId);
    if(close) return pack(close,close.id===trap.helperId?'夹击协防':'主防');
  }
  if (trap?.decision === 'pass' && shooter.id===trap.outletId) {
    // 弱侧空切时补防者不能是仍留在持球核心身边的两人；否则由被放空者原防守人回追。
    const cover = trap.lane==='cut' && contactDraw%3!==0
      ? helpOnLane(defense.filter(p=>p.id!==trap.primaryId && p.id!==trap.helperId)) : null;
    return pack(cover || by(trap.helperId) || primary,cover?'弱侧补位':'回追');
  }
  const defTactic = game.tactics[opposite(side)].def;
  const switcher = pair && defTactic === 'switch' && shooter.id === pair.partnerId ? guardOf(pair.handlerId) : null;
  if(switcher) return pack(switcher,'挡拆换防');
  if(inside && defTactic === 'zone' && contactDraw%3!==0) {
    const help=helpOnLane(defense.filter(p=>p.id!==primary.id));
    if(help) return pack(help,'联防补位');
  }
  return pack(primary,'主防');
}

export function canEnterFloor(game, side, player) {
  return !!player && !medicalRestriction(game, player) && game.rosters[side].some(p=>p.id===player.id) &&
    !game.onCourt[side].includes(player.id) && (game.box?.[player.id]?.pf || 0) < 6;
}

export function foulReplacements(game, side, out) {
  const match = p => Number(positionsOf(p).some(x=>positionsOf(out).includes(x)));
  const ready = p => (game.state[p.id]?.stamina || .5) * .3 + (.36*p.r.def + .35*p.r.off + .29*
    (['PG','SG'].includes(out.pos) ? p.r.play : p.r.reb))/100;
  return game.rosters[side].filter(p=>canEnterFloor(game,side,p)).sort((a,b)=>
    Number(!!a.injured)-Number(!!b.injured) || Number(!!preserveReserve(game,a))-Number(!!preserveReserve(game,b)) || match(b)-match(a) || ready(b)-ready(a));
}

// 后续阵容变动交给引擎在原十人的事件和时间都记完之后做。
export function chargeShotFoul(game, side, ev) {
  const mark = ev.contact;
  if (!mark || (!ev.andOne && ev.kind!=='ft' && !ev.beforeShotFoul)) return;
  const team = opposite(side);
  const p = game.rosters[team].find(p=>p.id===mark.id);
  const b = p && game.box[p.id];
  if (!b || !game.onCourt[team].includes(p.id)) return;
  b.pf = (b.pf || 0) + 1;
  ev.foulerId = p.id; ev.foulCount = b.pf;
  ev.text += '（' + p.cn + mark.role + '犯规，本场第 ' + b.pf + ' 犯）';
  if (b.pf===6) {
    const next = foulReplacements(game,team,p)[0];
    if(next) { ev.foulSub = {side:team,out:p.id,in:next.id}; ev.text += '；六犯离场，' + next.cn + ' 接替'; }
    else { ev.foulEmergency=true;ev.text+='；无人可合法替换，为保持五人应急留场'; }
  }
}
