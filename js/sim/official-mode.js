// Durable participation is separate from ledger validity: a damaged official save must never become a legacy game.
import {isRankedRun} from '../data/challenges.js';
import {isExpandedSeason} from './season-format.js';
export const eligibleOfficial=r=>!!r && r.mode==='blind' && isRankedRun(r) && !isExpandedSeason(r) &&
 !r.scenario && !r.coachDrill && !r.practiceMode && !r.dynastyEnded;
export const markedOfficial=r=>!!r && (Object.hasOwn(r,'officialDynasty') || Object.hasOwn(r.league||{},'officialActivation'));
export const durableOfficial=r=>eligibleOfficial(r)&&markedOfficial(r);
export const durableCourt=r=>durableOfficial(r)&&!(r.officialDynasty?.fromSeason>r.seasonNo && r.phase==='offseason');
