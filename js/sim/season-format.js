import {markedOfficial} from './official-evidence.js';
// 只认新建实验档上的明确标记；不能按赛程长度猜测、迁移或改写老档。
// Shared 15-game competition rules; identity, eligibility, storage and entry are separate.
export const RESCUE_FORMAT = 'rescue15';
export const isExpandedSeason = run => ['expanded15', RESCUE_FORMAT].includes(run?.seasonFormat);
export const RESCUE_SCENARIO = 'midseason-rescue-v1';
export const isRescueScenario = run => isExpandedSeason(run) && run?.scenario?.id === RESCUE_SCENARIO;
export const UNIFIED_FORMAT = 'unified15';
export const isLongSeason = run => isExpandedSeason(run) || run?.seasonFormat === UNIFIED_FORMAT;
export const regularSeasonLength = run => isLongSeason(run) ? 15 : 10;
export const needsFormatUpgrade = run => !isLongSeason(run) && !run?.dynastyEnded && run?.phase === 'offseason' && run.seasonNo < 15;
// Called only after the original season is settled, immediately before opening a new schedule.
export function upgradeSeasonFormat(run){
 if(!needsFormatUpgrade(run))return false;
 run.seasonFormatHistory=[{fromSeason:1,format:'legacy10'},{fromSeason:run.seasonNo+1,format:UNIFIED_FORMAT}];
 run.seasonFormat=UNIFIED_FORMAT;return true;
}
export const tradeWindowAfter = run => isLongSeason(run) ? 7 : 5;
export const backToBackGame = (run, gameNo) =>
  gameNo === 6 || gameNo === 10 || (isLongSeason(run) && gameNo === 14);

// 这里只判断赛制；既有标准/种子/挑战的资格判定必须保留。
export const allowsOnlineForFormat = run => !isExpandedSeason(run) &&
 (run?.seasonFormat==='unified15' ? run.seasonFormatHistory?.length===1 && run.seasonFormatHistory[0]?.fromSeason===1 &&
 (!markedOfficial(run)||run.officialDynasty?.competitionFormat==='unified15'&&run.league?.officialActivation?.competitionFormat==='unified15')
 : !markedOfficial(run) && run?.rosterLedgerEnrollment!==1);

const phases = Object.freeze([
  Object.freeze({id:'opening',label:'开局',from:1,to:5}),
  Object.freeze({id:'middle',label:'调整',from:6,to:10}),
  Object.freeze({id:'run-in',label:'冲刺',from:11,to:15}),
]);

/** 按下一场（从1计数）展示阶段。季后赛、结束后的常规赛，以及标准模式不贴实验标签。 */
export function seasonPhase(run, gameNo = (run?.season?.idx ?? 0) + 1) {
  if (!isLongSeason(run) || !Number.isInteger(gameNo) || gameNo < 1 || gameNo > 15) return null;
  return phases[Math.floor((gameNo - 1) / 5)];
}
