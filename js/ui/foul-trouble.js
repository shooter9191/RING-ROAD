import { themeSelect } from './theme-picker.js';
import { el, modal } from './dom.js';
import { foulReplacements } from '../sim/foul-trouble.js';

// 四犯时只停在已经完成的球权边界。点留场不花暂停，不改决定之前的犯规、罚球或时间。
export function foulChoice(game, swap, resume) {
  const pending = game.foulDecision;
  if (!pending || game.stage !== 'foul') return;
  const out = game.rosters.us.find(p=>p.id===pending.id);
  const bench = out ? foulReplacements(game,'us',out) : [];
  const box = el('div.cp-fatigue-detail.foul-choice');
  box.append(el('p',{text:(out?.cn || '场上球员')+' 已领到第 4 次犯规。可以留场，也可以现在换下，不消耗暂停。'}));
  let incoming;
  if(bench.length){
    const label=el('label.focus-label',{text:'换上的球员'});
    incoming=themeSelect('select',{'aria-label':'四犯换上的球员',style:{minHeight:'44px',minWidth:'0',width:'100%',paddingInline:'8px',background:'var(--rb-panel)',color:'var(--rb-ivory)',border:'1px solid var(--rb-line)',font:'inherit'}});
    for(const p of bench) incoming.append(el('option',{value:p.id,text:p.cn+' · '+(game.box[p.id].pf||0)+' 犯 · 体力 '+Math.round(game.state[p.id].stamina*100)+'%'}));
    label.append(incoming);box.append(label);
  }else box.append(el('p',{text:'没有可上场的替补，继续由当前五人出战。'}));
  const actions=[{label:'继续留场'}];
  if(incoming) actions.push({label:'换上所选替补',kind:'btn-primary',onClick:()=>swap(game,'us',out.id,incoming.value)});
  modal({title:'四犯提醒',body:box,actions,dismissible:false,trapFocus:true,onClose:()=>{
    if (game.foulDecision !== pending) return;
    delete game.foulDecision;game.stage=pending.resume;
    resume();
  }});
}
