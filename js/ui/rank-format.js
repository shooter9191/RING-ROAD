// The actual career history, not the current schedule length, determines online eligibility.
import {markedOfficial} from '../sim/official-evidence.js';
export function rankFormat(run) {
  if(!run)return 'legacy10';
  const history=run.seasonFormatHistory;
  const official=markedOfficial(run)||run.rosterLedgerEnrollment===1;
  if(run.seasonFormat==='unified15'){
    if(run.scenario||run.practiceMode||run.coachDrill)return null;
    if(!Array.isArray(history)||history.length!==1||history[0]?.fromSeason!==1||history[0]?.format!=='unified15')return null;
    if(markedOfficial(run)&&!(run.officialDynasty?.competitionFormat==='unified15'&&run.league?.officialActivation?.competitionFormat==='unified15'))return null;
    if(run.competitionFormat!==undefined&&run.competitionFormat!=='unified15')return null;
    return 'unified15';
  }
  // Only compact archived/queued rows carry this field instead of the whole career.
  if(run.competitionFormat==='unified15'&&!run.seasonFormat&&history===undefined&&!official)return 'unified15';
  if(run.seasonFormat!=null&&run.seasonFormat!=='legacy10'||official||
    history!==undefined&&(!Array.isArray(history)||history.length!==1||history[0]?.fromSeason!==1||history[0]?.format!=='legacy10')||
    run.competitionFormat!==undefined)return null;
  return 'legacy10';
}
export function rankTag(run) {
  const f=rankFormat(run);
  return f==='legacy10'?{}:{competitionFormat:f||'local-only'};
}
