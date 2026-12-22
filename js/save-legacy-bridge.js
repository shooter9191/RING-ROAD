// 旧页面不会遵守新页面的写锁。两代写入不同目录；未在新版修改的老槽按需沿用旧原件，
// 因而另一标签最后一笔旧信封写入既不会吞掉新槽，也不会被新版覆盖。
import {openDirectory,bodiesUnchanged,DamagedSaveBody} from './save-body-store.js';
export const LEGACY_SAVE_KEY='r2r.save';
export const CURRENT_SAVE_KEY='r2r.save.current';
const parsedByStorage=new WeakMap();
function parsed(storage,raw){const old=parsedByStorage.get(storage);if(old?.raw===raw)return old.value;
  const value=JSON.parse(raw);parsedByStorage.set(storage,{raw,value});return value;}
const copy=x=>typeof structuredClone==='function'?structuredClone(x):JSON.parse(JSON.stringify(x));
export function legacyArchive(storage,{ids,strict,valid,normalize,repairSingle}){
  const key=LEGACY_SAVE_KEY,raw=storage.getItem(key);
  if(raw==null)return null;
  let value;try{value=parsed(storage,raw);}catch{throw new DamagedSaveBody('旧存档目录无法解析');}
  let activeId,entries,segmented;
  if(value?.v===3){
    if(!Array.isArray(value.slots))throw new DamagedSaveBody('旧目录槽位无效');
    // 这里仅解析目录结构；实际 getItem 在后续正文 getter 中，不把存储权限错误误判为损坏。
    try{segmented=openDirectory(storage,key,value,{ids,strict,lazy:true,rescue:true,normalize});}
    catch{throw new DamagedSaveBody('旧目录槽号或正文引用损坏');}
    activeId=segmented.activeId;
    entries=segmented.slots.map(e=>({id:e.id,updatedAt:e.updatedAt,read:()=>({run:copy(e.run),updatedAt:e.updatedAt})}));
  }else{
    const single=valid(value);
    if(!single&&!(value?.v===2&&Array.isArray(value.slots)))throw new DamagedSaveBody('旧目录损坏');
    activeId=single?'s1':value.activeId;
    const rows=single?[{id:'s1',updatedAt:Number(value.createdAt)||0,run:value}]:value.slots;
    const seen=new Set();entries=[];
    for(const e of rows){if(!e||!ids.includes(e.id)||seen.has(e.id)){if(strict)throw new DamagedSaveBody('旧目录槽号无效');continue;}
      seen.add(e.id);const ts=Number.isFinite(e.updatedAt)?e.updatedAt:0;
      entries.push({id:e.id,updatedAt:ts,read:()=>{if(!valid(e.run))throw new DamagedSaveBody('旧槽正文损坏');const run=copy(e.run);if(single)repairSingle(run);return {run:normalize(run,e.id,ts),updatedAt:ts};}});
    }
  }
  return {raw,activeId,slots:new Map(entries.map(e=>[e.id,e])),unchanged:()=>storage.getItem(key)===raw&&(!segmented||bodiesUnchanged(storage,segmented))};
}
export function overlayDirectory(head,archive,ids){
  const hidden=Array.isArray(head?.legacyHidden)?head.legacyHidden.filter(x=>ids.includes(x)):[];
  const entries=(head?.slots||[]).filter(e=>!e?.inherited||archive?.broken||archive?.slots.has(e.id));
  const used=new Set(entries.map(e=>e?.id));
  for(const e of archive?.slots.values()||[])if(!hidden.includes(e.id)&&!used.has(e.id))entries.push({id:e.id,updatedAt:e.updatedAt,inherited:true});
  return {v:3,activeId:head?.activeId||archive?.activeId||null,slots:entries,hidden,heads:head?.legacyHeads||{}};
}
