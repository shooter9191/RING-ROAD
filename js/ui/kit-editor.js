import { themeSelect } from './theme-picker.js';
import { kitIcon } from './kit-controls.js';
import { el, toast } from './dom.js';
import { saveState } from '../state.js';
import { paletteOf } from '../data/chain-rewards.js';
import { CUTS, chestText, playerUniform, reserveUniform } from '../data/uniforms.js';
import { fittingView, kitThumbnail } from './kit-preview.js';
import { guideButton } from './kit-guide.js';
import { SPECIAL_KITS, collectKits, kitProgress } from '../data/kit-collection.js';

const fields = [
  ['cut', '版型', CUTS],
  ['neck', '领口', [['', '随版型'], ['round', '圆领'], ['v', 'V 领'], ['split', '分叉领']]],
  ['print', '号码', [['', '随版型'], ['solid', '实心'], ['border', '描边'], ['shadow', '投影']]],
  ['pants', '裤长', [['', '随版型'], ['short', '复古短款'], ['regular', '常规'], ['long', '宽松长款']]],
  ['font', '号码字体', [['', '点阵'], ['college', '学院体'], ['slim', '窄体']]],
];
const colors = [['base','底色'], ['trim','滚边'], ['num','号码色'], ['shorts','裤色'],
  ['band','发带'], ['sleeve','护臂'], ['shoe','球鞋'], ['sock','球袜']];
const slots = ['homeKit','awayKit','reserveKit'];
const venues = ['主场','客场','备用'];

export function kitButton(run, onSave, view = {}) {
  const button = el('button.kit-open', { type: 'button', 'aria-haspopup': 'dialog' }, [kitIcon('edit'), '定制球衣']);
  button.onclick = () => openEditor(run, onSave, false, view);
  return button;
}

