import { themeSelect } from './theme-picker.js';
// 训练营下的个人选择；和球队的六点训练预算分开。
import {el} from './dom.js';
import {dimName, FOCUS, focusOptions, inDevelopmentMode, playerFocus, rookieYear, setPlayerFocus} from '../sim/rookie-development.js';
export function rookieTrainingPanel(run,save) {
  if (!inDevelopmentMode(run) || run.offseason || (run.seasonNo || 1) < 2) return null;
  const panel=el('section.rookie-training',{'aria-label':'新秀个人培养'});
  const rookies=(run.roster||[]).filter(p=>rookieYear(run,p));
  panel.append(el('h4',{text:'新秀个人培养'}));
  if (!rookies.length) {
    panel.append(el('p',{text:'签下一名虚拟新秀后，可以在他入行的前三季选择培养方向。历史球员按原有轨迹成长。'}));
    return panel;
  }
  panel.append(el('p',{text:'每季选一次方向，结算前可以改。不花球队训练点，只把当季已有的成长点向两项能力倾斜。'}));
  for (const p of rookies) {
    const row=el('label.rookie-training-row');
    const select=themeSelect('select',{'aria-label':p.cn+'的培养方向','data-rookie-focus':p.id});
    for (const id of focusOptions(p)) {
      const plan=FOCUS[id];
      select.append(el('option',{value:id,text:plan.name+(plan.dims?' · '+plan.dims.map(dimName).join(' / '):'')}));
    }
    select.value=playerFocus(run,p);
    select.onchange=()=>{
      if (!setPlayerFocus(run,p.id,select.value)) {select.value=playerFocus(run,p);return;}
      save(run);
    };
    row.append(el('span',{text:p.cn+' · '+p.pos+' · 第'+rookieYear(run,p)+'季'}),select);
    panel.append(row);
  }
  return panel;
}
