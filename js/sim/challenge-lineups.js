// 新快照的 seat 是当季真实首发/板凳顺序，不是名单创建顺序。旧快照没有 seat，不倒推首发。
import { ALL_BY_ID, playerName } from '../data/player-editions.js';
import { faceIndex } from '../data/virtual-face.js';
import { overallOf } from './ratings.js';

export function captureChallengeLineup(run) {
  const roster = run.roster || [], byId = new Map(roster.map(p=>[p.id,p]));
  const starters = run.lineup?.starters || [];
  const ordered = starters.length === 5 && new Set(starters).size === 5 && starters.every(id=>byId.has(id));
  const ids = ordered ? [...new Set([...starters, ...(run.lineup.bench || []), ...byId.keys()])].filter(id=>byId.has(id)) : [...byId.keys()];
  return ids.slice(0,8).map((id,i)=>{
    const p=byId.get(id), sourceId=ALL_BY_ID[p.sourceId || id]?.id;
    return { id, ...(sourceId ? {sourceId} : {}), ...(ordered ? {seat:i} : {}), cn:p.cn, faceId:faceIndex(p) ?? undefined,
      pos:p.pos, altPos:p.altPos, num:p.num, age:p.age, r:{...p.r}, overall:Math.round((p.overall || overallOf(p.r))*10)/10,
      ...(Array.isArray(p.traits)?{traits:[...p.traits]}:{}), ...(p.stats?{stats:{...p.stats}}:{}) };
  });
}

export const hasChallengeOrder = list => list.length >= 5 && list.every((p,i)=>p.seat === i);
export function challengePlayer(p, i, opponent=false) {
  // 老榜只有名字时，不能拿同名经典卡给它补一个从未保存的时期。老本地阵容有确切卡 ID 时可读该卡。
  const card = ALL_BY_ID[p.sourceId || p.id];
  const base = { ...p, ...(card ? { sourceId:card.id, personId:card.personId || card.id, edition:card.edition, en:card.en, era:card.era } : {}),
    traits:[...(p.traits || card?.traits || [])], stats:{...(p.stats || card?.stats || {})}, altPos:p.altPos || card?.altPos };
  if(!opponent) return {...base,id:p.id || card?.id || 'snap'+i};
  return {...base,id:'c'+i,cn:playerName(base)};
}
