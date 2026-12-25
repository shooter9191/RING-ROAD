import { el, modal, toast } from './dom.js';
import { preparingFinal, durableSummerAction } from './final-summer-save.js';
import { userPicksLeft } from '../sim/draft-assets.js';
import { money } from './chrome.js';
import { posLabel } from '../sim/ratings.js';
import { ROSTER_SIZE } from '../state.js';
import { renewalPlan, renewalQuote, signingQuote, signingPrice, signPlayer } from '../dynasty.js';

const amount = x => `$${money(x)}M`;
const balance = x => x >= 0 ? `剩余 ${amount(x)}` : `超帽 ${amount(-x)}`;
// 选择只存在本次界面内；切换「超帽」重绘不丢，读档不会替玩家做决定。
const omittedBySummer = new WeakMap();

export function payrollPanel(run, expiring) {
  const panel = el('section.off-payroll', { 'aria-label': '续约试算' });
  const choices = el('div.off-payroll-choices', { role: 'group', 'aria-label': '本方案想留下的人' });
  const output = el('div.off-payroll-output', { role: 'status' });
  const omitted = omittedBySummer.get(run.offseason) || new Set();
  omittedBySummer.set(run.offseason, omitted);
  const refresh = () => {
    const plan = renewalPlan(run, expiring.filter(p => !omitted.has(p.id)).map(p => p.id));
    const lines = [
      el('div', {}, [el('span', { text: '方案后本季空间' }), el('b', { text: balance(plan.left) })]),
    ];
    if (plan.commitments.length) {
      lines.push(el('div', {}, [el('span', { text: '下季工资帽' }), el('b', { text: amount(plan.nextLimit) }),
        el('small', { text: plan.taxLoss ? `超帽扣减 ${amount(plan.taxLoss)}` : '无超帽扣减' })]));
      for (const c of plan.commitments) lines.push(el('div', {}, [
        el('span', { text: `第 ${c.year} 季合同` }), el('b', { text: `已签 ${amount(c.signed)}` }),
        el('small', { text: `拟续 +${amount(c.proposed)}` }),
      ]));
    } else {
      lines.push(el('p', { text: '王朝已到最后一季，没有下季合同。' }));
    }
    output.replaceChildren(...lines);
  };
  panel.append(el('h3', { text: '续约试算' }), el('p', {
    text: `当前本季${balance(run.cap)}。` + (expiring.length
      ? '勾选留三年，未勾选视为放走。先放走、再按名单顺序续约计算；试算不会动名单。'
      : '到期合同已处理，可查看接下来三季已签的工资。'),
  }));
  for (const p of expiring) {
    const box = el('input', { type: 'checkbox', 'aria-label': `试算留下${p.cn}` });
    box.checked = !omitted.has(p.id);
    box.onchange = () => {
      if (box.checked) omitted.delete(p.id); else omitted.add(p.id);
      refresh();
    };
    choices.append(el('label', {}, [box, el('span', { text: `${p.cn} · ${amount(renewalQuote(run, p).price)}` })]));
  }
  if (expiring.length) panel.append(choices);
  panel.append(output, el('p', { text: '按当前合同计算，不预估后续签人、退役或球市变化。' }));
  refresh();
  return panel;
}

/** 空位仍按原规则直接签；满员必须点选一名未锁定队员，预览与确认走同一个签约校验。 */
export function reviewSigning(run, p, options, onSigned, preferredCutId = null, perform = null) {
  let overCap = !perform && !!run.offseason?.overCap;
  const off=run.offseason, final=preparingFinal(run);
  const act = cutId => {
    if(perform)return perform(cutId);
    if (!final) return signPlayer(run, p, { ...options, cutId, overCap });
    if (!preparingFinal(run) || off!==run.offseason) return {ok:false,msg:'名单已经更新，请重新选择。'};
    return durableSummerAction(run,(trial,onDex) => {
      const live=(options.rookie?trial.offseason.rookies:trial.offseason.fa)?.find(x=>x.id===p.id);
      if (!live) return {ok:false,msg:'球员已经离开市场。'};
      const res=signPlayer(trial,live,{...options,cutId,overCap,onDex});
      if (res.ok && options.rookie) trial.offseason.step=userPicksLeft(trial.offseason)>0?'draft':'fill';
      return res;
    });
  };
  if (run.roster.length < ROSTER_SIZE) {
    const result = act(null);
    if (result.ok) onSigned(result); else toast(result.msg, 'bad');
    return;
  }
  const opener = document.activeElement;
  const body = el('div.off-cut-review');
  const choices = el('fieldset');
  choices.append(el('legend', { text: '选择一名离队队员' }));
  const status = el('p.off-cut-status', { role: 'status' });
  const confirm = el('button.btn.btn-primary', { type: 'button', text: '确认裁员并签约' });
  const cancel = el('button.btn.btn-outline', { type: 'button', text: '取消' });
  let cutId = run.roster.find(r => r.id === preferredCutId && !r.locked)?.id ?? null;
  const update = () => {
    const quote = signingQuote(run, p, { ...options, cutId, overCap });
    confirm.disabled = !quote.ok;
    status.textContent = cutId === null
      ? run.roster.every(r => r.locked) ? '全员已锁定。请先到阵容页解锁一名队员。' : '未选择离队队员，不会扣工资、用签或裁人。'
      : quote.ok ? `${quote.cut.cn} 离队后，名单 ${ROSTER_SIZE} 人 · ${balance(quote.left)}` : quote.msg;
  };
  for (const r of run.roster) {
    const radio = el('input', { type: 'radio', name: 'off-cut', disabled: !!r.locked, 'aria-label': `选择${r.cn}离队` });
    radio.checked = cutId === r.id;
    radio.onchange = () => { cutId = r.id; update(); };
    choices.append(el('label', {}, [radio, el('span', {}, [
      el('b', { text: r.cn }), el('small', {
        text: `${posLabel(r)} · ${r.age ?? '—'} 岁 · 总评 ${Math.round(r.overall)} · ${amount(r.price || 0)}${r.locked ? ' · 已锁定' : ''}`,
      }),
    ])]));
  }
  const tax = el('input', { type: 'checkbox' });
  tax.checked = overCap;
  tax.onchange = () => { overCap = tax.checked; update(); };
  body.append(el('p', { text: `签下${p.cn}需要 ${amount(signingPrice(run, p, options.rookie))}。满员换人只扣净薪资，确认后才生效。` }),
    choices, ...(perform?[]:[el('label.off-cut-tax', {}, [tax, '允许本次超帽签约（下季工资帽可能扣减）'])]), status,
    el('div.modal-actions', {}, [cancel, confirm]));
  const title = '满员签约 · 选择裁员';
  const dialog = modal({ title, body, onClose: () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); } });
  dialog.box?.setAttribute('role', 'dialog');
  dialog.box?.setAttribute('aria-label', title);
  dialog.box?.setAttribute('aria-modal', 'true');
  dialog.box?.setAttribute('tabindex', '-1');
  dialog.box?.focus({ preventScroll: true });
  cancel.onclick = dialog.close;
  confirm.onclick = () => {
    const result = act(cutId);
    if (!result.ok) { update(); toast(result.msg, 'bad'); return; }
    dialog.close();
    onSigned(result);
  };
  update();
}
