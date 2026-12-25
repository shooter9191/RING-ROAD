import {rosterOriginals,loadRosterOriginal,restoreRosterOriginal} from '../state.js';
import { inExperimentSpace, inRescueSpace, inOfflineSpace, spaceName, spaceURL } from '../save-space.js';
// 多存档槽：查看、切换、删除；满槽开新局时也在这里选要覆盖的旧档。
import { isRescueScenario, isExpandedSeason } from '../sim/season-format.js';
import { el, modal, closeModal, toast } from './dom.js';
import {
  listSaveSlots, deleteSaveSlot, SAVE_SLOT_IDS, SAVE_SLOT_LIMIT,
  exportSaveData, parseSaveExport, importSaveData, exportUnsavedRun, exportHealthySlots, damagedSaveSummary, recoveryOriginalFiles, readRecoveryOriginal, legacySaveBranches, recoverLegacyBranch,
} from '../state.js';
import { runKind, runLabel } from '../data/challenges.js';
import { paletteOf } from '../data/chain-rewards.js';

const PHASES = {
  team: '建队', system: '选体系', draft: '选秀', lineup: '组建阵容', season: '常规赛',
  playoffs: '季后赛', bracket: '季后赛', result: '赛季结算', offseason: '休赛期', legacy: '王朝结算',
};
const KIND_LABEL = {
  standard: '标准局', challenge: '挑战链', casual: '娱乐局', daily: '每日挑战', weekly: '每周冲刺',
};

function download(data,name) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=el('a',{href:url,download:name});document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
}

function updatedText(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return '';
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}年`}`;
}

function slotInfo(entry, index) {
  const run = entry.run;
  const kind = runKind(run);
  const badge = isRescueScenario(run) ? '救火挑战档' : isExpandedSeason(run) ? '实验档' : KIND_LABEL[kind] || '存档';
  const variant = isExpandedSeason(run) ? (isRescueScenario(run) ? '救火经理 · 不上榜' : '15 场 · 不上榜') : kind === 'standard' ? '王朝主线'
    : kind === 'daily' || kind === 'weekly' ? String(run.period?.key || '')
      : runLabel(run);
  const rec = run.season?.record;
  const record = rec && (rec.w > 0 || rec.l > 0) ? ` · ${rec.w}胜${rec.l}负` : '';
  const season = `第 ${Math.max(1, Number(run.seasonNo) || 1)} 季 · ${PHASES[run.phase] || '建队'}${record}`;
  const base = `${run.team?.city || ''}${run.team?.name || ''}` || '无名球队';
  const abbr = String(run.team?.abbr || base.slice(0, 3)).slice(0, 3).toUpperCase();
  let palette = { primary: '#f2b23c', secondary: '#13262c' };
  try { palette = paletteOf(run) || palette; } catch (e) { /* 旧档配色不清楚也能用默认金 */ }
  return { id: entry.id, revision: entry.run.saveRevision, index, active: entry.active, updated: updatedText(entry.updatedAt), badge, variant, season, base, abbr, palette };
}

function crest(info) {
  const crest = el('span', { class: 'slot-crest', 'aria-hidden': 'true', text: info.abbr });
  crest.style.setProperty('--slot-primary', info.palette.primary || '#f2b23c');
  crest.style.setProperty('--slot-secondary', info.palette.secondary || '#13262c');
  return crest;
}

function emptyCard(id, index) {
  const card = el('article.save-slot.is-empty');
  card.append(
    el('div.slot-top', {}, [
      el('span.slot-no', { text: String(index + 1).padStart(2, '0') }),
      el('span.slot-empty-tag', { text: '空存档' }),
    ]),
    el('div.slot-empty-mark', { 'aria-hidden': 'true', text: '+' }),
    el('p.slot-empty-text', { text: inExperimentSpace() ? `槽位 ${index + 1} 空闲，可从旧实验备份恢复。` : `槽位 ${index + 1} 空闲，下一局新游戏会自动存到这里。` }),
  );
  card.dataset.slotId = id;
  return card;
}

/**
 * mode='manage'：管理/继续已有存档。
 * mode='replace'：六格全满时，为新局选择要被替换的槽。
 */
