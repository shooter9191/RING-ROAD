import { themeSelect } from './theme-picker.js';
// 夜场布置抽屉。保存球员 ID 而非场上位置，换人绝不把旧任务交给新上场的人。
import {el} from './dom.js';
import {roles,validCast,queueOffball} from '../sim/offball-call.js';
const labels=['无球射手','传球组织者','第一掩护人','第二掩护人'];
export function offballPicker(g,draft) {
  const src=draft;
  let pick=Object.fromEntries(roles.map(k=>[k,src?.[k]||'']));
  const box=el('details.break-pair.break-offball'), fields=el('div.pair-fields');
  const note=el('p.focus-note',{'aria-live':'polite'});
  const cancel=el('button.btn.btn-outline.btn-sm',{type:'button',text:'取消无球布置'});
  box.append(el('summary.focus-label',{text:'给无球射手画一球'}),fields,note,cancel);
  if (g.lastOffball) box.append(el('p.focus-note',{text:'上次执行 · '+g.lastOffball.text}));
  function refresh() {
    const ps=g.onCourt.us.map(id=>g.rosters.us.find(p=>p.id===id)).filter(p=>p && (g.box[p.id]?.pf||0)<6);
    if (roles.some(k=>pick[k] && !ps.some(p=>p.id===pick[k]))) pick={};
    fields.innerHTML='';
    roles.forEach((key,i)=>{
      const select=themeSelect('select',{'aria-label':labels[i],style:{minHeight:'44px'}});
      select.append(el('option',{value:'',text:i===0?'选择射手':'请选择'}));
      for(const p of ps) select.append(el('option',{value:p.id,text:p.cn,disabled:roles.some(k=>k!==key&&pick[k]===p.id)}));
      select.value=pick[key]||''; select.disabled=ps.length<4;
      select.onchange=()=>{
        pick[key]=select.value;
        // 只选射手也能用；建议角色可以逐项改，不改现有明确选择。
        if (key==='targetId' && pick.targetId) for (const k of roles.slice(1)) {
          if (!pick[k]) {
            const stat=k==='passerId'?'play':'phys';
            pick[k]=ps.filter(p=>!roles.some(z=>pick[z]===p.id)).sort((a,b)=>b.r[stat]-a.r[stat])[0]?.id||'';
          }
        }
        refresh(); fields.querySelectorAll('select')[i]?.focus();
        box.dispatchEvent(new Event('break-decision-change',{bubbles:true}));
      };
      const label=el('label');
      label.append(el('span.focus-label',{text:labels[i]}),select);
      fields.append(label);
    });
    cancel.hidden=!roles.some(k=>pick[k]);
    note.textContent=validCast(g,pick)?'已排一球：绕掩护接投，封线就反跑或回传。等本节下一次合适阵地进攻；参与者下场即取消。':
      ps.length<4?'至少需要四名未满犯的场上球员。':'先选射手，系统会建议传球和双掩护人选。要互换职责，可先清空原人选。';
  }
  cancel.onclick=()=>{pick={};refresh();fields.querySelector('select')?.focus();};
  refresh();
  return {box,refresh,read:()=>roles.some(k=>pick[k])?{...pick}:null,apply:()=>queueOffball(g,pick)};
}
