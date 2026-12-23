import { isExpandedSeason } from '../sim/season-format.js';
// 图鉴点亮：跨存档共用一份计数，存在本机 localStorage。
// 每把一个球员带进名单算点亮一次：1 次铜框、3 次银框、10 次金框。
const KEY = 'r2r.dex';

export function loadDex() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch (e) {
    return {};
  }
}

function saveDex(dex) {
  try {
    localStorage.setItem(KEY, JSON.stringify(dex));
  } catch (e) { /* 隐私模式就算了 */ }
}

// A trial records collection membership in its save body, but cannot write the device-wide Dex until that save succeeds.
const stages=new WeakMap();
export function stageDex(run){
  const gains=new Set();stages.set(run,gains);
  return ()=>{if(stages.get(run)!==gains)return;stages.delete(run);if(!gains.size)return;
    const live=loadDex();for(const id of gains)live[id]=(live[id]||0)+1;saveDex(live);};
}
/** 这一局里第一次带进名单才算一次，反复签同一个人不刷框 */
export function bumpDex(run, ids) {
  if (isExpandedSeason(run)) return {}; // 实验招募不累计到正式图鉴。
  const list = Array.isArray(ids) ? ids : [ids];
  const batch=stages.get(run);
  const dex = batch?{}:loadDex();
  run.dexCounted = run.dexCounted || [];
  let changed = false;
  for (const id of list) {
    if (!id || run.dexCounted.includes(id)) continue;
    run.dexCounted.push(id);
    if(batch)batch.add(id);else dex[id] = (dex[id] || 0) + 1;
    changed = true;
  }
  if (changed&&!batch) saveDex(dex);
  return dex;
}

export function frameOf(n) {
  if (n >= 10) return 'gold';
  if (n >= 3) return 'silver';
  if (n >= 1) return 'bronze';
  return null;
}

export const FRAME_LABEL = { gold: '金框', silver: '银框', bronze: '铜框' };
