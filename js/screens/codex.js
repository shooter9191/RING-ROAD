// 球员图鉴：202 张卡全貌，按位置 / 年代筛。看得到谁强、谁有标签、谁已经被你带过。
import { el } from '../ui/dom.js';
import { inOfflineSpace } from '../save-space.js';
import { isExpandedSeason } from '../sim/season-format.js';
import { signatureLesson } from '../ui/signature-lesson.js';
import { editionComparison } from '../ui/edition-compare.js';
import { editionKits } from '../data/edition-kits.js';
import { jerseyName, kitPreview } from '../ui/kit-preview.js';
import { appBar, sectionTitle } from '../ui/chrome.js';
import { PERSON_EDITIONS, editionsOf, personIdOf, editionShort, editionStatLine, archiveEditionLabel, archiveEra, archiveProse } from '../data/player-editions.js';
import { playerFace } from '../ui/photo.js';
import { PLAYER_PHOTOS } from '../data/player-photos.js';
import { overallOf, posLabel, positionsOf } from '../sim/ratings.js';
import { loadDex, frameOf, FRAME_LABEL } from '../ui/dex.js';
import { personalityOf } from '../data/personalities.js';
import { createPlayerStage } from '../ui/court-pixel.js';
import { lookOf } from '../data/player-looks.js';
import { loadChain, chainUsedPlayers, CHAIN_REWARDS } from '../data/chain-rewards.js';
import { attackRoleOf } from '../sim/roles.js';
import { kitGallery } from '../ui/kit-guide.js';

