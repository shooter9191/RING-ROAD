// 更新日志：从第一版到现在的所有更新，点开看细节。
import { el } from '../ui/dom.js';
import { UPDATES } from '../data/changelog.js';
import { APP_VERSION } from '../data/version.js';

/** 同一天的多条更新并成一组；保持 UPDATES 原顺序，跨数组位置也能并回来。 */
export function groupUpdatesByDay(list = UPDATES) {
  const groups = [];
  const byDate = new Map();
  for (const u of list) {
    let g = byDate.get(u.date);
    if (!g) { g = { date: u.date, items: [] }; byDate.set(u.date, g); groups.push(g); }
    g.items.push(u);
  }
  return groups;
}

function dayLabel(date) {
  const [, m, d] = String(date).split('-');
  return `${Number(m)} 月 ${Number(d)} 日`;
}

export function render(host, app) {
  host.innerHTML = '';
  const wrap = el('div.cl');

  const nav = el('div.cl-nav');
  const back = el('button.btn.btn-outline.btn-sm', { text: '← 回标题' });
  back.onclick = () => app.go('title');
  nav.append(back);
  wrap.append(nav);

  wrap.append(el('h1', { text: '更新日志' }));
  const days = groupUpdatesByDay(UPDATES);
  wrap.append(el('p.cl-sub', { text: `共 ${days.length} 天 · ${UPDATES.length} 条更新 · 同一天的更新已合并，点开查看当天全部` }));
  const now = el('p.cl-now');
  now.append(el('span', { text: '当前版本' }), el('b', { text: `v${APP_VERSION}` }));
  wrap.append(now);

  const list = el('div.cl-list');
  days.forEach((g, i) => {
    const item = el('details.cl-entry.cl-day');
    if (i === 0) item.open = true;
    const sum = el('summary.cl-summary');
    const head = el('div.cl-head');
    head.append(el('span.cl-date', { text: g.date }));
    head.append(el('span.cl-tag', { text: `${g.items.length} 条更新` }));
    head.append(el('b.cl-title.cl-day-title', { text: `${dayLabel(g.date)}更新汇总` }));
    sum.append(head);
    const titles = g.items.slice(0, 3).map((u) => u.title).join('、');
    const brief = g.items.length > 3 ? `${titles} 等 ${g.items.length} 项。点开查看当天全部。` : `${titles}。点开查看详情。`;
    sum.append(el('p.cl-brief', { text: brief }));
    item.append(sum);

    const body = el('div.cl-day-body');
    g.items.forEach((u, n) => {
      const piece = el('article.cl-piece');
      const pieceHead = el('div.cl-piece-head');
      pieceHead.append(el('span.cl-piece-no', { text: String(n + 1).padStart(2, '0') }));
      pieceHead.append(el('span.cl-tag', { text: u.tag }));
      if (u.version) pieceHead.append(el('span.cl-ver', { text: `v${u.version}` }));
      pieceHead.append(el('h3', { text: u.title }));
      piece.append(pieceHead);
      piece.append(el('p.cl-piece-brief', { text: u.summary }));
      if (Array.isArray(u.details) && u.details.length) {
        const ul = el('ul.cl-details');
        for (const d of u.details) ul.append(el('li', { text: d }));
        piece.append(ul);
      }
      body.append(piece);
    });
    item.append(body);
    list.append(item);
  });
  wrap.append(list);

  const foot = el('div.cl-foot');
  foot.append(el('span', { text: '冠军之路 · ROAD TO THE RING' }));
  const home = el('button.btn.btn-primary', { text: '回标题' });
  home.onclick = () => app.go('title');
  foot.append(home);
  wrap.append(foot);

  host.append(wrap);
}
