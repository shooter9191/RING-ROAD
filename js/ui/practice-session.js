import { themeSelect } from './theme-picker.js';
import { el } from './dom.js';
import { CLUTCH_PLAYS, OFF_TACTICS, clockText } from '../sim/engine.js';
import { rehearsePossession } from '../sim/practice-session.js';
import { supportedPractice } from '../sim/practice-capture.js';

export function practicePanel(t) {
  if(!supportedPractice(t))return null;
  const panel=el('details.soc-last-practice',{},el('summary',{text:'最后一攻重练'}));
  let filled=false;
  panel.addEventListener('toggle',()=>{
    if(!panel.open || filled)return;
    filled=true;
    let real;
    try {real=rehearsePossession(t);} catch {/* unsupported or incomplete imported record */}
    if(!real){panel.append(el('p',{text:'这份记录不能按当前引擎完整复现，未开启练习。'}));return;}
    const g=t.state, five=g.onCourt.us.map(id=>g.rosters.us.find(p=>p.id===id));
    const titlePlay=CLUTCH_PLAYS.find(p=>p.id===g.clutch?.play)?.name || OFF_TACTICS.find(p=>p.id===g.tactics.us.off)?.name || '原战术';
    panel.append(el('p',{text:`我方最后一次进攻开始前：${g.q>4?'加时 '+(g.q-4):'第 4 节'} · ${clockText(g.clock)} · ${g.score.us}–${g.score.them}，我方剩 ${g.timeouts.us} 次暂停。`}),
      el('p',{text:'只重练这个球权。保留当时阵容、体力和随机取样；不改原比分、战报或排名。'}),
      el('p',{text:'原打法：'+titlePlay+'。场上：'+five.map(p=>p.cn+' '+Math.round(100*g.state[p.id].stamina)+'%').join('、')+'。'}));
    const pick=themeSelect('select',{'aria-label':'练习主攻人'},five.map(p=>el('option',{value:p.id,text:p.cn})));
    const controls=el('div.practice-choices');
    const out=el('p.practice-out',{'aria-live':'polite'});
    function show(play){
      const fact=rehearsePossession(t,play,pick.value);
      const label=play==='original'?'原球复现':CLUTCH_PLAYS.find(x=>x.id===play).name+'（练习）';
      out.textContent=fact?label+'：'+fact.events.map(x=>x.text).join('；')+'。球权结束 '+fact.score.us+'–'+fact.score.them+' · '+clockText(fact.clock)+'。':'未能复现该球权。';
    }
    controls.append(el('button.btn.btn-outline.btn-sm',{type:'button',text:'照原打法',onClick:()=>show('original')}));
    for(const p of CLUTCH_PLAYS)controls.append(el('button.btn.btn-outline.btn-sm',{type:'button',text:p.name,onClick:()=>show(p.id)}));
    panel.append(el('label',{},['尝试换打法 · 主攻人 ',pick]),controls,out);
    show('original');
  });
  return panel;
}