export function openSaveSlots(opts = {}) {
  const { mode = 'manage', onResume, onReplace, onChanged } = opts;
  const replaceMode = mode === 'replace';
  const body = el('div.save-dialog');

  const askDelete = (info) => {
    const remaining = listSaveSlots().filter((e) => e.id !== info.id).length;
    const note = info.active
      ? (remaining ? `这是当前存档。删除后会自动切到最近保存的另一档（还剩 ${remaining} 个）。` : (inExperimentSpace() ? '这是当前唯一的实验存档。删除后可从旧备份恢复，或返回标准模式。' : '这是当前唯一的存档。删除后需要从标题页重新开一局。'))
      : '删除后不能恢复。其他槽位不受影响。';
    modal({
      title: '删除这个存档？',
      body: el('p', { text: `「${info.base}」${info.variant ? ` · ${info.variant}` : ''}，${info.season}。${note}` }),
      actions: [
        { label: '先留着', onClick: () => setTimeout(() => openSaveSlots(opts), 0) },
        {
          label: '确认删除', kind: 'btn-outline saves-danger',
          onClick: () => {
            const ok = deleteSaveSlot(info.id, info.revision);
            if (ok) { toast('存档已删除'); onChanged?.(); } else toast('删除没有保存，请检查浏览器存储', 'bad');
            setTimeout(() => openSaveSlots(opts), 0);
          },
        },
      ],
    });
  };

  const doExport = () => {
    let data;
    try { data = exportSaveData(); }
    catch { toast('无法读取现有存档，导出已取消', 'bad'); return; }
    const occupied = data.slots.filter((s) => s.run).length;
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const name = `ring-road-${data.seasonFormat === 'rescue15' ? 'rescue-manager' : data.seasonFormat === 'expanded15' ? '15-game-experiment' : 'saves'}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
    download(data,name);
    if (data.incompleteShelf) { toast('完好存档已导出，链上陈列柜未能完整读取。请保留原设备数据。', 'bad'); return; }
    toast(data.seasonFormat === 'rescue15' ? '已导出救火挑战备份，请在救火经理挑战中恢复。' : data.seasonFormat === 'expanded15' ? '已导出实验备份，仅支持在历史实验档案中恢复。' : `已导出 ${occupied} 个存档和 ${data.kits.length} 条球衣收藏${data.chain ? '，含链上陈列柜' : ''}`);
  };

  const askImport = (parsed) => {
    const scope = parsed.experimental || inOfflineSpace() ? '只处理当前'+spaceName()+'区。'+(parsed.skippedOtherSpace ? '另一区的 '+parsed.skippedOtherSpace+' 个存档不导入，不会被覆盖；保留原文件，可切换区域后单独导入。' : '另一区的存档不会改变。') : '';
    const when = scope + (parsed.incompleteShelf ? '这份备份未能完整读取链上陈列柜。' : '') + (parsed.exportedAt ? `文件导出于 ${parsed.exportedAt.slice(0, 10)}。` : '');
    modal({
      title: parsed.rescue?'只救援这些槽位？':'导入存档？',
      body: el('p', {
        text: parsed.rescue
          ? when+'将从备份恢复：'+parsed.targets.map(x=>'备份 '+x.from+' → 本机 '+x.to).join('，')+'。本机完好槽（'+(parsed.protected.join('、')||'无')+'）不会被覆盖。只恢复这些进度，不更改收藏；被替换的损坏原件会在本机保留。'
          : `${when}文件里有 ${parsed.imported} 个存档。导入会整体替换当前${spaceName()}区全部 ${SAVE_SLOT_LIMIT} 个槽位`
          + (parsed.overwritten ? `，现在的 ${parsed.overwritten} 个存档会被覆盖或清空，` : '，')
          + '确认后不能撤销。正式区的球衣和链上陈列柜会与本机已获收藏合并。建议先导出当前存档。',
      }),
      actions: [
        { label: '先不导入', onClick: () => setTimeout(() => openSaveSlots(opts), 0) },
        {
          label: parsed.rescue?'确认救援':'确认导入', kind: 'btn-outline saves-danger',
          onClick: () => {
            const res = importSaveData(parsed.payload);
            if (res.ok) { toast(`已导入 ${res.imported} 个存档`); onChanged?.(); }
            else toast(res.error || '导入失败，现有存档没有动', 'bad');
            setTimeout(() => openSaveSlots(opts), 0);
          },
        },
      ],
    });
  };

  const pickImportFile = () => {
    const input = el('input', { type: 'file', accept: '.json,application/json', class: 'saves-file-input', 'aria-hidden': 'true', tabindex: '-1' });
    input.onchange = async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      let text;
      try { text = await file.text(); } catch (e) { toast('读不到这个文件，现有存档没有动', 'bad'); return; }
      const parsed = parseSaveExport(text);
      if (!parsed.ok) { toast(parsed.error, 'bad'); return; }
      askImport(parsed);
    };
    document.body.append(input);
    input.click();
  };

  const originalDownloads=()=>{
    const group=el('div.saves-transfer');
    for(const {key,season,team} of rosterOriginals()){
      const dl=el('button.slot-btn.saves-transfer-btn',{type:'button',text:team+' · S'+season+' 迁移前备份'});
      dl.onclick=()=>{const r=loadRosterOriginal(key);if(r)download(exportUnsavedRun(r),'ring-road-before-official.json');};
      const restore=el('button.slot-btn.saves-transfer-btn',{type:'button',text:'还原到空槽（保留当前进度）'});
      restore.onclick=()=>{const ok=restoreRosterOriginal(key);toast(ok?'迁移前原档已另存到空槽':'未能还原，请检查是否有空槽及剩余空间',ok?'good':'bad');paint();};
      group.append(dl,restore);
    }
    for(const [i,key] of recoveryOriginalFiles().entries()){
      const keep=el('button.slot-btn.saves-transfer-btn',{type:'button',text:i?'下载较早救援原件 '+(i+1):'下载上次救援的损坏原件'});
      keep.onclick=()=>{const raw=readRecoveryOriginal(key);if(raw)download(raw,'ring-road-damaged-original.json');};group.append(keep);
    }
    return group;
  };
  const experimentArchiveLink = () => {
    if (replaceMode || inOfflineSpace()) return null;
    const link = el('button.slot-btn.saves-transfer-btn', { type:'button', text:'历史实验档案', title:'继续或恢复旧实验存档；不新建、不上正式榜' });
    link.onclick = () => location.assign(spaceURL(true));
    return el('div.saves-transfer',{},[link]);
  };
  const paint = () => {
    let entries;
    try { entries = listSaveSlots({ strict: true }); }
    catch {
      const info=damagedSaveSummary();
      body.replaceChildren(el('p',{text:info?(info.unknownLegacy?'旧版目录损坏，原件仍保留。':'发现损坏槽：'+info.damaged.join('、')+'。')+' 完好槽：'+(info.healthy.join('、')||'无')+'。可以从备份只恢复损坏或空槽，不会覆盖完好档。':'无法安全读取目录。请检查浏览器存储权限；现有档未修改。'}));
      if(info&&!replaceMode){
        const box=el('div.saves-transfer'),restore=el('button.slot-btn.saves-transfer-btn',{text:'从备份救援',type:'button'});restore.onclick=pickImportFile;box.append(restore);
        if(info.healthy.length){const keep=el('button.slot-btn.saves-transfer-btn',{text:'导出完好槽（不含坏档）',type:'button'});keep.onclick=()=>{try{download(exportHealthySlots(),'ring-road-healthy-only.json');}catch{toast('读取已变化，请刷新存档窗口','bad');}};box.append(keep);}
        body.append(box,originalDownloads());
      }
      const historyLink=experimentArchiveLink();if(historyLink)body.append(historyLink);
      return;
    }
    const byId = new Map(entries.map((e) => [e.id, e]));
    body.replaceChildren();
    const summary = el('div.saves-summary');
    summary.append(
      el('p.saves-lead', { text: replaceMode
        ? '六个存档位都满了。选一档让给这局新游戏；没被选中的存档原样保留。'
        : inRescueSpace() ? '这六格专属于救火经理挑战，不占主游戏或15场实验存档。' : inExperimentSpace() ? '这六格保留历史实验存档。可继续、删除或从备份恢复；不再新建实验，正式存档不变。' : '标准局、娱乐局、挑战链、每日/每周挑战各有自己的进度。每一档都能随时回来继续，不会互相覆盖。' }),
      el('span.saves-count', { text: `${entries.length} / ${SAVE_SLOT_LIMIT} 已使用` }),
    );
    body.append(summary);
    const grid = el('div.save-grid');
    SAVE_SLOT_IDS.forEach((id, index) => {
      const entry = byId.get(id);
      if (!entry) { grid.append(emptyCard(id, index)); return; }
      const info = slotInfo(entry, index);
      const card = el('article.save-slot.is-occupied' + (info.active ? '.is-active' : '') + (replaceMode ? '.is-replace' : ''));
      card.dataset.slotId = id;
      const top = el('div.slot-top', {}, [
        el('span.slot-no', { text: String(index + 1).padStart(2, '0') }),
        el('span.slot-kind', { text: info.badge }),
        info.active ? el('span.slot-current', { text: '当前存档' }) : null,
      ]);
      const team = el('div.slot-team', {}, [
        crest(info),
        el('div.slot-team-text', {}, [
          el('h4', { text: info.base }),
          el('p.slot-mode', { text: info.variant || info.badge }),
          el('p.slot-season', { text: info.season }),
        ]),
      ]);
      const foot = el('div.slot-foot', {}, [
        el('span.slot-updated', { text: info.updated ? `更新于 ${info.updated}` : '尚未记录时间' }),
      ]);
      const actions = el('div.slot-actions');
      if (replaceMode) {
        const pick = el('button', { type: 'button', class: 'slot-btn slot-btn-danger', text: '覆盖此档并开局' });
        pick.onclick = () => {
          try {
            if (listSaveSlots({ strict: true }).find(e => e.id === info.id)?.run.saveRevision !== info.revision) {
              toast('这个存档已在其他标签更新，请重新选择', 'bad');
              paint();
              return;
            }
          } catch { toast('无法读取存档，未进行覆盖', 'bad'); return; }
          const ok = onReplace?.(info.id, info);
          if (ok !== false) closeModal();
        };
        actions.append(pick);
      } else {
        const go = el('button', { type: 'button', class: 'slot-btn slot-btn-primary', text: info.active ? '继续这局' : '切换并继续' });
        go.onclick = () => {
          if (!onResume) return;
          closeModal();
          onResume(info.id);
        };
        const del = el('button', { type: 'button', class: 'slot-btn slot-btn-quiet', text: '删除', 'aria-label': `删除 ${info.base} 的存档` });
        del.onclick = () => askDelete(info);
        actions.append(go, del);
      }
      card.append(top, team, foot, actions);
      grid.append(card);
    });
    body.append(grid);
    if (!replaceMode) {
      const exportBtn = el('button', { type: 'button', class: 'slot-btn saves-transfer-btn', text: '导出存档' });
      exportBtn.onclick = doExport;
      const importBtn = el('button', { type: 'button', class: 'slot-btn saves-transfer-btn', text: '导入存档' });
      importBtn.onclick = pickImportFile;
      body.append(el('div.saves-transfer', {}, [exportBtn, importBtn]),originalDownloads());
      const historyLink=experimentArchiveLink();if(historyLink)body.append(historyLink);
      for(const fork of legacySaveBranches()){
        body.append(el('p.saves-footnote',{text:'旧标签也更新了槽位 '+fork.id.slice(1)+' 的「'+(fork.run.team?.name||'球队')+'」。两份进度都留着，不会自动覆盖。'}));
        const recover=el('button.slot-btn.saves-transfer-btn',{type:'button',text:'另存旧进度到空槽',disabled:entries.length>=SAVE_SLOT_LIMIT});
        recover.onclick=()=>{if(recoverLegacyBranch(fork.id,fork.revision)){toast('旧进度已另存，新版原档没动');onChanged?.();}else toast('进度已改变或没有空槽，请重新查看', 'bad');paint();};
        const keep=el('button.slot-btn.saves-transfer-btn',{type:'button',text:'下载旧进度备份'});
        keep.onclick=()=>{const latest=legacySaveBranches().find(e=>e.id===fork.id&&e.revision===fork.revision);
          if(!latest){toast('旧标签已更新，请重新查看','bad');paint();return;}
          download(exportUnsavedRun(latest.run),'ring-road-old-'+fork.id+'.json');};
        body.append(el('div.saves-transfer',{},[recover,keep]));
      }
      body.append(el('p.saves-footnote', { text: inRescueSpace() ? '仅备份救火挑战的六个槽，不包含其他区域或全局收藏。换设备前先导出。' : inExperimentSpace() ? '仅备份历史实验的六个槽，不包含正式存档或全局收藏。换设备前先导出。' : '每次行动都会自动保存。当前存档左上角标有金印。导出会打包全部 6 个槽、球衣设计、历史款星标和特别版解锁记录；正式备份还包含链上陈列柜。换手机或清缓存前先导出备份。' }));
    }
  };

  paint();
  const dialog = modal({
    title: replaceMode ? '选择要覆盖的存档' : (inRescueSpace() ? '我的救火挑战存档' : inExperimentSpace() ? '历史实验档案' : '我的存档'),
    body, wide: true,
    actions: [{ label: replaceMode ? '取消' : '回到标题' }],
    onClose: () => opts.onClose?.(),
  });
  if (dialog.box) dialog.box.classList.add('save-modal-box');
  dialog.box?.querySelector('.slot-btn-primary,.slot-btn-danger')?.focus({ preventScroll: true });
  return dialog;
}
