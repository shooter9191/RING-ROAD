// 更新日志：从第一版到现在的所有更新，点开看细节。
import { el } from '../ui/dom.js';
import { UPDATES } from '../data/changelog.js';

export function render(host, app) {
  host.innerHTML = '';
  const wrap = el('div.cl');

  const nav = el('div.cl-nav');
  const back = el('button.btn.btn-outline.btn-sm', { text: '← 回标题' });
  back.onclick = () => app.go('title');
  nav.append(back);
  wrap.append(nav);

  wrap.append(el('p.eyebrow', { html: '<i></i>PATCH NOTES · 更新日志' }));
  wrap.append(el('h1', { text: '更新日志' }));
  wrap.append(el('p.cl-sub', {
    text: '从 12 月 9 日的第一版，到现在。点开每一条看细节。',
  }));

  const list = el('div.cl-list');
  UPDATES.forEach((u, i) => {
    const item = el('details.cl-entry');
    if (i === 0) item.open = true;
    const sum = el('summary.cl-summary');
    const head = el('div.cl-head');
    head.append(el('span.cl-date', { text: u.date }));
    head.append(el('span.cl-tag', { text: u.tag }));
    head.append(el('b.cl-title', { text: u.title }));
    sum.append(head);
    sum.append(el('p.cl-brief', { text: u.summary }));
    item.append(sum);

    const ul = el('ul.cl-details');
    for (const d of u.details) ul.append(el('li', { text: d }));
    item.append(ul);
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
