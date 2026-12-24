import { themeSelect } from './theme-picker.js';
import { el } from './dom.js';
import { archiveEditionLabel, editionStatLine } from '../data/player-editions.js';
import { posLabel } from '../sim/ratings.js';
import { attackRoleOf } from '../sim/roles.js';
import { baseThreeTendency } from '../sim/shot-tendency.js';

const STATS=[['ppg','场均得分'],['rpg','场均篮板'],['apg','场均助攻'],['spg','场均抢断'],['bpg','场均盖帽']];
const RATINGS=[['off','进攻'],['def','防守'],['play','组织'],['reb','篮板'],['phys','身体'],['clutch','关键']];
const shown=n=>Number.isFinite(n)?String(n):'未记录';
const title=p=>archiveEditionLabel(p);
const optionText=p=>title(p)+(p.edition?.estimated && !title(p).includes('推演')?' · 推演卡':'');
export function editionComparison(versions, selected) {
  if (!Array.isArray(versions) || versions.length<2) return null;
  const panel=el('details.pd-compare',{'data-theme':'paper'});
  panel.append(el('summary',{text:'对比两个时期'}));
  const indexes=[selected,(selected+1)%versions.length];
  const selectors=indexes.map((_,side)=>{
    const select=themeSelect('select',{'aria-label':side?'时期 B':'时期 A'},versions.map((v,i)=>el('option',{value:String(i),text:optionText(v)})));
    select.onchange=()=>{
      const next=Number(select.value),other=1-side;
      if(indexes[other]===next) indexes[other]=indexes[side]; // 选中对侧时期就交换，不让同卡和自己比较。
      indexes[side]=next;paint();
    };
    return select;
  });
  const choices=el('div.pd-compare-choices',{},selectors.map((s,i)=>el('label',{},[el('span',{text:i?'时期 B':'时期 A'}),s])));
  const result=el('div.pd-compare-results',{'aria-live':'polite'});
  panel.append(choices,result);
  function paint() {
    selectors.forEach((s,i)=>{s.value=String(indexes[i]);});
    const cards=indexes.map(i=>versions[i]), archive=cards.map(editionStatLine);
    const table=el('table',{},el('caption',{text:cards[0].cn+' · 时期对比'}));
    const header=el('tr',{},[el('th',{scope:'col',text:'对比项目'}),...cards.map(p=>el('th',{scope:'col',text:title(p)}))]);
    table.append(el('thead',{},header));
    function section(label){
      const body=el('tbody',{},el('tr.pd-compare-heading',{},el('th',{colspan:'3',scope:'rowgroup',text:label})));table.append(body);
      return (label,cells)=>body.append(el('tr',{},[el('th',{scope:'row',text:label}),...cells.map(cell=>el('td',{},cell))]));
    }
    const history=section('历史记录 · 赛季实际场均');
    history('赛季 / 球队',archive.map(h=>h.source?[h.season,h.league,h.teams.join(' / ')].join(' · '):'未核实赛季'));
    for (const [key,name] of STATS) history(name,archive.map(h=>!h.source?'无记录':Number.isFinite(h.stats[key])?String(h.stats[key]):'未统计'));
    history('资料',archive.map(h=>h.source?el('a',{href:h.source,target:'_blank',rel:'noopener noreferrer',text:'查看赛季来源'}):'无可核实来源'));
    const game=section('游戏卡 · 选卡参考');
    game('卡片类型',cards.map(p=>p.edition?.estimated?'推演卡':'经典时期卡'));
    game('卡面身价',cards.map(p=>Number.isFinite(p.salary)?'$'+p.salary+'M':'未记录'));
    game('位置 / 打法',cards.map(p=>posLabel(p)+' · '+attackRoleOf(p).name));
    game('打法标签',cards.map(p=>p.traits?.join(' · ')||'无'));
    game('基础三分出手倾向',cards.map(p=>Math.round(baseThreeTendency(p)*100)+'%'));
    for (const [key,name] of RATINGS) game(name,cards.map(p=>shown(p.r?.[key])));
    result.replaceChildren(table,el('p',{text:'历史数据与游戏能力分开列示。出手倾向不是命中率；卡面身价不是历史合同。'}));
  }
  // 只在玩家主动展开时构造比较表，不拖慢首次打开球员档案。
  panel.addEventListener('toggle',()=>{if(panel.open&&!result.childNodes.length)paint();});
  return panel;
}
