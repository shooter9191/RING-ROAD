import { themeSelect } from './theme-picker.js';
import {el} from './dom.js';
import {zoneEligible,configureZone} from '../sim/zone-read.js';

// 同一套夜场布置抽屉，不揭晓对手尚未发生的防守计划。
export function zonePicker(g,run,initial) {
  let selected = initial || '';
  const box=el('details.break-pair.break-zone');
  const field=el('div.pair-fields',{style:{gridTemplateColumns:'minmax(0, 1fr)'}});
  const control=themeSelect('select',{'aria-label':'高位策应者',style:{minHeight:'44px'}});
  const label=el('label');
  label.append(el('span.focus-label',{text:'谁接罚球线这一传？'}),control);
  const note=el('p.focus-note',{'aria-live':'polite'});
  field.append(label);
  box.append(el('summary.focus-label',{text:'破解区域联防 · 高位策应'}),field,note);
  if (g.lastZoneRead?.text) box.append(el('p.focus-note',{text:'上次执行 · '+g.lastZoneRead.text}));
  function refresh() {
    if (!zoneEligible(g,selected)) selected='';
    const ps=g.rosters.us.filter(p=>zoneEligible(g,p.id)).sort((a,b)=>b.r.play-a.r.play);
    control.innerHTML='';
    control.append(el('option',{value:'',text:'不布置'}));
    for (const p of ps) control.append(el('option',{value:p.id,text:p.cn+' · 组织 '+Math.round(p.r.play)}));
    control.disabled=!ps.length;
    control.value=selected;
    note.textContent=selected ? '本节遇联防，约每四次合适的阵地进攻执行一次。内线上提传底线，侧翼收缩分弱侧，都不补就自己投。策应者下场即取消。' : '点一名场上球员站罚球线接应。只有遇到联防才执行；不额外消耗暂停。';
  }
  control.onchange=()=>{selected=control.value;refresh();box.dispatchEvent(new Event('break-decision-change',{bubbles:true}));};
  refresh();
  return {box,refresh,read:()=>selected,apply:()=>configureZone(g,run,selected)};
}
