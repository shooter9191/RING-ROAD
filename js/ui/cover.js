import { inExperimentSpace } from '../save-space.js';
// 标题页只从真实存档和当日规则生成摘要。切回标题页时重新读取。
import { isRescueScenario, isExpandedSeason } from '../sim/season-format.js';
import { $, el, modal, toast } from './dom.js';
import { loadNick, saveNick, teamLabel, nickValid, NICK_MIN, NICK_MAX } from './player.js';
import { loadState, listSaveSlots, SAVE_SLOT_LIMIT } from '../state.js';
import { POOL } from '../data/players.js';
import { loadChain, chainSummary } from '../data/chain-rewards.js';
import { openSaveSlots } from './save-slots.js';

const PHASES = {
  team: '建队', system: '选体系', draft: '选秀', lineup: '组建阵容', season: '常规赛',
  playoffs: '季后赛', bracket: '季后赛', result: '赛季结算', offseason: '休赛期', legacy: '王朝结算',
};

function summary(run) {
  return `${isExpandedSeason(run) ? (isRescueScenario(run) ? '救火经理 · ' : '15 场实验 · ') : ''}${teamLabel(run)} · 第 ${run.seasonNo || 1} 季 · ${PHASES[run.phase] || '建队'}`;
}

export function refreshCover() {
  const manager = $('#managerName');
  if (manager) manager.textContent = loadNick() || '填写经理名';
  const titleEl = $('#managerTitle');
  if (titleEl) {
    const t = chainSummary(loadChain()).title;
    titleEl.textContent = t ? t.name : '';
    titleEl.hidden = !t;
  }
  const chainLit = $('#chainLit');
  if (chainLit) {
    const s = chainSummary(loadChain());
    chainLit.textContent = `${s.count} / ${s.total} 枚链环${s.complete ? ' · 已合印' : ''}`;
    chainLit.classList.toggle('is-full', s.complete);
  }
  const pool = $('#poolCount');
  if (pool) pool.textContent = POOL.length;
  const run = loadState();
  const meta = $('#resumeMeta');
  if (meta) meta.textContent = run ? summary(run) : '';
  const resume = $('.cover-resume');
  if (resume) resume.hidden = !run;
  const slots = listSaveSlots();
  const count = $('#saveSlotCount');
  if (count) count.textContent = `${slots.length} / ${SAVE_SLOT_LIMIT}`;
  const slotsBtn = $('#saveSlotsBtn');
  if (slotsBtn) slotsBtn.classList.toggle('is-full', slots.length >= SAVE_SLOT_LIMIT);
}

function managerModal({ title = '先给经理起个名字', note = '经理名会显示在球队名称前，也会用于排行榜。', actionLabel = '保存并继续', cancel = false, onSave } = {}) {
  const body = el('div.manager-field');
  body.append(el('p', { text: note }));
  const input = el('input', { maxlength: NICK_MAX, placeholder: `${NICK_MIN}–${NICK_MAX} 个字，不能留空`, autocomplete: 'off' });
  input.value = loadNick();
  const error = el('p.manager-error', { role: 'alert' });
  body.append(input, error);
  const actions = [];
  if (cancel) actions.push({ label: '取消' });
  let dialog;
  const submit = () => {
    const raw = String(input.value || '').trim();
    if (!nickValid(raw)) {
      error.textContent = `经理名要 ${NICK_MIN}–${NICK_MAX} 个字，不能留空。`;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    const nick = saveNick(raw);
    refreshCover();
    dialog?.close();
    onSave?.(nick);
  };
  actions.push({ label: actionLabel, kind: 'btn-primary', keepOpen: true, onClick: submit });
  dialog = modal({ title, body, actions, dismissible: !cancel ? false : true });
  input.oninput = () => { error.textContent = ''; input.removeAttribute('aria-invalid'); };
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) submit();
  };
  input.focus();
}

/** 必须先有经理名才能开始/继续。没有名字时不执行 action。 */
export function requireNick(action, opts = {}) {
  const nick = loadNick();
  if (nickValid(nick)) { action(nick); return true; }
  managerModal({ ...opts, onSave: action });
  return false;
}

export function editManager() {
  managerModal({
    title: '经理签名',
    note: inExperimentSpace() ? '经理名显示在球队名称前。实验成绩只在本档，不进正式榜。' : '经理名会显示在球队名称前，也会用于排行榜。保存后标题页和榜单会立刻更新。',
    actionLabel: '保存',
    cancel: true,
  });
}

export function confirmNewRun(start) {
  requireNick(() => {
    // 有空槽就直接开新档；六格全满才请玩家挑一档覆盖。
    try {
      if (listSaveSlots({ strict: true }).length < SAVE_SLOT_LIMIT) { start({ replaceSlot: null }); return; }
    } catch { toast('无法读取现有存档，未开新局', 'bad'); return; }
    openSaveSlots({ mode: 'replace', onReplace: (slotId) => start({ replaceSlot: slotId }) });
  }, inExperimentSpace() ? { note:'经理名用于本机球队显示。这个 15 场实验王朝不上正式榜。' } : {});
}
