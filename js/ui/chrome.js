// 各界面共用的顶栏与小组件：工资帽、进度、回合指示。

import { el, toast, modal } from './dom.js';
import { teamLabel } from './player.js';
import { CAP, ROSTER_SIZE } from '../state.js';
import { capLimit } from '../sim/social.js';
import { paletteOf } from '../data/chain-rewards.js';

export function money(v) {
  const n = Math.round(v * 10) / 10;
  return n.toFixed(1);
}

/** 顶栏：队徽 + 工资帽 + 阶段 + 右侧操作 */
export function appBar(run, { step = '', right = [], onExit, exit } = {}) {
  const bar = el('header.appbar');

  const badge = el('div.team-badge');
  const pal = paletteOf(run);
  badge.style.setProperty('--team', pal.primary);
  badge.style.setProperty('--team2', pal.secondary);
  // 队徽字母按底色亮度选深/白字，避免蓝底深字看不清
  const hex = String(pal.primary || '').replace('#', '');
  const lum = /^[0-9a-f]{6}$/i.test(hex)
    ? (0.2126 * parseInt(hex.slice(0, 2), 16) + 0.7152 * parseInt(hex.slice(2, 4), 16) + 0.0722 * parseInt(hex.slice(4, 6), 16)) / 255
    : 0;
  badge.style.setProperty('--team-ink', lum > 0.62 ? '#14100a' : '#ffffff');
  badge.append(el('span', { text: run.team.abbr }));

  const brand = el('div.appbar-brand');
  brand.append(badge);
  const bt = el('div');
  bt.append(el('b', { text: teamLabel(run) }));
  bt.append(el('span', { text: step || '盲选' }));
  brand.append(bt);
  bar.append(brand);

  // 工资帽（挑战模式可能把帽改小）
  const baseCap = capLimit(run) || CAP;
  const spent = baseCap - run.cap;
  const pct = Math.max(0, Math.min(1, spent / baseCap));
  const cap = el('div.capbar');
  const top = el('div.capbar-top');
  top.classList.toggle('is-over', run.cap < 0);
  top.innerHTML = `<span>工资帽</span><b>$${money(Math.abs(run.cap))}M</b><em>${run.cap < 0 ? '超帽' : '剩余'}</em>`;
  cap.append(top);
  const track = el('div.capbar-track');
  track.append(el('i', { style: { width: (pct * 100).toFixed(1) + '%' } }));
  track.append(el('u', { style: { width: ((1 - pct) * 100).toFixed(1) + '%' } }));
  cap.append(track);
  const sub = el('div.capbar-sub');
  sub.innerHTML = `<span>已花 $${money(spent)}M</span><span>名额 ${run.roster.length}/${ROSTER_SIZE}</span>`;
  cap.append(sub);
  bar.append(cap);

  const r = el('div.appbar-right');
  for (const item of right) {
    if (item.href) r.append(el('span.appbar-step', { text: item.href }));
    else if (item.label) r.append(el('button.btn.btn-ghost.btn-sm', { text: item.label, onclick: item.onClick }));
  }
  if (onExit) {
    // 不同界面的「退出」含义不一样：赛季页是回标题，交易页是回赛季。
    // 文案要跟着走，不然玩家会以为按了就退出整局。
    const cfg = exit || {};
    r.append(el('button.btn.btn-ghost.btn-sm', {
      text: cfg.label || '退出',
      onclick: () => modal({
        title: cfg.title || '要离开这一局吗？',
        body: `<p>${cfg.body || '进度会存下来，下次「继续上一局」就能接上。'}</p>`,
        actions: [
          { label: cfg.cancel || '留在这里', kind: 'btn-outline' },
          { label: cfg.confirm || '存下并回标题', kind: 'btn-primary', onClick: onExit },
        ],
      }),
    }));
  }
  bar.append(r);
  return bar;
}

/** 打分条：0-100 的横向条，用于能力展示 */
export function statBar(label, value, { max = 100, color } = {}) {
  const row = el('div.statbar');
  row.append(el('span.k', { text: label }));
  const t = el('div.track');
  const fill = el('i');
  fill.style.width = Math.max(2, Math.min(100, (value / max) * 100)) + '%';
  // 颜色交给 CSS：分段硬条的图案要覆盖整个填充区，内联 background 会把它盖掉
  if (color) fill.style.setProperty('--bar', color);
  t.append(fill);
  row.append(t);
  row.append(el('span.v', { text: Math.round(value) }));
  return row;
}

export function sectionTitle(text, sub) {
  const h = el('div.sec-title');
  h.append(el('h2', { text }));
  if (sub) h.append(el('p', { text: sub }));
  return h;
}

export { toast };

/** 只挂载选中的栏目，切换时保留各自的内容与输入。 */
export function reportTabs(label, pages, selected, onSelect) {
  const tabs = el('nav.report-tabs', { 'aria-label': label });
  const body = el('div.report-content');
  for (const [name, page] of Object.entries(pages)) {
    const tab = el('button', { type: 'button', text: name });
    tab.onclick = () => {
      for (const button of tabs.children) button.setAttribute('aria-pressed', String(button === tab));
      body.replaceChildren(...page());
      onSelect?.(name);
    };
    tabs.append(tab);
  }
  const active = Object.keys(pages).indexOf(selected);
  tabs.children[Math.max(active, 0)].click();
  return [tabs, body];
}
