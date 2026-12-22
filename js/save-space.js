// 新旧网页可能同时开在一个域名上。只有新实验入口使用这组完全独立的目录/游标/正文；
// 不能把实验存档放到旧客户端不知如何区分的正式目录，也不能替换全页 localStorage。
export function inExperimentSpace() {
  return new URLSearchParams(globalThis.location?.search || '').get('experiment') === '15';
}
export const EXPERIMENT_SAVE_KEY = 'r2r.expanded15.saves';
export function spaceName() { return inExperimentSpace() ? '实验' : '正式'; }
export function spaceURL(experimental) {
  const url = new URL(globalThis.location.href);
  for (const key of ['dev','fill','screen','mid','gallery','experiment']) url.searchParams.delete(key);
  if (experimental) url.searchParams.set('experiment','15');
  return url.href;
}
