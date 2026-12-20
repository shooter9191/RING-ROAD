import { el, toast } from './dom.js';
import { saveState } from '../state.js';
import { paletteOf } from '../data/chain-rewards.js';
import { CUTS, playerUniform } from '../data/uniforms.js';
import { fittingView } from './kit-preview.js';
import { SPECIAL_KITS, collectKits, kitProgress } from '../data/kit-collection.js';

const fields = [
  ['cut', '版型', CUTS],
  ['neck', '领口', [['', '随版型'], ['round', '圆领'], ['v', 'V 领'], ['split', '分叉领']]],
  ['print', '号码', [['', '随版型'], ['solid', '实心'], ['border', '描边'], ['shadow', '投影']]],
  ['pants', '裤长', [['', '随版型'], ['short', '复古短款'], ['regular', '常规'], ['long', '宽松长款']]],
];
const colors = [['base','底色'], ['trim','滚边'], ['num','号码色']];

export function kitButton(run, onSave, view = {}) {
  const button = el('button.kit-open', { text: '定制球衣', type: 'button', 'aria-haspopup': 'dialog' });
  button.onclick = () => openEditor(run, onSave, false, view);
  return button;
}

export function openEditor(run, onSave, showCollection = false, view = {}) {
  const palette = paletteOf(run);
  const { have, stored } = collectKits([run]);
  const progress = kitProgress(run);
  let cabinet = showCollection;
  let trial = null;
  const draft = { ...run.team, homeKit: { ...run.team.homeKit } };
  if (draft.awayKit) draft.awayKit = { ...draft.awayKit };
  let home = true;
  const dialog = el('dialog.kit-room', { 'aria-label': '定制球衣' });
  const top = el('div.kr-head');
  const cancel = el('button.kr-close', { text: '×', 'aria-label': '取消并关闭' });
  top.append(el('h2', { text: '定制球衣' }), cancel);
  const body = el('div.kr-body');
  const stage = el('div.kr-stage');
  const model = el('div.kr-model');
  const caption = el('b.kr-caption');
  const draftView = { ...view };
  const fitting = fittingView(model, draftView);
  stage.append(model, caption, fitting.bar);
  const panel = el('div.kr-panel');
  const tabs = el('div.kr-tabs', { role: 'group', 'aria-label': '选择主客场' });
  const venueButtons = ['主场','客场'].map((label, i) => {
    const btn = el('button', { text: label });
    btn.onclick = () => {
      home = !i;
      trial = null;
      if (playerUniform(draft,palette,home).special) cabinet = true;
      refresh();
    };
    tabs.append(btn);
    return btn;
  });
  const paletteRow = el('div.kr-colors');
  const pickers = colors.map(([key, label]) => {
    const input = el('input', { type: 'color', 'aria-label': label });
    input.oninput = () => change(key, input.value);
    paletteRow.append(el('label', {}, [input, el('i'), el('span', { text: label })]));
    return input;
  });
  const inputs = el('div.kr-fields');
  const selects = fields.map(([key, title, list]) => {
    const select = el('select', { 'aria-label': title });
    for (const [value, text] of list) select.append(el('option', { value, text }));
    select.onchange = () => change(key, select.value);
    inputs.append(el('label', {}, [el('span', { text: title }), select]));
    return select;
  });
  const info = el('p.kr-info', { 'aria-live': 'polite' });
  const swap = el('button', { text: '对调底色和滚边' });
  const reset = el('button');
  const tools = el('div.kr-tools', {}, [swap, reset]);
  const modes = el('div.kr-modes');
  const custom = el('button', { text: '自由定制' });
  const gallery = el('button', { text: '球衣收藏　' + have.size + '/' + SPECIAL_KITS.length });
  modes.append(custom,gallery);
  const shelf = el('div.kr-shelf');
  const items = SPECIAL_KITS.map(kit => {
    const unlocked = have.has(kit.id);
    const button = el('button.kr-item', { 'data-kit': kit.id });
    const sample = playerUniform({ ...draft, homeKit: { special:kit.id } },palette);
    const label = el('div');
    label.append(el('b', { text: kit.name }), el('small', { text: unlocked ? '已解锁' : '试穿' }));
    fitting.sample(button, sample);
    button.append(label);
    button.onclick = () => {
      trial = kit;
      refresh();
    };
    shelf.append(button);
    return button;
  });
  const restore = el('button.kr-restore', { text:'换回自定义球衣' });
  const controls = el('div.kr-controls', {}, [paletteRow, inputs, tools]);
  const foot = el('div.kr-foot');
  const discard = el('button.kr-discard', { text: '取消' });
  const save = el('button.btn.btn-primary', { text: '保存球衣' });
  foot.append(discard, save);
  panel.append(tabs, modes, controls, shelf, restore, info);
  body.append(stage, panel);
  dialog.append(top, body, foot);
  document.body.append(dialog);

  function edit() {
    if (home) return draft.homeKit;
    // 首次改单独的客场款时，取当前主场成品。之后修改主场不会改变客场。
    if (!draft.awayKit) {
      const { id, base, trim } = playerUniform({ ...draft, homeKit: { ...draft.homeKit, special:null } }, palette);
      draft.awayKit = { ...draft.homeKit, cut: id, base, trim };
    }
    return draft.awayKit;
  }
  function change(key, value) {
    const design = edit();
    delete design.special;
    if (key === 'cut' && home) draft.uniform = value;
    else if (value) design[key] = value;
    else delete design[key];
    refresh();
  }
  function refresh() {
    const current = playerUniform(draft, palette, home);
    const u = trial ? playerUniform({ ...draft, homeKit:{ special:trial.id } },palette) : current;
    const worn = SPECIAL_KITS.find(k => k.id === current.special);
    const chosen = trial || worn;
    const locked = trial && !have.has(trial.id);
    controls.hidden = cabinet;
    shelf.hidden = !cabinet;
    restore.hidden = !cabinet || !worn;
    custom.textContent = worn ? '换回自定义' : '自由定制';
    custom.setAttribute('aria-pressed',String(!cabinet));
    gallery.setAttribute('aria-pressed',String(cabinet));
    items.forEach((btn,i) => {
      const key = SPECIAL_KITS[i].id;
      btn.setAttribute('aria-pressed',String(chosen?.id === key));
      btn.querySelector('small').textContent = worn?.id === key ? '已穿上' : have.has(key) ? '已解锁' : '未解锁';
    });
    save.disabled = !!locked;
    save.textContent = locked ? '仅供试穿' : trial ? (home ? '穿到主场并保存' : '穿到客场并保存') : '保存球衣';
    const design = home ? draft.homeKit : draft.awayKit || draft.homeKit;
    const linked = !draft.awayKit;
    fitting.update(u);
    caption.textContent = (home ? '主场' : '客场') + '  /  ' + (chosen?.name || CUTS.find(([id]) => id === u.id)[1]);
    venueButtons.forEach((btn,i) => {
      btn.setAttribute('aria-pressed', String(home === (i === 0)));
      const preview = trial && !locked && (home === (i === 0) || (home && linked));
      fitting.sample(btn, preview ? u : playerUniform(draft, palette, i === 0));
    });
    pickers.forEach((input,i) => {
      const key = colors[i][0];
      const value = design[key] || u[key];
      if (input.value !== value) input.value = value;
      input.nextElementSibling.style.backgroundColor = input.value;
    });
    selects.forEach((select,i) => {
      const key = fields[i][0];
      select.value = key === 'cut' ? u.id : design[key] || '';
    });
    reset.textContent = home ? '恢复球队默认' : '跟随主场';
    reset.disabled = !home && linked;
    const notices = [];
    if (cabinet) {
      if (chosen) {
        notices.push(chosen.goal + (locked ? '后解锁。' : ' · 已入柜。'));
        if (locked && chosen.id === 'trio') notices.push('本王朝最长连冠 ' + progress.streak + '/3。');
        if (locked && chosen.id === 'perfect') {
          const record = run.season?.record;
          notices.push('本季 ' + (record?.w || 0) + ' 胜 ' + (record?.l || 0) + ' 负。');
        }
        if (!locked && home && linked) notices.push('客场将跟随主场。');
      } else notices.push('点球衣试穿，查看解锁条件。收藏在本浏览器的各个存档间共享。');
      if (!stored) notices.push('浏览器存储不可用，新收藏暂未写入。');
      info.textContent = notices.join(' ');
      return;
    }
    if (linked) notices.push('客场跟随主场。单独修改客场后，两套球衣分别保存。');
    else notices.push('主客场已分开，比赛时自动换装。');
    if (design.trim && design.trim !== u.trim) notices.push('滚边与底色太接近，已自动加深或提亮。');
    if (u.lowContrast) notices.push('号码与底色接近，已加描边，远景会用对比色。');
    info.textContent = notices.join(' ');
  }
  gallery.onclick = () => { cabinet = true; trial = null; refresh(); };
  restore.onclick = custom.onclick = () => {
    trial = null;
    cabinet = false;
    if (playerUniform(draft,palette,home).special) delete edit().special;
    refresh();
  };
  swap.onclick = () => {
    const u = playerUniform(draft, palette, home);
    Object.assign(edit(), { base: u.trim, trim: u.base });
    refresh();
  };
  reset.onclick = () => {
    if (home) { draft.homeKit = {}; draft.uniform = 'wind'; }
    else delete draft.awayKit;
    refresh();
  };
  save.onclick = () => {
    if (trial && !have.has(trial.id)) return;
    if (trial) edit().special = trial.id;
    const previous = run.team;
    run.team = draft;
    if (!saveState(run)) {
      run.team = previous;
      info.textContent = '保存失败，请检查浏览器存储后重试。';
      return;
    }
    Object.assign(view, draftView);
    dialog.close();
    onSave?.();
    toast('球衣已保存');
  };
  cancel.onclick = discard.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  if (playerUniform(draft,palette).special) cabinet = true;
  refresh();
  dialog.showModal();
}
