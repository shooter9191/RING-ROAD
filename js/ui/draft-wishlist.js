import { themeSelect } from './theme-picker.js';
// 愿望单只存本届球员 ID，不改选秀顺序、资产、球员或合同报价。
import { el, toast } from './dom.js';
import { money } from './chrome.js';
import { POS_ORDER, positionsOf, posLabel } from '../sim/ratings.js';
import { teamNameOf } from '../sim/draft-assets.js';
import { signingPrice } from '../dynasty.js';
import { saveState } from '../state.js';

const preferences = new WeakMap();
const limit = 3;
const wishes = off => Array.isArray(off.draftWishlist) ? off.draftWishlist : [];
const pendingLottery = off => !!off.draft?.lotteryNight && !off.draft.lotteryNight.viewed;

// 乐透未公开时 AI 已在后台推进；绝不从实时剩余池、选秀日志或顺位推断选前名单。
export function publicRookiePool(run) {
  const off = run.offseason;
  return pendingLottery(off) ? (run.draftClasses?.[off.draft.year] || []) : (off.rookies || []);
}

export function wishlistRows(run) {
  const off = run.offseason, pool = publicRookiePool(run);
  const log = pendingLottery(off) ? [] : off.draft?.log || [];
  return wishes(off).map(id => {
    const p = pool.find(c => c.id === id), picked = log.find(c => c.playerId === id);
    if (picked) return { id, name: picked.cn, result: picked.owner === 'me' ? '你已选中' :
      `第 ${picked.pickNo} 顺位被${teamNameOf(run, picked.owner)}选走`, available: false };
    return { id, name: p?.cn || (!pendingLottery(off) && off.fa?.find(c => c.id === id && c.undrafted)?.cn) || '此前收藏的球员',
      result: p ? (pendingLottery(off) ? '选前关注' : '仍可选择') : '已不在候选池', available: !!p };
  });
}

export function wishReport(run) {
  const rows = wishlistRows(run);
  if (!rows.length) return null;
  return el('p.draf-ai-log', { 'aria-label':'愿望单动态', text:'愿望单：' +
    rows.map(r => `${r.name}（${r.result}）`).join('；') });
}

export function draftWishlistBoard(run, renderCard) {
  const off = run.offseason, preview = pendingLottery(off);
  const pool = publicRookiePool(run);
  const root = el('section.dra-wishes', { 'aria-label': '选秀愿望单' });
  const filters = el('div.off-fa-filters');
  const watch = el('div.dra-watched', { 'aria-label': '我的收藏' });
  const list = el('div.draft-list');
  const s = preferences.get(off) || { pos:'', budget:'', only:false };
  preferences.set(off, s);
  const select = (name, opts, key) => {
    const input = themeSelect('select', { 'aria-label':name });
    for (const [value,label] of opts) input.append(el('option',{value,text:label}));
    input.value = s[key];
    input.onchange = () => { s[key] = input.value; refresh(); };
    filters.append(el('label', {}, [el('span', {text:name}), input]));
  };
  select('能打的位置', [['','所有位置'], ...POS_ORDER.map(pos => [pos,pos])], 'pos');
  select('新秀年薪上限', [['','不限'], ...[3,5,8,10,15,20].map(m => [m,`$${m}M 以内`])], 'budget');
  const checkbox = el('input', {type:'checkbox'}); checkbox.checked = s.only;
  checkbox.onchange = () => { s.only = checkbox.checked; refresh(); };
  filters.append(el('label.off-fa-check', {}, [checkbox, '只看收藏']));
  const status = el('p', {role:'status'}); filters.append(status);
  root.append(watch, filters, list);

  function toggle(id) {
    const old = off.draftWishlist, ids = wishes(off);
    const removing = ids.includes(id);
    if (!removing && (ids.length >= limit || !publicRookiePool(run).some(p => p.id === id))) return;
    off.draftWishlist = removing ? ids.filter(x => x !== id) : [...ids, id];
    if (!saveState(run)) {
      if (old === undefined) delete off.draftWishlist; else off.draftWishlist = old;
      toast('愿望单未保存，请检查存储后再试', 'bad'); return;
    }
    refresh();
    // 重画列表后保留键盘焦点和浏览位置。
    const next = [...list.querySelectorAll('[data-wish]')].find(b => b.dataset.wish === id) ||
      watch.querySelector('button') || filters.querySelector('select');
    next?.focus({preventScroll:true});
  }

  function refresh() {
    const ids = wishes(off);
    const rows = wishlistRows(run);
    watch.replaceChildren(el('b', { text:`愿望单 ${ids.length}/${limit}` }));
    if (!rows.length) watch.append(el('small', {text:'先收藏想选的人。收藏不会预留球员。'}));
    for (const r of rows) {
      const label = `${r.name} · ${r.result}`;
      const remove = el('button.btn.btn-outline.btn-sm', {type:'button', text:label + ' ×', 'aria-label':`取消收藏${r.name}，${r.result}`});
      remove.onclick = () => toggle(r.id);
      watch.append(remove);
    }
    const filtered = pool.filter(p => (!s.pos || positionsOf(p).includes(s.pos)) &&
      (!s.budget || signingPrice(run,p,true) <= +s.budget) && (!s.only || ids.includes(p.id)));
    status.textContent = `${preview ? '本届选前名单' : '剩余候选'} · 显示 ${filtered.length} / ${pool.length} 人`;
    list.replaceChildren();
    for (const p of filtered) {
      const wrap = el('div.dra-wish-row');
      // 选前只读公开身份、位置与合同价，不能点选或买球探报告。
      const card = renderCard ? renderCard(p) : el('div.draft-card', {}, [
        el('b',{text:p.cn}), el('span.dc-meta',{text:`${posLabel(p)} · 新秀年薪 $${money(signingPrice(run,p,true))}M`})]);
      const on = ids.includes(p.id);
      const add = el('button.btn.btn-outline.btn-sm', {type:'button',text:on?'已收藏 · 移除':'加入愿望单',
        'aria-label':(on?'取消收藏':'收藏')+p.cn,'aria-pressed':String(on),'data-wish':p.id,disabled:!on && ids.length >= limit});
      add.onclick = () => toggle(p.id);
      wrap.append(card,add); list.append(wrap);
    }
    if (!filtered.length) list.append(el('p.off-empty',{text:'没有符合条件的候选人。可放宽筛选，或取消「只看收藏」。'}));
  }
  refresh();
  return root;
}
