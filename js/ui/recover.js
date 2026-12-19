// 本地成绩补传：如果某个王朝在本地还有完整数据（当前存档的 legacy，或者历史记录里带 legacy 的），
// 但没成功上传过，就把它们找出来重新提交。修签名 bug 之前打出的王朝全靠这个捞回来。
import { listSaveSlots, loadRecords, saveState } from '../state.js';
import { submitScore, submitChallenge } from './online.js';
import { teamLabel, loadNick } from './player.js';
import { isRankedRun } from '../data/challenges.js';

/** 本地所有「已完成但没确认上传」的王朝 */
export function pendingDynasties() {
  const out = [];
  // 1) 所有槽位：刚打完还没上传的，切过档也不能漏
  try {
    for (const entry of listSaveSlots()) {
      const save = entry.run;
      if (save && save.legacy && !save.legacySubmitted && isRankedRun(save)) {
        out.push({
          from: 'save', slotId: entry.id,
          name: teamLabel(save) || `${save.team?.city || ''}${save.team?.name || ''}`,
          seed: save.seed,
          legacy: save.legacy,
          bestSeason: save.bestSeason || null,
        });
      }
    }
  } catch (e) { /* 忽略 */ }
  // 2) 本地历史记录：存了完整 legacy 且没上传标记的
  try {
    for (const r of loadRecords()) {
      if (!r.legacy || r.uploaded) continue;
      // 非标准局（自选 / 挑战）不上王朝排行榜，也不进补传列表
      if (r.ranked === false || r.mode === 'free' || r.challenge) continue;
      out.push({ from: 'record', name: r.title || '本地王朝', seed: r.seed || 0, legacy: r.legacy, bestSeason: r.bestSeason || null, id: r.ts ?? null });
    }
  } catch (e) { /* 忽略 */ }
  // 同一条别重复列出（按名字+分数+季数去重）
  const seen = new Set();
  return out.filter((x) => {
    const k = `${x.name}|${x.legacy.score}|${x.legacy.seasons}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** 把一条本地王朝补传上去（成绩 + 最强阵容），返回结果 */
export async function reupload(row) {
  const name = row.name || '';
  const L = row.legacy || {};
  const res = await submitScore({
    key: `${row.seed || 0}|${L.seasons || 0}|${name}`,
    name,
    score: L.score || 0,
    seasons: L.seasons || 0,
    titles: L.titles || 0,
    jerseys: L.jerseys || 0,
    best: Math.max(0, Math.min(2000, Math.round(L.best || 0))),
  });
  if (res.ok && row.bestSeason) {
    await submitChallenge({
      key: `${row.seed || 0}|${row.bestSeason.seasonNo}|${name}`,
      name,
      seasonNo: row.bestSeason.seasonNo,
      paper: Math.round(row.bestSeason.paper || 80),
      w: row.bestSeason.w || 0,
      l: row.bestSeason.l || 0,
      champion: !!row.bestSeason.champion,
      players: row.bestSeason.players || [],
    });
  }
  return res;
}

/** 只标记成功的那一条：整批标记会把没传上去的也标成已传，以后再也没机会补 */
export function markUploaded(p) {
  try {
    if (p.from === 'save') {
      const entry = listSaveSlots().find((e) => e.id === p.slotId || e.run.seed === p.seed);
      const save = entry?.run;
      if (!save || !save.legacy || save.legacySubmitted) return;
      save.legacySubmitted = true;
      saveState(save, { activate: false });
      return;
    }
    const raw = localStorage.getItem('r2r.records');
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return;
    const same = (r) => (p.id != null
      ? r.ts === p.id
      : (r.title === p.name && r.legacy && r.legacy.score === p.legacy?.score && r.legacy.seasons === p.legacy?.seasons));
    let changed = false;
    for (const r of list) {
      if (r.legacy && !r.uploaded && same(r)) { r.uploaded = true; changed = true; break; }
    }
    if (changed) localStorage.setItem('r2r.records', JSON.stringify(list));
  } catch (e) { /* 忽略 */ }
}

export function nickName() {
  return loadNick();
}
