import { themeSelect } from './theme-picker.js';
import { el } from './dom.js';
import { LAST_DEFENSE, setLastDefense } from '../sim/last-defense.js';
export function lastDefensePanel(g,onChange){
 const box=el('details.break-pair.break-last-defense'), title=el('summary.focus-label');
 const label=el('label.focus-label',{text:'最后一防预案'});
 const select=themeSelect('select',{'aria-label':'最后一防预案',style:{minHeight:'44px',maxWidth:'100%',font:'inherit'}});
 for(const [id,name] of LAST_DEFENSE)select.append(el('option',{value:id,text:name}));
 select.value=g.lastDefensePlan||'off';
 const paint=()=>{title.textContent='最后一防 · '+LAST_DEFENSE.find(([id])=>id===select.value)[1];};
 select.onchange=()=>{if(setLastDefense(g,select.value))onChange?.();paint();};paint();label.append(select);
 box.append(title,label,el('p.focus-note',{text:'末节或加时，我方领先 3 分、剩余不超过 8 秒且对手开始持球时执行一次。封住三分会让出两分空间；犯规只对已接球的人，在起手前赶不上就收手。未到团队罚球仍由对手发球，末罚不中要抢板。无需叫暂停。'}));
 return box;
}
