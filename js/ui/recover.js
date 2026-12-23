import { inOfflineSpace } from '../save-space.js';
// 本地成绩补传：如果某个王朝在本地还有完整数据（当前存档的 legacy，或者历史记录里带 legacy 的），
// 但没成功上传过，就把它们找出来重新提交。修签名 bug 之前打出的王朝全靠这个捞回来。
import { allowsOnlineForFormat, isExpandedSeason } from '../sim/season-format.js';
import { listSaveSlots, loadRecords, saveState } from '../state.js';
import { pendingSaveFailure } from '../state.js';
import { submitScore, submitChallenge } from './online.js';
import { teamLabel, loadNick } from './player.js';
import { isRankedRun } from '../data/challenges.js';

/** 旧版总标记只确认成绩；阵容如有则需真正收到成功回执。 */
export function uploadProgress(row) {
  const scoreSubmitted = !!(row.scoreSubmitted ?? (row.legacyScoreSubmitted ?? (row.legacySubmitted || row.uploaded)));
  const challengeSubmitted = !!(row.challengeSubmitted ?? row.legacyChallengeSubmitted);
  return { scoreSubmitted, challengeSubmitted, ok: scoreSubmitted && (!row.bestSeason || challengeSubmitted) };
}

export function uploadRow(run, slotId = run.slotId) {
  return {
    from: 'save', slotId, ...(run.officialDynasty||run.league?.officialActivation||run.rosterLedgerEnrollment===1?{officialDynasty:true}:{}), ...(isExpandedSeason(run) ? { seasonFormat: run.seasonFormat } : {}),
    name: run.legacyUploadName || teamLabel(run) || `${run.team?.city || ''}${run.team?.name || ''}`,
    seed: run.seed, createdAt: run.createdAt, saveInstanceId: run.saveInstanceId,
    recoveryOriginId: run.recoveryOriginId, onlineKeyId: run.onlineKeyId,
    legacy: run.legacy, bestSeason: run.bestSeason || null, ...uploadProgress(run),
  };
}

function sameRun(a, b) {
  // 同一王朝分支也可能停在不同赛季或不同真实结算；不要拿其中一条回执冒认另一条。
  if (a.legacy && b.legacy && ['seasons','score','titles','jerseys','best']
    .some(k => a.legacy[k] != null && b.legacy[k] != null && a.legacy[k] !== b.legacy[k])) return false;
  if (a.bestSeason?.seasonNo != null && b.bestSeason?.seasonNo != null && a.bestSeason.seasonNo !== b.bestSeason.seasonNo) return false;
  // 导入/另存会换槽实例，但不会改变王朝的联网身份。独立同种子局不可合并。
  if (a.onlineKeyId && b.onlineKeyId) return a.onlineKeyId === b.onlineKeyId;
  const left = a.recoveryOriginId || a.saveInstanceId;
  const right = b.recoveryOriginId || b.saveInstanceId;
  if (left && right) return left === right;
  return a.createdAt != null && b.createdAt != null && a.createdAt === b.createdAt && a.seed === b.seed;
}

/** 本地所有「已完成但没确认上传」的王朝，已成功的部分不重传。 */
export function pendingDynasties() {
  if (inOfflineSpace()) return [];
  const out = [];
  function add(row) {
    const same = out.find(x => sameRun(x, row));
    if (!same) { out.push(row); return; }
    same.scoreSubmitted ||= row.scoreSubmitted;
    same.challengeSubmitted ||= row.challengeSubmitted;
    same.bestSeason ||= row.bestSeason;
  }
  try {
    for (const entry of listSaveSlots()) {
      const save = entry.run;
      if (save?.legacy && isRankedRun(save) && allowsOnlineForFormat(save)) add(uploadRow(save, entry.id));
    }
  } catch (e) { /* 忽略 */ }
  try {
    for (const r of loadRecords()) {
      if (!allowsOnlineForFormat(r) || !r.legacy || r.ranked === false || r.mode === 'free' || r.challenge) continue;
      const row = {
        from: 'record', name: r.legacyUploadName || r.title || '本地王朝', seed: r.seed || 0,
        createdAt: r.createdAt, saveInstanceId: r.saveInstanceId, recoveryOriginId: r.recoveryOriginId, onlineKeyId: r.onlineKeyId,
        legacy: r.legacy, bestSeason: r.bestSeason || null, id: r.ts ?? null,
        recordSnapshot: JSON.stringify(r),
        ...uploadProgress(r),
      };
      add(row);
    }
  } catch (e) { /* 忽略 */ }
  return out.filter(x => !uploadProgress(x).ok);
}

