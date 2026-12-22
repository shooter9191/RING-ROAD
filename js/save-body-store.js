// 小档继续用原来的 v2；大多槽目录用 v3，导出文件仍是原来的 v2。只存同源浏览器。
// 新增/替换先写独立数据，再原子换目录；常规写同一槽仅原子替换该槽，不需要两倍空间。
const LIMIT = 192 * 1024; // 原始 JSON 字符，不是浏览器配额阈值
const ptr = new WeakMap();       // 仅信任从合法目录读取的内部引用
const snapshots = new WeakMap(); // 读过的正文原值，提交前复核（其他槽的普通保存不改变目录）
const isQuota = e => e?.name === 'QuotaExceededError' || e?.code === 22;
const validToken = t => typeof t === 'string' && /^[a-z0-9_-]{1,150}$/i.test(t);
const keyOf = (key, id, token) => key + '.body.' + id + '.' + token;
const num = n => Number.isFinite(n) ? n : 0;
function remove(storage, key) { try { storage.removeItem(key); } catch { /* 已发布的目录不受清理失败影响 */ } }

export class DamagedSaveBody extends Error {}
export function openDirectory(storage, key, incoming, { ids, strict, lazy, normalize, inherit, rescue = false }) {
  const data = { v: 2, activeId: incoming.activeId, slots: [] };
  const snap = { reads: new Map(), refs: new Set(), inline: false };
  snapshots.set(data, snap);
  if (!Array.isArray(incoming.slots)) throw new Error('无效的存档目录');
  const seen = new Set();
  for (const item of incoming.slots) {
    try {
      if (!item || !ids.includes(item.id) || seen.has(item.id)) throw new Error('无效或重复槽');
      seen.add(item.id);
      const { id, body } = item;
      const entry = { id, updatedAt: num(item.updatedAt) };
      if(item.inherited===true){
        if(!inherit||Object.hasOwn(item,'body')||Object.hasOwn(item,'run'))throw Error('旧槽引用无效');
        ptr.set(entry,{inherited:true});let loaded;
        Object.defineProperty(entry,'run',{enumerable:true,get(){if(!loaded){const r=inherit(id);if(!r)throw new DamagedSaveBody('缺少旧槽');loaded=r.run;entry.updatedAt=r.updatedAt;}return loaded;}});
        if(!lazy)void entry.run;
      }else if (Object.hasOwn(item, 'body')) {
        if (!validToken(body) || Object.hasOwn(item, 'run')) throw new Error('无效的存档引用');
        const disk = keyOf(key, id, body);
        ptr.set(entry, { disk, body });
        snap.refs.add(disk);
        let loaded;
        Object.defineProperty(entry, 'run', { enumerable: true, get() {
          if (loaded) return loaded;
          const raw = storage.getItem(disk);
          snap.reads.set(disk,raw); // 损坏/缺失也是需要在救援确认前重新核对的原值
          if(raw==null)throw new DamagedSaveBody('缺少存档正文');
          let saved,run;
          try{saved=JSON.parse(raw);
            if(!saved||!Number.isFinite(saved.updatedAt)||saved.run?.slotId!==id)throw Error();
            run=normalize(saved.run,id,saved.updatedAt);
          }catch{throw new DamagedSaveBody('存档正文损坏或不匹配');}
          entry.updatedAt = Math.max(entry.updatedAt, saved.updatedAt);
          return (loaded = run);
        }});
        if (!lazy) void entry.run;
      } else {
        // 旧信封接近配额时允许逐槽迁移。没能暂存的槽仍完整留在原子替换的目录里。
        if(rescue){
          ptr.set(entry,{rawInline:item});
          Object.defineProperty(entry,'run',{enumerable:true,get(){try{const run=typeof structuredClone==='function'?structuredClone(item.run):JSON.parse(JSON.stringify(item.run));return normalize(run,id,entry.updatedAt);}catch{throw new DamagedSaveBody('内联正文损坏');}}});
          if(!lazy)void entry.run;
        }else entry.run = normalize(item.run, id, entry.updatedAt);
        snap.inline = true;
      }
      data.slots.push(entry);
    } catch (e) { if (strict) throw e; } // 非严格读取只恢复能确认完好的槽
  }
  data.slots.sort((a,b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  if (!data.slots.some(e => e.id === data.activeId)) data.activeId = [...data.slots].sort((a,b) => b.updatedAt - a.updatedAt)[0]?.id || null;
  return data;
}


// 仅处理异常关闭留下的旧暂存正文。正常保存原地单槽替换，不会制造垃圾。
// 给别的标签页正在准备的事务留出一天；发布方在原子换目录前也会确认新正文仍在。
const sweptAt = new WeakMap(), DAY = 24 * 3600 * 1000;
function sweepInterrupted(storage, key, observed) {
  const now = Date.now(), last = sweptAt.get(storage);
  if (last !== undefined && now - last < DAY) return;
  sweptAt.set(storage, now);
  try {
    if (typeof storage.key !== 'function') return;
    const live = snapshots.get(observed)?.refs || new Set(), prefix = key + '.body.';
    const garbage = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k?.startsWith(prefix) || live.has(k)) continue;
      const m = /^s[1-6]\.([a-z0-9]+)-[a-z0-9_-]+$/i.exec(k.slice(prefix.length));
      const born = m && Number.parseInt(m[1], 36);
      if (born > 0 && now - born > DAY) garbage.push(k);
    }
    for (const k of garbage) {
      if (storage.getItem(key) !== observed.__observedRaw) return;
      remove(storage, k);
    }
  } catch { /* 清理失败不阻挡存档 */ }
}
// 给显式救援保留被替换的原始文字（即使它不是合法 JSON），不要从修复后的 run 反推。
export function damagedOriginals(storage,data,ids){
  const rows=[];
  for(const entry of data.slots){
    if(!ids.includes(entry.id))continue;
    const p=ptr.get(entry);
    if(p?.inherited)continue; // 跨版只读原件不动
    if(p?.disk)rows.push({id:entry.id,body:p.body,raw:storage.getItem(p.disk)});
    else if(p?.rawInline)rows.push({id:entry.id,inline:p.rawInline});
  }
  return rows;
}
export function hasInlineBodies(data) { return !!snapshots.get(data)?.inline; }

