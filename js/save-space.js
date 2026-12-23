// Three distinct player-facing save libraries. The experiment URL remains unchanged.
export const EXPERIMENT_SAVE_KEY = 'r2r.expanded15.saves';
export const RESCUE_SAVE_KEY = 'r2r.rescue.saves';
export function currentSpace() {
  const q = new URLSearchParams(globalThis.location?.search || '');
  if (q.get('experiment') === '15') return 'experiment';
  return q.get('challenge') === 'rescue' ? 'rescue' : 'main';
}
export const inExperimentSpace = () => currentSpace() === 'experiment';
export const inRescueSpace = () => currentSpace() === 'rescue';
export const inOfflineSpace = () => currentSpace() !== 'main';
export function spaceName() { return inExperimentSpace() ? '实验' : inRescueSpace() ? '救火挑战' : '主游戏'; }
export function spaceURL(target) {
  const url = new URL(globalThis.location.href);
  for (const key of ['dev','fill','screen','mid','gallery','experiment','challenge']) url.searchParams.delete(key);
  if (target === true) url.searchParams.set('experiment','15');
  if (target === 'rescue') url.searchParams.set('challenge','rescue');
  return url.href;
}
