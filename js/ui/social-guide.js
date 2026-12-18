// 社媒新手指引：赛前喊话、输球后的第一次提醒，都把结果说在按钮前。
import { el, modal } from './dom.js';
import { saveState } from '../state.js';
import { ensureSocial, marketSummary } from '../sim/social.js';

export function seasonSocialHint(run, app) {
  if (!run || run.phase !== 'season' || !run.season?.games?.length) return null;
  if (run.season.idx >= run.season.games.length) return null;
  const social = marketSummary(run);
  const box = el('section.se-social-hint');
  if (social.buffs.team) {
    box.append(el('b', { text: `赛前喊话生效中 · 还剩 ${social.buffs.team.games} 场` }));
    box.append(el('span', { text: `${social.buffs.team.text}。打完下一场消耗。` }));
  } else if (social.postsLeft > 0) {
    box.append(el('b', { text: `赛前喊话 · 剩 ${social.postsLeft} 次发帖` }));
    box.append(el('span', { text: '消耗 1 次，下一场随机获得进攻 / 防守 / 节奏 / 默契一种全队加成。' }));
  } else {
    box.append(el('b', { text: '赛前喊话 · 本季发帖已用完' }));
    box.append(el('span', { text: '下季刷新 4 次；赛季结束别忘发不占次数的赛季总结。' }));
  }
  box.append(el('button.btn.btn-outline.btn-sm', {
    text: '去发帖',
    onclick: () => { saveState(run); app.go('social', { hype: true }); },
  }));
  return box;
}

export function maybeFirstLossPrompt(run, app) {
  if (!run || run.phase !== 'season' || run.champion) return;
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
      text: '输球后球迷在等一个说法。去社媒说两句：力挺目标球员 2 场手感 +0.25；点名批评涨粉更多——受激将的性格接下来 3 场手感 +0.3，刚输球时普通性格也能得到 2 场 +0.1，但会扣默契；不合适的批评会 2 场手感 -0.2、全队默契 -1。每季一共 4 次发帖额度，赛季总结不占次数。',
    }),
    actions: [
      { label: '先不发了' },
      { label: '去社媒说两句', kind: 'btn-primary', onClick: () => { saveState(run); app.go('social'); } },
    ],
  });
}

/** 首次进社媒弹一次的完整手册 */
export function showSocialHandbook(app) {
  const body = el('div');
  const lines = [
    '赛前喊话：消耗 1 次发帖，下一场随机抽进攻 / 防守 / 节奏 / 默契全队加成。',
    '力挺球员：2 场手感 +0.25，稳定安全；点名批评：涨粉更多，受激将 / 刚输球的球员可能被激出正面效果，普通人可能被批毛。',
    '每季 4 次发帖：赛前喊话、力挺/批评、回应流言共用；赛季总结不占次数，一季一次，涨粉最高。',
    '粉丝升级球市：涨工资帽、自由市场折扣、主场加成、球星来投、教练组解读更准。',
    '休赛期降薪谈判：社媒档位决定单名球员最高降幅和每季名额；同一份合同只能谈一次，谈崩扣默契。',
  ];
  for (const t of lines) body.append(el('p', { text: t }));
  modal({
    title: '球队社媒手册',
    body,
    actions: [{ label: '知道了', kind: 'btn-primary' }],
  });
}
