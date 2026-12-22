// 倍速作用于前台实际流逝的时间，而不是把已经加速的时间当成慢帧裁掉。
// 一个文档共用一个世代标记；没有球场实例或动画回调被全局监听器持有。
const epochs = new WeakMap();
function pageEpoch(doc) {
  if (!doc?.addEventListener) return 0;
  let stamp = epochs.get(doc);
  if (!stamp) {
    stamp = { n: 0 }; epochs.set(doc, stamp);
    const changed = () => { stamp.n++; };
    doc.addEventListener('visibilitychange', changed);
    doc.defaultView?.addEventListener?.('pageshow', changed);
    doc.defaultView?.addEventListener?.('pagehide', changed);
  }
  return stamp.n;
}

export function createReplayClock(doc = globalThis.document) {
  let stamp = pageEpoch(doc);
  return (previous, now, rate) => {
    const next = pageEpoch(doc), changed = next !== stamp;
    stamp = next;
    // 标签隐藏时不触发任何迟到的动画/声音；即使后台根本没给 RAF，回来也从当前帧重新计时。
    if (doc?.hidden) return null;
    const wall = previous == null || changed ? 0 : Math.max(0, now - previous);
    if (wall >= 600) return 0; // 设备休眠/系统级中断，不补演半秒以上的旧镜头。
    return Math.min(160, wall) * rate; // 连续100–150ms的前台慢帧是真实流逝，不当成后台时间丢弃。
  };
}