const ERA_LABEL = {
  '1950s': '50 年代', '1960s': '60 年代', '1970s': '70 年代', '1980s': '80 年代', '1990s': '90 年代',
  '2000s': '00 年代', '2010s': '10 年代', '2020s': '20 年代', rookie: '新秀', fa: '老将', walkon: '落选秀',
};
const POS5 = ['PG', 'SG', 'SF', 'PF', 'C'];
const observers = new WeakMap();
const nameKey = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[\s·•.‘’'’‐‑–—-]+/gu, '');

export function render(host, app, { from, origin, view } = {}) {
  observers.get(host)?.disconnect();
  host.innerHTML = '';
  const run = app.state;
  const dex = loadDex();
  // 本局还没算进图鉴的人（开局八人已经在 seedContracts 记过了）
  const rosterIds = new Set((run?.roster || []).map((p) => p.id));
  const count = (id) => Number(dex[id] || 0);
  const chainUse = chainUsedPlayers(loadChain());

  const wrap = el('div.codex');
  const players = el('button', { type:'button', text:'球员图鉴', 'aria-pressed':'true' });
  const kits = el('button', { type:'button', text:'球衣图鉴', 'aria-pressed':'false' });
  const tabs = el('div.cx-tabs', { role:'group', 'aria-label':'切换图鉴' }, [players,kits]);
  wrap.append(tabs);
  const head = el('div.cx-head');
  head.append(el('h1', { text: '传奇收藏' }));
  const persons = Object.values(PERSON_EDITIONS).map((list) => list[0]);
  const lit0 = persons.filter((p) => editionsOf(p.personId).some((v) => count(v.id) > 0)).length;
  head.append(el('p.sub', {
    text: `已点亮 ${lit0} / ${persons.length} 人 · 链上战将 ${Object.keys(chainUse).length} 人`,
  }));
  const prog = el('div.cx-prog');
  const progBar = el('i');
  progBar.style.width = `${Math.round((lit0 / persons.length) * 100)}%`;
  prog.append(progBar);
  head.append(prog);

  // 框的规则
  const legend = el('div.cx-legend');
  legend.append(el('span.frame-bronze', { text: '铜框 ×1' }));
  legend.append(el('span.frame-silver', { text: '银框 ×3' }));
  legend.append(el('span.frame-gold', { text: '金框 ×10' }));
  legend.append(el('em', { text: '入队点亮，同一存档只计一次' }));
  legend.append(el('em.cx-chain-legend', { text: '链环标 = 在挑战链通关阵容里用过' }));
  head.append(legend);
  wrap.append(head);

  // 搜索与排序只对本人的各时期做一次索引。每次进入图鉴仍重新读取本档收集状态。
  const catalog = persons.map(p => {
    const versions = editionsOf(p.personId);
    return {
      p, versions, positions: positionsOf(p), eras: new Set(versions.map(archiveEra).filter(Boolean)),
      names: [nameKey(p.cn), nameKey(p.en)], best: Math.max(...versions.map(v => overallOf(v.r))),
    };
  }).sort((a, b) => b.best - a.best);
  const state = { pos: 'ALL', era: 'ALL', query: '' };
  const chips = el('div.cx-chips');
  const list = el('div.cx-grid');
  const counter = el('span.cx-count', { role: 'status', 'aria-live': 'polite' });
  const search = el('input.cx-search-input', {
    type: 'search', 'aria-label': '搜索球员姓名', placeholder: '中文或英文姓名', autocomplete: 'off',
  });
  const clear = el('button.cx-search-clear', { type: 'button', text: '清空', disabled: true, 'aria-label': '清空姓名搜索' });
  const searchBox = el('div.cx-search', {}, [search, clear]);
  const empty = el('p.cx-empty', { text: '没有符合条件的球员。试试改姓名、位置或年代。' });
  const cards = new Map();
  const pending = new WeakMap();
  let rows = [];
  // 保留所有匹配者的真实可聚焦卡片；只在卡片接近视口时创建头像、球衣及标签。
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) fill(entry.target);
  }, { rootMargin: '500px 0px' }) : null;
  if (observer) observers.set(host, observer);
  function fill(card) {
    const p = pending.get(card);
    if (!p) return;
    pending.delete(card);
    observer?.unobserve(card);
    card.classList.remove('is-pending');
    card.replaceChildren();
    fillCard(card, p);
  }

  function fillCard(card, p) {
    const versions = editionsOf(p.personId);
    const personN = versions.reduce((sum, v) => sum + count(v.id), 0);
    const ovr = Math.round(overallOf(p.r));
    const n = personN;
    const frame = frameOf(n);
    const lit = n > 0;
    card.classList.add(lit ? 'is-lit' : 'is-dark');
    if (frame) card.classList.add('frame-' + frame);
    const inTeam = versions.some((v) => rosterIds.has(v.id));
    if (inTeam) card.classList.add('in-team');
    const top = el('div.cx-top');
    const outfit = editionKits(p);
    const uniform = outfit.options[outfit.initial].kit;
    top.append(el('span.cx-num', { text: '#' + outfit.number }));
    top.append(el('span.cx-pos', { text: posLabel(p) }));
    top.append(el('b.cx-ovr' + (ovr >= 90 ? '.elite' : ovr >= 84 ? '.star' : ''), { text: String(ovr) }));
    const portrait = playerFace(p, { cls:'collection-face', num:false, uniform, number:outfit.number });
    card.append(top, portrait);
    card.append(el('b.cx-name', { text: p.cn }));
    const history = editionStatLine(p);
    card.append(el('span.cx-era', { text: [ERA_LABEL[archiveEra(p)] || '年代未核实', history.season, history.teams?.join(' / ')].filter(Boolean).join(' · ') }));
    if (versions.length > 1) {
      const eds = el('div.cx-editions');
      for (const v of versions) {
        eds.append(el('span.cx-edition' + (editionShort(v) ? '' : '.is-base') + (count(v.id) > 0 ? '.is-lit' : ''), {
          text: archiveEditionLabel(v),
        }));
      }
      card.append(eds);
    }
    if (p.traits && p.traits.length) {
      const tags = el('div.cx-tags');
      for (const t of p.traits.slice(0, 3)) tags.append(el('span', { text: t }));
      card.append(tags);
    }
    if (lit) {
      const tag = inTeam ? `${FRAME_LABEL[frame]} ×${n} · 在你队里` : `${FRAME_LABEL[frame]} ×${n}`;
      card.append(el('span.cx-badge.on', { text: tag }));
    } else card.append(el('span.cx-badge', { text: '未点亮' }));
    const chainStages = [...new Set(versions.flatMap((v) => chainUse[v.id] || []))];
    if (chainStages.length) {
      const mark = el('span.cx-chain-mark', { title: chainStages.map((id) => CHAIN_REWARDS[id].stageName).join(' / ') });
      mark.append(el('b', { text: '链' }), ...chainStages.map((id) => el('em', { text: CHAIN_REWARDS[id].numeral })));
      card.append(mark);
    }
  }

  function cardFor(p, idx) {
    let card = cards.get(p.id);
    if (!card) {
      card = el('div.cx-card.is-pending', { role: 'button', tabindex: 0 });
      card.dataset.playerId = personIdOf(p);
      card.dataset.editionId = p.id;
      const n = editionsOf(p.personId).length;
      card.setAttribute('aria-label', p.cn + ' 球员详情' + (n > 1 ? '（' + n + ' 个时期版本）' : ''));
      card.append(el('b.cx-name', { text: p.cn }));
      cards.set(p.id, card);
      pending.set(card, p);
      card.onfocus = () => fill(card);
      const open = () => {
        const index = rows.indexOf(p);
        if (index < 0) return;
        openPlayer(rows, index, count, rosterIds, team => {
          switchView(true, team);
          kits.focus({ preventScroll: true });
          tabs.scrollIntoView({ block: 'start' });
        }, card, state.era !== 'ALL', !inOfflineSpace() && !isExpandedSeason(run));
      };
      card.onclick = open;
      card.onkeydown = e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      };
      observer?.observe(card);
    }
    if (idx < 8 || !observer) fill(card);
    return card;
  }

  function draw() {
    const key = nameKey(state.query);
    rows = catalog.filter(x =>
      (state.pos === 'ALL' || x.positions.includes(state.pos))
      && (state.era === 'ALL' || x.eras.has(state.era))
      && (!key || x.names.some(n => n.includes(key)))
    ).map(x => state.era === 'ALL' ? x.p : x.versions.find(v => archiveEra(v) === state.era));
    counter.textContent = rows.length + ' 人';
    // 复用原卡，保留已加载的头像；详情的前后顺序始终取本次匹配集。
    list.replaceChildren(...(rows.length ? rows.map(cardFor) : [empty]));
  }

  function applyQuery() {
    const query = search.value;
    if (query === state.query) return;
    state.query = query;
    clear.disabled = !query;
    draw();
  }
  search.oninput = e => { if (!e.isComposing) applyQuery(); };
  search.oncompositionend = applyQuery;
  clear.onclick = () => { search.value = ''; applyQuery(); search.focus({ preventScroll: true }); };

  function chip(text, on, onClick) {
    const b = el('button.cx-chip' + (on ? '.is-on' : ''), { text });
    b.setAttribute('aria-pressed', String(on));
    b.onclick = onClick;
    return b;
  }

  // 位置筛选
  const posRow = el('div.cx-row');
  posRow.append(el('span.cx-label', { text: '位置' }));
  for (const p of ['ALL', ...POS5]) {
    posRow.append(chip(p === 'ALL' ? '全部' : p, state.pos === p, () => { state.pos = p; repaint(); }));
  }
  // 年代筛选
  const eraRow = el('div.cx-row');
  eraRow.append(el('span.cx-label', { text: '年代' }));
  const eras = [['ALL', '全部'], ...Object.entries(ERA_LABEL).filter(([k]) => k.endsWith('s'))];
  for (const [k, label] of eras) {
    eraRow.append(chip(label, state.era === k, () => { state.era = k; repaint(); }));
  }
  chips.append(searchBox, posRow, eraRow, el('small.cx-era-rule', { text: '按赛季开始年份划分；未核实赛季不归入具体年代。' }));
  chips.append(el('div.cx-meta', {}, [counter]));

  function repaint() {
    chips.querySelectorAll('.cx-row').forEach((row) => {
      row.querySelectorAll('.cx-chip').forEach((c, i) => {
        const isPos = row === posRow;
        const val = isPos ? (i === 0 ? 'ALL' : POS5[i - 1]) : eras[i][0];
        const on = (isPos ? state.pos : state.era) === val;
        c.classList.toggle('is-on', on);
        c.setAttribute('aria-pressed', String(on));
      });
    });
    draw();
  }

  wrap.append(chips, list);
  // 两个视图各自保留筛选结果。第一次看球衣时才绘制缩略图。
  let gallery;
  function switchView(showKits, team) {
    players.setAttribute('aria-pressed', String(!showKits));
    kits.setAttribute('aria-pressed', String(showKits));
    if (showKits && (!gallery || team !== undefined)) {
      gallery?.remove();
      gallery = kitGallery(team,run);
    }
    if (showKits) {
      head.remove();
      chips.remove();
      list.remove();
      wrap.append(gallery);
    } else {
      gallery?.remove();
      if (!list.childElementCount) draw();
      wrap.append(head,chips,list);
    }
  }
  players.onclick = () => switchView(false);
  kits.onclick = () => switchView(true);
  if (run && !from) {
    host.append(appBar(run, {
      step: '图鉴',
      onExit: () => app.go('season'),
      exit: { label: '回赛季', title: '离开图鉴？', body: '<p>随时可以在标题页再打开。</p>', confirm: '离开', cancel: '继续看' },
    }));
  } else {
    const bar = el('div.cx-topbar');
    const back = el('button.btn.btn-ghost.btn-sm', { text: from === 'chain' ? '← 回陈列柜' : '← 回标题' });
    back.onclick = () => app.go(from || 'title', origin);
    bar.append(back);
    bar.append(el('span', { text: '图鉴' }));
    host.append(bar);
  }
  host.append(wrap);
  if (view === 'kits') switchView(true);
  else draw();
}

