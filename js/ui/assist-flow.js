import { el } from './dom.js';
import { checkedAssistFlow } from '../sim/assist-flow.js';

export function assistFlowPanel(recap, team, opponent) {
  const ledger = checkedAssistFlow(recap.assistFlow,recap.players);
  if (!ledger) return el('p.off-empty', { text:'这场战报没有完整的助攻流向记录。' });
  const panel = el('details.soc-assist-flow', {}, [
    el('summary', { text:'助攻流向 · 看谁传给谁' }),
    el('p', { text:'只记助攻后的运动战进球，得分不含加罚。' }),
  ]);
  for (const [side,label] of [['us',team],['them',opponent]]) {
    const players = recap.players[side], names = new Map(players.map(p => [p.id,p.name]));
    const section = el('section', {}, el('h4', { text:label }));
    const passers = players.filter(p => p.ast > 0).sort((a,b) => b.ast-a.ast);
    if (!passers.length) section.append(el('p',{text:'本队本场没有助攻。'}));
    for (const p of passers) {
      const pairs = ledger[side].filter(([from]) => from === p.id).sort((a,b) => (b[2]+b[3])-(a[2]+a[3]));
      section.append(el('details.soc-assist-passer', { 'data-side':side, 'data-passer':p.id }, [
        el('summary', { text:p.name + ' · ' + p.ast + ' 次助攻' }),
        el('ul', {}, pairs.map(([,to,two,three]) => el('li', {text:'传给' + names.get(to) + '：' + (two+three) + ' 次，' + (2*two+3*three) + ' 分（两分 ' + two + ' 球 · 三分 ' + three + ' 球）'}))),
      ]));
    }
    panel.append(section);
  }
  return panel;
}
