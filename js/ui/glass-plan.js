import { themeSelect } from './theme-picker.js';
import { el } from './dom.js';
import { setGlassRole, glassSummary, glassSummaryText } from '../sim/glass-plan.js';

export function glassPanel(g) {
  const box = el('details.break-pair.break-glass');
  box.append(el('summary.focus-label', { text: '投失后：冲前板还是先退防？' }));
  const note = el('p.focus-note', { text: '冲前板更有机会续攻，但后场会空。先退防不抢这块前板，优先拦对手反击。本场按人保留。' });
  const fields = el('div.pair-fields'), result = el('p.focus-note');
  box.append(note, fields, result);
  function refresh() {
    fields.innerHTML = '';
    for (const id of g.onCourt.us) {
      const p = g.rosters.us.find(p => p.id === id);
      if (!p) continue;
      const label = el('label');
      const select = themeSelect('select', { 'aria-label': p.cn + '的篮板职责', style: { minHeight:'44px' } });
      for (const [val, name] of [['auto', '正常落位'], ['crash', '冲抢前板'], ['back', '先退防']])
        select.append(el('option', { value: val, text: name }));
      select.value = g.glassRoles?.us?.[id] || 'auto';
      select.onchange = () => {setGlassRole(g, 'us', id, select.value); paintFact();};
      label.append(el('span.focus-label', { text: p.cn }), select);
      fields.append(label);
    }
    paintFact();
  }
  function paintFact() {
    const fact=glassSummary(g);
    result.textContent = fact ? glassSummaryText(fact) : Object.keys(g.glassRoles?.us || {}).length
      ? '职责已设置，等待后续回合。' : '当前按正常落位打球；设好职责后，这里会记录二次进攻与对手的转换。';
  }
  refresh();
  return { box, refresh };
}
