import { themeSelect } from './theme-picker.js';
import { el, modal, toast } from './dom.js';
import { saveState } from '../state.js';
import { goalsFor, SKILLS, selectGoal, goalProgress, claimTraining } from '../sim/season-goals.js';
import { posLabel } from '../sim/ratings.js';

const value = (n) => String(Math.round(n * 10) / 10);

export function goalPanel(run, refresh) {
  const progress = goalProgress(run.season);
  const box = el('section.se-goal', { 'aria-label': '赛季目标' });
  const choosing = run.season.idx === 0;
  if (!progress && !choosing) return null;
  if (!progress) {
    box.append(el('h3', {}, ['赛季目标', el('span', { text: '开局前选一个' })]));
    box.append(el('p', { text: '选一个本季目标。首战开打后锁定；达成后可以指定一名球员特训一次。' }));
    const picks = el('div.sg-picks');
    for (const item of goalsFor(run)) {
      const pick = el('button.sg-pick', { 'aria-pressed': 'false' });
      pick.append(el('b', { text: item.name }), el('span', { text: item.rule }), el('em', { text: `+${item.bonus}` }));
      pick.onclick = () => {
        if (!selectGoal(run, item.id)) return;
        saveState(run);
        refresh?.();
      };
      picks.append(pick);
    }
    box.append(picks);
    return box;
  }
  const { goal, marks, count, remaining, earned, missed, reward } = progress;
  const status = choosing ? '首战后锁定' : earned ? '已达成' : missed ? '未达成' : `剩 ${remaining} 场`;
  box.append(el('h3', {}, ['赛季目标', el('span', { text: status })]));
  if (choosing) {
    box.append(el('p', { text: `已选「${goal.name}」· 首战开打前可以改；达成后让一名球员特训 +${goal.bonus}。` }));
    const picks = el('div.sg-picks');
    for (const item of goalsFor(run)) {
      const pick = el('button.sg-pick', { 'aria-pressed': String(item.id === goal.id) });
      pick.append(el('b', { text: item.name }), el('span', { text: item.rule }), el('em', { text: `+${item.bonus}` }));
      pick.onclick = () => {
        if (!selectGoal(run, item.id)) return;
        saveState(run);
        refresh?.();
      };
      picks.append(pick);
    }
    box.append(picks);
    return box;
  }

  box.append(el('div.sg-title', {}, [
    el('b', { text: goal.name }),
    el('span', { text: `${count} / ${goal.target}` }),
  ]));
  const track = el('div.sg-track');
  marks.forEach((hit, i) => {
    const state = hit == null ? '待战' : hit ? '达标' : '未达标';
    track.append(el('i', {
      title: `第 ${i + 1} 场 · ${state}`, 'aria-label': `第 ${i + 1} 场 · ${state}`,
      class: hit == null ? 'pending' : hit ? 'hit' : 'miss',
      text: hit == null ? '·' : hit ? '✓' : '−',
    }));
  });
  box.append(track);
  const detail = reward ? `${reward.name} · ${SKILLS[reward.skill]} ${value(reward.before)} → ${value(reward.after)}`
    : `${goal.rule} · ${missed ? '本季无特训' : '个人特训 +' + goal.bonus}`;
  box.append(el('p', { text: detail }));
  if (earned && !reward) {
    const open = el('button.btn.btn-primary', { text: '选择特训球员' });
    open.onclick = () => trainingModal(run, refresh);
    box.append(open);
  }
  return box;
}

export function trainingModal(run, refresh) {
  const { goal } = goalProgress(run.season);
  const body = el('div.sg-training');
  body.append(el('p', { text: `指定一人，点击一项能力提升 ${goal.bonus} 点，上限 99。全队仅一次，进入休赛期后失效。` }));
  const select = themeSelect('select', { 'aria-label': '特训球员' });
  for (const p of run.roster) select.append(el('option', { text: `${posLabel(p)} · ${p.cn}` }));
  const choices = el('div.sg-options');
  body.append(select, choices);
  const dialog = modal({ title: '个人特训', body, actions: [{ label: '稍后再选' }] });
  select.onchange = () => {
    const p = run.roster[select.selectedIndex];
    choices.replaceChildren();
    for (const [skill, name] of Object.entries(SKILLS)) {
      const before = p.r[skill];
      const text = before >= 99 ? '已达上限' : `${value(before)} → ${value(Math.min(99, before + goal.bonus))}`;
      const button = el('button', { disabled: before >= 99 }, [el('b', { text: name }), el('span', { text })]);
      button.onclick = () => {
        if (!claimTraining(run, p.id, skill)) return;
        saveState(run);
        dialog.close();
        refresh();
        toast(`${p.cn} · ${name} ${text}`, 'good');
      };
      choices.append(button);
    }
  };
  select.onchange();
}
