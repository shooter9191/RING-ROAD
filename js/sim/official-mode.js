// Durable participation is separate from ledger validity: a damaged official save must never become a legacy game.
import {isRankedRun} from '../data/challenges.js';
import {isExpandedSeason} from './season-format.js';
export const eligibleOfficial=r=>!!r && r.mode==='blind' && isRankedRun(r) && !isExpandedSeason(r) &&
 !r.scenario && !r.coachDrill && !r.practiceMode && !r.dynastyEnded;
import {markedOfficial} from './official-evidence.js';
export {markedOfficial};
const adopting=new WeakSet();
export function installingMigratedSummer(r,fn){adopting.add(r);try{return fn();}finally{adopting.delete(r);}}
export const inVerifiedMigration=r=>adopting.has(r);
export const durableOfficial=r=>eligibleOfficial(r)&&markedOfficial(r);
export const durableCourt=r=>durableOfficial(r)&&!(r.officialDynasty?.fromSeason>r.seasonNo && r.phase==='offseason');
