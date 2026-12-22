import { inExperimentSpace } from '../save-space.js';
import { allowsOnlineForFormat } from '../sim/season-format.js';
import { saveState } from '../state.js';

export const DAILY_PLAYS = 3;
const slot = key => 'r2r.daily.' + key;

export function dailyStatus(key) {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(slot(key)) || 'null'); } catch { /* 存储不可用时开局会提示 */ }
  const used = Math.max(0, Math.min(DAILY_PLAYS, Number(saved?.used) || 0));
  return { used, remaining: DAILY_PLAYS - used, best: saved?.best ?? null };
}

// 只有确认覆盖并成功保存的新局才扣次数，恢复存档不走这里。
export function startDaily(run) {
  if (inExperimentSpace() || !allowsOnlineForFormat(run)) return false;
  const key = run.period.key;
  const { used, remaining, best } = dailyStatus(key);
  if (!remaining) return false;
  try {
    localStorage.setItem(slot(key), JSON.stringify({ used: used + 1, best }));
    if (saveState(run)) return true;
    localStorage.setItem(slot(key), JSON.stringify({ used, best }));
  } catch { /* 存储失败不得覆盖原局 */ }
  return false;
}

export function recordDaily(key, score) {
  const { used, best } = dailyStatus(key);
  if (best !== null && score <= best) return;
  try { localStorage.setItem(slot(key), JSON.stringify({ used, best: score })); } catch { /* 仍可提交在线榜 */ }
}
