import opening from '../data/rescue-opening.js';
import { inExperimentSpace } from '../save-space.js';
import { reserveSaveSlot, saveState } from '../state.js';
import { rescueBrief, takeOver } from '../sim/rescue-scenario.js';
import { el, closeModal, modal, toast } from './dom.js';
import { confirmNewRun } from './cover.js';
import { playerName } from '../data/player-editions.js';

export function openRescueScenario(app) {
  if(!inExperimentSpace() || app.screen !== 'title')return;
  const facts=rescueBrief(opening);
  if(!facts){toast('接手档案不完整，没有打开新档','bad');return;}
  const body=el('div');
  body.append(el('p',{text:`接手第 2 季的${opening.team.city}${opening.team.name}：已经打完七场，${facts.wins} 胜 ${facts.losses} 负；常规赛还剩 ${facts.remaining} 场，前八进季后赛。`}),
    el('p',{text:`控卫${playerName(facts.guard)}伤停 ${facts.guard.injury} 场。交易窗口刚开，有 ${facts.expiring.length} 份合同本季到期。你可以留下核心，也可以交易、到期放人，重新组队。`}),
    el('p',{text:'上一季和本季七场都已经用同一种子模拟完毕，账本、战报、合同一起接手。每次新开起点相同，往后由你决定；只占实验存档位，不上榜。'}));
  modal({title:'救火经理 · 接手前简报',body,trapFocus:true,actions:[
    {label:'先不接手'},{label:'接手球队',kind:'btn-primary',keepOpen:true,onClick:()=>{
      closeModal();confirmNewRun(({replaceSlot}={})=>{
        if(!inExperimentSpace()||app.screen!=='title')return false;
        const run=takeOver(opening);
        if(!run||!reserveSaveSlot(run,{replaceSlot})){toast('无法占用实验存档位，未接手球队','bad');return false;}
        if(!saveState(run)){toast('接手进度未保存，请检查浏览器存储','bad');return false;}
        app.state=run;app.go('season');return true;
      });
    }}]});
}
