import { el } from './dom.js';
import { signatureOf } from '../data/signatures.js';
import { lessonFor } from '../data/signature-lessons.js';
import { createPixelCourt } from './court-pixel.js';

// 内嵌现有球员档案；切时期或关闭时回收画布，不另套键盘弹窗。
export function signatureLesson(p) {
  const rule=lessonFor(p); if(!rule)return null;
  let court=null,timer=null,epoch=0;
  const dispose=()=>{epoch++;clearTimeout(timer);court?.dispose();court=null;};
  const pane=el('section.pd-signature-lesson',{'aria-label':'招牌动作课堂'});
  const caption=el('p',{'aria-live':'polite'}),stage=el('div.lesson-court');
  const button=el('button.pd-stage-btn',{type:'button',text:'演示招牌动作'});
  button.onclick=async()=>{
    dispose();stage.replaceChildren();
    const turn=epoch;button.disabled=true;
    let clip;
    try {
      const {signatureDemo}=await import('../sim/signature-lesson.js');
      if(turn!==epoch || !pane.isConnected)return;
      clip=signatureDemo(p);
    } catch {caption.textContent='训练演示暂未载入，可再试一次。';return;}
    finally {button.disabled=false;}
    if(!clip){caption.textContent='本次练习未捕捉到这个招牌动作。';return;}
    const e=clip.event;
    caption.textContent='训练演示，不计入比赛：'+(clip.key==='save'?'投失后，罗德曼救回前场篮板。':e.text)+'（'+(p.edition?.label || '当前时期')+'）';
    if(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
    court=createPixelCourt(stage);court.update(clip.five);court.cutTo(e.side);
    const shot=e.kind==='to'?null:{side:e.side,by:e.by,made:e.kind==='make',pts:e.pts||e.attempt||2,sig:e.sig,
      passerId:e.passerId,blocked:!!e.blocked,blocker:e.blocker,offensiveBoard:e.offensiveBoard,rebounder:e.rebounder,endPeriod:true};
    const seq={...e.seq,sig:e.sig,stealerId:e.stealerId,endPeriod:true};
    if(!court.directSeq(seq,shot,{quick:false})){if(shot)court.shoot(shot);else court.turnover(e.side,e.by);}
    timer=setTimeout(()=>court?.setPaused(true),16000);
  };
  pane.append(el('h3.pd-h',{text:'招牌动作课堂 · '+signatureOf(p).name}),el('p.pd-blurb',{text:rule+' 每场最多触发两次。'}),
    el('p.pd-meta',{text:'使用当前时期卡，队友与对手为陪练。'}),button,caption,stage);
  return {node:pane,dispose};
}
