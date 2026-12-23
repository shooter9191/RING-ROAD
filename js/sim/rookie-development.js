// 新秀培养只改变本队本季自然成长的分布，不改年龄曲线、总点数、综合分或随机序列。
import { isRankedRun } from '../data/challenges.js';
import { isExpandedSeason } from './season-format.js';
import { overallOf, positionsOf } from './ratings.js';

const DIM_NAMES = { off: '进攻', def: '防守', play: '组织', reb: '篮板', phys: '体能', clutch: '关键' };
const DIMS = Object.keys(DIM_NAMES);
// 直接读现有综合评分函数的单位贡献，避免偷偷维护另一套权重。
const weight = Object.fromEntries(DIMS.map(k => [k, overallOf(Object.fromEntries(DIMS.map(d => [d, Number(d === k)])))]));
export const FOCUS = {
  balanced: { name: '均衡成长' },
  rim: { name: '护筐', dims: ['def','reb'], positions: ['PF','C'] },
  post: { name: '背身进攻', dims: ['off','phys'], positions: ['SF','PF','C'] },
  perimeter: { name: '外线终结', dims: ['off','clutch'], positions: ['PG','SG','SF'] },
  creation: { name: '持球组织', dims: ['play','off'], positions: ['PG','SG','SF'] },
  perimeterD: { name: '外线领防', dims: ['def','phys'], positions: ['PG','SG','SF'] },
};
export const dimName = k => DIM_NAMES[k];
export const inDevelopmentMode = run => !!run && isRankedRun(run) && !isExpandedSeason(run) && !run.dynastyEnded && run.phase !== 'legacy';

export function rookieYear(run, p) {
  if (!inDevelopmentMode(run) || !p?.rookie || p.realRookie || p.edition || p.era !== 'rookie') return 0;
  // rk<选秀前赛季>-<届内序号> 是生成器的稳定 ID；不要用效力本队年数，交易不应重置资格。
  const m = /^rk([1-9]\d*)-\d+$/.exec(p.id);
  const year = m ? (run.seasonNo || 1) - Number(m[1]) : 0;
  return year >= 1 && year <= 3 ? year : 0;
}
export function focusOptions(p) {
  const pos = positionsOf(p);
  return Object.keys(FOCUS).filter(id => id === 'balanced' || FOCUS[id].positions.some(s => pos.includes(s)));
}
export function playerFocus(run,p) {
  const plans = run?.rookieDevelopment;
  const id = plans && plans.season === run?.seasonNo && plans.byPlayer?.[p?.id];
  return id && rookieYear(run,p) && focusOptions(p).includes(id) ? id : 'balanced';
}
export function setPlayerFocus(run,pid,id) {
  const p = run?.roster?.find(x=>x.id===pid);
  if (!p || run.offseason || !rookieYear(run,p) || !focusOptions(p).includes(id)) return false;
  const byPlayer = run.rookieDevelopment?.season === run.seasonNo ? {...run.rookieDevelopment.byPlayer} : {};
  if (id === 'balanced') delete byPlayer[pid]; else byPlayer[pid] = id;
  if (Object.keys(byPlayer).length) run.rookieDevelopment = {season:run.seasonNo,byPlayer};
  else delete run.rookieDevelopment;
  return true;
}

// 输入是旧规则真实算出的六维。只从正增长里挪最多 45%，总计不超过 2.2 点；不扣原有能力。
// 为了原总点和加权综合同时不变，转给两项重点的比例要由捐出点数的平均权重决定。
export function redistributeGrowth(id, before, natural, cap) {
  const dims = FOCUS[id]?.dims;
  if (!dims || !before || !Number.isFinite(cap)) return 0;
  const [low,high] = [...dims].sort((a,b)=>weight[a]-weight[b]);
  const donors = DIMS.filter(k=>!dims.includes(k)).map(k=>({k,n:0.45*Math.max(0,natural[k]-before[k])})).filter(x=>x.n>0);
  let total = donors.reduce((n,d)=>n+d.n,0);
  if (!total) return 0;
  const span = weight[high] - weight[low];
  // 两个重点都必须分得到。供给平均权重过高或过低时先缩减最偏的来源，不能白送综合。
  const lo = weight[low]+span*.12, hi = weight[high]-span*.12;
  const avg = donors.reduce((n,d)=>n+d.n*weight[d.k],0)/total;
  if (avg < lo || avg > hi) {
    const sign = avg < lo ? -1 : 1, edge = avg < lo ? lo : hi;
    let excess = sign*(avg-edge)*total;
    for (const d of donors.sort((a,b)=>sign*(weight[b.k]-weight[a.k]))) {
      const distance = sign*(weight[d.k]-edge);
      if (!(distance>0 && excess>0)) break;
      const trim = Math.min(d.n,excess/distance);
      d.n -= trim; excess -= trim*distance;
    }
    total = donors.reduce((n,d)=>n+d.n,0);
  }
  if (total<1e-8) return 0;
  const highShare = (donors.reduce((n,d)=>n+d.n*weight[d.k],0)/total - weight[low])/span;
  const lowShare = 1-highShare;
  const move = Math.min(2.2,total,(cap-natural[low])/lowShare,(cap-natural[high])/highShare);
  if (!(move>1e-8 && lowShare>0 && highShare>0)) return 0;
  for (const d of donors) natural[d.k] -= move*(d.n/total);
  natural[low] += move*lowShare; natural[high] += move*highShare;
  return move;
}
export function focusReceipt(id,before,after,moved) {
  return {id, moved: moved > 0, gains: FOCUS[id].dims.map(k=>Math.round((after[k]-before[k])*10)/10)};
}
export function focusReceiptText(receipt) {
  const plan=FOCUS[receipt?.id];
  if (!plan?.dims || !Array.isArray(receipt.gains) || receipt.gains.length !== plan.dims.length || !plan.dims.every((_,i)=>Number.isFinite(receipt.gains[i]))) return '';
  const gain = n => (n>0?'+':'') + n.toFixed(1);
  return plan.name+'培养 · '+plan.dims.map((k,i)=>dimName(k)+' '+gain(receipt.gains[i])).join(' / ')
    +(receipt.moved?'':'（本季无可调配余量）');
}
