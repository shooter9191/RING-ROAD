// 首页练习占用原有新手弹窗，不切换路由，也不创建“临时存档”。
import { el } from './dom.js';
import { drillBrief, playDrill } from '../sim/coach-drill.js';

export function showDrill({ card, nav, guide, start, leave }) {
  const brief = drillBrief();
  const button = (label, cls, action) => el('button.btn.' + cls, { type: 'button', text: label, onclick: action });
  const title = (label) => el('h4', { text: label, tabindex: '-1' });
  function scoreLine(score, clock, sub) {
    return el('div.drill-score', {}, [
      el('span', { text: sub }), el('strong', { text: score }), el('span', { text: `第 4 节 · ${clock}` }),
    ]);
  }
  function choose() {
    let play = null, lead = null;
    const h = title('先执教一球');
    const send = button('执行这一球', 'btn-primary', () => {
      if (!play || !lead) return;
      const r = playDrill(play, lead);
      if (r) result(r);
    });
    send.disabled = true;
    const tip = el('p.drill-hint', { text: '选一种打法，再点一名主攻手。' });
    const choices = (label, list, onPick) => {
      const row = el('div.drill-options', { role: 'group', 'aria-label': label });
      for (const o of list) {
        const b = button(o.name, 'btn-outline', () => {
          onPick(o);
          for (const other of row.children) other.setAttribute('aria-pressed', String(other === b));
          send.disabled = !play || !lead;
        });
        b.setAttribute('aria-label', o.name);
        b.setAttribute('aria-pressed', 'false');
        row.append(b);
      }
      return el('div.drill-choice', {}, [el('b', { text: label }), row]);
    };
    card.replaceChildren(h, scoreLine(brief.score, brief.clock, `教学队 对 ${brief.opponent}`),
      el('p.drill-lead', { text: '还差 2 分。攻进两分能追平，投进三分就反超。只试这次进攻，不计战绩。' }),
      el('p.drill-read', { text: brief.read }),
      choices('① 这次怎么打？', brief.plays, (o) => { play = o.id; tip.textContent = o.desc; }),
      tip,
      choices('② 球权向谁倾斜？', brief.leads, (o) => { lead = o.id; }));
    nav.replaceChildren(send, button('看建队指南', 'btn-outline', guide), button('跳过练习，回首页', 'btn-ghost', leave));
    h.focus({ preventScroll: true });
  }
  function result(r) {
    const h = title(r.result);
    card.replaceChildren(h, scoreLine(r.score, r.clock, '本回合结束'),
      el('p.drill-call', { text: r.play + ' · ' + r.report }),
      el('p.drill-lead', { text: r.insight }),
      el('p.drill-read', { text: '这是一种可能，不是标准答案。换个选择，时钟和对手都从同一刻开始。' }));
    nav.replaceChildren(button('换打法再试', 'btn-primary', choose), button('开始标准局', 'btn-outline', start), button('回首页', 'btn-ghost', leave));
    h.focus({ preventScroll: true });
  }
  choose();
}
