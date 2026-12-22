import { el } from './dom.js';
import { money } from './chrome.js';
import { DIM_CN } from '../sim/ratings.js';

const amount = n => Number.isFinite(n) ? `$${money(n)}M` : '未留档';
const row = (label, value) => el('div.ticket-line', {}, [el('dt', { text: label }), el('dd', { text: value || '未留档' })]);

export function signingBook() {
  const node = el('details.signing-book', { 'data-theme': 'paper' });
  const head = el('summary');
  const intro = el('p.ticket-intro', { text: '只收已揭晓的签约。预算按签字那一刻记，不是现在的空间。' });
  const pages = el('div.ticket-stack');
  node.append(head, intro, pages);
  const shown = new Set();
  const add = receipt => {
    if (!receipt || shown.has(receipt.round)) return;
    shown.add(receipt.round);
    const item = el('details.signing-ticket');
    item.dataset.round = receipt.round;
    item.append(el('summary', { text: `第 ${receipt.round} 签 · ${receipt.name || '身份未留档'}` }));
    const { scout, source, trust, original, atSigning, result, verified } = receipt;
    const data = el('dl');
    data.append(row('球探区间', scout ? `${DIM_CN[scout.dim]} ${scout.lo}–${scout.hi}` : null),
      row('消息来源', [source, trust ? '可信度' + trust : null].filter(Boolean).join(' · ')),
      row('原消息', original), row('签前核实', result === 'fake' ? '已核实 · 识破烟雾弹' : result === 'true' ? '已核实 · 属实'
        : verified === true ? '已核实，结论未留档' : verified === false ? '未核实' : null));
    if (result === 'fake' || (atSigning && atSigning !== original)) data.append(row('签字时线索', atSigning));
    data.append(row('签约价', amount(receipt.price)), row('签后预算', amount(receipt.capAfter)));
    item.append(data);
    const next = [...pages.children].find(other => Number(other.dataset.round) > receipt.round);
    pages.insertBefore(item, next || null);
    head.textContent = `复盘签约小票 · ${shown.size} 张`;
    node.hidden = false;
  };
  const empty = () => {
    if (shown.size) return;
    head.textContent = '签约小票 · 未留档';
    intro.textContent = '这份存档没有保留已签的手牌，无法还原签约时看到的报告和预算。';
    node.hidden = false;
  };
  node.hidden = true;
  return { node, add, empty };
}
