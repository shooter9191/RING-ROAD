// 显式用于游戏界面的单选框，不接管交易页或浏览器的颜色、文件选择器。
// 收起态只有原 select：表单、label、动态 option 和外部直接写 value 都用浏览器自身的状态。
import { el, containDialogFocus } from './dom.js';

let sequence = 0;
let dismiss = null;
const openingKeys = ['Enter', ' ', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'F4'];
const visibleOption = o => !o.hidden && !o.closest('optgroup[hidden]');
const available = o => visibleOption(o) && !o.disabled && !o.closest('optgroup[disabled]');

export function themeSelect(tag, attrs = {}, children = [], preview = null) {
  const select = el(tag, attrs, children);
  if (select.multiple || select.size > 1 || typeof HTMLDialogElement === 'undefined' ||
      !HTMLDialogElement.prototype.showModal) return select;
  select.dataset.gamePicker = '';
  select.setAttribute('aria-haspopup', 'dialog');
  select.setAttribute('aria-expanded', 'false');
  // Blink 在桌面 mousedown、触屏合成 click 时打开系统菜单，两个默认行为都要取消。
  select.addEventListener('mousedown', e => { if (e.button === 0) e.preventDefault(); });
  select.addEventListener('click', e => {
    if (e.button !== 0 || select.matches(':disabled')) return;
    e.preventDefault(); openPicker(select, preview);
  });
  select.addEventListener('keydown', e => {
    if (select.matches(':disabled') || e.ctrlKey || e.metaKey || !openingKeys.includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    // 保留收起态原有的键盘逐项切换：时期对比等界面要立即显示新数值。
    // Enter、Space、Alt+↓ 与鼠标/触屏才展开，展开后方向键只移动高亮。
    if (!e.altKey && ['ArrowDown','ArrowUp','Home','End'].includes(e.key)) {
      const items = Array.from(select.options).filter(available);
      const index = select.selectedIndex;
      const next = e.key === 'Home' ? items[0] : e.key === 'End' ? items.at(-1)
        : e.key === 'ArrowDown' ? items.find(o=>o.index>index) : [...items].reverse().find(o=>o.index<index);
      if (next && next.index!==index) {
        select.selectedIndex=next.index;
        select.dispatchEvent(new Event('input',{bubbles:true}));
        select.dispatchEvent(new Event('change',{bubbles:true}));
      }
    } else if (!e.repeat) openPicker(select, preview);
  });
  return select;
}

function openPicker(select, preview) {
  if (!select.isConnected || select.matches(':disabled')) return;
  dismiss?.();
  const label = select.getAttribute('aria-label') || select.labels?.[0]?.textContent.trim() || '选择一项';
  const id = 'game-picker-' + (++sequence);
  const dialog = el('dialog.game-picker-dialog', { id, 'aria-label': label });
  const paper = select.closest('[data-theme="paper"],.kg-guide,.pd-compare,.jd-keepsake,.sg-training');
  if (paper) { dialog.dataset.surface = 'paper'; dialog.dataset.theme = 'paper'; }
  const box = el('div.gp-inner');
  const closeButton = el('button.gp-close', { type:'button', 'aria-label':'关闭选择列表', text:'×' });
  const title = el('h2', {text: label});
  const head = el('div.gp-head', {}, [el('div', {}, [el('small',{text:'RING ROAD  /  SELECT'}), title]), closeButton]);
  const search = el('input.gp-search', { type:'search', placeholder:'搜索选项', autocomplete:'off', 'aria-label':'搜索'+label });
  const list = el('div.gp-list', { role:'listbox', tabindex:'0', 'aria-label':label });
  const empty = el('p.gp-empty', { role:'status', text:'没有匹配选项' });
  box.append(head,search,list,empty);dialog.append(box);
  const parentDialog = select.closest('dialog');
  document.body.append(dialog);
  let finished = false, release, frame, observer, selected = select.selectedIndex, active = null;
  let rowByOption = new Map(), eligible = [];
  function close() {
    if (finished) return;
    finished = true; cancelAnimationFrame(frame); observer?.disconnect(); release?.();
    if (dismiss === close) dismiss = null;
    dialog.close(); dialog.remove();
    select.setAttribute('aria-expanded','false'); select.removeAttribute('aria-controls');
    if (select.isConnected && !select.matches(':disabled') && (!parentDialog || parentDialog.open)) select.focus({preventScroll:true});
  }
  function choose(o) {
    if (!o || !select.contains(o) || !select.isConnected || select.matches(':disabled') || !available(o)) return;
    const changed = select.selectedIndex !== o.index;
    close();
    if (!changed) return;
    select.selectedIndex = o.index;
    select.dispatchEvent(new Event('input',{bubbles:true}));
    select.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function highlight(o, scroll = true) {
    rowByOption.get(active)?.classList.remove('gp-active');
    active = o;
    const row = rowByOption.get(o);
    if (!row) { list.removeAttribute('aria-activedescendant'); return; }
    row.classList.add('gp-active'); list.setAttribute('aria-activedescendant',row.id);
    if (scroll) row.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function render(reset = false) {
    const all = Array.from(select.options).filter(visibleOption);
    search.hidden = all.length < 10;
    if (search.hidden) search.value = '';
    const query = search.value.trim().toLocaleLowerCase();
    const options = all.filter(o => !query || o.label.toLocaleLowerCase().includes(query) ||
      (o.parentElement?.label || '').toLocaleLowerCase().includes(query));
    const previous = active;
    const frag = document.createDocumentFragment();
    rowByOption = new Map(); const groups = new Map();
    for (const o of options) {
      let host = frag;
      if (o.parentElement?.tagName === 'OPTGROUP') {
        const group = o.parentElement;
        if (!groups.has(group)) {
          const node = el('div', { role:'group','aria-label':group.label }, [el('div.gp-group',{text:group.label,'aria-hidden':'true'})]);
          groups.set(group,node);frag.append(node);
        }
        host=groups.get(group);
      }
      const row = el('div.gp-option', {role:'option', id:id+'-'+o.index, 'aria-selected':String(o.selected),'aria-disabled':String(!available(o))},
        [el('span',{text:o.label}),el('i',{'aria-hidden':'true',text:o.selected?'✓':''})]);
      if (preview) {
        const thumb=preview(o);
        if (thumb) { thumb.setAttribute('aria-hidden','true'); row.prepend(thumb); }
      }
      row.addEventListener('click',()=>choose(o));
      rowByOption.set(o,row);host.append(row);
    }
    list.replaceChildren(frag);
    empty.hidden = options.length > 0;
    eligible = options.filter(available);
    highlight(!reset && eligible.includes(previous) ? previous : eligible.find(o=>o.selected) || eligible[0]);
  }
  closeButton.onclick = close;
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('click',e=>{if(e.target===dialog)close();});
  search.oninput=()=>render(true);
  search.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.key==='ArrowDown' || e.key==='ArrowUp'){e.preventDefault();list.focus();highlight(active);}
    else if (e.key==='Enter') {e.preventDefault();choose(active);}
  });
  list.addEventListener('keydown',e=>{
    if(e.isComposing || e.ctrlKey || e.metaKey || e.altKey)return;
    const n=eligible.length, i=eligible.indexOf(active);
    let next;
    if(e.key==='ArrowDown')next=Math.min(n-1,i+1);
    else if(e.key==='ArrowUp')next=Math.max(0,i-1);
    else if(e.key==='Home')next=0;
    else if(e.key==='End')next=n-1;
    else if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(active);return;}
    else if(!search.hidden && e.key.length===1){
      e.preventDefault();search.focus();search.value+=e.key;render(true);return;
    }else return;
    e.preventDefault();if(n)highlight(eligible[next]);
  });
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.addEventListener('keyup',e=>e.stopPropagation());
  dismiss=close;
  select.setAttribute('aria-expanded','true'); select.setAttribute('aria-controls',id);
  // 登记独立顶层焦点域，底下的战报/休赛期自绘 modal 不会抢回焦点。
  dialog.showModal(); release=containDialogFocus(dialog,{onEscape:close});render(true);list.focus({preventScroll:true});
  observer = new MutationObserver(()=>{if(!finished)render();});
  observer.observe(select,{subtree:true,attributes:true,childList:true,characterData:true});
  function checkSource() {
    if (finished) return;
    if (!select.isConnected || select.matches(':disabled') || select.closest('[hidden],[inert]') ||
        !select.getClientRects().length || (parentDialog && !parentDialog.open)) { close();return; }
    if (selected !== select.selectedIndex) { selected=select.selectedIndex;render(true); }
    frame=requestAnimationFrame(checkSource);
  }
  frame=requestAnimationFrame(checkSource);
}
