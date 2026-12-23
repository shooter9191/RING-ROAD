// Migrate only positively identified v0.34.0 rescue saves. Publish the verified copy
// before retiring its old slot. A blocked migration never replaces an existing slot.
import { EXPERIMENT_SAVE_KEY as FROM, RESCUE_SAVE_KEY as TO } from './save-space.js';
import { isRescueScenario, RESCUE_FORMAT } from './sim/season-format.js';
const same = (s,k,v) => s.getItem(k) === v;
function read(s,key,ids) {
  const raw=s.getItem(key), data=raw===null?{v:2,activeId:null,slots:[]}:JSON.parse(raw);
  if(![2,3].includes(data?.v)||!Array.isArray(data.slots)) throw Error('目录不可读');
  const rows=[], seen=new Set();
  for(const e of data.slots){
    if(!ids.includes(e?.id)||seen.has(e.id))throw Error('槽号异常');
    seen.add(e.id);
    if(Object.hasOwn(e,'body')){
      if(data.v!==3||Object.hasOwn(e,'run')||!(/^[a-z0-9_-]{1,150}$/i.test(e.body)))throw Error('正文指针异常');
      const k=key+'.body.'+e.id+'.'+e.body, bytes=s.getItem(k), b=bytes&&JSON.parse(bytes);
      if(b?.run?.slotId!==e.id)throw Error('旧正文无法安全读取');
      rows.push({e,run:b.run,updatedAt:Math.max(e.updatedAt||0,b.updatedAt||0),k,bytes});
    }else{
      if(!e.run||typeof e.run!=='object')throw Error('旧正文缺失');
      rows.push({e,run:e.run,updatedAt:e.updatedAt||0});
    }
  }
  return {raw,data,rows,current:()=>same(s,key,raw)&&rows.every(r=>!r.k||same(s,r.k,r.bytes))};
}
export function moveLegacyRescues(storage,ids,valid) {
  let moved=0;
  try{
    for(let n=0;n<ids.length;n++){
      const source=read(storage,FROM,ids);
      const old=source.rows.find(r=>r.run.seasonFormat==='expanded15'&&isRescueScenario(r.run));
      if(!old)return {moved};
      if(!valid(old.run))throw Error('旧救火正文无法核验');
      const dest=read(storage,TO,ids);
      if(dest.rows.some(d=>!valid(d.run)||d.run.seasonFormat!==RESCUE_FORMAT||!isRescueScenario(d.run)))throw Error('救火目录需要恢复');
      const converted=id=>({...old.run,slotId:id,seasonFormat:RESCUE_FORMAT});
      // If a preceding copy succeeded but the source changed before retirement, reuse
      // only a byte-equivalent run. A divergent copy remains a distinct branch.
      const found=dest.rows.find(x=>JSON.stringify(x.run)===JSON.stringify(converted(x.e.id)));
      const id=found?.e.id||[old.e.id,...ids].find(i=>!dest.rows.some(r=>r.e.id===i));
      if(!id)throw Error('救火挑战存档已满；先备份并腾出一个救火槽，再刷新');
      if(!found){
        if(!source.current()||!dest.current())throw Error('另一个标签正在改档');
        const next={...dest.data,activeId:dest.data.activeId||id,slots:[...dest.data.slots,{id,updatedAt:old.updatedAt,run:converted(id)}]};
        storage.setItem(TO,JSON.stringify(next));
      }
      const verify=read(storage,TO,ids), saved=verify.rows.find(r=>r.e.id===id);
      if(!saved||JSON.stringify(saved.run)!==JSON.stringify(converted(id))||!source.current()||!verify.current())throw Error('存档已变化');
      const kept=source.data.slots.filter(e=>e.id!==old.e.id);
      const activeId=source.data.activeId===old.e.id ? [...source.rows].filter(r=>r.e.id!==old.e.id).sort((a,b)=>b.updatedAt-a.updatedAt)[0]?.e.id||null : source.data.activeId;
      storage.setItem(FROM,JSON.stringify({...source.data,slots:kept,activeId}));
      // Old detached bodies can be cleaned by the established, delayed orphan sweep.
      moved++;
    }
    return {moved};
  }catch(e){return {moved,warning:'旧存档迁移未完成，未覆盖任何已有进度。'+(e?.name==='QuotaExceededError'?'空间不足；请先备份并释放浏览器空间，再刷新。':(e.message||'请检查浏览器存储。'))};}
}
