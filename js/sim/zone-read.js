// 在出手前让一名真实防守人作出轮转，再据空出的区域决定球去哪里。
// 权重是玩法设定，不是历史球员追踪数据；此布置之外不抽取任何随机数。
import { clamp } from '../ui/dom.js';
import { isExpandedSeason } from './season-format.js';
import { baseThreeTendency, tacticalThreeTendency } from './shot-tendency.js';

export const zoneEligible = (g, id) => !!id && g.onCourt.us.includes(id) && (g.box[id]?.pf || 0) < 6;
export function configureZone(g, run, hubId) {
  if (!run || isExpandedSeason(run) || !zoneEligible(g,hubId) || g.stage === 'final') {
    delete g.zoneCall;
    return null;
  }
  if (g.zoneCall?.q !== g.q || g.zoneCall.hubId !== hubId) g.zoneCall = {q:g.q,hubId,eligible:0};
  return g.zoneCall;
}
const best = (ps, score) => ps.reduce((a,p) => !a || score(p) > score(a) ? p : a, null);
const big = p => ['C','PF'].includes(p.pos);
const guard = p => ['PG','SG'].includes(p.pos);

export function takeZone(g, side, off, def, replay, priorCall, r) {
  const call = g.zoneCall;
  if (!call || side !== 'us') return null;
  if (call.q !== g.q || !zoneEligible(g,call.hubId)) { delete g.zoneCall; return null; }
  if (priorCall || g.clutch || g.tactics.them.def !== 'zone' || g.clock < 8 || replay.clockPressPriority ||
      replay.outlet?.mode === 'run' || off.length !== 5 || def.length !== 5) return null;
  const fast = g.sigFast?.us;
  if (fast && fast.until >= g.possession.us + g.possession.them && off.some(p=>p.id === fast.playerId)) return null;
  if (call.eligible++ % 4 !== 0) return null;

  const hub = off.find(p=>p.id === call.hubId);
  const mates = off.filter(p=>p!==hub);
  const spacer = best(mates,p=>baseThreeTendency(p)*100 + p.r.off*.13);
  const entry = best(mates.filter(p=>p!==spacer),p=>p.r.play + 8*guard(p));
  const cutter = best(mates.filter(p=>p!==spacer && p!==entry),p=>p.r.off*.45 + p.r.phys*.35 + p.r.reb*.2);
  // 防守方有明确的篮下中轴、弱侧侧翼与补位人。步骤和画面共用这些 ID。
  const anchor = best(def,p=>p.r.reb*.45 + p.r.def*.55 + (p.pos==='C' ? 30 : big(p) ? 15 : 0));
  const wing = best(def.filter(p=>p!==anchor),p=>p.r.def + (p.pos==='SF' ? 24 : p.pos==='SG' ? 12 : 0));
  const rest = def.filter(p=>p!==anchor && p!==wing);
  const top = best(rest,p=>p.r.def + (guard(p) ? 24 : 0));
  const low = best(rest.filter(p=>p!==top),p=>p.r.reb + 16*big(p));
  const corner = rest.find(p=>p!==low && p!==top);
  const step = clamp(.36 + (hub.r.off-80)*.004 + (anchor.r.def-cutter.r.off)*.003,.17,.58);
  const pinch = clamp(.36 + (wing.r.def-80)*.004 - (baseThreeTendency(spacer)-.30)*.58,.14,.56);
  const stay = clamp(.30 + (cutter.r.off-80)*.003,.22,.43);
  const draw = r()*(step+pinch+stay);
  const read = draw < step ? 'big-up' : draw < step+pinch ? 'wing-in' : 'stay';
  const helper = read==='big-up' ? anchor : read==='wing-in' ? wing : null;
  const cover = read==='big-up' ? low : read==='wing-in' ? corner : top;
  const fin = read==='big-up' ? cutter : read==='wing-in' ? spacer : hub;
  const dish = fin!==hub;
  const three = fin===spacer && r()<tacticalThreeTendency(baseThreeTendency(spacer),.40);
  const risk = clamp((82-hub.r.play)*.0025 + (82-entry.r.play)*.0012 + (cover.r.def-82)*.0012,-.035,.055);
  const event = { read, hubId:hub.id, entryId:entry.id, cutterId:cutter.id, spacerId:spacer.id,
    anchorId:anchor.id, wingId:wing.id, topId:top.id, lowId:low.id, cornerId:corner.id,
    helperId:helper?.id || null, coverId:cover.id, three };
  return {hub,entry,fin,helper,cover,top,dish,risk,three,event};
}

export function zoneTurnover(z,r) {
  const entryError = r() < clamp(.39 + (z.hub.r.play-z.entry.r.play)*.006,.22,.60);
  return { culprit:entryError ? z.entry : z.hub, stealer:entryError ? z.top : z.cover,
    stage:entryError ? 'entry' : z.dish ? 'outlet' : 'gather' };
}

// 高位接投不说成低位背打，接应分球也不凭空触发挡拆/快攻招牌。
const CUT_SIGS = new Set(['skyhook','gervin_roll','nique_dunk','ad_lob','drexler_glide']);
const PULL_SIGS = new Set(['tatum_pullup','tmac_streak','bankshot','ewing_mid']);
const THREE_SIGS = new Set(['ray_three','bird_talk','millertime','tatum_pullup','tmac_streak']);
export function zoneShotSignature(z,key) {
  return !z || (z.event.read==='big-up' ? CUT_SIGS : z.three ? THREE_SIGS : PULL_SIGS).has(key);
}

export function markZone(ev,z,loss) {
  if (!z) return ev;
  const {hub,entry,fin,helper,event} = z;
  const receive = entry.cn+' 把球交到罚球线的'+hub.cn+'，';
  const rotation = event.read==='big-up' ? helper.cn+' 从篮下上提，'
    : event.read==='wing-in' ? helper.cn+' 从弱侧收缩，' : '联防守在原区，';
  const execution = event.read==='big-up' ? hub.cn+' 直塞底线空切的'+fin.cn
    : event.read==='wing-in' ? hub.cn+' 分弱侧，'+fin.cn+(z.three?' 接球投三分':' 接球往里一步出手')
    : hub.cn+' 在罚球线直接跳投';
  const prefix = loss==='entry' ? entry.cn+' 想把球送进罚球线，传球被截'
    : receive+rotation+(loss==='outlet' ? hub.cn+' 向'+fin.cn+' 出球被截'
      : loss==='gather' ? hub.cn+' 起球时被掏走' : execution);
  // 入球被截时，场上没有高位触球后的读防，更没有三分出手。战报和镜头不能泄露一个不存在的分球选择。
  const fact=loss==='entry' ? {...event,read:'no-entry',helperId:null,coverId:z.top.id,three:false,loss}
    : loss ? {...event,three:false,loss} : event;
  return {...ev, zoneRead:fact, text:prefix+'；'+ev.text};
}

export function zoneSequence(ev,meta,flank) {
  const z=ev.zoneRead, finish=ev.shotBy || ev.by;
  const steps=[];
  if (z.loss!=='entry') steps.push({type:'pass',from:z.entryId,to:z.hubId});
  if (z.loss) steps.push({type:'to',by:ev.by});
  else {
    if (finish!==z.hubId) steps.push({type:'pass',from:z.hubId,to:finish});
    steps.push({type:'shot',by:finish,pts:z.three?3:2,made:ev.kind==='make',ft:ev.kind==='ft',block:!!ev.blocked});
  }
  return {...meta,def:'zone',play:'highpost_read',zoneRead:z,flank,handler:z.entryId,shooter:finish,steps};
}
