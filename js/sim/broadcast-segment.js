// 提交一整个球权后才让出主线程。引擎、随机数流、两次进攻和换人均不拆分。
const defaultYield = () => globalThis.scheduler?.yield
  ? globalThis.scheduler.yield() : new Promise(resolve => setTimeout(resolve, 0));

export async function simulateBroadcastSegment(game, {
  advance, untilClock = null, stopAtClutch = true, interrupted = () => false,
  paused = () => false, waitForResume, yieldTask = defaultYield,
  now = () => performance.now(), budgetMs = 1, maxPerSlice = 16, onSlice,
}) {
  const events = [], court = [], q = game.q;
  const playing = () => game.q === q && game.stage === 'playing' && game.clock > 0 &&
    (untilClock == null || game.clock > untilClock) && !interrupted();
  let total = 0;
  while (total < 500 && playing()) {
    if (paused()) { if (!waitForResume) break; await waitForResume(); continue; }
    const start = now(); let count = 0;
    do {
      const clock = game.clock;
      // 用调用方的临场结算入口：终场持久化可在该球结束的同一 JS 任务内执行。
      const slice = advance({ untilClock, stopAtClutch, maxPossessions: 1 });
      for (const e of slice) {
        events.push(e);
        if (e.kind === 'make' && events.length > 5) events.shift(); // 与单次 simulate 的直播栏完全同序
      }
      court.push(...(game.courtEvents || []));
      count++; total++;
      if (game.clock === clock && game.q === q && game.stage === 'playing') return { events, court };
    } while (total < 500 && count < maxPerSlice && now() - start < budgetMs && playing() && !paused());
    onSlice?.(now() - start, count);
    if (total < 500 && playing()) await yieldTask();
  }
  return { events, court };
}
