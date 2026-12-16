// 社媒新手指引：赛前喊话、输球后的第一次提醒，都把结果说在按钮前。
import { el, modal } from './dom.js';
import { saveState } from '../state.js';
import { ensureSocial, marketSummary } from '../sim/social.js';

export function seasonSocialHint(run, app) {
  if (!run || run.phase !== 'season' || !run.season?.games?.length) return null;
  const social = marketSummary(run);
  if (!social.postsLeft || social.buffs.team) return null;
  const box = el('section.se-social-hint');
  box.append(el('b', { text: '赛前喊话还没用' }));
  box.append(el('span', {
    text: '下一场前发一条，随机拿一种全队加成（进攻 / 防守 / 节奏 / 默契）。只占 1 次发帖额度，每季 4 次，不花别的资源。',
  }));
  box.append(el('button.btn.btn-outline.btn-sm', {
    text: '去发帖',
    onclick: () => { saveState(run); app.go('social'); },
  }));
  return box;
}

export function maybeFirstLossPrompt(run, app) {
  if (!run || !['season', 'result'].includes(run.phase)) return;
  if (typeof document !== 'undefined' && document.getElementById('modalRoot')?.classList.contains('is-open')) return;
  const done = (run.season?.games || []).filter((g) => g.result);
  const last = done[done.length - 1];
  if (!last || last.result.win) return;
  const social = marketSummary(run);
  if (social.postsLeft <= 0) return;
  const s = ensureSocial(run);
  if (s.firstLossPrompted) return;
  s.firstLossPrompted = true;
  saveState(run);
  modal({
    title: '输了球，更衣室需要个态度',
    body: el('p', {
      text: '第一次输球，球迷在等一个说法。去社媒说两句：力挺球员给他 4 场手感 +0.3；点名批评涨粉更多——吃激将的性格反而 2 场手感 +0.3，不吃的下一场手感 -0.15、全队默契 -1。每季一共 4 次发帖额度。',
    }),
    actions: [
      { label: '先不发了' },
      { label: '去社媒说两句', kind: 'btn-primary', onClick: () => { saveState(run); app.go('social'); } },
    ],
  });
}
