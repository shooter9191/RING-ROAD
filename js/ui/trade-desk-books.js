// 交易桌的关注簿和成交凭证。交易对象由确切时期卡 ID 定位，历史金额不重新估价。
import { el,toast } from './dom.js';
import {trialOfficialTrade,usesOfficialTrade} from '../sim/official-trade.js';
import { saveState } from '../state.js';
import { tradeWatchlist, setTradeWatch, tradeBalance } from '../sim/trade-desk-tools.js';
import { officialDeskHistory, tradeJournal } from '../sim/trade-journal.js';
import { ALL_BY_ID, playerName } from '../data/player-editions.js';
import { teamNameOf } from '../sim/draft-assets.js';

export const signedValue = v => v == null ? '—' : (v>0?'+':'') + v.toFixed(2);
export function balanceText(q) {
  const b=tradeBalance(q);
  const net = b.netDifference == null ? '—' : b.netDifference>0 ? '我方多付 '+b.netDifference.toFixed(2) : b.netDifference<0 ? '我方少付 '+(-b.netDifference).toFixed(2) : '双方等值';
  // 正式接受判定使用未四舍五入的估值；不能用显示值判定成交，更不能把超帽说成价低。
  const precisionGap = b.outValue>0 && b.inValue>0 && b.askDifference===0 && q?.accepted===false
    && q.reasons?.includes('对方认为筹码还不够')===true;
  const ask = precisionGap ? '显示精度下持平，实际略低于要价' : b.askDifference==null ? '未报价' : b.askDifference<0 ? '距要价还差 '+(-b.askDifference).toFixed(2)
    : b.askDifference>0 ? '高于要价 '+b.askDifference.toFixed(2) : '与要价持平';
  return {net,ask,precisionGap};
}

// Payroll and quote come from the official AI team ledger; never apply the player's subsidy to them.
export function opponentFinance(pay,quote){
 const block=el('section.tr-opponent-finance',{role:'region','aria-label':'对方工资账'});
 if(!pay||!Number.isSafeInteger(quote.otherRoom10)){block.append(el('small',{text:'对方工资账暂不能核实'}));return block;}
 const amount=n=>el('data'+(n<0?'.neg':''),{value:n,text:'$'+(n/10).toFixed(1)+'M'});
 block.append(el('b',{text:'对方工资账 · 成交前 → 成交后'}),
  el('span',{},['合同工资 ',amount(pay.salary10),' → ',amount(pay.limit10-quote.otherRoom10)]),
  el('span',{},['剩余空间 ',amount(pay.room10),' → ',amount(quote.otherRoom10)]),
  el('small',{},['工资帽 ',amount(pay.limit10),' · ',pay.count,' → ',quote.otherCount,' 人']));
 return block;
}

const button=(label,key,fn)=>{const b=el('button.btn.btn-outline.btn-sm',{type:'button',text:label});
  b.dataset.tradeFocus=key; b.onclick=fn;return b; };
