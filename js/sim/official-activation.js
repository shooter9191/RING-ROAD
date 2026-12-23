import {eligibleOfficial,markedOfficial,installingMigratedSummer} from './official-mode.js';
import {enrollNewRosterSave,installRosterLedger,openingRosterIssues} from './ai-contract-ledger.js';
import {openOfficialSeason} from './official-court.js';
import {officialHealth} from './official-integrity.js';
export {officialHealth};
import {buildSchedule} from '../state.js';
import {seedContracts,runOffseason} from '../dynasty.js';
const fail=reason=>({ok:false,reason});
export const requestOfficialRoster=r=>eligibleOfficial(r)&&!markedOfficial(r)&&enrollNewRosterSave(r);
function mark(d,boundary){const x={schema:1,boundary,fromSeason:d.seasonNo+(boundary==='offseason'?1:0),...(boundary==='new'&&d.seasonFormat==='unified15'&&{competitionFormat:'unified15'})};d.officialDynasty=x;d.league.officialActivation={...x};d.league.contractLedger.activationSchema=1;d.league.officialSummers={};}
export function enterOfficialSeason(r){
 if(r?.rosterLedgerEnrollment!==1||markedOfficial(r)||!eligibleOfficial(r)||r.phase!=='lineup'||r.seasonNo!==1||r.season?.games?.length)return fail('不是正式新档首次出征');
 const d=structuredClone(r);seedContracts(d);const ok=installRosterLedger(d,{boundary:'new'});if(!ok.ok||ok.status!=='installed')return fail(ok.reason||'已有不明名册');
 if(openingRosterIssues(d,1).length)return fail('首季正式名单不完整');mark(d,'new');
 d.revealDone=true;buildSchedule(d);d.phase='season';openOfficialSeason(d);return {ok:true,run:d};
}
export function mayMigrate(r){return eligibleOfficial(r)&&!markedOfficial(r)&&r.rosterLedgerEnrollment!==1&&!r.league?.contractLedger&&r.phase==='result'&&r.seasonNo<15&&!r.offseason&&
 r.season?.idx===10&&Array.isArray(r.season.games)&&r.season.games.length===10&&r.season.games.every(g=>g?.result&&Number.isFinite(g.result.us)&&Number.isFinite(g.result.them))&&
 (r.eliminated===true||r.champion===true||Number.isInteger(r.season?.seed)&&r.season.seed>8 || Array.isArray(r.season?.standings)&&r.season.standings.some(t=>t?.id==='me'&&t.seed>8));}
export function enterOfficialSummer(r,{migrate=false,backup}={}){
 if(r.phase!=='result'||r.offseason)return fail('只能在尚未开始的休赛期办理');
 const d=structuredClone(r);if(migrate){
   if(!mayMigrate(r))return fail('当前赛季尚未正常结算，或不是可迁移的标准十场旧档');
   if(!Array.isArray(r.roster)||r.roster.some(p=>!p?.id||!p.r||!Number.isInteger(p.contract)||p.contract<=0||!Number.isFinite(p.price)||p.price<0||Math.abs(p.price*10-Math.round(p.price*10))>1e-6))
     return fail('旧档本队原有合同金额或余年无从核实，保留旧制');
   let original=null,ok;try{ok=installRosterLedger(d,{boundary:'offseason',backup:text=>{original=text;return true;}});}
   catch{return fail('旧档权属记录无从核实，保留旧制');}
   if(!ok.ok||ok.status!=='installed'||!original)return fail(ok.reason||'不能证明旧合同的归属');
   // Existing guaranteed obligations must be carried intact, not automatically cut to make adoption possible.
   if(ok.needsResolution?.length)return fail('现有已签合同不能合法装进八席工资账，保留旧档继续');
   mark(d,'offseason');
   try {if(!installingMigratedSummer(d,()=>runOffseason(d)))return fail('正式市场建账失败');}catch(e){return fail('不能安全迁移：'+e.message);}
   try{if(!backup||backup(original)!==true)return fail('独立备份未写入，原档未覆盖');}catch{return fail('独立备份未写入，原档未覆盖');}
 } else {
   const err=officialHealth(r);if(err||!markedOfficial(r))return fail(err||'未选择正式阵容');
   try{if(!runOffseason(d))return fail('休赛期未能结算，原档未覆盖');}catch(e){return fail('无法结算：'+e.message);}
 }
 return {ok:true,run:d};
}