export function bodiesUnchanged(storage, data) {
  for (const [key, raw] of snapshots.get(data)?.reads || []) if (storage.getItem(key) !== raw) return false;
  return true;
}

// 常见路径：目录与游标不变。调用方先验证本槽修订；只读取并一次性替换该槽正文。
// 与旧实现一样，Web Storage 没有跨标签原子 CAS，写前尽可能晚地复核。
export function updateBody(storage, key, previous, entry, observed, isCurrent) {
  const p = ptr.get(previous);
  if (!p || p.inherited || p.rawInline) return false;
  sweepInterrupted(storage, key, observed);
  const raw = JSON.stringify({ updatedAt: entry.updatedAt, run: entry.run });
  if (!isCurrent(observed)) throw new Error('保存期间数据已改变');
  storage.setItem(p.disk, raw);
  snapshots.get(observed).reads.set(p.disk, raw);
  return true;
}

export function writeEnvelope(storage, key, data, observed, isCurrent, token, compactOnly = false, meta = {}) {
  const old = snapshots.get(observed);
  const publish = raw => {
    if (!isCurrent(observed)) throw new Error('提交前存档已变化');
    storage.setItem(key, raw);
  };
  if (!old && (data.slots.length < 2 || (observed.__observedRaw?.length || 0) < LIMIT)) {
    publish(JSON.stringify({ ...data, ...meta }));
    return;
  }

  sweepInterrupted(storage, key, observed);
  const staged = [], kept = new Set();
  try {
    const slots = data.slots.map(e => {
      const existing = ptr.get(e);
      if(existing?.rawInline)return existing.rawInline;
      if(existing?.inherited) return {id:e.id,updatedAt:e.updatedAt,inherited:true};
      if (existing) {
        kept.add(existing.disk);
        return { id: e.id, updatedAt: e.updatedAt, body: existing.body };
      }
      const run = e.run, stamp = Date.now().toString(36) + '-' + token(), disk = keyOf(key, e.id, stamp);
      try {
        storage.setItem(disk, JSON.stringify({ updatedAt: e.updatedAt, run }));
        staged.push(disk); kept.add(disk);
        return { id: e.id, updatedAt: e.updatedAt, body: stamp };
      } catch (err) {
        if (!isQuota(err)) throw err;
        return { id: e.id, updatedAt: e.updatedAt, run }; // 没空间复制就保留内联，不先删旧档
      }
    });
    if (compactOnly && !staged.length) return; // 没有迁移进展，不重写目录
    for (const disk of staged) if (storage.getItem(disk) == null) throw new Error('暂存正文丢失');
    publish(JSON.stringify({ v: old || staged.length ? 3 : 2, activeId: data.activeId, slots, ...meta }));
  } catch (err) {
    for (const disk of staged) remove(storage, disk);
    if (!old && isQuota(err)) { // 大旧库空间不足：尝试原 v2 单键原子替换，失败时旧库仍在
      publish(JSON.stringify({ ...data, ...meta }));
      return;
    }
    throw err;
  }
  if (old) for (const disk of old.refs) if (!kept.has(disk)) remove(storage, disk);
}

// clearSave 是用户选择的整库清除；先移除目录，再清除已知正文，不触碰其他应用键。
export function clearEnvelope(storage, key, ids) {
  const raw = storage.getItem(key);
  let slots = [];
  try { const data = JSON.parse(raw); if (data?.v === 3 && Array.isArray(data.slots)) slots = data.slots; } catch { /* 也能清除残损的旧目录 */ }
  if (storage.getItem(key) !== raw) return;
  storage.removeItem(key);
  for (const e of slots) if (e && ids.includes(e.id) && validToken(e.body)) remove(storage, keyOf(key, e.id, e.body));
}
