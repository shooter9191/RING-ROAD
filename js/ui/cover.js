// 标题页只从真实存档和当日规则生成摘要。切回标题页时重新读取。
import { $, el, modal } from './dom.js';
import { loadNick, saveNick, teamLabel } from './player.js';
import { loadState } from '../state.js';
import { dailyChallenge } from '../data/challenges.js';
import { POOL } from '../data/players.js';

const PHASES = {
  team: '建队', system: '选体系', draft: '选秀', lineup: '组建阵容', season: '常规赛',
  playoffs: '季后赛', bracket: '季后赛', result: '赛季结算', offseason: '休赛期', legacy: '王朝结算',
};

function summary(run) {
  return `${teamLabel(run)} · 第 ${run.seasonNo || 1} 季 · ${PHASES[run.phase] || '建队'}`;
}

export function refreshCover() {
  const manager = $('#managerName');
  if (manager) manager.textContent = loadNick() || '经理签名';
  const pool = $('#poolCount');
  if (pool) pool.textContent = POOL.length;
  const daily = $('#dailyRule');
  if (daily) daily.textContent = `今日条件：${dailyChallenge().dailyLabel}`;
  const run = loadState();
  const meta = $('#resumeMeta');
  if (meta) meta.textContent = run ? summary(run) : '';
  const resume = $('.cover-resume');
  if (resume) resume.hidden = !run;
}

export function editManager() {
  const body = el('label.manager-field', { text: '经理名会显示在球队名称前，也会用于排行榜。' });
  const input = el('input', { maxlength: 12, placeholder: '最多 12 个字，可留空', autocomplete: 'off' });
  input.value = loadNick();
  body.append(input);
  const dialog = modal({
    title: '经理签名', body,
    actions: [
      { label: '取消' },
      { label: '保存', kind: 'btn-primary', onClick: () => { saveNick(input.value); refreshCover(); } },
    ],
  });
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) dialog.box.querySelector('.btn-primary').click();
  };
  input.focus();
}

export function confirmNewRun(start) {
  const old = loadState();
  if (!old) { start(); return; }
  modal({
    title: '要覆盖当前存档吗？',
    body: el('p', { text: `新王朝会替换「${summary(old)}」。取消后仍可继续上一局。` }),
    actions: [{ label: '取消' }, { label: '覆盖并开局', kind: 'btn-primary', onClick: start }],
  });
}