function persistWatch(run,id,on){
 const copy=usesOfficialTrade(run)?trialOfficialTrade(run):structuredClone(run);if(!copy||!setTradeWatch(copy,id,on))return false;
 if(!saveState(copy,{activate:false,notify:false})){toast('关注未保存，请重新打开最新存档','bad');return false;}
 Object.assign(run,{tradeWatch:copy.tradeWatch,slotId:copy.slotId,saveInstanceId:copy.saveInstanceId,saveRevision:copy.saveRevision});return true;
}
export function starTradeRow(run,p,row,onChange) {
  const yes=Array.isArray(run.tradeWatch) && run.tradeWatch.some(w=>w.id===p.id);
  const name=playerName(p);
  const b=button(yes?'★':'☆','star:'+p.id,()=>{
    if(persistWatch(run,p.id,!yes))onChange();
  });
  b.classList.add('tr-watch-star');b.setAttribute('aria-pressed',String(yes));
  const txt=(yes?'取消关注：':'关注：')+name; b.setAttribute('aria-label',txt);b.setAttribute('title',txt);
  return el('div.tr-starred-row',{},[row,b]);
}
const team=(r,id)=>teamNameOf(r,id)||id;
const cardName=(x)=>playerName({...ALL_BY_ID[x.id],cn:x.cn});
const statNames={own:'已加盟本队',retired:'已退役',freeAgent:'自由市场',unavailable:'本季不在交易名单'};
function watchPanel(run, jump, refresh) {
  const list=el('div.tr-book-list');
  const watched=tradeWatchlist(run);
  if (!watched.length) list.append(el('p.tr-market-note',{text:'还没有关注球员。点对方球员旁边的 ☆，就能跨队跟踪这张时期卡。'}));
  for(const w of watched){
    const row=el('div.tr-book-row'), name=cardName(w);
    const where=w.status==='available' ? (w.moved?'已转至 ':'')+team(run,w.teamId) : statNames[w.status];
    row.append(el('div.tr-book-info',{},[el('b',{text:name}),el('small',{text:where+' · '+(w.pos||'位置未知')+' · 综合 '+(Number.isFinite(w.overall)?w.overall.toFixed(1):'—')})]));
    if(w.status==='available' && jump)row.append(button('去组价','target:'+w.id,()=>jump(w.id)));
    row.append(button('移除','unwatch:'+w.id,()=>{if(persistWatch(run,w.id,false))refresh();}));list.append(row);
  }
  return list;
}
function officialHistoryPanel(run) {
  const list=el('div.tr-book-list');const entries=officialDeskHistory(run);
  if(!entries.length)list.append(el('p.tr-market-note',{text:'暂无正式成交回执。不从新闻或交易额度推算。'}));
  for(const e of entries){
    const card=el('details.tr-receipt'),p=e.phase==='offseason'?'休赛期':e.phase==='season'?'常规赛第 '+e.gameIndex+' 场后':'阶段未记录';
    card.append(el('summary',{text:'第 '+(e.seasonNo??e.season)+' 季 · '+p+' · '+team(run,e.teamId)}));
    const label=a=>a.kind==='pick'?'第 '+a.year+' 季'+(a.round===1?'首轮':'次轮')+'签（原属'+team(run,a.originalTeam)+'）':
       cardName(a)+' $'+(a.salary10/10)+'M · 剩 '+a.remaining+' 年';
    for(const [k,t] of [['out','本队送出 → 对方收到：'],['in','对方送出 → 本队收到：']])card.append(el('p',{text:t+(e[k].map(a=>label(a)+(Number.isFinite(a.value)?'（估值 '+a.value.toFixed(2)+'）':'')).join('、')||'无')}));
    const b=e.balance;card.append(el('p',{text:[b.ask,b.outValue,b.inValue].some(x=>x==null)?'该次成交未记录完整估值。':'成交时：送出 '+b.outValue.toFixed(2)+' · 换入 '+b.inValue.toFixed(2)+' · 对方要价 '+b.ask.toFixed(2)+' · 净差 '+signedValue(b.netDifference)}));
    list.append(card);
  }
  return list;
}
const assetName=(r,x,myName)=>x.kind==='pick' ? '第 '+x.year+' 季'+(x.round===1?'首轮':'次轮')+'签（原属'+(x.orig==='me'?myName:team(r,x.orig))+'）' : cardName(x);
function legacyHistoryPanel(run) {
  const list=el('div.tr-book-list');const entries=tradeJournal(run);
  if (!entries.length) list.append(el('p.tr-market-note',{text:'暂无成交凭证。从下一笔实际成交开始记录，不补记旧交易。'}));
  for(const e of entries){
    const card=el('details.tr-receipt');
    const period=e.phase==='offseason'?'休赛期':e.gameIndex!=null?'常规赛第 '+e.gameIndex+' 场后':'常规赛';
    card.append(el('summary',{text:'第 '+e.seasonNo+' 季 · '+period+' · '+e.teamName+' ｜ 净差 '+signedValue(e.balance.netDifference)}));
    const names=xs=>xs.map(x=>assetName(run,x,e.myTeamName)+' '+x.value.toFixed(2)).join('、')||'无';
    card.append(el('p',{text:e.myTeamName+' 送出 → '+e.teamName+' 收到：'+names(e.out)}),
      el('p',{text:e.teamName+' 送出 → '+e.myTeamName+' 收到：'+names(e.in)}),
      el('p',{text:'成交时：送出 '+e.balance.outValue.toFixed(2)+' · 换入 '+e.balance.inValue.toFixed(2)+' · 对方要价 '+e.balance.ask.toFixed(2)+' · 超出/不足要价 '+signedValue(e.balance.askDifference)}),
      el('p',{text:'本次裁员：'+(e.cuts.map(cardName).join('、')||'无')}));
    list.append(card);
  }
  return list;
}

function historyPanel(run) {
 const official=officialDeskHistory(run), legacy=tradeJournal(run);
 if(!official.length&&!usesOfficialTrade(run))return legacyHistoryPanel(run);
 if(!legacy.length)return officialHistoryPanel(run);
 const both=el('div.tr-book-list');
 both.append(el('b',{text:'正式合同交易'}),officialHistoryPanel(run),el('b',{text:'原赛制交易'}),legacyHistoryPanel(run));return both;
}
export function tradeBooks(run,jump,model={},onWatchChange) {
  const box=el('section.tr-desk-books');
  // 两个非交易动作不参与报价评估，也不需要重绘整张球员名单。
  const choices=el('div.tr-secondary-links'), body=el('div.tr-book-panel');let open=model.open||'';
  const draw=()=>{
    choices.replaceChildren();body.replaceChildren();body.hidden=!open;
    for(const [id,title,count] of [['watch','关注列表',run.tradeWatch?.length||0],['history','交易历史',officialDeskHistory(run).length+tradeJournal(run).length]]){
      const b=button(title+' · '+count,'book:'+id,()=>{open=model.open=open===id?'':id;draw(); choices.querySelector('[data-trade-focus="book:'+id+'"]')?.focus({preventScroll:true});});
      b.setAttribute('aria-expanded',String(open===id));choices.append(b);
    }
    if(open)body.append(open==='watch'?watchPanel(run,jump,onWatchChange||draw):historyPanel(run));
  };
  draw();box.append(choices,body);return box;
}
