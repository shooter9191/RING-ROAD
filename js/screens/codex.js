// 球员图鉴：202 张卡全貌，按位置 / 年代筛。看得到谁强、谁有标签、谁已经被你带过。
import { el, hash } from '../ui/dom.js';
import { appBar, sectionTitle } from '../ui/chrome.js';
import { PERSON_EDITIONS, editionsOf, personIdOf, editionShort, editionStatLine, archiveEditionLabel } from '../data/player-editions.js';
import { playerFace } from '../ui/photo.js';
import { PLAYER_PHOTOS } from '../data/player-photos.js';
import { overallOf, posLabel, positionsOf } from '../sim/ratings.js';
import { loadDex, frameOf, FRAME_LABEL } from '../ui/dex.js';
import { personalityOf } from '../data/personalities.js';
import { createPlayerStage } from '../ui/court-pixel.js';
import { lookOf } from '../data/player-looks.js';
import { loadChain, chainUsedPlayers, CHAIN_REWARDS } from '../data/chain-rewards.js';
import { attackRoleOf } from '../sim/roles.js';

const ERA_LABEL = {
  '1960s': '60 年代', '1970s': '70 年代', '1980s': '80 年代', '1990s': '90 年代',
  '2000s': '00 年代', '2010s': '10 年代', '2020s': '20 年代', rookie: '新秀', fa: '老将', walkon: '落选秀',
};
const POS5 = ['PG', 'SG', 'SF', 'PF', 'C'];

