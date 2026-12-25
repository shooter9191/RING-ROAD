import {el} from './dom.js';
import {leagueDesk} from './league-news-data.js';

const txt=(tag,text)=>el(tag,{text});
const metric=n=>Number(n.toFixed(2)).toString();
function fold(label,body,cls='') {
  return el('details'+cls,{},[txt('summary',label),body]);
}
function teamCard(t,rank) {
  const team=el('details.ln-team');
  const summary=el('summary',{},[txt('span.ln-number',String(rank).padStart(2,'0')),txt('b',t.name),txt('span.ln-strength','实力 '+metric(t.strength))]);
  const key=txt('p.ln-key','关键球员：'+t.star.cn+' · 总评 '+t.star.overall);
  const body=el('div.ln-lineup');
  for(const [name,list] of [['首发五人',t.players.slice(0,5)],['替补三人',t.players.slice(5)]]){
    const ul=el('ul');for(const p of list)ul.append(el('li',{},[txt('span',p.cn),txt('b',String(p.overall))]));
    body.append(el('section',{},[txt('h4',name),ul]));
  }
  // Key players stay visible even while the full eight are folded.
  team.append(summary,body);
  return el('div.ln-team-wrap',{},[team,key]);
}
function preview(p) {
  const s=el('section.ln-section',{},[txt('p.ln-kicker','开季特刊 · 第 1 季'),txt('h2','联盟实力前瞻')]);
  if(!p){s.append(txt('p','这份存档没有第一季开幕名单，不用现在的阵容倒推。'));return s;}
  s.append(txt('p','谁会挡在争冠路上？按开幕时的球队实力排出前五。点队名，看当时的五名首发、三名替补和球员总评。'));
  for(const [i,t] of p.top.entries())s.append(teamCard(t,i+1));
  const others=el('div');for(const [i,t] of p.rest.entries())others.append(teamCard(t,i+6));
  s.append(fold('其余 10 支球队',others,'.ln-more'));return s;
}
function eventRow(e){
  const li=el('li',{},[txt('span.ln-category',e.label),txt('b',e.title)]);if(e.detail)li.append(txt('small',e.detail));return li;
}
function summer(d,choose) {
  const s=el('section.ln-section');s.append(txt('p.ln-kicker','联盟通讯 · 夏窗'));
  if(d.years.length){
    const select=el('select',{'aria-label':'选择夏窗',onchange:e=>choose(Number(e.currentTarget.value))});
    for(const y of d.years)select.append(el('option',{value:y,text:'第 '+(y-1)+' → '+y+' 季'}));select.value=String(d.year);
    s.append(el('label.ln-select',{},[txt('span','往期夏窗'),select]));
  }
  if(d.openSummer)s.append(txt('p.ln-notice','通往第 '+d.openSummer+' 季的夏窗还没关。名单敲定后再出总报，不把报价当成交。'));
  const z=d.report;
  if(!z){s.append(txt('h2','休赛期观察'),txt('p',d.years.length?'这一期的结算记录不完整，无法发布。':'还没有已结算的夏窗。'));return s;}
  s.append(txt('h2','第 '+z.year+' 季休赛期总报'),txt('p.ln-deck',z.top[0]?.title||'本期没有可核实的人员变动。'),
    txt('p',z.peerCount?'本次夏窗共有 '+z.peerCount+' 笔已成交的 AI 队际交易。':'本次夏窗没有已成交的 AI 队际交易。'));
  if(z.top.length) s.append(txt('h3','最值得留意的变动'),el('ol.ln-events',{},z.top.map(eventRow)));
  if(z.events.length){
    // Avoid building hundreds of receipt rows on a phone until the reader opens the ledger.
    const list=el('ol.ln-events'),group=fold('查看全部变动（'+z.events.length+' 条）',list,'.ln-more');
    group.addEventListener('toggle',()=>{if(group.open&&!list.childElementCount)list.append(...z.events.map(eventRow));});s.append(group);
  }
  const rows=el('ul.ln-comparison');
  for(const t of z.teams)rows.append(el('li',{},[txt('b',t.name),txt('span',t.before===null?'开局 '+metric(t.after)+' · 无夏窗前记录':
    metric(t.before)+' → '+metric(t.after)+'（'+(t.after>t.before?'+':'')+metric(t.after-t.before)+'）')]));
  s.append(fold('逐队实力对照',rows,'.ln-more'));
  return s;
}
export function renderLeagueNews(host,app,route={}) {
  const run=app.state,back=route.onBack||(()=>app.go('social'));
  function paint(year){
    const d=leagueDesk(run,year);if(!d)return;
    const body=el('article.soc-page.ln-paper',{'data-theme':'paper'});
    const nav=el('nav.ln-nav',{},[el('button',{type:'button',text:route.backLabel||'‹ 球队社媒',onclick:back}),txt('span','球队社媒 / 联盟画报')]);
    body.append(nav);const opening=preview(d.preview),latest=summer(d,paint);
    if(d.years.length||d.openSummer)body.append(latest,fold('回看首季实力前瞻',opening,'.ln-more'));else body.append(opening,latest);
    host.replaceChildren(body);
    if(year!=null)body.querySelector('select')?.focus({preventScroll:true});
  }
  paint(route.year);
}
