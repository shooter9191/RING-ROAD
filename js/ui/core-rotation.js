import { themeSelect } from './theme-picker.js';
// Arena 控件：阵容页保存整季方案；临场调整只是本场覆盖。
import { el } from './dom.js';
import { coreOptions, validCorePlan, hasCoreBench } from '../sim/core-rotation.js';

const modes = [['normal', '常规轮换'], ['together', '一起抢开局'], ['stagger', '轮流带替补']];
export function coreRotationPanel({ starters, bench, plan, change, live = null }) {
  const root = el('section.core-rotation', { 'aria-label': '双核轮换' });
  const pool = coreOptions(starters);
  const allowed = pool.length >= 2 && hasCoreBench('stagger', bench);
  const can = mode => allowed && hasCoreBench(mode, bench);
  let active = can(plan?.mode) ? validCorePlan(plan, starters) : null;
  let selected = active?.ids.slice() || pool.slice(0, 2).map(p => p.id);
  function paint() {
    root.replaceChildren();
    root.append(el('h4', { text: '双核轮换' }));
    root.append(el('p', { text: live ? '只调整本场；下一场仍按阵容页的方案。' : '方案用于之后的临场和快模。双核按时换班，其他球员按体能轮换。' }));
    const buttons = el('div.cr-modes', { 'aria-label': '轮换方案' });
    for (const [mode, name] of modes) {
      const on = (active?.mode || 'normal') === mode;
      const button = el('button', { type: 'button', text: name, disabled: mode !== 'normal' && !can(mode), 'aria-pressed': String(on) });
      button.onclick = () => {
        active = mode === 'normal' ? null : { mode, ids: selected.slice() };
        plan = active; change(active); paint();
      };
      buttons.append(button);
    }
    root.append(buttons);
    if (active) {
      const pickers = el('div.cr-pickers');
      const [a, b] = selected;
      for (const i of [0, 1]) {
        const lbl = el('label', { text: i ? '第二核心' : '第一核心' });
        const s = themeSelect('select', { 'aria-label': i ? '第二核心' : '第一核心' });
        for (const p of pool) s.append(el('option', { value: p.id, text: p.cn }));
        s.value = selected[i];
        s.onchange = () => {
          const next = [a, b];
          if (next[1 - i] === s.value) next[1 - i] = next[i];
          next[i] = s.value; selected = next;
          active = { mode: active.mode, ids: next.slice() }; plan = active; change(active); paint();
        };
        lbl.append(s); pickers.append(lbl);
      }
      root.append(pickers);
    }
    const text = !allowed ? '需两名健康首发和至少一名健康替补；不为轮换强派伤员。'
      : !active && !can('together') ? '只有一名健康替补，不能让两名核心一起歇。可选「轮流带替补」。'
      : !active && plan ? '原核心不在健康首发，方案暂停。可重新选择，不会自动点名替代者。'
      : active?.mode === 'stagger' ? '两人分开歇，各带一段二阵；代价是同场时间更短。'
      : active?.mode === 'together' ? '两人一起打，也一起歇；替补需撑过一段没有双核的时间。'
      : '沿用原来的换人方式，不指定核心。';
    root.append(el('p.cr-note', { text }));
    const stats = live?.();
    if (stats?.total) root.append(el('p', { text: `此方案实际进攻：双核同场 ${stats.both} 回合 · 单核 ${stats.solo} · 无核心 ${stats.none}` }));
  }
  paint(); return root;
}
