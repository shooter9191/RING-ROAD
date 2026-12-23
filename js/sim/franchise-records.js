// 只读已结算的本队上场数据。与代表作共用同一份逐场索引，不另存累计总数。
import { ALL_BY_ID, personIdOf } from '../data/player-editions.js';
import { archiveJerseyGames } from './jersey-keepsake.js';
import {recordSeasonLength} from './season-record-length.js';
import { standardBooks } from './franchise-race.js';

export const recordFields = ['得分','篮板','助攻','抢断','盖帽'];
const keyRE = /^s([1-9]\d*)-(?:r([1-9]\d*)|p([1-3])-g([1-7]))$/;
const array = x => Array.isArray(x) ? x : [];
const valid = x => Number.isSafeInteger(x) && x >= 0;
const meta = (run,id) => {
  const m = typeof id === 'string' && keyRE.exec(id);
  if (!m || Number(m[1]) > 15 || Number(m[2] || 0) > (recordSeasonLength(run,+m[1])||0)) return null;
  return {id, season:+m[1], playoff:!!m[3], order:+m[1]*100 + (m[2] ? +m[2] : +m[3]*10 + +m[4] + 10)};
};
const allCard = id => Object.hasOwn(ALL_BY_ID,id) ? ALL_BY_ID[id] : null;
const identity = id => personIdOf(allCard(id)) || id;
// 紧凑旧档只留卡号；有现成名册就读取。新生成球员离队、战报滚出后，也只需存一次真实姓名。
export function retainFranchiseNames(run, recap) {
  const a=run.jerseyGameArchive;
  if (!standardBooks(run) || !Array.isArray(a?.ids)) return;
  for (const p of array(recap?.players?.us)) {
    if(!p || !p.id || !p.name || !(p.sec>0) || allCard(p.id)) continue;
    const i=a.ids.indexOf(p.id);
    if(i>=0) (a.names ||= {})[i]=p.name;
  }
}
function evidence(run) {
  const archive = run.jerseyGameArchive || {};
  const games = new Map(), names = new Map();
  function add(a) {
    if (!Array.isArray(a?.ids)) return;
    for (const [id,line] of Object.entries(a.games || {})) {
      const g = meta(run,id);
      if (!g || games.has(id) || !Array.isArray(line) || !line[0] || typeof line[0]!=='string' || !valid(line[1]) || !valid(line[2]) || line[1]===line[2]) continue;
      const rows=[], seen=new Set();
      for (const r of line.slice(3)) {
        if (!Array.isArray(r) || !valid(r[0]) || !valid(r[1])) continue;
        const key=a.ids[r[0]];
        if (!key || typeof key!=='string' || seen.has(key)) continue;
        seen.add(key);
        rows.push({id:identity(key), values:recordFields.map((_,i)=>valid(r[i+1])?r[i+1]:null)});
      }
      if(rows.length) games.set(id,{...g,opp:line[0],us:line[1],them:line[2],rows});
    }
  }
  for(const [i,name] of Object.entries(archive.names || {})) {
    const id=archive.ids?.[i];
    if(typeof id==='string' && typeof name==='string' && name) names.set(identity(id),name);
  }
  add(archive);
  const missing=[];
  for(const r of array(run.gameRecaps)) {
    if (!games.has(r?.id)) missing.push(r);
    for (const p of array(r?.players?.us)) if(p?.id && p.name) names.set(identity(p.id),p.name);
  }
  if(missing.length) {
    const tmp={}; archiveJerseyGames(tmp,missing[0],missing.slice(1)); add(tmp.jerseyGameArchive);
  }
  const roster = array(run.roster);
  for(const p of [...array(run.retiredJerseys),...roster]) if (p?.id && p.cn) names.set(identity(p.id),p.cn);
  return {games:[...games.values()].sort((a,b)=>a.order-b.order), names,
    active:new Set(roster.filter(p=>typeof p?.id==='string').map(p=>identity(p.id)))};
}

// through 指定战报时停在当场，不会把后来破掉的纪录写进旧战报。
export function franchiseRecords(run, playoff=false, through=null) {
  if (!standardBooks(run)) return null;
  const cutoff=through==null?null:meta(run,through);
  if(through!=null && (!cutoff || cutoff.playoff!==playoff)) return null;
  const {games,names,active}=evidence(run);
  const list=games.filter(g=>g.playoff===playoff && (!cutoff || g.order<=cutoff.order));
  if(cutoff && !list.some(g=>g.id===through)) return null;
  const label=id=>allCard(id)?.cn || names.get(id) || '未留姓名的球员';
  const results=recordFields.map((field,i)=>{
    const totals=new Map(), peaks=[];
    let known=true, high=0, holders=[], source=null;
    for (const g of list) {
      const added=new Map();
      for(const r of g.rows) {
        const n=r.values[i];
        if(n===null) { known=false; continue; }
        added.set(r.id,(added.get(r.id) || 0)+n);
        totals.set(r.id,(totals.get(r.id) || 0)+n);
      }
      const old=high, prior=new Set(holders);
      // 只在同场所有人都结算后评定：超过昨天的纪录但落后今天的榜首，并非新纪录。
      for(const id of added.keys()) high=Math.max(high,totals.get(id));
      if(!high) continue;
      if(high>old) holders=[];
      for(const id of added.keys()) if(totals.get(id)===high && !holders.includes(id)) holders.push(id);
      if(high>old || holders.some(id=>!prior.has(id))) {
        source={id:g.id,season:g.season,opp:g.opp,us:g.us,them:g.them, holders:[...holders],
          contributions:holders.map(id=>({id,name:label(id),value:added.get(id) ?? null})),value:high};
        if(g.id===through) {
          const newLeaders=holders.filter(id=>!prior.has(id));
          if(old && newLeaders.length) peaks.push({players:newLeaders.map(label),tied:holders.length>1,value:high});
          else if(prior.size>1 && holders.length===1) peaks.push({players:holders.map(label),tied:false,value:high});
        }
      }
    }
    const contenders=[...active].filter(id=>!holders.includes(id)).map(id=>({id,name:label(id),value:totals.get(id)||0}))
      .sort((a,b)=>b.value-a.value);
    const chase=contenders[0];
    return {field, known,high,leaders:holders.map(label),source,peaks, chase:chase && high ? {...chase,tie:high-chase.value,pass:high-chase.value+1}:null};
  });
  return {playoff,count:list.length,results};
}
