import {isExpandedSeason,regularSeasonLength} from './season-format.js';
const lengths={legacy10:10,unified15:15,expanded15:15,rescue15:15};
const valid=n=>n===10||n===15;
// No new-format guess from a random array length or an isolated score. The chronology is explicit;
// a completed history row may corroborate its own recorded length.
export function recordSeasonLength(run,season=run?.seasonNo||1){
 const history=run?.seasonFormatHistory;
 if(Array.isArray(history)&&Number.isSafeInteger(season)&&season>0){
  let prior=0,wanted=null;
  for(const h of history){
   if(!Number.isInteger(h?.fromSeason)||h.fromSeason<=prior||!Object.hasOwn(lengths,h.format))return null;
   prior=h.fromSeason;if(prior<=season)wanted=lengths[h.format];
  }
  if(wanted===null||history[0]?.fromSeason!==1)return null;
  const row=run.history?.find?.(h=>h?.seasonNo===season);
  if(valid(row?.regularLength)&&row.regularLength!==wanted)return null;
  return wanted;
 }
 if(run?.seasonFormat==='unified15')return null; // corrupted or ambiguous upgraded save
 if(isExpandedSeason(run))return 15;
 return regularSeasonLength(run);
}
