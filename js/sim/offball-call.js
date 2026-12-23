// 一次无球绕双掩护的点名，不是命中后才抽取的转播动作。
// 只有用户实际安排的回合才取随机数；普通球权、AI 和旧档不增加字段。
import { clamp } from '../ui/dom.js';
import { baseThreeTendency } from './shot-tendency.js';
import { floorCoverage } from './foul-trouble.js';

export const roles = ['targetId','passerId','screenId','secondId'];
export const validCast = (g, ids) => !!ids && new Set(roles.map(k => ids[k])).size === 4 &&
  roles.every(k => g.onCourt.us.includes(ids[k]) && (g.box[ids[k]]?.pf || 0) < 6);
export function queueOffball(g, ids) {
  if (!validCast(g, ids)) { delete g.offballCall; return null; }
  return g.offballCall = { quarter:g.q, ...Object.fromEntries(roles.map(k => [k,ids[k]])) };
}
export function takeOffball(g, side, off, def, replay, pair) {
  const call = g.offballCall;
  if (!call || side !== 'us') return null;
  if (call.quarter !== g.q || !validCast(g, call)) { delete g.offballCall; return null; }
  const fast=g.sigFast?.[side];
  const transition = fast && fast.until >= g.possession.us + g.possession.them && off.some(p=>p.id===fast.playerId);
  if (pair || transition || g.clutch || replay.clockPressPriority || replay.outlet?.mode === 'run' ||
      g.tactics.them.def === 'press' || g.clock < 4) return null;
  delete g.offballCall;
  const by = key => off.find(p => p.id === call[key]);
  const target = by('targetId'), passer = by('passerId'), s1 = by('screenId'), s2 = by('secondId');
  const {offense,defense} = floorCoverage(g,side,off,def);
  const guard = defense[offense.findIndex(p => p.id === target.id)];
  return { cast:call, target, passer, s1, s2, guard, defense:g.tactics.them.def };
}
// 面对追防找外拆窗口，封线后再读底线。二次读失败只回给原发起人，不凭空发助攻。
export function readOffball(ctx, r) {
  const { cast, target, passer, s1, s2, guard, defense } = ctx;
  const quality = ((s1.r.phys+s2.r.phys)/2-80)*.002 + (target.r.off-80)*.002 +
    (passer.r.play-80)*.002 - ((guard?.r.def || 80)-80)*.004;
  const open = clamp(({man:.60,zone:.53,switch:.29,double:.36})[defense] + quality, .20,.78);
  const cut = clamp((defense==='zone' ? .27 : defense==='switch' ? .56 : .45) +
    (passer.r.play+target.r.phys - (guard?.r.def||80)-80)*.003, .20,.74);
  const route = r()<open ? 'curl' : r()<cut ? 'cut' : 'reset';
  const event = {...cast, route};
  const deep = route==='curl' && r()<clamp(baseThreeTendency(target)*1.28+.06,.02,.86);
  // curl 的接球点和 cut 的终结点先决定两/三分，重新组织由控卫自己的倾向决定。
  return { event, first:route==='reset' ? passer : target, three:route==='reset' ? null : deep };
}

export function offballText(ctx,route) {
  const {target,passer} = ctx;
  return route === 'curl' ? target.cn+' 绕过双掩护，接'+passer.cn+'传球出手；' :
    route === 'cut' ? target.cn+' 见外线被封，反跑接'+passer.cn+'传球攻筐；' :
    route === 'reset' ? target.cn+' 外拆和反跑都没机会，接应后回传，'+passer.cn+' 持球重新找出手；' :
    passer.cn+' 向双掩护送球时丢球；';
}

export function offballSequence(ev,meta,flank) {
  const o=ev.offball, by=ev.shotBy || ev.by;
  const steps=[o.screenId,o.secondId].map(id=>({type:'screen',by:id,for:o.targetId}));
  if (o.route==='broken') steps.push({type:'to',by:o.passerId});
  else {
    steps.push({type:'pass',from:o.passerId,to:o.targetId});
    if (o.route==='reset') steps.push({type:'pass',from:o.targetId,to:o.passerId});
    steps.push({type:'shot',by,pts:ev.attempt || (ev.kind==='make'?ev.pts:2),made:ev.kind==='make',ft:ev.kind==='ft',block:!!ev.blocked});
  }
  return {...meta,handler:o.passerId,shooter:by,offball:o,play:'called_offball',flank,steps};
}