/* =========================================================
   球员详情：全屏档案页。点图鉴卡片打开，方向键 / 按钮切换。
   ========================================================= */

const RATING_LABELS = [
  ['off', '进攻'], ['def', '防守'], ['play', '组织'],
  ['reb', '篮板'], ['phys', '身体'], ['clutch', '关键'],
];

const STAT_LABELS = [
  ['ppg', '得分'], ['rpg', '篮板'], ['apg', '助攻'], ['spg', '抢断'], ['bpg', '盖帽'],
];


function fmtStat(v) {
  return Number.isFinite(v) ? String(v) : '—';
}

function openPlayer(rows, index, count, rosterIds, showKits, opener, filteredEra = false, allowLesson = false) {
  if (document.querySelector('.pd-overlay')) return;
  let i = index;
  let vi = -1;
  let currentPerson = '';
  let stageApi = null;
  let lesson = null;
  const overlay = el('div.pd-overlay');
  const panel = el('div.pd-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  overlay.append(panel);
  document.body.append(overlay);
  document.body.classList.add('pd-open');

  const lastFocus = opener || document.activeElement;

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Tab') {
      const controls = [...panel.querySelectorAll('button:not(:disabled),select,summary,a[href]')].filter(n => n.tabIndex >= 0 && n.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    if (e.target.closest?.('.pd-compare')) return; // 原生选择器方向键不能翻到别的球员。
    const eraTabs = e.target.closest?.('.pd-era-tabs');
    if (eraTabs) {
      e.preventDefault();
      const n = eraTabs.children.length;
      vi = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (vi + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
      paint('.pd-era-tab.is-on');
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault(); go(e.key === 'ArrowRight' ? 1 : -1);
    }
  };

  const close = () => {
    lesson?.dispose(); lesson=null;
    if (stageApi) { stageApi.destroy(); stageApi = null; }
    overlay.remove();
    document.body.classList.remove('pd-open');
    document.removeEventListener('keydown', onKey);
    if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true });
  };

  const go = (delta) => {
    if (rows.length < 2) return;
    i = (i + delta + rows.length) % rows.length;
    vi = -1;
    paint(delta < 0 ? '.pd-prev' : '.pd-next');
    panel.scrollTop = 0;
  };

  function paint(focus = '.pd-close') {
    lesson?.dispose(); lesson=null;
    if (stageApi) { stageApi.destroy(); stageApi = null; }
    const row = rows[i];
    const versions = editionsOf(personIdOf(row));
    if (currentPerson !== personIdOf(row)) {
      currentPerson = personIdOf(row);
      // 默认选中队里已有的版本，否则选基础/经典版本。
      vi = Math.max(0, versions.findIndex(v => filteredEra ? v.id === row.id : rosterIds.has(v.id)));
    }
    if (vi < 0 || vi >= versions.length) vi = 0;
    const p = versions[vi];
    const statLine = editionStatLine(p);
    const personN = versions.reduce((sum, v) => sum + count(v.id), 0);
    const n = personN;
    const chainStages = [...new Set(versions.flatMap((v) => chainUsedPlayers(loadChain())[v.id] || []))];
    const frame = frameOf(n);
    const lit = n > 0;
    const outfit = editionKits(p);
    panel.style.setProperty('--pd-team', outfit.primary);
    panel.setAttribute('aria-label', `${p.cn} 球员详情`);

    panel.innerHTML = '';

    const hero = el('div.pd-hero');
    hero.append(el('div.pd-num', { text: String(outfit.number).padStart(2, '0') }));
    const photo = PLAYER_PHOTOS[p.id] || PLAYER_PHOTOS[personIdOf(p)];
    const display = el('div.pd-display');
    const preview = el('button.pd-kit-preview', { type:'button' });
    let back = false;
    function showSide(kit) {
      const name = jerseyName(p);
      preview.replaceChildren(kitPreview(kit,false,'wing',true,outfit.number,440,back && name),
        el('span',{text:back ? '看正面' : '看背面'}));
      preview.setAttribute('aria-label',(back ? name+' · 看正面' : '看背面')+' · '+outfit.number+' 号');
      preview.onclick = () => { back = !back; showSide(kit); };
    }
    if (photo) {
      const img = el('img', { src:photo, alt:p.cn + ' 球员照片' });
      const portrait = el('div.pd-portrait',{},[img]);
      img.onerror = () => portrait.remove();
      display.append(portrait);
    }
    display.append(preview);
    hero.append(display);
    hero.append(el('div.pd-veil'));

    const copy = el('div.pd-copy');
    copy.append(el('p.pd-eyebrow', {
      html: `<i></i>PLAYER FILE · ${ERA_LABEL[archiveEra(p)] || '年代未核实'}`,
    }));
    if (versions.length > 1) {
      const tabs = el('div.pd-era-tabs', { role: 'tablist', 'aria-label': `${p.cn} 时期版本` });
      versions.forEach((v, vIdx) => {
        const tab = el('button.pd-era-tab' + (vIdx === vi ? '.is-on' : ''), {
          type: 'button', role: 'tab', tabindex: vIdx === vi ? 0 : -1, 'aria-selected': String(vIdx === vi),
          text: `${archiveEditionLabel(v)}${rosterIds.has(v.id) ? ' · 阵中' : ''}`,
        });
        tab.onclick = () => { vi = vIdx; paint('.pd-era-tab.is-on'); };
        tabs.append(tab);
      });
      copy.append(tabs);
    }
    copy.append(el('h2.pd-name', { text: p.cn }));
    copy.append(el('p.pd-en', { text: p.en }));

    const chips = el('div.pd-chips');
    chips.append(el('span.pd-chip.is-pos', { text: posLabel(p) }));
    if (statLine.source) {
      chips.append(el('span.pd-chip.is-era', { text: `${statLine.season} · ${statLine.league} · ${statLine.age} 岁` }));
      for (const t of statLine.teams) chips.append(el('span.pd-chip', { text: t }));
    } else {
      chips.append(el('span.pd-chip.is-era', { text: archiveEditionLabel(p) }));
    }
    const inTeam = versions.filter((v) => rosterIds.has(v.id));
    if (inTeam.some((v) => v.id === p.id)) chips.append(el('span.pd-chip.is-team', { text: '在你队里' }));
    else if (inTeam.length) chips.append(el('span.pd-chip.is-team', { text: `队里已有：${editionShort(inTeam[0]) || '经典'}` }));
    if (chainStages.length) chips.append(el('span.pd-chip.is-chain', { text: '链上战将 · ' + chainStages.map((id) => CHAIN_REWARDS[id].stageName).join(' / ') }));
    copy.append(chips);

    const ovr = el('div.pd-ovr');
    ovr.append(el('span', { text: 'OVERALL' }));
    ovr.append(el('b', { text: String(Math.round(p.overall ?? overallOf(p.r))) }));
    copy.append(ovr);

    if (lit && frame) copy.append(el('span.pd-frame' + `.frame-${frame}`, { text: `${FRAME_LABEL[frame]} ×${n}` }));
    else copy.append(el('span.pd-frame', { text: '未点亮 · 带进名单才会亮' }));

    hero.append(copy);
    hero.append(el('span.pd-credit', { text: photo ? 'PHOTO · NBA / NBAE' : 'ART · RING ROAD' }));

    const body = el('div.pd-body');
    const main = el('div.pd-main');

    const ratings = el('div.pd-ratings');
    for (const [key, label] of RATING_LABELS) {
      const val = Math.max(0, Math.min(100, p.r[key] ?? 0));
      const row = el('div.pd-rating');
      row.append(el('span.pd-rating-label', { text: label }));
      const bar = el('div.pd-bar');
      const fill = el('i');
      fill.style.width = `${val}%`;
      bar.append(fill);
      row.append(bar);
      row.append(el('b.pd-rating-num', { text: String(p.r[key] ?? '—') }));
      ratings.append(row);
    }
    main.append(el('h3.pd-h', { text: '游戏能力雷达' }), ratings);

    const statGrid = el('div.pd-stats');
    for (const [key, label] of STAT_LABELS) {
      const cell = el('div.pd-stat');
      cell.append(el('span', { text: label }));
      cell.append(el('b', { text: fmtStat(statLine.stats?.[key]) }));
      statGrid.append(cell);
    }
    main.append(el('h3.pd-h', { text: statLine.label }), statGrid);
    if (statLine.source) {
      const hasMissing = Object.values(statLine.stats).some((v) => v == null);
      const note = el('p.pd-blurb', { text: hasMissing ? '— 表示该赛季未统计。' : '' });
      note.append(' ', el('a', { text: '历史数据来源', href: statLine.source, target: '_blank', rel: 'noopener noreferrer' }));
      main.append(note);
    } else {
      main.append(el('p.pd-blurb', { text: '没有可确认的生涯末季记录；这些数字仅是游戏推演。' }));
    }

    const honors = el('div.pd-honors');
    for (const [label, value] of [['总冠军', p.rings], ['MVP', p.mvps], ['全明星', p.allstars]]) {
      const cell = el('div.pd-honor');
      cell.append(el('b', { text: String(value ?? 0) }));
      cell.append(el('span', { text: label }));
      honors.append(cell);
    }
    main.append(el('h3.pd-h', { text: '生涯荣誉' }), honors);

    const side = el('div.pd-side');
    const stage = el('div.pd-stage');
    const stageHead = el('div.pd-stage-head');
    const galleryButton = el('button.pd-kit-link', { type:'button', text:'球衣图鉴 →' });
    galleryButton.onclick = () => { close(); showKits(outfit.galleryTeam); };
    stageHead.append(el('b', { text: '场边像素舞台' }), galleryButton);
    const stageCanvas = el('canvas.pd-stage-canvas', { 'aria-label': `${p.cn} 场边像素运球` });
    const label = el('b', { 'aria-live':'polite' });
    const choices = el('div.pd-kit-choices', { role:'group', 'aria-label':'切换球衣' });
    const wardrobe = el('div.pd-wardrobe', {}, [label,choices]);
    function choose(index) {
      const { kit } = outfit.options[index];
      const kind = kit.label || (outfit.champion ? '冠军款' : '队色款');
      label.textContent = [!statLine.source && p.edition?.estimated ? '模拟队色 · ' + outfit.team : outfit.team, '#' + outfit.number, kind].join(' · ');
      showSide(kit);
      [...choices.children].forEach((btn,k) => btn.setAttribute('aria-pressed',String(k === index)));
      stageApi?.setUniform(kit);
    }
    outfit.options.forEach(({ label },index) => {
      const button = el('button', { type:'button', text:label });
      button.onclick = () => choose(index);
      choices.append(button);
    });
    choose(outfit.initial);
    const stageFoot = el('div.pd-stage-foot');
    stageFoot.append(el('span.pd-stage-hint', { text: '点画布或按钮，看他出手' }));
    const sig = lookOf(p).signature || 'normal';
    const shotLabel = {
      fadeaway: '后仰跳投', highRelease: '高出手', power: '强起跳投',
      quick: '快速跳投', skyhook: '天勾', normal: '跳投',
    }[sig] || '跳投';
    const stageBtn = el('button.pd-stage-btn', { text: shotLabel });
    stageFoot.append(stageBtn);
    stage.append(stageHead, wardrobe, stageCanvas, stageFoot);
    side.append(stage);
    if(allowLesson && (lesson=signatureLesson(p))) side.append(lesson.node);
    const era = p.edition;
    const story = archiveProse(p);
    if (story.bio) side.append(el('h3.pd-h', { text: era?.estimated ? '时期说明' : '生涯' }), el('p.pd-blurb', { text: story.bio }));
    if (!era?.estimated && (story.tagline || story.intro || story.highlights.length)) {
      side.append(el('h3.pd-h', { text: era?.label || '时期档案' }));
      if (story.tagline) side.append(el('p.pd-era-tagline', { text: story.tagline }));
      if (story.intro) side.append(el('p.pd-blurb.pd-era-intro', { text: story.intro }));
      if (story.highlights.length) {
        const list = el('ul.pd-era-list');
        for (const h of story.highlights) list.append(el('li', { text: h }));
        side.append(list);
      }
    }
    const person = personalityOf(p);
    const pr = el('div.pd-persona');
    pr.append(el('span.pd-persona-glyph', { text: person.glyph }));
    pr.append(el('b', { text: person.name }));
    pr.append(el('span', { text: person.desc }));
    side.append(pr);
    side.append(el('p.pd-meta', { html: `进攻角色 <b>${attackRoleOf(p).name}</b>` }));
    if (p.peak) side.append(el('p.pd-meta', { html: `巅峰赛季 <b>${p.peak}</b>` }));
    if (p.salary != null) side.append(el('p.pd-meta', { html: `身价 <b>$${p.salary}M</b>` }));
    if (p.traits && p.traits.length) {
      const tags = el('div.pd-traits');
      for (const t of p.traits) tags.append(el('span', { text: t }));
      side.append(tags);
    }
    body.append(main, side);

    const foot = el('div.pd-foot');
    const prev = el('button.pd-nav.pd-prev', { text: '← 上一位', disabled: rows.length < 2 });
    prev.onclick = () => go(-1);
    const next = el('button.pd-nav.pd-next', { text: '下一位 →', disabled: rows.length < 2 });
    next.onclick = () => go(1);
    const counter = el('span.pd-counter', { text: `${i + 1} / ${rows.length}` });
    const closeBtn = el('button.pd-close', { text: '关闭' });
    closeBtn.onclick = close;
    foot.append(prev, counter, next, closeBtn);

    panel.append(hero);
    if (versions.length > 1) panel.append(editionComparison(versions,vi));
    panel.append(body, foot);
    stageApi = createPlayerStage(stageCanvas, p, {
      uniform:outfit.options[outfit.initial].kit, number:outfit.number,
    });
    stageBtn.onclick = () => stageApi?.shoot();
    stageCanvas.onclick = () => stageApi?.shoot();
    (panel.querySelector(focus) || closeBtn).focus({ preventScroll: true });
  }

  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  document.addEventListener('keydown', onKey);
  paint();
}
