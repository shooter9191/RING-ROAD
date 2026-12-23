// 保存失败时锁住进度：当前 run 留在内存，修复存储后原样继续或另存空槽。
import { el, modal, closeModal, toast } from './dom.js';
import {
  onSaveFailure, pendingSaveFailure, discardPendingSave, saveState,
  recoverSaveToEmptySlot, exportUnsavedRun,
} from '../state.js';

let blockedRun = null;
let deferredNavigation = null;
let recoveryBox = null;
let scheduled = false;

function clearBlock() {
  const next = deferredNavigation;
  blockedRun = null;
  deferredNavigation = null;
  const open = recoveryBox?.isConnected;
  recoveryBox = null;
  if (open) closeModal();
  return next;
}

function showRecovery(app) {
  const run = blockedRun;
  const failure = pendingSaveFailure(run);
  if (!run) return;
  if (!failure) {
    const next = clearBlock();
    next?.();
    return;
  }
  if (recoveryBox?.isConnected) return;
  const body = el('div', {}, [
    el('p', { text: failure.reason === 'conflict'
      ? '这个槽位已被其他标签页更新、删除或替换。为了保住两份进度，旧页面不能直接覆盖它。'
      : '当前进度尚未写入浏览器，已经暂停操作。刚完成的比赛和操作还在这个页面内存中。' }),
    el('p', { text: '先不要刷新或关闭本页。可以重试写入，或另存空槽；也可以先下载一份应急存档。' }),
  ]);
  const hint = el('p', { role: 'status', 'aria-live': 'polite' });
  body.append(hint);
  const complete = () => {
    const next = clearBlock();
    toast('存档写入成功，可以继续', 'good');
    next?.();
  };
  const actions = [];
  if (failure.reason !== 'conflict') {
    actions.push({ label: '重试保存', kind: 'btn-primary', keepOpen: true, onClick: () => {
      if (saveState(run, { activate: failure.activate })) { complete(); return; }
      if (pendingSaveFailure(run)?.reason === 'conflict') {
        recoveryBox = null;
        showRecovery(app);
      } else hint.textContent = '仍然无法保存，请检查浏览器存储空间或权限。';
    } });
  }
  actions.push({ label: '另存空槽', kind: failure.reason === 'conflict' ? 'btn-primary' : 'btn-outline', keepOpen: true, onClick: () => {
    if (recoverSaveToEmptySlot(run)) complete();
    else hint.textContent = '没有可用空槽，或浏览器暂时无法写入。原有存档没有覆盖。';
  } });
  actions.push({ label: '下载应急存档', keepOpen: true, onClick: () => {
    try {
      const data = exportUnsavedRun(run);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
      const anchor = el('a', { href: url, download: 'ring-road-unsaved-' + Date.now() + '.json' });
      recoveryBox.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      hint.textContent = '已请求下载未保存的这一局。此应急文件只有一个档；以后导入会替换全部槽，导入前请先另行备份现有档。';
    } catch { hint.textContent = '应急下载失败，请保留此页面并重试。'; }
  } });
  actions.push({ label: '放弃未存进度', kind: 'btn-outline saves-danger', keepOpen: true, onClick: () => {
    recoveryBox = null;
    const confirm = modal({
      title: '确定丢弃本页未存进度？',
      body: '此页尚未写盘的操作将永久丢失，回到标题后只能继续已有存档。请先确认已下载应急存档，或确实不需要这些进度。',
      dismissible: false, trapFocus: true,
      actions: [
        { label: '返回保护页面', keepOpen: true, onClick: () => { recoveryBox = null; showRecovery(app); } },
        { label: '确认放弃并返回', kind: 'btn-outline saves-danger', keepOpen: true, onClick: () => {
          discardPendingSave(run);
          clearBlock();
          app.state = null;
          app.go('title');
        } },
      ],
    });
    recoveryBox = confirm.box;
  } });
  const dialog = modal({ title: '进度未保存 · 已暂停', body, actions, dismissible: false, trapFocus: true });
  recoveryBox = dialog.box;
}

export function installSaveRecovery(app) {
  onSaveFailure((run) => {
    // 新局开档失败有自身提示；后台成绩回写失败不会抢在另一局前弹窗。
    if (app.state !== run && blockedRun !== run) return;
    blockedRun = run;
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(() => { scheduled = false; showRecovery(app); });
    }
  });
  // 某些操作保存后立刻换页或关闭自己的弹窗。因此在当前事件结束后展示，
  // 并拦住背后的任何操作，保证救援前不继续推进或切换另一份存档。
  for (const type of ['click', 'keydown']) {
    document.addEventListener(type, event => {
      if (!blockedRun || !pendingSaveFailure(blockedRun) || recoveryBox?.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (recoveryBox?.isConnected) recoveryBox.querySelector('button')?.focus({ preventScroll: true });
      else showRecovery(app);
    }, true);
  }
  window.addEventListener('beforeunload', event => {
    if (!blockedRun || !pendingSaveFailure(blockedRun)) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

export function deferSaveNavigation(next) {
  if (!blockedRun || !pendingSaveFailure(blockedRun)) return false;
  deferredNavigation = next;
  return true;
}
