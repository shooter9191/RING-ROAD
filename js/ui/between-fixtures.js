// 每个写盘边界先给浏览器一帧，再留一个短暂的场间供玩家叫停。
// 后台/离页由调用方中止；没有渲染循环的环境仍可直接安排下一任务。
export function betweenFixtures(signal, delay = 96) {
  if (signal?.aborted) return Promise.resolve();
  return new Promise(resolve => {
    let frame = null, timer = null, finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      if (frame !== null) globalThis.cancelAnimationFrame?.(frame);
      if (timer !== null) clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const afterFrame = () => {
      frame = null;
      if (!finished) timer = setTimeout(done, delay);
    };
    signal?.addEventListener('abort', done, { once: true });
    if (typeof requestAnimationFrame === 'function' && !globalThis.document?.hidden) frame = requestAnimationFrame(afterFrame);
    else afterFrame();
  });
}
