import { closeModal, el, modal, toast } from './dom.js';
import { afterDurableSave, pendingSaveFailure, saveState } from '../state.js';
import { pastSeasonEntry, seasonToSeal } from '../sim/dynasty-duel.js';

export function sealSeasonControl(run, onChange) {
  const snapshot=seasonToSeal(run);
  if (!snapshot) return null;
  const previous=run.sealedSeason, same=previous?.seasonNo===snapshot.seasonNo;
  const section=el('section.res-roster');
  section.append(el('h3',{text:'王朝跨代对抗'}),el('p',{text:same
    ? `第 ${snapshot.seasonNo} 季阵容已封存。下季起可在赛程页迎战。`
    : '保留这一季的八人名单和首发顺序。下赛季起，用新阵容迎战他们；每个王朝只留一套手动封存。'}));
  const save=()=>{
    run.sealedSeason=snapshot;
    if (!saveState(run) && !pendingSaveFailure(run)) {
      if (previous) run.sealedSeason=previous; else delete run.sealedSeason;
      toast('这份阵容没有保存，请确认存档后重试','bad');return;
    }
    afterDurableSave(run,()=>{toast('已封存第 '+snapshot.seasonNo+' 季阵容','good');onChange();});
  };
  section.append(el('button.btn.btn-outline.btn-sm',{text:same?'这一季已封存':'封存这一季',disabled:same,onclick:()=>{
    if(!previous){save();return;}
    modal({title:'替换封存阵容？',trapFocus:true,body:el('p',{text:`用第 ${snapshot.seasonNo} 季替换第 ${previous.seasonNo} 季的手动封存。自动保留的最强三套不受影响。`}),
      actions:[{label:'保留旧阵容'},{label:'替换封存',kind:'btn-primary',keepOpen:true,onClick:()=>{closeModal();save();}}]});
  }}));
  return section;
}
export function duelControl(run,app) {
  const entry=pastSeasonEntry(run);if(!entry)return null;
  const sec=el('section.next-game.done',{'aria-label':'王朝跨代对抗'});
  sec.append(el('h3',{text:'王朝跨代对抗'}),el('p',{text:`当前阵容 对 第 ${entry.seasonNo} 季 · ${run.sealedSeason.w} 胜 ${run.sealedSeason.l} 负${run.sealedSeason.champion?' · 冠军季':''}。仅本机表演赛，不影响赛程和排行榜。`}),
    el('button.btn.btn-outline.btn-sm',{text:'迎战封存阵容',onclick:()=>app.go('game',{dynastyDuel:true})}));
  return sec;
}
