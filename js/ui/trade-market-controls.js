import { el } from './dom.js';
import { POS_ORDER } from '../sim/ratings.js';

export function marketSelect(label, key, value, options, onChange) {
  const select = el('select', { 'aria-label': label });
  select.dataset.tradeFocus = key;
  options.forEach(([id, name]) => select.append(el('option', { value: id, text: name })));
  select.value = value;
  select.onchange = () => onChange(select.value);
  return el('label.tr-market-field', {}, [el('span', { text: label }), select]);
}

export function groupedMarket(view, groups, row, draw, official=false) {
  const box = el('div.tr-market-list');
  const filters = el('div.tr-market-tools');
  filters.append(marketSelect('筛选位置', 'market-pos', view.position, [['', '全部位置'], ...POS_ORDER.map(p => [p,p])], v => { view.position = v; draw(); }),
    marketSelect('球员排序', 'market-sort', view.sort, [['ovr','综合从高到低'],['position','按主位置'],['salary','薪资从高到低']], v => { view.sort = v; draw(); }));
  box.append(filters, el('small.tr-market-note', { text: official?'按本季正式合同席位分组；伤停或临场换人不改变合同席位。':'按位置和能力从市场名单中预测，不代表合同阵容或实际出场。' }));
  for (const [key, title] of official?[['first','首发席'],['reserve','替补席']]:[['first','预计首发'],['reserve','市场储备']]) {
    if (!groups[key].length) continue;
    const open = view.open[key];
    const body = el('div.tr-market-rows', { id: 'tr-market-' + key });
    const button = el('button.tr-market-group', { type:'button', 'aria-expanded':String(open), 'aria-controls':body.id,
      text: title + ' · ' + groups[key].length + ' 人　' + (open ? '收起' : '展开') });
    button.dataset.tradeFocus = 'fold-' + key;
    button.onclick = () => { view.open[key] = !open; draw(); };
    box.append(button);
    if (open) groups[key].forEach(p => body.append(row(p)));
    body.hidden = !open;
    box.append(body);
  }
  if (!(groups.first.length + groups.reserve.length)) box.append(el('p.tr-market-note',{text:'这个位置暂无可换球员，选其他位置试试。'}));
  return box;
}
