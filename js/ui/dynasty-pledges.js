import { themeSelect } from './theme-picker.js';
// 签约在夜场侧栏；结果、休赛期和收官只展示同一本账，不能在结果已知时补签。
import { el } from './dom.js';
import { isRankedRun } from '../data/challenges.js';
import { playerName } from '../data/player-editions.js';
import { DYNASTY_MAX_SEASONS } from '../dynasty.js';
import { saveState, pendingSaveFailure, afterDurableSave } from '../state.js';
import { PLEDGES, activePledge, livePledgeStanding, signingWindow, pledgeCandidates, pledgeDeadline, signPledge } from '../sim/dynasty-pledges.js';

function entry(p) {
  const row = el('div.pledge-entry');
  const status = p.status === 'active' ? '履行中' : p.status === 'kept' ? '已兑现' : '未完成';
  row.append(el('strong', { text: `${p.name} · ${PLEDGES[p.type]?.title || '建队承诺'}` }),
    el('span.pledge-stamp', { text: status }),
    el('p', { text: `第 ${p.start} 季签 · 截止第 ${p.due} 季（含）` }));
  for (const r of p.regular || []) row.append(el('p', {
    text: `第 ${r.year} 季常规赛：${r.pts} 分 · ${r.rank ? '队内第 ' + r.rank + ' 名（同分并列）' : '未得分'}`,
  }));
  if (p.reason) row.append(el('p', { text: `第 ${p.end} 季 · ${p.reason}。` }));
  return row;
}

export function pledgePanel(run, refresh = null, { paper = false } = {}) {
  if (!isRankedRun(run)) return null;
  const past = (run.pledges || []).filter(p => p.status !== 'active').slice().reverse();
  const active = activePledge(run);
  if (!refresh && !active && !past.length) return null;
  const panel = el('section.pledge-book', { 'aria-label': '建队承诺', ...(paper ? { 'data-theme': 'paper' } : {}) });
  panel.append(el('h3', { text: '建队承诺' }));
  if (active) {
    panel.append(entry(active));
    const current = livePledgeStanding(run);
    if (current) panel.append(el('p', { text: `本季常规赛已打 ${run.season.idx} 场：${current.pts} 分，${current.rank ? '队内暂列第 ' + current.rank : '尚未得分'}。季末定榜。` }));
  }
  if (!active && refresh) {
    if (signingWindow(run)) {
      const choices = Object.keys(PLEDGES).map(type => [type, pledgeCandidates(run, type)]).filter(([, ps]) => ps.length);
      if (choices.length) {
        const form = el('details.pledge-form');
        form.append(el('summary', { text: '立一份承诺' }), el('p', { text: '一次只立一份。球员离队、退役或王朝提前结束，都记作未完成。只留队史，不加属性或积分。' }));
        const options = themeSelect('select', { 'aria-label': '承诺类型' });
        const person = themeSelect('select', { 'aria-label': '承诺球员' });
        const rule = el('p.pledge-terms', { 'aria-live': 'polite' });
        const submit = el('button.btn.btn-outline', { type: 'button', text: '签下这份承诺' });
        for (const [type] of choices) options.append(el('option', { value: type, text: PLEDGES[type].title }));
        const updatePeople = () => {
          const type = options.value;
          person.replaceChildren(...pledgeCandidates(run, type).map(p => el('option', { value: p.id, text: playerName(p) })));
          const start = run.seasonNo || 1, due = pledgeDeadline(start, type, DYNASTY_MAX_SEASONS);
          rule.textContent = `${PLEDGES[type].rule} 从本季起，截止第 ${due} 季（含）。`;
          submit.disabled = !person.options.length;
        };
        options.onchange = updatePeople;
        submit.onclick = () => {
          if (!panel.isConnected || pendingSaveFailure(run) || !signPledge(run, options.value, person.value, DYNASTY_MAX_SEASONS)) return;
          submit.disabled = true;
          if (saveState(run)) refresh();
          else afterDurableSave(run, () => { if (panel.isConnected) refresh(); });
        };
        form.append(options, person, rule, submit);
        updatePeople();
        panel.append(form);
        if (!choices.some(([type]) => type === 'rookie')) panel.append(el('p', { text: '想立新秀承诺？在休赛期自己选一名新秀，下季首战前回来。' }));
      } else panel.append(el('p', { text: '目前没有符合条件的元老或本队自选新秀。' }));
    } else panel.append(el('p', { text: '每季首战开打前，可以点名一位建队元老或本队当届自选新秀。' }));
  }
  if (past.length) {
    const book = el('details.pledge-history');
    book.open = !active;
    book.append(el('summary', { text: `承诺簿 · ${past.length} 份已结` }), ...past.map(entry));
    panel.append(book);
  }
  return panel;
}
