import { playClutchShot } from './court-pixel.js';
import { playerFace } from './photo.js';
import { el, modal } from './dom.js';
import { attemptTime, finalAttemptSnapshot, hasFinalAttempt } from '../sim/final-attempt.js';
export { shotLabel } from '../sim/game-milestones.js';

export const prefersStillReplay = () => globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

// 不为偏好减少动态的玩家启动动画或播放声音。最后一次运动战出手不一定是终场得分。
export function stillShotCard(shot) {
  const sideName = shot.side === 'us' ? shot.usAbbr : shot.themAbbr;
  const outcome = shot.kind === 'make' ? '命中' : shot.blocked ? '被封盖，未中' : '未中';
  const card = el('section.last-shot-still', { 'data-theme': 'paper', 'aria-label': '最后一球 · 静态回放' });
  // 独立 append 也适用于不支持动画的嵌入环境。
  card.append(el('p', { text: `最后一次运动战出手 · ${attemptTime(shot)}` }),
    el('strong', { text: `${shot.player.cn} · ${shot.points} 分球${outcome}` }),
    el('p', { text: `${sideName || '出手方'}出手后：${shot.usAbbr || '我方'} ${shot.score.us}–${shot.score.them} ${shot.themAbbr || '对手'}` }));
  return card;
}

function openStill(shot, signal) {
  if (signal?.aborted) return true;
  const origin = document.activeElement;
  return new Promise(resolve => {
    let close;
    const dialog = modal({ title: '最后一球', body: stillShotCard(shot),
      actions: [{ label: '看完了', kind: 'btn-primary' }], onClose: () => {
        if (close) signal?.removeEventListener('abort', close);
        if (origin?.isConnected) origin.focus?.({ preventScroll: true });
        resolve(true);
      } });
    dialog.box?.classList.add('paper-modal');
    dialog.box?.setAttribute('data-theme', 'paper');
    dialog.box?.setAttribute('role', 'dialog');
    dialog.box?.setAttribute('aria-label', '最后一球');
    dialog.box?.setAttribute('aria-modal', 'true');
    dialog.box?.querySelector('button')?.focus({ preventScroll: true });
    if (!dialog.box) resolve(true);
    else { close = dialog.close; signal?.addEventListener('abort', close, { once:true }); }
  });
}

export async function replayRecordedShot(shot, { signal } = {}) {
  if (!hasFinalAttempt(shot) || signal?.aborted) return;
  const { side, player, uniforms } = shot;
  const actor = shot.defender || (!shot.blocked && shot.stagedDefender);
  if (prefersStillReplay() || !uniforms?.us || !uniforms?.them || !actor?.id || !actor.cn) return openStill(shot, signal);
  const stamp = attemptTime(shot) + (shot.defender ? '' : ' · 对位演绎');
  const other = side === 'us' ? 'them' : 'us';
  try {
    return await playClutchShot({
      player, defender: actor, side, made: shot.kind === 'make', blocked: shot.blocked, signal,
      portrait: playerFace(player, { cls: 'pc-portrait', num: false, lazy: false, uniform: uniforms[side] }),
      points: shot.points, label: shot.label, periodStamp: stamp,
      usAbbr: shot.usAbbr, themAbbr: shot.themAbbr, usScore: shot.score.us, themScore: shot.score.them,
      color: uniforms[side].base, oppColor: uniforms[other].base,
      uniform: uniforms[side], oppUniform: uniforms[other], clock: shot.clock,
    });
  } catch {
    // 动画环境不可用仍展示同一出手的已知事实，不影响结算。
    return openStill(shot, signal);
  }
}

export function replayFinalShot(game, run, team) {
  return replayRecordedShot(finalAttemptSnapshot(game, run, team));
}
