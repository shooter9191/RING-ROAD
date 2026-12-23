// 课堂阵容不是历史球队；每次从选中的时期卡生成同种子的临时对抗，绝不伪造招牌事件。
import { signatureOf } from '../data/signatures.js';
import { createGame, simulate, nextQuarter } from './engine.js';

import { lessonFor } from '../data/signature-lessons.js';
const positions=['PG','SG','SF','PF','C'];
const practiceFive=(side)=>positions.map((pos,i)=>({id:'lesson-'+side+i,cn:(side==='us'?'金队':'蓝队')+pos,pos,num:i+1,
  r:{off:74,def:74,phys:74,reb:74,play:74,clutch:74},usage:1}));
function belongs(e,key,id) {
  if(key==='glove')return e.kind==='to' && e.stealerId===id;
  if(key==='save')return e.kind==='miss' && e.offensiveBoard===id;
  return (e.kind==='make'||e.kind==='miss') && e.by===id;
}
export function signatureDemo(p){
  if(!lessonFor(p))return null;
  const sig=signatureOf(p), starters=practiceFive('us'), players=practiceFive('them');
  starters[Math.max(0,positions.indexOf(p.pos))]=structuredClone(p);
  const profile={starters,bench:[],ratings:{off:79,def:78},pace:98,system:{id:'system'},chem:0};
  const opponent={players,name:'蓝队陪练',abbr:'蓝',off:74,def:74,pace:98,style:'磨'};
  // 找到真实触发的第一个镜头，而不是点一次就赠送一次抢断/得分。搜寻有界。
  for(let seed=211;seed<215;seed++){
    const g=createGame({profile,opponent,seed});
    g.tactics.us.def=sig.key==='glove'?'press':'man';
    for(let quarter=1;quarter<=4;quarter++){
      simulate(g,{stopAtClutch:false});
      const event=g.courtEvents.find(e=>e.sig===sig.name && belongs(e,sig.key,p.id));
      if(event){
        const five=Object.fromEntries(['us','them'].map(side=>[side,event.onCourt[side].map(id=>g.rosters[side].find(x=>x.id===id))]));
        return {event,five,cardId:p.id,key:sig.key,seed};
      }
      if(g.stage!=='break')break;
      nextQuarter(g);
    }
  }
  return null;
}
