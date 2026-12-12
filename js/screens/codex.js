// 球员图鉴：202 张卡全貌，按位置 / 年代筛。看得到谁强、谁有标签、谁已经被你带过。
import { el } from '../ui/dom.js';
import { appBar, sectionTitle } from '../ui/chrome.js';
import { POOL } from '../data/players.js';
import { overallOf } from '../sim/ratings.js';
import { loadDex, frameOf, FRAME_LABEL } from '../ui/dex.js';

const ERA_LABEL = {
  '1960s': '60 年代', '1970s': '70 年代', '1980s': '80 年代', '1990s': '90 年代',
  '2000s': '00 年代', '2010s': '10 年代', '2020s': '20 年代', rookie: '新秀', fa: '老将', walkon: '落选秀',
};
const POS5 = ['PG', 'SG', 'SF', 'PF', 'C'];

export function render(host, app) {
  host.innerHTML = '';
  const run = app.state;
  const dex = loadDex();
  // 本局还没算进图鉴的人（开局八人已经在 seedContracts 记过了）
  const rosterIds = new Set((run?.roster || []).map((p) => p.id));
  const count = (id) => Number(dex[id] || 0);

  const wrap = el('div.codex');
  wrap.append(el('p.eyebrow', { html: '<i></i>PLAYER CODEX · 球员图鉴' }));
  const head = el('div.cx-head');
  head.append(el('h1', { text: '两百零二张牌，全在这' }));
  const lit0 = POOL.filter((p) => count(p.id) > 0).length;
  head.append(el('p.sub', {
    text: `带过的人会点亮，带得越多框越好——所有存档共用这一份收藏。点亮 ${lit0} / ${POOL.length}`,
  }));
  const prog = el('div.cx-prog');
  const progBar = el('i');
  progBar.style.width = `${Math.round((lit0 / POOL.length) * 100)}%`;
  prog.append(progBar);
  head.append(prog);

  // 框的规则
  const legend = el('div.cx-legend');
  legend.append(el('span.frame-bronze', { text: '铜框 ×1' }));
  legend.append(el('span.frame-silver', { text: '银框 ×3' }));
  legend.append(el('span.frame-gold', { text: '金框 ×10' }));
  legend.append(el('em', { text: '每把一个球员带进名单算一次（同一存档不重复刷）' }));
  head.append(legend);
  wrap.append(head);

  const state = { pos: 'ALL', era: 'ALL' };
  const chips = el('div.cx-chips');
  const list = el('div.cx-grid');
  const counter = el('span.cx-count');

  function draw() {
    const rows = POOL
      .filter((p) => state.pos === 'ALL' || p.pos === state.pos)
      .filter((p) => state.era === 'ALL' || p.era === state.era)
      .slice()
      .sort((a, b) => overallOf(b.r) - overallOf(a.r));
    counter.textContent = `${rows.length} 人`;
    list.innerHTML = '';
    if (!rows.length) {
      list.append(el('p.cx-empty', { text: '这个筛选条件下没有人。' }));
      return;
    }
    for (const p of rows) {
      const ovr = Math.round(overallOf(p.r));
      const n = count(p.id);
      const frame = frameOf(n);
      const lit = n > 0;
      const card = el('div.cx-card' + (lit ? '.is-lit' : '.is-dark') + (frame ? `.frame-${frame}` : ''));
      if (rosterIds.has(p.id)) card.classList.add('in-team');
      const top = el('div.cx-top');
      top.append(el('span.cx-num', { text: String(p.num) }));
      top.append(el('span.cx-pos', { text: p.pos }));
      top.append(el('b.cx-ovr' + (ovr >= 90 ? '.elite' : ovr >= 84 ? '.star' : ''), { text: String(ovr) }));
      card.append(top);
      card.append(el('b.cx-name', { text: p.cn }));
      card.append(el('span.cx-era', { text: `${ERA_LABEL[p.era] || p.era_cn || p.era} · ${(p.teams || []).join(' ') || '—'}` }));
      if (p.traits && p.traits.length) {
        const tags = el('div.cx-tags');
        for (const t of p.traits.slice(0, 3)) tags.append(el('span', { text: t }));
        card.append(tags);
      }
      if (lit) {
        const tag = rosterIds.has(p.id) ? `${FRAME_LABEL[frame]} ×${n} · 在你队里` : `${FRAME_LABEL[frame]} ×${n}`;
        card.append(el('span.cx-badge.on', { text: tag }));
      } else card.append(el('span.cx-badge', { text: '未点亮' }));
      list.append(card);
    }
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
  chips.append(el('div.cx-meta', {}).append(counter));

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
  if (run) {
    host.append(appBar(run, {
      step: '球员图鉴',
      onExit: () => app.go('season'),
      exit: { label: '回赛季', title: '离开图鉴？', body: '<p>随时可以在标题页再打开。</p>', confirm: '离开', cancel: '继续看' },
    }));
  } else {
    const bar = el('div.cx-topbar');
    const back = el('button.btn.btn-ghost.btn-sm', { text: '← 回标题' });
    back.onclick = () => app.go('title');
    bar.append(back);
    bar.append(el('span', { text: '球员图鉴' }));
    host.append(bar);
  }
  host.append(wrap);
  draw();
}
