import { el, modal } from './dom.js';
import { fiveLedgerRows } from '../sim/five-ledger.js';

const split = row => `${row.off + row.def} 回合（攻 ${row.off} / 守 ${row.def}） · ${row.us}:${row.them}`;
const diff = row => row.us > row.them ? `+${row.us - row.them}` : String(row.us - row.them);
export function fiveLedgerButton(ledger, score, players) {
  const data = fiveLedgerRows(ledger, score);
  if (!data) return null;
  const names = new Map((players || []).map(p => [p.id, p.cn || p.name]));
  if (data.units.some(unit => unit.ids.some(id => !names.get(id)))) return null;
  const button = el('button.btn.btn-outline.btn-sm.five-ledger-open', { type:'button', text:'五人组实战账本' });
  button.onclick = () => {
    const body = el('div.five-ledger');
    body.append(el('p', { text:`本场合计：${split(data.total)}（我方在前）。按双方实际球权统计，前板续攻不另计回合。` }));
    const list = el('ol.five-units');
    for (const row of data.units) {
      list.append(el('li', {}, [
        el('b', { text:row.ids.map(id => names.get(id)).join(' / ') }),
        el('p', { text:`${split(row)} · 净分 ${diff(row)}` }),
      ]));
    }
    body.append(list);
    const details = el('details', {}, el('summary', { text:'逐段查看' }));
    const segments = el('ol');
    for (const s of data.stints) {
      const period = s.q > 4 ? `加时 ${s.q - 4}` : `第 ${s.q} 节`;
      segments.append(el('li', { text:`${period} · 第 ${s.unit+1} 组 · ${split(s)}` }));
    }
    details.append(segments);
    body.append(details);
    modal({ title:'五人组实战账本', body, trapFocus:true, actions:[{label:'关闭'}] });
  };
  return button;
}
