import {withPublicQuotePreview} from '../sim/official-market.js';
import { el } from './dom.js';
import { money } from './chrome.js';
import { ROSTER_SIZE } from '../state.js';
import { POS_ORDER, positionsOf } from '../sim/ratings.js';
import { signingQuote } from '../dynasty.js';
import { withinSigningRating } from '../data/challenges.js';

const preferences = new WeakMap(); // 暂存筛选，不写入球队存档。

export function freeAgentResults(run, { position = '', affordable = false, cutId = '', all = false } = {}) {
  const pool = (run.offseason?.fa || []).filter(p => withinSigningRating(run, p));
  const full = run.roster.length >= ROSTER_SIZE;
  const cut = full && run.roster.find(p => p.id === cutId && !p.locked) || null;
  const needsCut = full && affordable && !cut;
  const matching = needsCut ? [] : withPublicQuotePreview(run,()=>pool.filter(p => {
    if (position && !positionsOf(p).includes(position)) return false;
    if (!affordable) return true;
    const q = signingQuote(run, p, { market: true, cutId: cut?.id ?? null, overCap: false });
    return q.ok && q.left >= 0;
  }));
  const ordered = [...matching.filter(p => p.marketStar), ...matching.filter(p => !p.marketStar)];
  const expanded = !!(position || affordable || all);
  return { players: expanded ? ordered : ordered.slice(0, 6), total: pool.length, cut, needsCut, expanded };
}

export function freeMarketFilters(run, renderList) {
  const off = run.offseason;
  const s = preferences.get(off) || { position: '', affordable: false, cutId: '', all: false };
  preferences.set(off, s);
  const full = run.roster.length >= ROSTER_SIZE;
  if (!full || !run.roster.some(p => p.id === s.cutId && !p.locked)) s.cutId = '';
  const node = el('section.off-fa-filters', { 'aria-label': '自由市场筛选' });
  const select = (name, options, value) => {
    const input = el('select', { 'aria-label': name });
    for (const [id, text, disabled] of options) input.append(el('option', { value: id, text, disabled }));
    input.value = value;
    node.append(el('label', {}, [el('span', { text: name }), input]));
    return input;
  };
  const pos = select('筛选位置', [['', '不限位置'], ...POS_ORDER.map(p => [p, p])], s.position);
  pos.onchange = () => { s.position = pos.value; refresh(); };
  if (full) {
    const cut = select('拟换出队员', [['', '暂不指定'], ...run.roster.map(p =>
      [p.id, `${p.cn} · $${money(p.price || 0)}M${p.locked ? ' · 已锁定' : ''}`, !!p.locked])], s.cutId);
    cut.onchange = () => { s.cutId = cut.value; refresh(); };
  }
  const within = el('input', { type: 'checkbox' }); within.checked = s.affordable;
  within.onchange = () => { s.affordable = within.checked; refresh(); };
  node.append(el('label.off-fa-check', {}, [within, '只看不超帽可签']));
  const more = el('button.btn.btn-outline.btn-sm', { type: 'button' });
  more.onclick = () => { s.all = !s.all; refresh(); };
  const report = el('p', { role: 'status' });
  node.append(more, report);
  function refresh() {
    const r = freeAgentResults(run, s);
    more.hidden = !!(s.position || s.affordable || r.total <= 6);
    more.textContent = s.all ? '收回到推荐' : `查看全部 ${r.total} 人`;
    report.textContent = r.needsCut
      ? run.roster.every(p => p.locked) ? '名单已满且全员锁定，换人前需先解锁。' : '先选拟换出的队员，再按腾出的工资空间筛选。'
      : (r.expanded ? '全池筛选' : '默认推荐') + ` · 显示 ${r.players.length} / ${r.total} 人`
        + (r.cut ? ` · 按${r.cut.cn}离队试算（不裁人）` : '');
    withPublicQuotePreview(run,()=>renderList(r));
  }
  refresh();
  return node;
}
