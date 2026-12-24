import { themeSelect } from './theme-picker.js';
// 夜场操作台。可从战术板提前约定；只在真实球权边界停表，不消耗球队暂停。
import { el, modal } from './dom.js';
import { PRESS_OPTIONS, setPressResponse, resolveSideline } from '../sim/clock-press.js';

function pressSelect(g, live) {
  const label=el('label.focus-label',{text:live?'这次怎样过紧逼？':'遇紧逼时'});
  const select=themeSelect('select',{'aria-label':'破全场紧逼方案',style:{minHeight:'44px',width:'100%',minWidth:'0',paddingInline:'8px',background:'var(--rb-panel)',color:'var(--rb-ivory)',border:'1px solid var(--rb-line)',font:'inherit'}});
  for(const [id,name] of PRESS_OPTIONS) select.append(el('option',{value:id,text:name}));
  select.value=g.pressResponse||'normal';
  label.append(select);
  return {label,select};
}

const tradeoffs='双人回接更稳，但会放慢推进；向前长传抢的是先到前场的机会，也可能被断或传出界。';

export function pressPanel(g) {
  const box=el('details.break-pair.break-press-response');
  const summary=el('summary.focus-label');
  const note=el('p.focus-note',{text:tradeoffs+' 仅在我方遇到全场紧逼时生效，可随时从战术板更改。'});
  const {label,select}=pressSelect(g,false);
  const paint=()=>summary.textContent='过全场紧逼 · '+PRESS_OPTIONS.find(([k])=>k===select.value)[1];
  select.onchange=()=>{setPressResponse(g,select.value);paint();};
  paint();box.append(summary,note,label);return box;
}

export function sidelineChoice(g, resume, skip=false) {
  const p=g.sidelineDecision;
  if (!p || g.stage!=='sideline') return;
  if(skip) {if(resolveSideline(g))resume();return;}
  const body=el('div.cp-fatigue-detail.sideline-choice');
  if (p.two) body.append(el('p',{text:'本节还剩 '+Math.ceil(g.clock)+' 秒，我方球权。可以争取 7 秒内出手，给节末再留一次进攻；第一投会更仓促。未必抢得到第二次机会。'}));
  let select=null;
  if(p.press) {
    const field=pressSelect(g,true);select=field.select;
    body.append(el('p',{text:'对方刚用全场紧逼逼抢后场。'+tradeoffs}),field.label);
  }
  body.append(el('p.focus-note',{text:'只在本次球权开始前做决定，不使用暂停。'}));
  let rush=false;
  const actions=p.two?[{label:'照常找机会'},{label:'抢两攻',kind:'btn-primary',onClick:()=>{rush=true;}}]:[{label:'继续比赛',kind:'btn-primary'}];
  modal({title:p.two?'节末怎么打？':'遇到全场紧逼',body,actions,trapFocus:true,
    onClose:()=>{if(g.sidelineDecision===p && resolveSideline(g,{rush,press:select?.value})) resume();}});
}
