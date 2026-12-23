// 临场指令只在完整球权之间受理，不推进比赛、不扣暂停。
// 一次窗口只问一次；托管、整场模拟和没有设置过的球队都不会凭空得到新回合。
import { rng, clamp } from '../ui/dom.js';
import { hashStr } from '../ui/hash.js';

export const PRESS_OPTIONS = [
  ['normal', '照常推进'],
  ['support', '双人回接'],
  ['long', '向前长传'],
];

export function sidelineWindow(g) {
  if (g.stage !== 'playing' || g.clock <= 0 || g.possession.us > g.possession.them) return null;
  const two = g.clock >= 30 && g.clock <= 40 && g.clockAskedQ !== g.q;
  // 至少真正打过一球紧逼，才能从边线提醒。还未遇到的赛前隐藏计划不能提前说。
  const press = g.seenPressQ === g.q && g.tactics.them.def === 'press' &&
    g.pressAskedQ !== g.q && !g.pressResponse;
  return two || press ? { q:g.q, pos:g.posCount, two, press } : null;
}

export function beginSideline(g) {
  const choice = sidelineWindow(g);
  if (!choice) return false;
  g.sidelineDecision = choice;
  g.stage = 'sideline';
  return true;
}

export function setPressResponse(g, mode) {
  if (!PRESS_OPTIONS.some(([v]) => mode === v) || g.stage === 'final') return false;
  if (mode === 'normal') delete g.pressResponse; else g.pressResponse = mode;
  return true;
}

export function resolveSideline(g, { rush = false, press = null } = {}) {
  const p = g.sidelineDecision;
  if (g.stage !== 'sideline' || !p || p.q !== g.q || p.pos !== g.posCount) return false;
  if (p.press) {
    g.pressAskedQ = g.q;
    if (press) setPressResponse(g, press);
  }
  if (p.two) {
    g.clockAskedQ = g.q;
    if (rush) g.rushPossession = {q:g.q,pos:g.posCount};
  }
  delete g.sidelineDecision;
  g.stage = 'playing';
  return true;
}

export function takeClockPress(g, side, off) {
  const ticket = g.rushPossession, counter = g.pressTransition;
  if (ticket) delete g.rushPossession;
  if (counter) delete g.pressTransition;
  const rush = side === 'us' && ticket?.q === g.q && ticket.pos === g.posCount &&
    g.clock >= 30 && g.clock <= 40;
  const liveBreak = counter?.side === side && counter.q === g.q && counter.pos === g.posCount ? counter : null;
  let press = null;
  if (side === 'us' && g.tactics.them.def === 'press' &&
      ['support','long'].includes(g.pressResponse) && off.length >= 2) {
    const handlers = [...off].sort((a,b) => b.r.play-a.r.play || b.r.phys-a.r.phys);
    const handler = handlers[0], rest = handlers.slice(1);
    const runner = g.pressResponse === 'support' ? rest[0] : rest.sort((a,b) =>
      (b.r.phys + .55*b.r.off) - (a.r.phys + .55*a.r.off))[0];
    press = {mode:g.pressResponse,handlerId:handler.id,outletId:runner.id,
      handlerName:handler.cn,outletName:runner.cn};
  }
  return {rush,press,liveBreak,priority:!!(rush || press || liveBreak)};
}

export function pressRisk(press) {
  return !press ? 0 : press.mode === 'support' ? -.053 : .066;
}

export function pressTempo(calls) {
  return calls.liveBreak ? .72 : calls.press?.mode === 'long' ? .72 : calls.press?.mode === 'support' ? 1.19 : 1;
}

// 首攻抢时间不缩短篮板争抢/续攻：另起的每一投最多用 14 秒。
export function rushElapsed(g, boardCount, firstClock, remaining, beforeBoard, putback) {
  const n = rng(hashStr(['two-for-one',g.seed,g.q,g.posCount,boardCount,beforeBoard ? 'board' : 'end'].join('|')))();
  const seconds = boardCount === 0 ? 5.8 + n*1.2 : putback ? 1+n*2.4 : 3+n*8;
  return clamp(remaining - Math.min(remaining, seconds), 0, firstClock);
}

export function noteOpening(ev, calls) {
  const {press:p,rush,liveBreak} = calls;
  if (!p && !rush && !liveBreak) return ev;
  const lead = [
    rush ? '节末抢两攻，' : '',
    liveBreak ? '活球断下就地反击，' : '',
    p ? (p.mode==='long' ? p.handlerName+' 尝试长传找 '+p.outletName+'，'
      : p.outletName+' 回来与 '+p.handlerName+' 双人接应，') : '',
  ].join('');
  return {...ev,...(rush?{twoForOne:true}:{}),...(p?{pressBreak:{mode:p.mode,handlerId:p.handlerId,outletId:p.outletId}}:{}),
    ...(liveBreak?{pressCounter:liveBreak.from}:{}),text:lead+ev.text};
}
