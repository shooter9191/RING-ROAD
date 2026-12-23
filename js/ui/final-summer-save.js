// Only the last offseason uses these new corrective actions. Commit to the original
// slot/revision before publishing roster, draft, receipts or cross-save dex effects.
import { saveState } from '../state.js';
import { stageDex } from './dex.js';
import { DYNASTY_MAX_SEASONS } from '../data/challenges.js';
export const preparingFinal = run => run.seasonNo === DYNASTY_MAX_SEASONS-1 && run.phase === 'offseason' && !!run.offseason;
export function durableSummerAction(run, change) {
  const trial=structuredClone(run), credits=[];
  const res=change(trial,(r,ids)=>credits.push(stageDex(r,ids)));
  if (!res?.ok && !res?.done) return res;
  if (!saveState(trial,{activate:false,notify:false})) {
    const msg='未能保存，请重新载入最新存档后再试。本次变更没有生效。';
    return {ok:false,done:false,msg,reasons:[msg]};
  }
  for (const k of Object.keys(run)) if (!Object.hasOwn(trial,k)) delete run[k];
  Object.assign(run,trial);
  for (const credit of credits) credit();
  return {...res,durable:true};
}
