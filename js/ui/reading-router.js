// 只把已载入脚本和样式的阅读页交给现有同步路由；慢请求不能覆盖更新的导航。
export function readingRouter(screens, styleFor, retryModule) {
  const loading = new Map(), moduleFailures = new Map();
  let ticket = 0;
  function loadStyle(link) {
    if (!link || link.sheet) return Promise.resolve();
    return new Promise((resolve, reject) => {
      // Chromium 在同一 link 上失败后切 rel，可能拿到了下一份 CSS 却不再分发 load。
      // 每次尝试用新节点占原位；失败时放回惰性占位，既可重试也不改变层叠顺序。
      const style = link.cloneNode(false);
      const finish = ok => {
        style.onload = style.onerror = null;
        if (ok) resolve();
        else { style.replaceWith(link); reject(new Error('样式未能载入')); }
      };
      style.onload = () => finish(true);
      style.onerror = () => finish(false);
      style.rel = 'stylesheet';
      link.replaceWith(style);
    });
  }
  return function request(name, ready, failed) {
    const mine = ++ticket, load = screens[name];
    if (typeof load !== 'function') return null;
    if (!loading.has(name)) {
      const attempts = moduleFailures.get(name) || 0;
      const script = attempts && retryModule ? retryModule(name, attempts) : load();
      const pending = Promise.allSettled([script, loadStyle(styleFor(name))]).then(([js, css]) => {
        if (js.status === 'rejected') { moduleFailures.set(name, attempts + 1); throw js.reason; }
        moduleFailures.delete(name);
        if (css.status === 'rejected') throw css.reason;
        screens[name] = js.value;
      }).finally(() => loading.delete(name));
      loading.set(name, pending);
    }
    return loading.get(name).then(
      () => { if (mine === ticket) ready(); },
      () => { if (mine === ticket) failed(); },
    );
  };
}
