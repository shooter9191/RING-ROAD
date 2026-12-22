// 夜场负责决定，画报只读事实；所有入口均由显式实验档开启。
import { el } from './dom.js';
import { isExpandedSeason, regularSeasonLength, seasonPhase, tradeWindowAfter } from '../sim/season-format.js';
import { season15Story } from '../sim/season15-story.js';
import { midpointReport } from '../sim/season15-midpoint.js';

export const hasSeasonDesk = r => isExpandedSeason(r) && r.season?.games?.length === regularSeasonLength(r);
const stages = run => [1,6,11].map(n => seasonPhase(run,n));
const choices = new WeakMap();
export function stageRail(run) {
  const rail=el('ol.s15-rail',{'aria-label':'常规赛三段进度'}), current=seasonPhase(run);
  for (const s of stages(run)) {
    const n=el('li',{'aria-current':s.id===current?.id?'step':null});
    n.append(el('b',{text:s.label}),el('span',{text:s.from+'–'+s.to+' 场'}));rail.append(n);
  }
  return rail;
}

export function scheduleGroups(run) {
  const stage=seasonPhase(run)?.id ?? 'done';
  let pref=choices.get(run.season);
  if (!pref || pref.stage!==stage) { pref={stage,open:new Map()};choices.set(run.season,pref); }
  return stages(run).map(s=>{
    const fixtures=run.season.games.slice(s.from-1,s.to), played=fixtures.filter(x=>x.result).length;
    const current=s.id===stage,wrap=el('details.s15-stage',{open:pref.open.get(s.id)??current});
    const head=el('summary',{'aria-current':current?'step':null});
    head.append(el('strong',{text:s.label+' · 第 '+s.from+'–'+s.to+' 场'}),
      el('span',{text:(current?'当前 · ':'')+played+'/'+fixtures.length+' 已赛'}));
    const list=el('div.sched-list');wrap.append(head,list);
    wrap.addEventListener('toggle',()=>{if(wrap.isConnected)pref.open.set(s.id,wrap.open);});
    return {wrap,list};
  });
}

// 保留既有临场/快模按钮及其校验，缩短手机上抵达它们的距离，不复制一套事件处理。
export function arrangeNext(card, run, model, { requiredGoal, report }={}) {
  const matchup=card.querySelector('.ng-body'),actions=card.querySelector('.ng-actions');
  if (!matchup || !actions) return;
  const lead=el('div.s15-match-lead');
  if (model?.next?.detail) {
    const line=el('p');
    if (model.next.id !== 'record') line.append(el('b',{text:model.next.title+'　'}));
    else if (!run.season.idx && model.main?.title) line.append(el('b',{text:model.main.title+'　'}));
    line.append(document.createTextNode(model.next.detail));lead.append(line);
  }
  if(run.roster?.some(p=>p.injury>0)) lead.append(el('p.s15-medical',{text:'本场有伤员。要调整带伤上场或休养，请看下方伤兵名单。'}));
  const items=[lead];
  if(requiredGoal)items.push(requiredGoal);
  items.push(actions);if(report)items.push(report);
  matchup.after(...items);
}

function shortfall(r) {
  if(!r.quarters)return '分节记录不全，暂不判断哪一节吃亏。';
  const low=Math.min(...r.quarters);
  if(low>=0)return '四个单节的累计得分都没落后，不必为了交易硬找短板。';
  const which=r.quarters.map((x,i)=>x===low?'第'+(i+1)+'节':null).filter(Boolean).join('、');
  return which+'累计少得 '+Math.abs(low)+' 分，是前七场净负分最多的时段。';
}

export function midseasonPaper(run,onTrade) {
  const r=midpointReport(run);
  if(!r)return null;
  const d=el('details.s15-paper.s15-midpoint',{'data-theme':'paper',open:run.season.idx===tradeWindowAfter(run)});
  const title=el('summary',{},[el('b',{text:'季中复盘'}),el('span',{text:'第 7 场后 · '+r.wins+' 胜 '+r.losses+' 负'})]);
  const body=el('div.s15-report-copy');
  const rankText=r.rank!=null?'当时排第 '+r.rank+' 名'+(r.cutoffWins!=null?'，第八名有 '+r.cutoffWins+' 胜。':'。'):'当时的排名没有留档。';
  body.append(el('p',{text:'七场合计得 '+r.forPoints+' 分、失 '+r.againstPoints+' 分。'+rankText}),
    el('p',{text:shortfall(r)}));
  d.append(title,body);
  if(onTrade)d.append(el('button.s15-paper-btn',{type:'button',text:'发起交易',onclick:onTrade}));
  return d;
}

export function seasonDigest(run) {
  if(!hasSeasonDesk(run) || run.season.idx!==15 || !run.season.games.every(x=>x.result))return null;
  const vm=season15Story(run,{standings:run.season.standings});
  const d=el('details.s15-paper.s15-digest',{'data-theme':'paper'});
  d.append(el('summary',{},[el('b',{text:'常规赛收官'}),el('span',{text:'15 场 · '+run.season.record.w+' 胜 '+run.season.record.l+' 负'})]));
  if(vm?.main)d.append(el('p',{text:vm.main.title+' '+vm.main.detail}));
  const stageLine=stages(run).map(s=>{const games=run.season.games.slice(s.from-1,s.to),w=games.filter(g=>g.result.win).length;return s.label+' '+w+' 胜 '+(games.length-w)+' 负';}).join('；');
  d.append(el('p',{text:stageLine+'。'}));
  for(const [label,rows] of [['值得记的一场',vm?.highlights],['下季留个念想',vm?.hooks]]) {
    if(!rows?.length)continue;
    d.append(el('h3',{text:label}));for(const x of rows)d.append(el('p',{},[el('b',{text:x.title+'　'}),document.createTextNode(x.detail)]));
  }
  return d;
}
