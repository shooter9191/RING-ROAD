// 赛程和季后赛读取同一个本场伤员选择；独立赛制保留原有两键。
import { el, toast } from './dom.js';
import { isExpandedSeason } from '../sim/season-format.js';
import { hasFourthReserve, setMedicalChoice } from '../sim/fourth-reserve.js';
import { isResting, posLabel } from '../sim/ratings.js';
import { playerName } from '../data/player-editions.js';
import { saveState } from '../state.js';

export function medicalRotationPanel(run, onChange) {
  const hurt = (run.roster || []).filter(p => p.injury > 0);
  if (!hurt.length) return null;
  const main = !isExpandedSeason(run);
  const box = el('div.se-hurt' + (main ? '.se-hurt-three' : ''));
  const head = el('div.sh-head');
  const shortage = Math.max(0, 5 - (run.roster || []).filter(p => !isResting(p)).length);
  head.append(el('i', { text: '伤兵' }), el('b', { text: hurt.length + ' 人' }),
    el('span', { text: main ? '带伤出场按 82% 能力，伤停 +1；整场没上，伤停 -1。末节待命：前三节休息，第四节或加时可换上。托管只在分差 9 分内按需用人。' :
      '带伤上＝出场按 82% 能力打、伤停 +1；休养＝不出场、伤停 -1。' }));
  if (shortage) head.append(el('b', { text: '可出场不足五人，至少 ' + shortage + ' 名伤员只能应急上场（伤停 +1）。' }));
  box.append(head);
  for (const p of hurt) {
    const row = el('div.sh-row');
    row.append(el('span.sh-name', { text: posLabel(p) + ' ' + playerName(p) }),
      el('span.sh-meta', { text: '伤停 ' + p.injury + ' 场' }));
    const current = p.playHurt ? 'play' : hasFourthReserve(run, p) ? 'fourth' : 'rest';
    const choices = [['play', '带伤上'], ...(main ? [['fourth', '末节待命']] : []), ['rest', '休养']];
    for (const [id, label] of choices) {
      const btn = el('button.btn.btn-sm' + (current === id ? '.btn-primary' : '.btn-ghost'),
        { type:'button', text:label, 'aria-pressed':String(current === id) });
      btn.onclick = () => {
        const had = Object.hasOwn(p, 'playHurt'), old = p.playHurt, oldRes = run.fourthReserveIds;
        setMedicalChoice(run, p, id);
        if (!saveState(run)) {
          if (had) p.playHurt = old; else delete p.playHurt;
          if (oldRes) run.fourthReserveIds = oldRes; else delete run.fourthReserveIds;
          toast('伤病选择未保存，请先解决存档问题', 'bad');
          return;
        }
        onChange();
      };
      row.append(btn);
    }
    box.append(row);
  }
  return box;
}