export function render(host, app, { from, origin } = {}) {
  host.innerHTML = '';
  const run = app.state;
  const dex = loadDex();
  // 本局还没算进图鉴的人（开局八人已经在 seedContracts 记过了）
  const rosterIds = new Set((run?.roster || []).map((p) => p.id));
  const count = (id) => Number(dex[id] || 0);
  const chainUse = chainUsedPlayers(loadChain());

  const wrap = el('div.codex');
  wrap.append(el('p.eyebrow', { html: '<i></i>球员图鉴' }));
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

  const state = { pos: 'ALL', era: 'ALL' };
  const chips = el('div.cx-chips');
  const list = el('div.cx-grid');
  const counter = el('span.cx-count');

  function draw() {
    const rows = persons
      .filter((p) => state.pos === 'ALL' || positionsOf(p).includes(state.pos))
      .filter((p) => state.era === 'ALL' || editionsOf(p.personId).some((v) => v.era === state.era))
      .slice()
      .sort((a, b) => {
        const best = (x) => Math.max(...editionsOf(x.personId).map((v) => overallOf(v.r)));
        return best(b) - best(a);
      });
    counter.textContent = `${rows.length} 人`;
    list.innerHTML = '';
    if (!rows.length) {
      list.append(el('p.cx-empty', { text: '这个筛选条件下没有人。' }));
      return;
    }
    rows.forEach((p, idx) => {
      const versions = editionsOf(p.personId);
      const personN = versions.reduce((sum, v) => sum + count(v.id), 0);
      const ovr = Math.round(overallOf(p.r));
      const n = personN;
      const frame = frameOf(n);
      const lit = n > 0;
      const card = el('div.cx-card' + (lit ? '.is-lit' : '.is-dark') + (frame ? `.frame-${frame}` : ''));
      card.dataset.playerId = p.id;
      const inTeam = versions.some((v) => rosterIds.has(v.id));
      if (inTeam) card.classList.add('in-team');
      const top = el('div.cx-top');
      top.append(el('span.cx-num', { text: '#' + p.num }));
      top.append(el('span.cx-pos', { text: posLabel(p) }));
      top.append(el('b.cx-ovr' + (ovr >= 90 ? '.elite' : ovr >= 84 ? '.star' : ''), { text: String(ovr) }));
      card.append(top, playerFace(p, { cls: 'collection-face', num: false }));
      card.append(el('b.cx-name', { text: p.cn }));
      card.append(el('span.cx-era', { text: `${ERA_LABEL[p.era] || p.era_cn || p.era} · ${(p.teams || []).join(' ') || '—'}` }));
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
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `${p.cn} 球员详情${versions.length > 1 ? `（${versions.length} 个时期版本）` : ''}`);
      const open = () => openPlayer(rows, idx, count, rosterIds);
      card.onclick = open;
      card.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      };
      list.append(card);
    });
  }

  function chip(text, on, onClick) {
    const b = el('button.cx-chip' + (on ? '.is-on' : ''), { text });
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
  chips.append(posRow, eraRow);
  chips.append(el('div.cx-meta', {}, [counter]));

  function repaint() {
    chips.querySelectorAll('.cx-row').forEach((row) => {
      row.querySelectorAll('.cx-chip').forEach((c, i) => {
        const isPos = row === posRow;
        const val = isPos ? (i === 0 ? 'ALL' : POS5[i - 1]) : eras[i][0];
        c.classList.toggle('is-on', (isPos ? state.pos : state.era) === val);
      });
    });
    draw();
  }

  wrap.append(chips, list);
  if (run && !from) {
    host.append(appBar(run, {
      step: '球员图鉴',
      onExit: () => app.go('season'),
      exit: { label: '回赛季', title: '离开图鉴？', body: '<p>随时可以在标题页再打开。</p>', confirm: '离开', cancel: '继续看' },
    }));
  } else {
    const bar = el('div.cx-topbar');
    const back = el('button.btn.btn-ghost.btn-sm', { text: from === 'chain' ? '← 回陈列柜' : '← 回标题' });
    back.onclick = () => app.go(from || 'title', origin);
    bar.append(back);
    bar.append(el('span', { text: '球员图鉴' }));
    host.append(bar);
  }
  host.append(wrap);
  draw();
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

// 球队主色。历史缩写（STL / CIN / KCK…）也收了，找不到就用缩写哈希出一个稳定色。
const TEAM_COLORS = {
  BOS: '#007a33', LAL: '#552583', GSW: '#1d428a', CHI: '#ce1141', MIA: '#98002e',
  SAS: '#c4ced4', NYK: '#f58426', PHI: '#006bb6', DET: '#c8102e', CLE: '#860038',
  HOU: '#ce1141', MIL: '#00471b', PHO: '#e56020', POR: '#e03a3e', OKC: '#007ac1',
  UTA: '#002b5c', DAL: '#00538c', DEN: '#0e2240', IND: '#002d62', ATL: '#e03a3e',
  WAS: '#002b5c', ORL: '#0077c0', CHA: '#1d1160', MEM: '#5d76a9', MIN: '#0c2340',
  NOP: '#0c2340', SAC: '#5a2d81', TOR: '#ce1141', BKN: '#1d1d1d', LAC: '#c8102e',
  SEA: '#00653a', NJN: '#002b5c', STL: '#e03a3e', CIN: '#fdb927', KCK: '#5a2d81',
  BUF: '#ff6900', NYN: '#002b5c', NOH: '#0c2340', SDC: '#1d428a', WSB: '#002b5c',
  BAL: '#002b5c', PHW: '#006bb6', MNL: '#552583', SYR: '#e03a3e', TRI: '#00653a',
};

function teamColor(abbr) {
  return TEAM_COLORS[abbr] || `hsl(${hash(abbr || 'NBA') % 360} 55% 42%)`;
}

function fmtStat(v) {
  return Number.isFinite(v) ? String(v) : '—';
}

function openPlayer(rows, index, count, rosterIds) {
  if (document.querySelector('.pd-overlay')) return;
  let i = index;
  let vi = -1;
  let currentPerson = '';
  let stageApi = null;
  const overlay = el('div.pd-overlay');
  const panel = el('div.pd-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  overlay.append(panel);
  document.body.append(overlay);
  document.body.classList.add('pd-open');

  const lastFocus = document.activeElement;

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
  };

  const close = () => {
    if (stageApi) { stageApi.destroy(); stageApi = null; }
    overlay.remove();
    document.body.classList.remove('pd-open');
    document.removeEventListener('keydown', onKey);
    if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true });
  };

  const go = (delta) => {
    i = (i + delta + rows.length) % rows.length;
    vi = -1;
    paint();
  };

  function paint() {
    if (stageApi) { stageApi.destroy(); stageApi = null; }
    const row = rows[i];
    const versions = editionsOf(personIdOf(row));
    if (currentPerson !== personIdOf(row)) {
      currentPerson = personIdOf(row);
      // 默认选中队里已有的版本，否则选基础/经典版本。
      vi = Math.max(0, versions.findIndex((v) => rosterIds.has(v.id)));
    }
    if (vi < 0 || vi >= versions.length) vi = 0;
    const p = versions[vi];
    const statLine = editionStatLine(p);
    const personN = versions.reduce((sum, v) => sum + count(v.id), 0);
    const n = personN;
    const chainStages = [...new Set(versions.flatMap((v) => chainUsedPlayers(loadChain())[v.id] || []))];
    const frame = frameOf(n);
    const lit = n > 0;
    const color = teamColor((statLine.teams || p.teams)?.[0] || 'NBA');
    panel.style.setProperty('--pd-team', color);
    panel.setAttribute('aria-label', `${p.cn} 球员详情`);

    panel.innerHTML = '';

    const hero = el('div.pd-hero');
    hero.append(el('div.pd-num', { text: String(statLine.number ?? p.num ?? 0).padStart(2, '0') }));
    const photo = PLAYER_PHOTOS[p.id] || PLAYER_PHOTOS[personIdOf(p)];
    if (photo) {
      const img = el('img.pd-photo', { src: photo, alt: `${p.cn} 球员照片` });
      img.onerror = () => img.remove();
      hero.append(img);
    }
    hero.append(el('div.pd-veil'));

    const copy = el('div.pd-copy');
    copy.append(el('p.pd-eyebrow', {
      html: `<i></i>PLAYER FILE · ${ERA_LABEL[p.era] || p.era_cn || p.era}`,
    }));
    if (versions.length > 1) {
      const tabs = el('div.pd-era-tabs', { role: 'tablist', 'aria-label': `${p.cn} 时期版本` });
      versions.forEach((v, vIdx) => {
        const tab = el('button.pd-era-tab' + (vIdx === vi ? '.is-on' : ''), {
          type: 'button', role: 'tab', 'aria-selected': String(vIdx === vi),
          text: `${archiveEditionLabel(v)}${rosterIds.has(v.id) ? ' · 阵中' : ''}`,
        });
        tab.onclick = () => { vi = vIdx; paint(); };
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
    stageHead.append(el('span', { text: 'SIDELINE' }), el('b', { text: '场边像素舞台' }));
    const stageCanvas = el('canvas.pd-stage-canvas', { 'aria-label': `${p.cn} 场边像素运球` });
    const stageFoot = el('div.pd-stage-foot');
    stageFoot.append(el('span.pd-stage-hint', { text: '点画布或按钮，看他出手' }));
    const sig = lookOf(p).signature || 'normal';
    const shotLabel = {
      fadeaway: '后仰跳投', highRelease: '高出手', power: '强起跳投',
      quick: '快速跳投', skyhook: '天勾', normal: '跳投',
    }[sig] || '跳投';
    const stageBtn = el('button.pd-stage-btn', { text: shotLabel });
    stageFoot.append(stageBtn);
    stage.append(stageHead, stageCanvas, stageFoot);
    side.append(stage);
    const era = p.edition;
    if (!era?.estimated && p.blurb && !era.intro) {
      side.append(el('h3.pd-h', { text: '生涯' }), el('p.pd-blurb', { text: p.blurb }));
    }
    if (!era?.estimated && (era?.tagline || era?.highlights?.length)) {
      side.append(el('h3.pd-h', { text: era.label || '时期档案' }));
      if (era.tagline) side.append(el('p.pd-era-tagline', { text: era.tagline }));
      if (era.intro) side.append(el('p.pd-blurb.pd-era-intro', { text: era.intro }));
      if (era.highlights && era.highlights.length) {
        const list = el('ul.pd-era-list');
        for (const h of era.highlights) list.append(el('li', { text: h }));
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
    const prev = el('button.pd-nav', { text: '← 上一位' });
    prev.onclick = () => go(-1);
    const next = el('button.pd-nav', { text: '下一位 →' });
    next.onclick = () => go(1);
    const counter = el('span.pd-counter', { text: `${i + 1} / ${rows.length}` });
    const closeBtn = el('button.pd-close', { text: '关闭' });
    closeBtn.onclick = close;
    foot.append(prev, counter, next, closeBtn);

    panel.append(hero, body, foot);
    stageApi = createPlayerStage(stageCanvas, p, { color });
    stageBtn.onclick = () => stageApi?.shoot();
    stageCanvas.onclick = () => stageApi?.shoot();
    closeBtn.focus({ preventScroll: true });
  }

  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  document.addEventListener('keydown', onKey);
  paint();
}
