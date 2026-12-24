import { themeSelect } from './theme-picker.js';
// 穹顶档案里的纸面小节；不另开菜单，也不要求每件球衣都选。
import { saveState } from '../state.js';
import { jerseyGames, jerseyKeepsake, saveJerseyKeepsake, jerseyGameLabel, jerseyGameStats } from '../sim/jersey-keepsake.js';
import { el } from './dom.js';

export function jerseyKeepsakePanel(run, jersey) {
  const panel = el('section.jd-keepsake', { 'data-theme': 'paper', 'aria-label': '球衣代表作' });
  const title = el('h4', { text: '球衣下的代表作' });
  const summary = el('div.jd-keepsake-summary');
  const status = el('p.jd-keepsake-status', { role: 'status' });
  const form = el('form.jd-keepsake-controls');
  panel.append(title, summary, form, status);
  let current = jerseyKeepsake(run, jersey.id);
  const games = jerseyGames(run, jersey.id);
  if (current && !games.some(game => game.game === current.game)) games.unshift(current);

  function describe() {
    summary.replaceChildren();
    if (!current) {
      summary.append(el('p', { text: games.length
        ? '挑一场你想记住的比赛。不一定是得分最多的那晚。'
        : '没有保留下来的本队出场战报，暂时选不了代表作。' }));
      return;
    }
    summary.append(el('b', { text: jerseyGameLabel(current) }), el('p', { text: jerseyGameStats(current) }));
  }
  describe();
  if (!games.length) { form.remove(); return panel; }

  const selector = themeSelect('select', { 'aria-label': '挑选比赛' });
  selector.append(el('option', { value: '', text: '不挂代表作' }));
  for (const game of games) selector.append(el('option', {
    value: game.game, text: `${jerseyGameLabel(game)} · ${jerseyGameStats(game)}`,
  }));
  selector.value = current?.game || '';
  const preview = el('p.jd-keepsake-preview');
  const save = el('button.jd-keepsake-save', { type: 'submit', text: '保存' });
  function refresh() {
    save.disabled = selector.value === (current?.game || '');
    const pending = games.find(k => k.game === selector.value);
    preview.textContent = save.disabled ? '' : pending
      ? `${jerseyGameLabel(pending)}｜${jerseyGameStats(pending)}`
      : '保存后，这件球衣将不再显示代表作。';
  }
  selector.onchange = () => { status.textContent = ''; refresh(); };
  form.append(selector, save, preview);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (save.disabled) return;
    if (!saveJerseyKeepsake(run, jersey.id, selector.value || null, (state) => saveState(state, { activate: false, notify: false }))) {
      status.textContent = '没能保存，原来的代表作没变。存档可能已在另一个窗口更新。';
      return;
    }
    current = jerseyKeepsake(run, jersey.id);
    status.textContent = current ? '代表作已挂好。' : '已取下代表作。';
    describe();
    refresh();
  };
  refresh();
  return panel;
}
