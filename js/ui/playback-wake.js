// 一个回放上下文可同时有多个等待者；暂停不安排定时器，退出/跳节会释放它们。
// 返回 true 表示定时正常到点；false 表示控件在等待期间改变了状态。
const listeners = new WeakMap();
export function waitForPlayback(owner, ms) {
  if (owner.dead) return Promise.resolve(false);
  return new Promise(resolve => {
    let group = listeners.get(owner);
    if (!group) { group = new Set(); listeners.set(owner, group); }
    let timer = null;
    const finish = elapsed => {
      if (!group.delete(finish)) return;
      if (timer !== null) clearTimeout(timer);
      if (!group.size) listeners.delete(owner);
      resolve(elapsed);
    };
    group.add(finish);
    if (ms !== undefined) timer = setTimeout(() => finish(true), ms);
  });
}
export function wakePlayback(owner) {
  const group = listeners.get(owner);
  if (group) for (const finish of [...group]) finish(false);
}
