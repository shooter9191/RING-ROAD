// Visible only in the unactivated contract-ledger experiment; do not construct a matchup until both real teams can play.
import {tradeReceiptIssue} from '../sim/trade-subsidy.js';
import {el,modal,toast} from './dom.js';
import {stageDex} from './dex.js';
import {appBar,sectionTitle,money} from './chrome.js';
import {saveState} from '../state.js';
import {release,refreshLineup} from '../dynasty.js';
import {findTeam} from '../data/teams.js';
import {playerName} from '../data/player-editions.js';
import {officialTradeRosterIssue,trialOfficialTrade,reconcileTradeTeam} from '../sim/official-trade.js';
import {openingRosterIssues} from '../sim/ai-contract-ledger.js';
import {regularFreeAgents,regularFreeAgentPrice,signRegularFreeAgent,signRegularWalkOn} from '../sim/regular-free-agency.js';

export function renderTradeCorrection(host,app,redraw){
 const r=app.state,reason=officialTradeRosterIssue(r);
 if(!reason||r.phase!=='season')return false;
 const pane=el('section.next-game',{'aria-label':'交易后名单调整',role:'region'});
 pane.append(sectionTitle('交易后名单调整',reason),el('p',{text:'这笔交易已经完成。双方都回到 8 人后，才会排下一场比赛。'}));
 function change(fn){
  const d=trialOfficialTrade(r);if(!d){toast('正式名册无效，本次调整未保存','bad');return;}
  const flush=stageDex(d),res=fn(d);
  if(!res?.ok){toast(res?.reason||res?.msg||'名单已变化，请重新选择','bad');return;}
  if(!saveState(d,{activate:false,notify:false})){toast('名单调整未保存，请回标题重新载入最新存档','bad');return;}
  Object.assign(r,d);flush();redraw();
 }
 if(tradeReceiptIssue(r)){
  pane.replaceChildren(sectionTitle('交易回执需要恢复',reason),el('button.btn.btn-primary',{text:'回到标题',onclick:()=>app.go('title')}));
 }else if(r.roster.length>8){
  pane.append(el('p',{text:'由你决定裁谁；锁定球员不能裁。'}));
  for(const p of r.roster){const name=playerName(p);pane.append(el('button.btn.btn-outline.btn-sm',{type:'button',text:'选择裁掉 '+name+' · '+p.pos+' · $'+money(p.price)+'M',disabled:!!p.locked,onclick:()=>modal({
   title:'确认裁掉 '+name+'？',body:'球员将离开本队并进入公共自由市场。',trapFocus:true,actions:[{label:'保留'},{label:'确认裁掉',onClick:()=>change(d=>{
   const q=d.roster.find(x=>x.id===p.id);if(d.roster.length<=8||!q||q.locked)return {ok:false};release(d,p.id);refreshLineup(d);return {ok:true};})}]})}));}
 }else if(r.roster.length<8){
  const free=regularFreeAgents(r).map(p=>({p,price:regularFreeAgentPrice(r,p)})).sort((a,b)=>b.p.overall-a.p.overall||a.p.id.localeCompare(b.p.id));
  const list=el('select',{'aria-label':'选择自由球员'});for(const {p,price} of free)list.append(el('option',{value:p.id,disabled:price>r.cap,text:playerName(p)+' · '+p.pos+' · $'+money(price)+'M'}));
  const best=free.find(v=>v.price<=r.cap);if(best)list.value=best.p.id;
  pane.append(list,el('button.btn.btn-primary',{text:'签下选中球员',disabled:!best,onclick:()=>change(d=>signRegularFreeAgent(d,list.value))}),el('p',{text:'或签一名 $0 落选秀：'}));
  for(const pos of ['PG','SG','SF','PF','C'])pane.append(el('button.btn.btn-outline.btn-sm',{text:pos+' · 落选秀',onclick:()=>change(d=>signRegularWalkOn(d,pos))}));
 }else{
  const affected=new Set((r.league.officialTransactions?.[r.seasonNo]||[]).filter(x=>x.kind==='trade').map(x=>x.teamId));
  const teams=[...new Set(openingRosterIssues(r,r.seasonNo).filter(e=>e.code==='count'&&affected.has(e.teamId)).map(e=>e.teamId))];
  for(const id of teams)pane.append(el('button.btn.btn-primary',{text:'处理对方名单 · '+(findTeam(id)?.name||id),onclick:()=>change(d=>reconcileTradeTeam(d,id))}));
  if(!teams.length)pane.append(el('p',{text:'无法安全自动修正这项冲突。保留存档，不会跳过校验或生成替代对手。'}));
 }
 host.replaceChildren(appBar(r,{step:'常规赛 · 名单调整',onExit:()=>app.go('title')}),el('div.season',{},[pane]));return true;
}
