import { el } from './dom.js';
import { money } from './chrome.js';

export function tradeQuoteSummary(proposal, evaluation, rosterSize = 8) {
  const count = (ids) => Array.isArray(ids) ? ids.length : 0;
  const out = count(proposal.outIds), inCount = count(proposal.inIds);
  const outPick = count(proposal.outPickIds), inPick = count(proposal.inPickIds);
  const assets = `送出 ${out} 人 · ${outPick} 签 ｜ 换入 ${inCount} 人 · ${inPick} 签`;
  const status = (kind, detail) => ({ assets, kind, detail });
  if (!((out + outPick) && (inCount + inPick))) return status('waiting', '先选双方筹码');
  if (!evaluation.accepted) return status('adjust', evaluation.gap > 0 ? `报价还差 ${evaluation.gap.toFixed(2)} 交易值` : '报价待调整');
  if (evaluation.cutNeeded > 0 && evaluation.cutPlayers?.length !== evaluation.cutNeeded) return status('adjust', `需选 ${evaluation.cutNeeded} 人裁掉后确认`);
  if (!evaluation.ok) return status('adjust', evaluation.left < 0 ? `工资帽还差 $${money(-evaluation.left)}M` : '报价待调整');
  const missing = Number.isFinite(evaluation.newCount) ? Math.max(0, rosterSize - evaluation.newCount) : 0;
  return missing ? status('adjust', `可成交 · 之后还差 ${missing} 人要补`) : status('ready', '报价可成交，尚未提交');
}

export function tradeQuoteBar(proposal, evaluation, target) {
  const info = tradeQuoteSummary(proposal, evaluation);
  const report = el('div.tr-quote-report', { role: 'status' }, [el('b', { text: info.assets }), el('small', { text: info.detail })]);
  return el(`aside.tr-quote-bar.is-${info.kind}`, { 'aria-label': '交易报价摘要' }, [
    report,
    el('button.btn.btn-outline.btn-sm', {
      type: 'button', text: '看报价', 'aria-controls': target.id,
      onclick: () => {
        const bar = target.closest('.screen')?.querySelector('.appbar');
        if (bar) target.style.scrollMarginBlockStart = Math.ceil(bar.getBoundingClientRect().height + 8) + 'px';
        target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'start' });
      },
    }),
  ]);
}