export function openEditor(run, onSave, showCollection = false, view = {}) {
  const palette = paletteOf(run);
  const { have, stored } = collectKits([run]);
  const progress = kitProgress(run);
  let trial = null;
  const draft = { ...run.team, homeKit: { ...run.team.homeKit } };
  if (draft.awayKit) draft.awayKit = { ...draft.awayKit };
  if (draft.reserveKit) draft.reserveKit = { ...draft.reserveKit };
  let slot = 0;
  const designs = Array.isArray(draft.designs) ? draft.designs.filter(d => d && typeof d.name === 'string' && d.kit && !d.kit.special).slice(0,6) : [];
  const outfit = (i = slot) => i === 2 ? reserveUniform(draft,palette) : playerUniform(draft,palette,i === 0);
  const dialog = el('dialog.kit-room.kit-studio', { 'aria-label': '定制球衣' });
  const top = el('div.kr-head');
  const cancel = el('button.kr-close', { text: '×', 'aria-label': '取消并关闭' });
  top.append(el('div.ks-mast',{},[el('small',{text:'EQUIPMENT DEPT.'}),el('h2', { text: '球衣工作室' })]), guideButton(), cancel);
  const body = el('div.kr-body');
  const stage = el('div.kr-stage');
  const model = el('div.kr-model');
  const caption = el('b.kr-caption');
  const draftView = { ...view };
  const fitting = fittingView(model, draftView, run.roster);
  const look=el('strong.ks-look'), issue=el('small.ks-issue'), bars=el('i.ks-swatch',{ 'aria-hidden':'true' });
  const poster=el('div.ks-poster',{},[
    el('div.ks-poster-art',{ 'aria-hidden':'true', text:draft.abbr || '' }),
    el('div.ks-poster-copy',{},[issue,look,caption,bars]),
    model, el('span.ks-poster-team',{text:(draft.cityEn||'').toUpperCase()+' / '+(draft.abbr||'')})
  ]);
  stage.append(poster, fitting.bar);
  if (run.roster?.length) stage.append(fitting.player);
  const panel = el('div.kr-panel');
  const tabs = el('div.kr-tabs', { role: 'group', 'aria-label': '选择球衣' });
  stage.prepend(tabs);
  const venueButtons = venues.map((label, i) => {
    const btn = el('button', { text: label });
    btn.onclick = () => {
      slot = i;
      trial = null;
      refresh();
    };
    tabs.append(btn);
    return btn;
  });
  const paletteRow = el('div.kr-colors');
  const gear = el('div.kr-colors.kr-gear');
  const pickers = colors.map(([key, label],i) => {
    const input = el('input', { type: 'color', 'aria-label': label });
    const accessory = i >= 4;
    input.oninput = () => {
      if (accessory) draftView.detail = draftView.back = false;
      change(key, input.value);
    };
    (accessory ? gear : paletteRow).append(el('label', {}, [input, el('i'), el('span', { text: label })]));
    return input;
  });
  const inputs = el('div.kr-fields');
  const lettering = el('div.kr-fields');
  const chest = el('input', { type:'text', maxlength:10, placeholder:'默认队名缩写', 'aria-label':'胸前文字' });
  chest.oninput = () => {
    draftView.back = false;
    change('chest',chestText(chest.value));
  };
  chest.onblur = () => { chest.value = chestText(chest.value); };
  lettering.append(el('label',{},[el('span',{text:'胸前文字'}),chest]));
  const selects = fields.map(([key, title, list]) => {
    // 版型本来就靠看；在列表里预览本队这套的效果，不改草稿或存档。
    const preview = key !== 'cut' ? null : option => {
      const kit = { ...(draft[slots[slot]] || draft.homeKit), special:null };
      return kitThumbnail(playerUniform({ ...draft, uniform:option.value, homeKit:kit }, palette), '23', 108);
    };
    const select = themeSelect('select', { 'aria-label': title }, [], preview);
    for (const [value, text] of list) select.append(el('option', { value, text }));
    select.onchange = () => change(key, select.value);
    (key === 'font' ? lettering : inputs).append(el('label', {}, [el('span', { text: title }), select]));
    return select;
  });
  const info = el('p.kr-info', { 'aria-live': 'polite' });
  const swap = el('button', { text: '对调底色和滚边' });
  const reset = el('button');
  const match = el('button');
  match.onclick = () => {
    if (draft.wearReserve) delete draft.wearReserve;
    else { edit(); draft.wearReserve = true; }
    refresh();
  };
  const tools = el('div.kr-tools', {}, [swap, reset]);
  const modes = el('div.kr-modes');
  const custom = el('button', { text: '自由定制' });
  const gallery = el('button', { text: '收藏 ' + have.size + '/' + SPECIAL_KITS.length });
  const details = el('button', { text:'字样与配饰' });
  const library = el('button',{ text:'设计库' });
  modes.append(custom,details,library,gallery);
  let mode = showCollection ? gallery : custom;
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
  const resetGear = el('button', { text:'恢复个人配饰' });
  const resetShorts = el('button', { text:'裤色跟随上衣' });
  resetShorts.onclick = () => change('shorts','');
  resetGear.onclick = () => {
    const design = edit();
    for (const [key] of colors.slice(4)) delete design[key];
    refresh();
  };
  const accessories = el('div.kr-extras',{},[lettering,gear,el('div.kr-tools',{},[resetShorts,resetGear])]);
  const name = el('input',{ type:'text', maxlength:12, placeholder:'给这套设计起名', 'aria-label':'设计名称' });
  const add = el('button',{ text:'存入设计库' });
  const saved = el('div.kr-designs');
  const book = el('div.kr-book',{},[el('div.kr-fields',{},[name,add]),saved]);
  add.onclick = () => {
    const title = name.value.trim();
    if (!title) { name.focus(); info.textContent = '先给设计起个名字。'; return; }
    if (designs.some(d=>d.name===title)) { info.textContent = '这个名字已经用过，换一个吧。'; return; }
    const u = outfit();
    if (u.special || designs.length >= 6) return;
    const kit = { ...(draft[slots[slot]] || draft.homeKit), cut:u.id, base:u.base, trim:u.trim, num:u.num };
    designs.unshift({ name:title, kit });
    draft.designs = designs;
    name.value = '';
    refresh();
  };
  function showDesigns(worn) {
    saved.replaceChildren();
    add.disabled = name.disabled = !!worn || designs.length >= 6;
    for (const design of designs) {
      const u = playerUniform({ ...draft, awayKit:design.kit },palette,false);
      const apply = el('button.kr-apply', { 'aria-label':'套用 '+design.name },[
        kitThumbnail(u,23,128), el('b',{ text:design.name }), el('span',{ text:'套用到'+venues[slot] }),
      ]);
      apply.onclick = () => {
        draft[slots[slot]] = { ...design.kit };
        if (!slot) draft.uniform = u.id;
        mode = custom;
        refresh();
      };
      const remove = el('button.kr-remove',{ text:'移除', 'aria-label':'移除 '+design.name });
      remove.onclick = () => {
        designs.splice(designs.indexOf(design),1);
        draft.designs = designs;
        refresh();
      };
      saved.append(el('div.kr-design',{},[apply,remove]));
    }
    info.textContent = (worn ? '特别版保存在收藏中，切回自定义后可新增设计。' :
      designs.length === 6 ? '设计库已满，移除一套后可新增。' : '本队已存 '+designs.length+'/6 套。输入名称存下当前款。') +
      '点「保存球衣」确认更改，取消可撤销。';
  }
  const wear = el('div.kr-tools.kr-wear',{},[match]);
  const foot = el('div.kr-foot');
  const discard = el('button.kr-discard', { text: '取消' });
  const save = el('button.btn.btn-primary', { text: '保存球衣' });
  foot.append(discard, save);
  panel.append(wear, modes, controls, accessories, book, shelf, restore, info);
  body.append(stage, panel);
  dialog.append(top, body, foot);
  document.body.append(dialog);

  function edit() {
    const key = slots[slot];
    if (!draft[key]) {
      const { id, base, trim } = playerUniform({ ...draft, homeKit: { ...draft.homeKit, special:null } }, palette);
      draft[key] = { ...draft.homeKit, cut: id, base, trim };
    }
    return draft[key];
  }
  function change(key, value) {
    const design = edit();
    delete design.special;
    if (key === 'cut' && !slot) draft.uniform = value;
    else if (value) design[key] = value;
    else delete design[key];
    refresh();
  }
  function refresh() {
    const current = outfit();
    const u = trial ? playerUniform({ ...draft, homeKit:{ special:trial.id } },palette) : current;
    const worn = SPECIAL_KITS.find(k => k.id === current.special);
    if (worn && mode !== library) mode = gallery;
    const chosen = trial || worn;
    const locked = trial && !have.has(trial.id);
    controls.hidden = mode !== custom;
    accessories.hidden = mode !== details;
    book.hidden = mode !== library;
    wear.hidden = slot !== 2 && !draft.wearReserve;
    match.disabled = !!locked;
    match.textContent = draft.wearReserve ? '比赛已启用备用款 · 恢复主客场' : '比赛改穿备用款';
    match.setAttribute('aria-pressed',String(!!draft.wearReserve));
    shelf.hidden = mode !== gallery;
    restore.hidden = mode !== gallery || !worn;
    custom.textContent = worn ? '换回自定义' : '自由定制';
    for (const button of modes.children) button.setAttribute('aria-pressed',String(mode === button));
    details.disabled = !!worn;
    items.forEach((btn,i) => {
      const key = SPECIAL_KITS[i].id;
      btn.setAttribute('aria-pressed',String(chosen?.id === key));
      btn.querySelector('small').textContent = worn?.id === key ? '已穿上' : have.has(key) ? '已解锁' : '未解锁';
    });
    save.disabled = !!locked;
    save.textContent = locked ? '仅供试穿' : trial ? '设为'+venues[slot]+'并保存' : '保存球衣';
    const design = draft[slots[slot]] || draft.homeKit;
    const linked = !draft[slots[slot || 1]];
    if (document.activeElement !== chest) chest.value = current.chest || '';
    resetShorts.disabled = !current.shorts;
    resetGear.disabled = !colors.slice(4).some(([key]) => current[key]);
    fitting.update(u);
    issue.textContent='KIT NO. 0'+(slot+1)+' / 03';
    look.textContent=venues[slot]+'战袍';
    caption.textContent=chosen?.name || CUTS.find(([id]) => id === u.id)[1];
    for (const [key,color] of [['--cloth-a',u.base],['--cloth-b',u.trim],['--cloth-c',u.num]]) bars.style.setProperty(key,color);
    venueButtons.forEach((btn,i) => {
      btn.setAttribute('aria-pressed', String(slot === i));
      const preview = trial && !locked && (slot === i || (!slot && !draft[slots[i]]));
      fitting.sample(btn, preview ? u : outfit(i));
    });
    pickers.forEach((input,i) => {
      const key = colors[i][0];
      const value = design[key] || u[key] || (key === 'shorts' ? u.base : key === 'sleeve' ? '#101628' : '#fff9e9');
      if (input.value !== value) input.value = value;
      input.nextElementSibling.style.backgroundColor = input.value;
      input.parentElement.classList.toggle('is-auto',i>=3 && !design[key]);
    });
    selects.forEach((select,i) => {
      const key = fields[i][0];
      select.value = key === 'cut' ? u.id : design[key] || '';
    });
    reset.textContent = !slot ? '恢复球队默认' : '跟随主场';
    reset.disabled = slot !== 0 && linked;
    const notices = [];
    if (mode === library) { showDesigns(worn); return; }
    if (mode === gallery) {
      if (chosen) {
        notices.push(chosen.goal + (locked ? '后解锁。' : ' · 已入柜。'));
        if (locked && chosen.id === 'trio') notices.push('本王朝最长连冠 ' + progress.streak + '/3。');
        if (locked && chosen.id === 'pine') notices.push('本王朝已完成 ' + progress.seasons + '/5 季。');
        if (locked && chosen.id === 'perfect') {
          const record = run.season?.record;
          notices.push('本季 ' + (record?.w || 0) + ' 胜 ' + (record?.l || 0) + ' 负。');
        }
        if (!locked && !slot && linked) notices.push('客场将跟随主场。');
      } else notices.push('点球衣试穿，查看解锁条件。收藏在本浏览器的各个存档间共享。');
      if (!stored) notices.push('浏览器存储不可用，新收藏暂未写入。');
      info.textContent = notices.join(' ');
      return;
    }
    if (mode === details) notices.push('胸字最多 10 个汉字、字母、数字、空格或短横线。虚线色块沿用球员原配饰。');
    else if (draft.wearReserve) notices.push('主客场比赛都穿备用款，阵容卡和退役球衣仍用主场款。');
    else if (slot === 2) notices.push('备用款单独保存。启用后主客场都穿备用款，直到恢复主客场。');
    else if (linked) notices.push('客场跟随主场。单独修改客场后，两套球衣分别保存。');
    else notices.push('主客场已分开，比赛时自动换装。');
    if (design.trim && design.trim !== u.trim) notices.push('滚边与底色太接近，已自动加深或提亮。');
    if (u.lowContrast) notices.push('号码与底色接近，已加描边，远景会用对比色。');
    info.textContent = notices.join(' ');
  }
  for (const tab of [gallery,details,library]) tab.onclick = () => { mode = tab; trial = null; refresh(); };
  restore.onclick = custom.onclick = () => {
    trial = null;
    mode = custom;
    if (outfit().special) delete edit().special;
    refresh();
  };
  swap.onclick = () => {
    const u = outfit();
    Object.assign(edit(), { base: u.trim, trim: u.base });
    refresh();
  };
  reset.onclick = () => {
    if (!slot) { draft.homeKit = {}; draft.uniform = 'wind'; }
    else delete draft[slots[slot]];
    if (slot === 2) delete draft.wearReserve;
    refresh();
  };
  save.onclick = () => {
    if (trial && !have.has(trial.id)) return;
    if (trial) edit().special = trial.id;
    const previous = run.team;
    run.team = draft;
    if (!saveState(run, { notify: false })) {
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
  refresh();
  dialog.showModal();
}
