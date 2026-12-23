import { el } from './dom.js';
import { seasonTeams } from '../data/teams.js';
import { jerseyGameLabel } from '../sim/jersey-keepsake.js';
import { franchiseRecords } from '../sim/franchise-records.js';
import { publicRace, qualification, standardBooks } from '../sim/franchise-race.js';

const para = text => el('p',{text});
const box = (heading, detail, cl) => el('details.franchise-paper.'+cl,{'data-theme':'paper'},[
  el('summary',{},[el('strong',{text:heading}), el('span',{text:detail})])]);
const unit = field => field==='得分'?'分':field==='篮板'?'个篮板':'次'+field;

export function recordBook(run, playoff, app=null, id=null) {
  const book=franchiseRecords(run,playoff,id);
  if(!book) return null;
  // 从赛季页进入是追赶榜；从历史战报进入只显示当时实录，不把今天的阵容当作当年的阵容。
  const title=id?'本场结算后的队史纪录':'队史纪录追赶榜';
  const section=box(title,(playoff?'季后赛':'常规赛')+' · 已记录 '+book.count+' 场','franchise-records');
  const body=el('div.franchise-copy');
  body.append(para('只统计存档中有本队出场明细的比赛；常规赛、季后赛分开。同一球员的不同时期合计，离队期间不计。'));
  if (!book.count) body.append(para('暂无已记录场次；不会从旧比分推算个人数据。'));
  for (const r of book.results) {
    if(!book.count) break;
    const item=el('section.franchise-stat');
    item.append(el('h4',{text:r.field}));
    if (!r.known || !r.high) item.append(para(!r.known?'旧场次缺这项数据，暂不排榜。':'还没有这项正数记录。'));
    else {
      item.append(para((r.leaders.length>1?'并列榜首：':'榜首：')+r.leaders.join('、')+' · '+r.high+' '+unit(r.field)));
      if(!id && r.chase) item.append(para(r.chase.name+' 已有 '+r.chase.value+'；差 '+r.chase.tie+' '+unit(r.field)+' 追平，再多 1 就超越当前纪录。'));
      for(const p of r.peaks) item.append(el('strong',{text:'本场'+(p.tied?'并列榜首':'登顶')+'：'+p.players.join('、')+' · '+p.value}));
      const s=r.source;
      const anchor=el('details.franchise-source',{},el('summary',{text:'纪录场次 · '+jerseyGameLabel({game:s.id,...s})}));
      anchor.append(para('当场贡献：'+s.contributions.map(x=>x.value==null?x.name+'（未出场）':x.name+' '+x.value+' '+unit(r.field)).join('、')+'。'));
      if(app && run.gameRecaps?.some(g=>g.id===s.id)){
        anchor.append(el('button.btn.btn-outline.btn-sm',{type:'button',text:'看这场完整战报',onclick:()=>app.go('social',{
          tab:'game-recaps',recapId:s.id,backLabel:playoff?'回到对阵':'回到赛程',onBack:()=>app.go(playoff?'bracket':'season')
        })}));
      } else if(!run.gameRecaps?.some(g=>g.id===s.id)) anchor.append(para('完整战报已不在保留范围，这里展示留档的单场记录。'));
      item.append(anchor);
    }
    body.append(item);
  }
  section.append(body); return section;
}

export function raceBook(run, rows) {
  const unified=run.seasonFormat==='unified15';
  if(!standardBooks(run) || !(unified?[13,14]:[8,9]).includes(run.season?.idx)) return null;
  const teams=seasonTeams(run); // 既已确定的本局联盟成员；不读取未来比赛的随机结果。
  const race=publicRace(run,teams,rows);
  if(!race) return unified?box('收官形势板','赛程或战绩凭据不完整，暂不预测前八','franchise-race'):null;
  const remain=race.cases.length-1, {cases,scenarios}=race;
  const label=cases[0].assured===(cases[0].scenarios??scenarios)?'已经锁定前八':cases[remain].excluded===(cases[remain].scenarios??scenarios)?'已无缘前八':'前八席位待定';
  const section=box('收官形势板','还剩 '+remain+' 场 · '+label,'franchise-race');
  const body=el('div.franchise-copy');
  for (const c of [...cases].reverse()) {
    const h=c.hint;
    const clue=h ? ' 第 '+h.round+' 轮'+h.winner+'胜'+h.loser+(h.kind==='enough'?'，就能确保我们晋级。':'是必要条件，但单靠这一场不保证晋级。') : '';
    body.append(para((remain===1?(c.w?'末轮赢球':'末轮输球'):'剩余 '+c.w+' 胜 '+(remain-c.w)+' 负')+'：'+qualification(c,c.scenarios??scenarios)+'。'+clue));
  }
  body.append(para('按胜场减负场排名，不比净胜分。同战绩要等收官时的球队实力排序，这里不提前判定。'));
  const schedule=el('details.franchise-source',{},el('summary',{text:unified?'查看余下轮次完整对阵':'查看余下轮次的对阵与轮空'}));
  const name=new Map([...teams.map(t=>[t.id,t.name]),['me','我们']]);
  for (const {round,roundGames} of race.rounds) {
    const used=new Set(roundGames.flat());
    if(unified){schedule.append(el('h4',{text:'第 '+(round+1)+' 轮 · 16 队全部参赛'}),para(roundGames.map(([a,b])=>name.get(a)+' 对 '+name.get(b)).join('；')+'。'));continue;}
    schedule.append(el('h4',{text:'第 '+(round+1)+' 轮 · 我们对 '+run.season.games[round].oppName}),
      para('AI 独立赛程：'+roundGames.map(([a,b])=>name.get(a)+' 对 '+name.get(b)).join('；')+'。'),
      para('本轮 AI 轮空：'+teams.find(t=>!used.has(t.id)).name+'。'));
  }
  body.append(schedule); section.append(body); return section;
}
