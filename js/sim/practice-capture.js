// 一次真实球权的边界，不影响比赛对象或随机流。报告只留最近两份合格底片。
const latest = new WeakMap();
const omitted = new Set(['log','courtEvents','highlightEvents','events','lastAttempt','replayBoardAttempt',
  'fiveLedger','assistFlow','quarterTacticLedger','tacticLedger','lastOffball']);
const capBytes = 24 * 1024;
const bytes = x => new TextEncoder().encode(JSON.stringify(x)).length;
const floorOK = g => ['us','them'].every(s => {
  const ids = g.onCourt?.[s]; return ids?.length === 5 && new Set(ids).size === 5 &&
    ids.every(id => g.state?.[id] && g.box?.[id] && g.rosters?.[s]?.some(p => p.id === id && p.r));
});

export function startPracticeCapture(g, ourBall) {
  if (!ourBall || g.q < 4 || !g.assistFlow) return null; // 两种15场赛制没有此主游戏账本。
  latest.delete(g); // 后来还有我方进攻，即使它不符合条件也不能把前一球冒充最后一攻。
  if (g.clock <= 0 || g.clock > 24 || Math.abs(g.score.us-g.score.them)>3 || !floorOK(g)) return null;
  // 随机流按 seed/比分/钟/球权/连续前板偏移逐球初始化，不是序列化一个伪随机函数。
  const fields = Object.fromEntries(Object.entries(g).filter(([k]) => !omitted.has(k)));
  // 展示字段不参与推进；用存档同款序列化，刷新前后的练习起点相同。
  const state = JSON.parse(JSON.stringify(fields));
  return {v:1,state};
}

export function possessionFact(g, ev, boards, originalBox) {
  const stats=[];
  for(const [id,b] of Object.entries(g.box)) {
    const row=Object.fromEntries(Object.entries(b).filter(([k,n])=>typeof n==='number' && n!==originalBox[id]?.[k])
      .map(([k,n])=>[k,n-originalBox[id][k]]));
    if(Object.keys(row).length)stats.push([id,row]);
  }
  const events=[...boards.filter(b=>b!==ev),ev].map(e=>Object.fromEntries(
    ['kind','side','by','shotBy','attempt','pts','andOne','passerId','foulerId','stealerId','rebounder','blocker','sig','text']
      .filter(k=>e[k]!=null).map(k=>[k,e[k]])));
  return {q:g.q,clock:g.clock,score:{...g.score},events,stats};
}

// 练习的结果只交给当前调用者，不碰真比赛或存档。
const observers = new WeakMap();
export function watchPractice(g, box) { observers.set(g,{box,result:null}); }
export function takePracticeResult(g){ const r=observers.get(g)?.result; observers.delete(g); return r; }

export function finishPracticeCapture(g, ticket, ev, boards) {
  const watcher=observers.get(g);
  if (watcher) watcher.result=possessionFact(g,ev,boards,watcher.box);
  if (!ticket) return;
  ticket.actual=possessionFact(g,ev,boards,ticket.state.box);
  if (bytes(ticket)<=capBytes) latest.set(g,ticket);
}
export function archivePractice(game) {
  const t=latest.get(game);
  return t && game.stage==='final' && t.actual.q===game.q ? t : null;
}

export function supportedPractice(t) {
  const g=t?.state;
  return !!(t?.v===1 && g && typeof g.seed==='number' && g.q>=4 && g.clock>0 && g.clock<=24 &&
    g.possession && g.tactics?.us && g.tactics.them && g.timeouts && g.teamRating?.us && g.teamRating.them &&
    floorOK(g) && t.actual?.q===g.q && Number.isFinite(t.actual.clock) &&
    t.actual.clock<=g.clock && t.actual.score && t.actual.events?.length && Array.isArray(t.actual.stats));
}