/** 新王朝按创建时的独立 ID 去重；旧王朝保留历史 key，避免补传变成重复占榜。 */
export function dynastyUploadKey(row, seasonNo, name) {
  return typeof row.onlineKeyId === 'string' && row.onlineKeyId
    ? `v2|${row.onlineKeyId}|${seasonNo || 0}`
    : `${row.seed || 0}|${seasonNo || 0}|${name}`;
}

/** 返回两个独立回执；任一必要的提交失败都保留补传入口。 */
export async function reupload(row) {
  if (inOfflineSpace() || !allowsOnlineForFormat(row)) return { ok: false, msg: '实验王朝不上正式榜' };
  const name = row.name || '';
  const L = row.legacy || {};
  const flags = uploadProgress(row);
  let scoreResult = null;
  let challengeResult = null;
  if (!flags.scoreSubmitted) {
    scoreResult = await submitScore({
      key: dynastyUploadKey(row, L.seasons, name),
      name,
      score: L.score || 0,
      seasons: L.seasons || 0,
      titles: L.titles || 0,
      jerseys: L.jerseys || 0,
      best: Math.max(0, Math.min(2000, Math.round(L.best || 0))),
    }).catch(() => ({ ok: false, msg: '暂时无法提交' }));
    flags.scoreSubmitted = !!scoreResult.ok;
  }
  if (flags.scoreSubmitted && row.bestSeason && !flags.challengeSubmitted) {
    challengeResult = await submitChallenge({
      key: dynastyUploadKey(row, row.bestSeason.seasonNo, name),
      name,
      seasonNo: row.bestSeason.seasonNo,
      paper: Math.round(row.bestSeason.paper || 80),
      w: row.bestSeason.w || 0,
      l: row.bestSeason.l || 0,
      champion: !!row.bestSeason.champion,
      players: row.bestSeason.players || [],
    }).catch(() => ({ ok: false, msg: '暂时无法提交' }));
    flags.challengeSubmitted = !!challengeResult.ok;
  }
  const ok = flags.scoreSubmitted && (!row.bestSeason || flags.challengeSubmitted);
  const msg = !flags.scoreSubmitted
    ? `成绩未提交（${scoreResult?.msg || '网络不可用'}）`
    : !ok ? `成绩已提交，最强阵容尚未上传（${challengeResult?.msg || '网络不可用'}）` : '';
  return {
    ...scoreResult, ...flags, ok, msg,
    uploadName: name, scoreResult, challengeResult,
    rank: scoreResult?.rank, dup: scoreResult?.dup,
  };
}

function applyProgress(row, result, archive = false) {
  const previous = uploadProgress(row);
  row.legacyScoreSubmitted = previous.scoreSubmitted || !!result.scoreSubmitted;
  row.legacyChallengeSubmitted = previous.challengeSubmitted || !!result.challengeSubmitted;
  if ((result.scoreSubmitted || result.challengeSubmitted) && result.uploadName && !row.legacyUploadName) row.legacyUploadName = result.uploadName;
  const complete = uploadProgress(row).ok;
  if (archive) row.uploaded = complete;
  else row.legacySubmitted = complete;
}

/** 成功回执只写回匹配身份的槽或历史记录；不会修改同槽换档后的新王朝。 */
export function markUploaded(p, result, activeRun = null) {
  if (inOfflineSpace()) return;
  if (!result.scoreSubmitted && !result.challengeSubmitted) return;
  try {
    for (const entry of listSaveSlots()) {
      const fresh = entry.run;
      if (!fresh?.legacy || !allowsOnlineForFormat(fresh) || !sameRun(p, fresh)) continue;
      const live = activeRun && sameRun(activeRun, fresh) && activeRun.slotId === entry.id
        && activeRun.saveRevision === fresh.saveRevision;
      const target = live ? activeRun : fresh;
      applyProgress(target, result);
      // 活动档正在救援时只记内存回执，等待玩家原样重试；后台上传不可解除保护。
      if (!live || !pendingSaveFailure(target)) saveState(target, { activate: false, notify: false });
    }
    // 结算请求还在飞，玩家可能已经点了返回首页：同时补齐对应历史副本。
    const raw = localStorage.getItem('r2r.records');
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return;
    let changed = false;
    let matchedOldRecord = false;
    for (const r of list) {
      if (!r.legacy || !allowsOnlineForFormat(r)) continue;
      // 旧记录可能没有身份/ts；只使用提交时的完整记录快照匹配一次，不模糊认领。
      const oldMatch = p.from === 'record' && !matchedOldRecord && p.recordSnapshot === JSON.stringify(r);
      if (sameRun(p, r) || oldMatch) {
        if (oldMatch) matchedOldRecord = true;
        applyProgress(r, result, true);
        changed = true;
      }
    }
    if (changed) localStorage.setItem('r2r.records', JSON.stringify(list));
  } catch (e) { /* 本地写失败，下次仍可安全补传 */ }
}

export function nickName() {
  return loadNick();
}
