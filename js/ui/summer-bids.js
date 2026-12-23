import { el, modal, toast } from './dom.js';
import { playerFace } from './photo.js';
import { money, sectionTitle } from './chrome.js';
import { posLabel } from '../sim/ratings.js';
import { signingPrice } from '../dynasty.js';
import { openBidding, summerMode } from '../sim/summer-contracts.js';
import { canJoinBids, startBids, contestable, bidInterest, bidQuote, placeBid, settleBids } from '../sim/summer-bids.js';

const amount = n => '$'+money(n)+'M';
const button = (s,fn,primary=false) => el('button.btn.'+(primary?'btn-primary':'btn-outline')+'.btn-sm',{type:'button',text:s,onclick:fn});

export function summerBidPanel(run, saveAndPaint) {
  if (!summerMode(run)) return null;
  const state=run.offseason.summerBids;
  if (!state && !canJoinBids(run)) return null;
  const node=el('section.off-sec.summer-bids',{'aria-label':'分轮自由市场'});
  const after=res=>{if(!res.ok){toast(res.msg,'bad');return;}saveAndPaint();};
  const m=openBidding(run);
  if (!state) {
    node.append(sectionTitle('分轮自由市场','可选 · 不参加仍按原方式签约。'));
    const ready=!run.offseason.draft || run.offseason.draft.complete;
    const enter=button('参加本季两轮报价',()=>modal({title:'参加分轮自由市场？',trapFocus:true,
      body:'本季先进行两轮报价，每轮只能争一人。对手会实际签人，不能返回重选；结束后剩余球员仍可直接签。两轮都可以跳过。',
      actions:[{label:'先不参加'},{label:'确认参加',kind:'btn-primary',onClick:()=>after(startBids(run))}]}));
    enter.disabled=!ready;
    node.append(ready?el('p.draft-terms',{text:'先签竞争少的轮换，还是加价争热门人选？别人签走的球员不会回来。'}):
      el('p.draft-terms',{text:'完成本届选秀后可参加。已用下方直接签约，本季不再开启竞价。'}),enter);
    return node;
  }
  node.append(sectionTitle(m?'分轮自由市场 · 第 '+m.round+' / 2 轮':'本季竞争市场已结束',
    m?'每队每轮限报一人。价高者得；同价优先本队。两年合同，只能用帽内空间。':'两轮报价已经完成，可在下方签下剩余球员或免费补位。'));
  for(const report of state.log) {
    const detail=el('details.off-tips.summer-receipt',{open:report===state.log.at(-1)});
    const label={skip:'本队观望',signed:'本队签下'+report.choice?.cn,outbid:(report.choice?.cn||'目标')+'被其他队签走，预留已释放',unavailable:'报价失效，预留已释放'};
    detail.append(el('summary',{text:'第'+report.round+'轮结果 · '+label[report.outcome]}));
    for(const w of report.winners) detail.append(el('p',{text:w.teamName+' 签下 '+w.cn+' · '+amount(w.price)+'/年'+(w.cut?'，'+w.cut+'离队':'')}));
    if(!report.winners.length) detail.append(el('p',{text:'本轮无人达成合同。'}));
    node.append(detail);
  }
  if(!m) return node;
  const pending=m.pending, f=run.offseason.fa, thisRound=m.round;
  if(pending) {
    const p=f.find(x=>x.id===pending.pid),cut=run.roster.find(x=>x.id===pending.cutId);
    node.append(el('p.off-note',{text:(p?.cn||'报价目标')+' · '+amount(pending.price)+'/年 · 已预留净额 '+amount(pending.hold)+
      '。当前可用 '+amount(run.cap)+'。'+(cut?'只有签成才会让'+cut.cn+'离队。':'揭晓前不会签人。')}),
      button('揭晓本轮报价',()=>after(settleBids(run,thisRound)),true));
    return node;
  }
  node.append(el('p.draft-terms',{text:'AI 只为真实空余替补席争生成自由人及落选新人。历史卡、真人新秀沿用原签约权利。本轮对手报价已封存；只显示竞争队数，揭晓时才公布成交价。'}));
  function pick(p) {
    const form=el('div.off-cut-review'),cut=el('select',{'aria-label':'签成后离队球员'}),premium=el('select',{'aria-label':'报价加价'});
    const base=signingPrice(run,p);
    for(const n of [0,1.5,3]) premium.append(el('option',{value:String(n),text:amount(base+n)+'/年'+(n?'（加 '+amount(n)+'）':'（要价）')}));
    form.append(el('label',{},['两年合同 · 年薪 ',premium]));
    if(run.roster.length>=8) {
      cut.append(el('option',{value:'',text:'先选拟离队球员'}));
      for(const r of run.roster) cut.append(el('option',{value:r.id,disabled:!!r.locked,text:r.cn+' · '+amount(r.price||0)+(r.locked?'（锁定）':'')}));
      form.append(el('label',{},['签成才离队 ',cut]));
    }
    const info=el('p.off-note',{role:'status'}), confirm=button('锁定本轮报价',()=>{},true), cancel=button('取消',()=>dialog.close());
    const selection=()=>[p.id,Number(premium.value),cut.value||null];
    const update=()=>{const q=bidQuote(run,...selection());confirm.disabled=!q.ok;info.textContent=q.ok?
      '预留 '+amount(q.hold)+'，签成后工资空间 '+amount(q.left)+'；落选不扣薪、不裁人。':q.msg;};
    form.append(info,el('div.modal-actions',{},[cancel,confirm]));
    const dialog=modal({title:'报给'+p.cn,body:form,trapFocus:true});
    confirm.onclick=()=>{if(openBidding(run)?.round!==thisRound)return;const res=placeBid(run,...selection());if(res.ok)dialog.close();after(res);};
    premium.onchange=cut.onchange=update; update();
  }
  const list=el('div.market-list');
  for(const p of f) {
    const interest=bidInterest(run,p.id);
    const desc=interest.length?interest.length+'队竞争':contestable(p)?'本轮无对手报价':'本轮仅本队可签';
    const b=el('button.market-player',{type:'button','data-bid-player':p.id,onclick:()=>pick(p)});
    b.append(playerFace(p,{cls:'market-face',num:false}),el('div.market-bio',{},[el('b',{text:p.cn}),el('span',{text:posLabel(p)+' · '+desc}),el('small',{text:(p.traits||[]).slice(0,2).join(' / ')})]),
      el('div.market-rating',{},[el('b',{text:String(Math.round(p.overall))}),el('small',{text:amount(signingPrice(run,p))})]));
    list.append(b);
  }
  node.append(list,button('本轮不报价',()=>modal({title:'本轮不报价？',trapFocus:true,
    body:'对手仍会签人，本轮结束后不能重来。',actions:[{label:'返回'},{label:'跳过并揭晓',onClick:()=>after(settleBids(run,thisRound))}]})));
  return node;
}
