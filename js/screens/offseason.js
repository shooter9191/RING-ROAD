import {hasLeagueDesk} from '../ui/league-news-data.js';
import {durableOfficial} from '../sim/official-mode.js';
import {playOfficialMarketRound} from '../sim/official-market.js';
import {openingRosterIssues} from '../sim/ai-contract-ledger.js';
import {finishDraftOnDeparture} from '../sim/draft-assets.js';
import {tradeBooks} from '../ui/trade-desk-books.js';
import {usesOfficialTrade,trialOfficialTrade,reconcileTradeTeam} from '../sim/official-trade.js';
// 休赛期向导：成长 → 续约 → 选秀 → 补位 → 交易 → 开始下一季
import { focusReceiptText } from '../sim/rookie-development.js';
import { settleDraftFollowups } from '../sim/draft-followups.js';
import { hashStr } from '../ui/hash.js';
import { el, toast, rng, clamp, modal } from '../ui/dom.js';
import { appBar, money, sectionTitle } from '../ui/chrome.js';
import { playerFace } from '../ui/photo.js';
import { kitThumbnail } from '../ui/kit-preview.js';
import { payrollPanel, reviewSigning } from '../ui/offseason-finance.js';
import { pledgePanel } from '../ui/dynasty-pledges.js';
import { draftWishlistBoard, publicRookiePool, wishReport } from '../ui/draft-wishlist.js';
import { summerBidPanel } from '../ui/summer-bids.js';
import { openBidding } from '../sim/summer-contracts.js';
import { freeMarketFilters } from '../ui/offseason-market.js';
import { unusedSummerPicks } from '../ui/offseason-picks.js';
import { retiredUniform } from '../data/uniforms.js';
import { overallOf, teamProfile, posLabel } from '../sim/ratings.js';
import { needsFormatUpgrade } from '../sim/season-format.js';
import { saveState, loadState, preserveRosterOriginal, ROSTER_SIZE } from '../state.js';
import { buildOffers, applyRumorDiscount, tradeCard, tradeWorkspace, offerProposal, reviewTrade, leagueOffersDisclosure } from './trade.js';
import { makeWalkOn } from '../data/rookies.js';
import { bumpDex,stageDex } from '../ui/dex.js';
import { preparingFinal, durableSummerAction } from '../ui/final-summer-save.js';
import { marketSummary } from '../sim/social.js';
import { ensureTrades, tradeLimitReached, tradesLeft } from '../sim/market.js';
import {
  userDraftSlot, userPicksLeft, draftPickText, teamNameOf, pickLabel,
  lotteryNightOf, advanceLotteryNight, continueLotteryNight, syncDraftSlots, advanceDraft,
} from '../sim/draft-assets.js';
import { negotiationPanel } from './social.js';
import {
  resign, release, signPlayer, startNextSeason, canStartSeason, recomputeCap, refreshLineup,
  renewalQuote, nextCap, signingPrice, signingQuote, finalSeasonBudget, qualifiesForJersey, reducingFinalSummerDeficit,
  maybeRetireJersey, JERSEY_THRESHOLD, endDynasty, DYNASTY_MAX_SEASONS, flushHonors,
} from '../dynasty.js';


const SCOUT_TIERS = [
  { id: 'phys', cost: 3, spread: 8, acc: 0.6, name: '体测', desc: '三项区间 ±8' },
  { id: 'scrim', cost: 9, spread: 4, acc: 0.78, name: '对抗赛', desc: '区间 ±4 + 性格' },
  // 跟训很贵（20M 工资帽，赌错基本等于错过三年夺冠窗口），所以它得真的准
  { id: 'camp', cost: 20, spread: 2, acc: 0.94, name: '跟训', desc: '区间 ±2 + 球探态度' },
];
const PERSONAS = ['训练狂', '比赛型选手', '沉默寡言', '体能怪', '玻璃体质', '吃饼型', '要球权'];
const DEV_LABEL = (g) => (g >= 1.9 ? '晚熟（还能长）' : g >= 1.25 ? '正常发育' : '已定型');

/** 买一份报告：真实能力之外的噪声，永远不含上限 */
function makeReport(run, p, tier) {
  const r = rng((run.seed ^ hashStr(p.id) ^ (tier.cost * 7919)) >>> 0);
  const truth = !!p.phenom;
  // 命中率：越高档越准，但最高档也会撒谎（15% 的假货会被鉴定成「确信」）
  const verdictReal = r() < tier.acc ? truth : !truth;
  const noisy = (v) => Math.round(clamp(v + (r() - 0.5) * 2 * tier.spread, 25, 99));
  return {
    tier: tier.id,
    cost: tier.cost,
    verdict: verdictReal ? 'real' : 'flat',
    phys: noisy(p.r.phys),
    clutch: noisy(p.r.clutch),
    skill: noisy((p.r.off + p.r.play) / 2),
    dev: DEV_LABEL(p.growth || 1.5),
    persona: tier.cost >= 9 ? PERSONAS[Math.floor(r() * PERSONAS.length)] : null,
    confident: tier.cost >= 20 ? (verdictReal ? '确信' : '存疑') : null,
    spread: tier.spread,
  };
}

const STEPS = [
  { id: 'summary', label: '成长' },
  { id: 'cut', label: '降薪' },
  { id: 'resign', label: '续约' },
  { id: 'draft', label: '选秀' },
  { id: 'fill', label: '补位' },
  { id: 'trade', label: '交易' },
  { id: 'ready', label: '开赛' },
];

// 从「开季确认」回看选秀是临时换页。直到真实选人、球探等动作才写进度。
const reviewDraft = new WeakSet();
const terminal = off => off.seasonNo >= DYNASTY_MAX_SEASONS;
const stepsFor = off => terminal(off) ? STEPS.filter(s => s.id === 'summary' || s.id === 'ready') : STEPS;
const viewedStep = off => terminal(off) ? (off.step === 'summary' ? 'summary' : 'ready') : reviewDraft.has(off) ? 'draft' : off.step;

// 只在持久化成功后替换当前状态。旧标签或写满的存储不能假装已经开季/裁人。
function commitFinal(run, app, change) {
  if (app.state !== run || !run.offseason) return false;
  const res = durableSummerAction(run, (trial, onDex) => ({ok:!!change(trial, onDex)}));
  if (!res.ok && res.msg) toast(res.msg, 'bad');
  return res.ok;
}

function finalBudgetPanel(run, off, host, app, allowMoves) {
  const f = finalSeasonBudget(run);
  const panel = el('section.off-payroll', { 'aria-label': '第15季工资审核' });
  panel.append(el('h3', { text: '第15季工资审核' }),
    el('p', { text: `税后工资帽 $${money(f.limit)}M · 名单工资 $${money(f.payroll)}M · ${f.left < 0 ? '还需腾出' : '剩余'} $${money(Math.abs(f.left))}M` }),
    el('p', { text: '末季没有下一季抵税。8 份合同必须在税后帽额内；本季球探支出及临时预算不带入。' }));
  if (!allowMoves) return panel;
  panel.append(el('p', { text: '你可以手动裁员、签更便宜的人或交易。缺人时可签 $0 落选秀。' }));
  const list = el('div.review-list');
  for (const p of run.roster) {
    const row = playerRow(p, 'div', `合同 $${money(p.price || 0)}M`);
    const button = el('button.btn.btn-outline.btn-sm', { text: p.locked ? '解锁' : '裁员', 'aria-label': (p.locked ? '解锁' : '裁掉') + p.cn });
    button.onclick = () => modal({ title: (p.locked ? '解锁' : '裁掉') + p.cn + '？', trapFocus: true,
      body: p.locked ? '只解除交易锁，不会裁员。' : '此人将离队，开赛前须补齐 8 人。', actions: [{ label: '取消' },
        { label: p.locked ? '确认解锁' : '确认裁员', kind: 'btn-primary', onClick: () => {
          if (run.offseason !== off || !commitFinal(run, app, trial => {
            const current = trial.roster.find(x => x.id === p.id);
            if (!current || !!current.locked !== !!p.locked) return false;
            if (current.locked) current.locked = false;
            else { release(trial, p.id); refreshLineup(trial); }
            return true;
          })) return;
          paint(host, app);
        }}] });
    row.append(button); list.append(row);
  }
  panel.append(list); return panel;
}
function enterDraftAction(off) {
  if (reviewDraft.delete(off)) off.step = 'draft';
}

export function render(host, app) {
  const run = app.state;
  if (!run || !run.offseason) { app.go(run ? 'result' : 'title'); return; }
  paint(host, app);
}

function paint(host, app) {
  const run = app.state;
  const off = run.offseason;
  const step = viewedStep(off);
  if (host.dataset.step !== step) {
    host.scrollTop = 0;
    window.scrollTo(0, 0);
    host.dataset.step = step;
  }
  host.innerHTML = '';
  // 有人刚入选穹顶（退役/裁员/交易都算），在这第一时间告诉你
  const honors = reviewDraft.has(off) ? [] : flushHonors(run);

  host.append(appBar(run, {
    step: `休赛期 · 第 ${off.seasonNo} / ${DYNASTY_MAX_SEASONS} 季结束`,
    right: [
      ...(hasLeagueDesk(run)?[{label:'联盟画报',onClick:()=>app.go('social',{tab:'league-news',backLabel:'‹ 回休赛期',onBack:()=>app.go('offseason')})}]:[]),
      { label: '球队社媒', onClick: () => { saveState(run); app.go('social'); } },
    ],
    onExit: () => { saveState(run); app.go('title'); },
  }));

  const wrap = el('div.offseason');
  wrap.append(stepBar(run, off, host, app));
  if (step === 'summary') wrap.append(head(run));
  if (step === 'summary' || step === 'ready') {
    const pledge = pledgePanel(run);
    if (pledge) wrap.append(pledge);
  }
  const quoteDock = step === 'trade' ? el('div.off-trade-dock') : null;
  wrap.append(body(run, off, host, app, quoteDock));
  host.append(wrap);
  host.append(footer(run, off, host, app, quoteDock));
  if (honors.length) honorsCeremony(host, honors, run);
}

function head(run) {
  const h = el('div.off-head');
  const last = run.history?.[run.history.length - 1];
  const c = run.career || {};
  const finish = last?.champion ? '总冠军' : last?.seed > 8 ? '无缘季后赛'
    : ['止步首轮', '止步半决赛', '总决赛惜败'][last?.round] || '赛季回顾';
  h.append(el('span.report-label', { text: '第 ' + run.seasonNo + ' 季 · ' + finish }),
    el('h1', { text: last ? last.w + ' 胜 ' + last.l + ' 负' : '休赛期' }),
    el('p.sub', { text: '王朝累计 ' + (c.w || 0) + ' 胜 ' + (c.l || 0) + ' 负 · ' + (c.titles || 0) + ' 冠' }));
  if (run.seasonNo >= DYNASTY_MAX_SEASONS) h.append(el('p.sub', { text: '最后一个休赛期，仅已退役球衣计分。' }));
  return h;
}

function stepBar(run, off, host, app) {
  const bar = el('div.off-steps');
  const steps = stepsFor(off);
  const idx = steps.findIndex((s) => s.id === viewedStep(off));
  steps.forEach((s, i) => {
    const chip = el('button.off-step' + (i === idx ? '.is-now' : '') + (i < idx ? '.is-done' : ''));
    if (i === idx) chip.setAttribute('aria-current', 'step');
    const last = s.id === 'ready' && run.seasonNo >= DYNASTY_MAX_SEASONS;
    chip.append(el('span', { text: last ? '收官' : s.label }));
    chip.onclick = () => {
      // 直接跳到选秀之后等同跳过仪式。以后回「选秀」只看已保存的结果。
      if (!terminal(off) && i > STEPS.findIndex((step) => step.id === 'draft')) {
        advanceLotteryNight(off, { skip: true });
        continueLotteryNight(off);
        settleDraftFollowups(run, off);
      }
      reviewDraft.delete(off);
      off.step = s.id;
      saveState(run);
      paint(host, app);
    };
    if (openBidding(run)?.pending && s.id !== 'fill') chip.disabled = true;
    bar.append(chip);
  });
  return bar;
}

function body(run, off, host, app, quoteDock) {
  const box = el('div.off-body');
  switch (viewedStep(off)) {
    case 'summary': box.append(summaryStep(run, off)); break;
    case 'cut': box.append(cutStep(run, off, host, app)); break;
    case 'resign': box.append(resignStep(run, off, host, app)); break;
    case 'draft': box.append(draftStep(run, off, host, app)); break;
    case 'fill': box.append(fillStep(run, off, host, app)); break;
    case 'trade': box.append(tradeStep(run, off, host, app, quoteDock)); break;
    default: box.append(readyStep(run, off, host, app));
  }
  return box;
}

function reviewPlayer(run, a) {
  return run.roster.find(p => p.id === a.pid) || { ...a, id: a.pid };
}

function cutStep(run, off, host, app) {
  return negotiationPanel(run, () => paint(host, app));
}

function summaryStep(run, off) {
  const sec = el('section.off-sec');

  // 先报喜：这个夏天谁上了穹顶
  if (off.honored && off.honored.length) {
    const rafters = el('div.rafters-banner');
    for (const j of off.honored) {
      const card = el('div.rafters-card');
      card.append(kitThumbnail(retiredUniform(j,run),j.num,128));
      card.append(el('span.rb-num', { text: `#${j.num}` }));
      const txt = el('div.rb-text');
      txt.append(el('b', { text: j.cn }));
      txt.append(el('span', {
        text: `效力 ${j.seasons} 季 · ${j.titles} 冠 · 队史 ${j.pts} 分 · 巅峰 ${j.peak}`,
      }));
      card.append(txt);
      card.append(el('em.rb-tag', { text: '球衣退役' }));
      rafters.append(card);
    }
    sec.append(rafters);
  }


  // 上季个人荣誉（MVP / 最佳阵容 / 全明星）
  if (off.awards && off.awards.length) {
    const box = el('div.off-awards');
    box.append(el('b', { text: '上季个人荣誉' }));
    const row = el('div.award-list');
    const winners = new Map();
    for (const a of off.awards) {
      if (!winners.has(a.cn)) winners.set(a.cn, []);
      winners.get(a.cn).push(a.label);
    }
    for (const [name, honors] of winners) {
      const p = off.aged.find(a => a.cn === name);
      const line = el('div.award-winner');
      if (p) line.append(playerFace(reviewPlayer(run, p), { cls: 'award-face', num: false }));
      line.append(el('b', { text: name }), el('span', { text: honors.join(' · ') }));
      row.append(line);
    }
    box.append(row);
    sec.append(box);
  }

  sec.append(sectionTitle('球员变化', '26 岁前仍有成长空间，30 岁后可能下滑。'));
  // 这一季刚在联盟登场的新面孔
  if (!terminal(off) && off.entrants && off.entrants.length) {
    const box = el('details.report-info');
    box.append(el('summary', { text: `下季联盟新面孔 · ${off.entrants.length} 人` }));
    const row = el('div.oe-row');
    for (const p of off.entrants) {
      row.append(el('span', { text: `${p.pos} ${p.cn} ${p.overall}` }));
    }
    box.append(row);
    sec.append(box);
  }
  const list = el('div.review-list');
  for (const a of off.aged) {
    const p = reviewPlayer(run, a);
    const row = playerRow({ ...p, age: a.age, overall: a.after }, 'div');
    const diff = Math.round((a.after - a.before) * 10) / 10;
    const status = a.retire ? '退役' : off.expiring.includes(a.pid) && run.roster.includes(p) ? '合同到期' : '';
    const info = row.querySelector('.market-bio');
    info.querySelector('span').textContent += ' · 效力 ' + (a.seasons || 1) + ' 季';
    if (a.development) info.append(el('small', { text: focusReceiptText(a.development) }));
    if (status) {
      row.classList.add('is-pending');
      info.append(el('small', { text: status }));
    }
    const rating = row.querySelector('.market-rating');
    rating.firstChild.textContent = a.after.toFixed(1);
    rating.append(el('span.rating-change' + (diff < 0 ? '.down' : '.up'), {
      text: '上季 ' + a.before.toFixed(1) + '  ' + (diff > 0 ? '+' : '') + diff.toFixed(1),
      'aria-label': '上季 ' + a.before.toFixed(1) + '，变化 ' + diff,
    }));
    list.append(row);
  }
  if (off.retired.length) {
    list.append(el('p.off-note', { text: `退役 ${off.retired.length} 人。${terminal(off) ? '本季已收官，无需补人。' : `名单还剩 ${run.roster.length} 个，得补人。`}` }));
  }
  sec.append(list);
  sec.append(el('p.off-note', {
    text: `挂上穹顶的门槛是队史评分 ${JERSEY_THRESHOLD}：冠军最重，其次是效力年限和队史总得分。`,
  }));
  return sec;
}

function resignStep(run, off, host, app) {
  const sec = el('section.off-sec');
  const exp = (run.roster || []).filter((p) => off.expiring.includes(p.id));
  const quotes = exp.map(p => renewalQuote(run, p));
  sec.append(el('h2.market-title', {}, ['合同续约', el('small', { text: exp.length + ' 人到期' })]));
  if (!exp.length) {
    sec.append(el('p.off-empty', { text: '所有合同已处理' }));
    sec.append(payrollPanel(run, exp));
    return sec;
  }
  sec.append(payrollPanel(run, exp), overCapBar(run, off, host, app));
  exp.forEach((p, i) => {
    const { price, left } = quotes[i];
    const row = playerRow(p, 'div');
    const actions = el('div.renew-actions');
    actions.append(el('span', { text: `原薪 $${money(p.price || 0)}M` }),
      el('strong', { text: `续约 $${money(price)}M` }));
    const yes = el('button.renew-yes', { 'aria-label': '续约' + p.cn, text: left < 0 && !off.overCap && !reducingFinalSummerDeficit(run, left) ? '差 $' + money(-left) + 'M' : '续约' });
    yes.disabled = left < 0 && !off.overCap && !reducingFinalSummerDeficit(run, left);
    yes.onclick = () => {
      if (run.offseason !== off) return;
      const keep = state => (state.offseason.expiring || []).includes(p.id)
        ? resign(state, p.id, 3, { overCap: !!state.offseason.overCap }) : {ok:false,msg:'这份合同已处理'};
      const r = preparingFinal(run) ? durableSummerAction(run, keep) : keep(run);
      if (!r.ok) { toast(r.msg, 'bad'); return; }
      if (!r.durable) saveState(run);
      paint(host, app);
    };
    const no = el('button.renew-no', { 'aria-label': '放走' + p.cn, text: '放走' });
    no.onclick = () => modal({
      title: '放走' + p.cn + '？',
      body: '这会空出一个名额，需要通过选秀或补位重新填满。',
      actions: [{ label: '取消' }, { label: '确认放走', kind: 'btn-primary', onClick: () => {
        if (run.offseason !== off) return;
        if (preparingFinal(run)) {
          if (!commitFinal(run, app, trial => trial.offseason.expiring.includes(p.id) && release(trial,p.id).ok)) return;
        } else { release(run, p.id); saveState(run); }
        paint(host, app);
      } }],
    });
    actions.append(no, yes);
    row.append(actions);
    sec.append(row);
  });
  return sec;
}

function playerRow(p, tag, status = '') {
  const rating = Math.round(p.overall ?? overallOf(p.r));
  const row = el(tag + '.market-player');
  const info = el('div.market-bio', {}, [
    el('b', { text: p.cn }), el('span', { text: `${posLabel(p)} · ${p.age} 岁` }),
  ]);
  if (status) info.append(el('small', { text: status }));
  row.append(playerFace(p, { cls: 'market-face', num: false }), info,
    el('div.market-rating', {}, [el('b', { text: rating })]));
  if (rating >= 95) row.classList.add('is-legend');
  return row;
}

function overCapBar(run, off, host, app) {
  const bar = el('div.market-switch');
  const forecast = nextCap(run);
  const box = el('button', { role: 'switch', 'aria-checked': String(!!off.overCap), text: '超帽签约' });
  box.onclick = () => {
    if (preparingFinal(run)) {
      if (run.offseason !== off || !commitFinal(run, app, trial => {
        if (reviewDraft.has(off)) trial.offseason.step = 'draft';
        trial.offseason.overCap = !trial.offseason.overCap;return true;
      })) return;
      reviewDraft.delete(off);paint(host, app);return;
    }
    enterDraftAction(off);
    off.overCap = !off.overCap;
    saveState(run);
    paint(host, app);
  };
  bar.append(box);
  if (forecast.tax || off.overCap) {
    bar.append(el('small', { text: `超帽计税 50% · 下季工资帽预计 $${money(forecast.limit)}M` }));
  }
  return bar;
}

function lotteryRows(run, label, rows, badgeOf) {
  const block = el('div.lotto-board');
  block.append(el('h3', { text: label }));
  const list = el('ul.lotto-list', { 'aria-label': label });
  for (const row of rows) {
    const { orig, owner } = row;
    const line = el('li.lotto-pick' + (owner === 'me' ? '.is-mine' : ''));
    line.append(el('b.lotto-num', { text: badgeOf(row) }));
    const team = el('span.lotto-team');
    team.append(el('strong', { text: teamNameOf(run, orig) }),
      el('small', { text: orig !== owner ? `现归 ${teamNameOf(run, owner)}${owner === 'me' ? '（你）' : ''}`
        : owner === 'me' ? '你的原签' : '原队持有' }));
    line.append(team);
    list.append(line);
  }
  block.append(list);
  return block;
}

function lotteryStep(run, off, night, host, app) {
  const sec = el('section.off-sec.tr-draft.lottery-night');
  const headings = sectionTitle(`乐透抽签夜 · 第 ${off.draft.year} 届`,
    night.next !== null ? '8 支未进季后赛的球队争前四签，从第四签翻到状元签。' : '首轮顺位已揭晓，抽签时的签位归属如下。');
  headings.setAttribute('tabindex', '-1');
  headings.dataset.lotteryFocus = '';
  sec.append(headings);

  if (night.next !== null) {
    const actions = el('div.lotto-actions');
    const reveal = el('button.btn.btn-primary', { text: `揭晓第 ${night.next} 顺位` });
    const skip = el('button.btn.btn-outline', { text: '跳过，直接看结果' });
    reveal.dataset.lotteryNext = '';
    const turn = (skipReveal) => {
      const current = off.draft.lotteryNight;
      const previous = { ...current };
      if (!advanceLotteryNight(off, { skip: skipReveal })) return;
      enterDraftAction(off);
      const priorReports = run.draftFollowupReports;
      settleDraftFollowups(run, off);
      if (!saveState(run)) {
        Object.assign(current, previous);
        if (priorReports === undefined) delete run.draftFollowupReports;
        else run.draftFollowupReports = priorReports;
        toast('进度未保存，请确认浏览器存储可用再试', 'bad');
        return;
      }
      paint(host, app);
      (host.querySelector('[data-lottery-next]') || host.querySelector('[data-lottery-focus]'))?.focus();
    };
    reveal.onclick = () => turn(false);
    skip.onclick = () => turn(true);
    actions.append(reveal, skip);
    sec.append(actions);
  }

  if (publicRookiePool(run).length) {
    const prep = el('details.off-tips.dra-draft-prep');
    prep.append(el('summary', { text:'选前准备 · 查看本届名单、收藏目标' }));
    prep.ontoggle = () => {
      if (prep.open && prep.children.length === 1) prep.append(draftWishlistBoard(run));
    };
    sec.append(prep);
  }
  const boards = el('div.lotto-boards');
  const orderBadge = (p) => `#${p.number}`;
  if (night.top.length) boards.append(lotteryRows(run, '已揭晓 · 前四签', night.top, orderBadge));
  if (night.next === null) {
    boards.append(lotteryRows(run, '其余首轮顺位', night.rest, orderBadge));
    if (night.owned.length) sec.append(el('p.draft-terms', { text: `抽签时你持有：${night.owned.map((p) => `第 ${p.number} 顺位（原属${teamNameOf(run, p.orig)}）`).join('、')}` }));
    else sec.append(el('p.draft-terms', { text: '抽签时你没有持有首轮签。' }));
  } else {
    boards.append(lotteryRows(run, '状元签概率', night.odds, (p) => `${p.chance.toFixed(1)}%`));
  }
  sec.append(boards);
  return sec;
}

function pickRookie(run, off, p, host, app) {
  reviewSigning(run, p, { rookie: true }, (res) => {
    toast(res.cut ? `${p.cn} 加入，${res.cut.cn} 被裁` : `${p.cn} 加入球队`, 'good');
    reviewDraft.delete(off);
    if (!res.durable) {
      off.step = userPicksLeft(off) > 0 ? 'draft' : 'fill';
      saveState(run);
    }
    paint(host, app);
  });
}

function draftStep(run, off, host, app) {
  if (!off.draft) return legacyDraftStep(run, off, host, app);
  // 旧档可能带着交易前的棋盘快照：进选秀页先与资产表同步并推进 AI 签。
  if (!reviewDraft.has(off)) {
    syncDraftSlots(run, off);
    advanceDraft(run, off);
  } else if (!off.draft.complete && (!userDraftSlot(off) || userDraftSlot(off).owner !== 'me' ||
      !run.league?.picks?.some(p => p.id === userDraftSlot(off).assetId && p.owner === 'me'))) {
    // 仅用于旧棋盘与市场归属不一致的存档：用户点击后才按原规则同步及推进 AI。
    return el('section.off-sec', {}, [sectionTitle('选秀大会', '签位归属有更新，按当前资产继续。'),
      el('button.btn.btn-primary', { type:'button', text:'继续选秀', onclick:() => { enterDraftAction(off); paint(host, app); } })]);
  }
  const d = off.draft;
  const night = lotteryNightOf(off);
  if (night && !night.viewed) return lotteryStep(run, off, night, host, app);
  const sec = el('section.off-sec.tr-draft');
  sec.append(sectionTitle(`选秀大会 · 第 ${d.year} 届`, draftPickText(off)));
  if (night?.viewed) {
    const history = el('details.off-tips.lottery-night');
    history.append(el('summary', { text: '查看抽签结果' }),
      lotteryRows(run, '首轮顺位 · 抽签时归属', [...night.top].reverse().concat(night.rest), (p) => `#${p.number}`));
    sec.append(history);
  }

  const board = el('div.dra-board');
  const mine = d.slots.slice(d.next).filter((s) => s.owner === 'me');
  for (const s of mine) {
    const idx = d.slots.indexOf(s);
    board.append(el('span.dra-chip', { text: `你的签：第 ${s.round} 轮 · 第 ${(idx % 16) + 1} 顺位 · 原属${teamNameOf(run, s.orig)}` }));
  }
  if (!mine.length) {
    const picked = d.log.filter((x) => x.owner === 'me');
    board.append(el('span.dra-chip.done', { text: picked.length ? `你的本届选人：${picked.map((x) => x.cn).join('、')}` : '你本届没有选秀签' }));
  }
  sec.append(board);

  const aiPicks = d.log.filter((x) => x.owner !== 'me');
  const recent = aiPicks.slice(-4).reverse();
  const earlierReal = aiPicks.filter((x) => x.realRookie && !recent.includes(x));
  if (earlierReal.length) {
    sec.append(el('p.draf-ai-log', { text: '已被选中的真人新秀：' + earlierReal.map((x) => `${x.cn}（${teamNameOf(run, x.owner)}）`).join('、') }));
  }
  if (recent.length) {
    const note = el('p.draf-ai-log');
    note.textContent = '刚被选走：' + recent.map((x) => `${x.cn}${x.realRookie ? ' · 真人新秀' : ''}（${x.pos} ${Number(x.overall).toFixed(1)}，${teamNameOf(run, x.owner)}）`).join(' → ');
    sec.append(note);
  }
  if (d.complete) {
    const report = wishReport(run);
    if (report) sec.append(report);
    sec.append(el('p.off-empty', { text: '本届选秀已结束。没被选中的年轻人会回到自由市场。' }));
    return sec;
  }

  const slot = userDraftSlot(off);
  if (!slot) {
    sec.append(el('p.off-empty', { text: '剩余签位自动进行中。' }));
    return sec;
  }
  const header = el('div.dra-clock');
  header.append(el('span', { text: '轮到你选' }), el('b', { text: `第 ${slot.round} 轮 · 第 ${(d.next % 16) + 1} 顺位` }), el('em', { text: `原属 ${teamNameOf(run, slot.orig)}` }));
  sec.append(header);

  const full = run.roster.length >= ROSTER_SIZE;
  sec.append(el('p.draft-terms', { text: '新秀合同 6.5 折，25 岁前持续成长；越晚选越要接受别人挑剩的，也可能捡到隐藏成长的宝。' + (full ? '名单已满，点选新秀后由你决定谁离队。' : '') }));
  if (!full) sec.append(overCapBar(run, off, host, app));
  sec.append(draftWishlistBoard(run, p => rookieCard(run, off, p, host, app)));
  return sec;
}

function rookieCard(run, off, p, host, app) {
  const flagged = p.scout === 'phenom';
  const card = flagged ? el('div.draft-card.is-phenom') : el('button.draft-card');
  const top = el('div.dc-top');
  top.append(playerFace(p, { cls: 'rookie-face', num: false }));
  top.append(el('span.of-pos', { text: posLabel(p) }));
  top.append(el('b', { text: p.cn }));
  top.append(el('span.dc-ovr', { text: String(Math.round(p.overall)) }));
  card.append(top);
  const money2 = money(signingPrice(run, p, true));
  const reports = run.scoutReports || {};
  const rep = reports[p.id];
  if (!flagged) {
    card.append(el('span.dc-meta', {
      text: `${p.realRookie ? '真人新秀 · ' : ''}${p.age} 岁 · $${money2}M（市价 $${money(p.salary)}M） · ${p.traits.join(' / ') || '没有标签'}`,
    }));
  } else {
    card.append(el('span.dc-meta', {
      text: `${p.age} 岁 · $${money2}M · 球探只给了个标签：天选之子（报告只测现在，测不出上限）`,
    }));
    if (rep) {
      const pg = el('div.dc-report-detail');
      pg.append(el('b', { text: `球探报告 · ${(SCOUT_TIERS.find((t) => t.id === rep.tier) || {}).name || '体测'}` }));
      pg.append(el('span', {
        text: `身体 ${rep.phys} ±${rep.spread} · 关键球 ${rep.clutch} ±${rep.spread} · 技术 ${rep.skill} ±${rep.spread}`,
      }));
      pg.append(el('span', { text: `发育：${rep.dev}${rep.persona ? ` · 性格：${rep.persona}` : ''}${rep.confident ? ` · 球探：${rep.confident}` : ''}` }));
      pg.append(el('em' + (rep.verdict === 'real' ? '.good' : ''), {
        text: rep.verdict === 'real' ? '球探倾向：身体条件很特别' : '球探倾向：没什么特别的',
      }));
      if (rep.cost < 20) pg.append(el('i', { text: '报告只能提高命中率，永远不是答案。' }));
      card.append(pg);
    }
    const report = el('span.dc-report');
    for (const tier of SCOUT_TIERS) {
      if (rep && rep.cost >= tier.cost) continue;
      const buy = el('button.btn.btn-ghost.btn-sm', {
        text: rep ? `升级到${tier.name} $${tier.cost}M` : `${tier.name} $${tier.cost}M`,
      });
      const extra = Math.max(0, tier.cost - (rep ? rep.cost : 0));
      buy.disabled = run.cap - extra < 0;
      buy.title = tier.desc;
      buy.onclick = (ev) => {
        ev.stopPropagation();
        if (run.cap - extra < 0) { toast(`工资帽只剩 $${money(run.cap)}M，买不起`, 'bad'); return; }
        run.scoutSpend = Math.round(((run.scoutSpend || 0) + extra) * 10) / 10;
        enterDraftAction(off);
        (run.scoutReports ||= {})[p.id] = makeReport(run, p, tier);
        recomputeCap(run);
        saveState(run);
        toast(`球探报告到手（${tier.name}），花了 $${extra}M 工资帽`, 'good');
        paint(host, app);
      };
      report.append(buy);
    }
    card.append(report);
    if (rep) card.append(el('span.dc-fee-note', { text: '侦察费已扣工资帽，签不签都不退。' }));
  }
  const choose = () => pickRookie(run, off, p, host, app);
  if (flagged) card.append(el('button.btn.btn-outline.btn-sm', { type:'button', text:'选择这名新秀', onclick:choose }));
  else card.onclick = choose;
  return card;
}

function legacyDraftStep(run, off, host, app) {
  const sec = el('section.off-sec');
  // 上季排名越差，签位越靠前（16 队：倒数第一拿状元）
  const pickNo = Math.max(1, Math.min(16, 17 - (run.season.seed || 8)));
  const full = run.roster.length >= ROSTER_SIZE;
  sec.append(sectionTitle('选秀大会', '第 ' + pickNo + ' 顺位 · 剩余 ' + (off.picksLeft || 0) + ' 个签'));
  if (!off.picksLeft) {
    sec.append(el('p.off-empty', { text: '今年的签已经用完了。' }));
    return sec;
  }
  sec.append(el('p.draft-terms', { text: '新秀合同 6.5 折，25 岁前持续成长。' + (full ? '名单已满，点选新秀后由你决定谁离队。' : '') }));
  if (!full) sec.append(overCapBar(run, off, host, app));
  sec.append(draftWishlistBoard(run, p => rookieCard(run, off, p, host, app)));
  return sec;
}

function fillStep(run, off, host, app) {
  const sec = el('section.off-sec');
  const need = ROSTER_SIZE - run.roster.length;
  if (finalSeasonBudget(run) && !openBidding(run)) sec.append(finalBudgetPanel(run, off, host, app, true));
  sec.append(el('h2.market-title', { text: '自由球员' }));
  if (off.draft?.complete && (!off.draft.lotteryNight || off.draft.lotteryNight.viewed)) {
    const report = wishReport(run);
    if (report) sec.append(report);
  }
  const bids = summerBidPanel(run, () => {
    const saved = saveState(run);
    if (!saved) toast('本次操作只在当前页，尚未写入存档', 'bad');
    paint(host, app);
  });
  if (bids) sec.append(bids);
  if (openBidding(run)) return sec;
  const official=durableOfficial(run);
  function commitSummer(action,dexId){
    if(app.state!==run||run.offseason!==off)return {ok:false,msg:'画面已过期，请回到补位页重试'};
    const d=structuredClone(run),flush=stageDex(d);
    try{const res=action(d);if(!res.ok)return {ok:false,msg:res.reason||res.msg};
      if(dexId)bumpDex(d,dexId);
      if(!saveState(d,{activate:false,notify:false}))return {ok:false,msg:'未写入，请回标题载入最新存档或释放空间。'};
      Object.assign(run,d);flush();return res;
    }catch(e){return {ok:false,msg:e.message};}
  }
  const passActions=(all=false)=>{
    const res=commitSummer(d=>{let n=0;do{
      const x=playOfficialMarketRound(d,{round:(d.offseason.publicRound||0)+1,pass:true});if(!x.ok)return x;n++;
      if(all&&n>=20&&openingRosterIssues(d,d.seasonNo+1).length)return {ok:false,reason:'有正式合同仍未能完成，未结算任何轮次'};
    }while(all&&openingRosterIssues(d,d.seasonNo+1).length);return {ok:true,n};});
    toast(res.ok?'已结算 '+res.n+' 轮，真实签约已记账':res.msg,res.ok?'good':'bad');if(res.ok)paint(host,app);
  };
  if(official){
    const turns=el('section.walkon-box',{'aria-label':'普通自由市场轮次'});
    turns.append(el('b',{text:'普通自由市场 · 各队轮流补位'}));
    if(!off.draft?.complete){
      turns.append(el('p',{text:'先完成本届选秀，再进入普通自由市场。'}));
      turns.append(el('button.btn.btn-outline.btn-sm',{text:'放弃剩余自有签，让 AI 完成本届选秀',onclick:()=>modal({title:'放弃本届剩余选秀签？',body:'只放弃你还没用的本届签；其他球队会按真实顺位选择。',trapFocus:true,
        actions:[{label:'留住签位'},{label:'确认弃签',onClick:()=>{
          const x=commitSummer(d=>{finishDraftOnDeparture(d);return {ok:!!d.offseason.draft.complete};});
          if(x.ok)paint(host,app);else toast(x.msg||'未完成选秀','bad');
        }}]})}));sec.append(turns);return sec;
    }
    const issues=openingRosterIssues(run,run.seasonNo+1),n=(off.publicRound||0)+1;
    turns.append(el('p',{text:'第 '+n+' 轮。你可以选一名自由球员，也可以跳过；之后每支 AI 队按真实空位、合同和工资最多行动一次。和上方两轮加价竞标分开。'}));
    turns.append(el('button.btn.btn-outline.btn-sm',{text:'跳过我的本轮报价',onclick:()=>passActions(false)}));
    const overs=issues.filter(x=>x.code==='count'&&x.count>8);
    if(overs.length){
      turns.append(el('p',{text:run.roster.length!==8?'请先把本队补裁至八人，再处理对手的超员名单。':'这笔交易已成交。对手要按自己的轮换和合同裁员，不能再签一人来跳过。'}));
      for(const e of overs)turns.append(el('button.btn.btn-outline.btn-sm',{text:'处理超员球队 · '+teamNameOf(run,e.teamId),disabled:run.roster.length!==8,onclick:()=>{
        const x=commitSummer(d=>reconcileTradeTeam(d,e.teamId));if(!x.ok)toast(x.msg,'bad');else paint(host,app);
      }}));
    }
    if(issues.length&&!overs.length)turns.append(el('button.btn.btn-outline.btn-sm',{text:'本季不再报价，推进到各队补齐',onclick:()=>passActions(true)}));
    sec.append(turns);
  }
  const excess=official&&run.roster.length>ROSTER_SIZE;
  if (excess || canStartSeason(run).code === 'official-cap') {
    const label=excess?'调整新季人数':'调整新季工资';
    const high = el('section.walkon-box', {role:'region','aria-label':label});
    high.append(el('b',{text:label}), el('p',{text:'从这里选择离队球员，再用公共市场或 $0 落选秀补满八人。不会自动改合同或裁人。'}));
    const choices=el('div.wo-row');
    for(const player of run.roster.filter(p=>excess||p.price>0)) {
      const locked=!!player.locked;
      const act=locked?'先解锁':'选择裁掉';
      choices.append(el('button.btn.btn-outline.btn-sm',{text:act+' '+player.cn+' · $'+money(player.price)+'M',onclick:()=>modal({
        title:locked?'解锁 '+player.cn+'？':'确认裁掉 '+player.cn+'？',
        body:locked?'这一步只解除锁定，不会让他离队。':'他将进入公共自由市场。剩余合同不会自动降薪，开赛前仍须补满八人。',
        trapFocus:true,actions:[{label:'取消'},{label:locked?'仅解锁':'确认裁掉',onClick:()=>{
          if(app.state!==run||run.offseason!==off||(!(official&&run.roster.length>8)&&canStartSeason(run).code!=='official-cap'))return;
          const trial=trialOfficialTrade(run),q=trial?.roster.find(x=>x.id===player.id);
          if(!q||!!q.locked!==locked)return;
          if(locked)q.locked=false;else {release(trial,q.id);refreshLineup(trial);}
          if(!saveState(trial,{activate:false,notify:false})){toast('调整未保存，请回标题载入最新存档','bad');return;}
          Object.assign(run,trial);paint(host,app);
        }}]})}));
    }
    high.append(choices);sec.append(high);
  }
  const full = need <= 0;
  if (full) sec.append(el('p.draft-terms', { text: '八人名单已满。仍可看自由市场；签人前由你决定谁离队。' }));
  const market = marketSummary(run);
  const controls = overCapBar(run, off, host, app);
  controls.prepend(el('span', { text: market.tier.name + (market.discount ? ' · 签约价已减 ' + Math.round(market.discount * 100) + '%' : '') }));
  if(!official)sec.append(controls);
  const list = el('div.market-list');
  const marketCard = (p, cut) => {
    const price = signingPrice(run, p);
    const gap = Math.round((price - run.cap) * 10) / 10;
    const card = playerRow(p, 'button', p.marketStar ? '★ 球星来投' : p.undrafted ? '落选新秀' : p.freshEntrant ? '本季新登场' : '');
    const values = card.lastElementChild;
    values.append(el('span', { text: `$${money(price)}M` }));
    if (cut) {
      const q = signingQuote(run, p, { market: true, cutId: cut.id, overCap: true });
      values.append(el('small', { text: !q.ok ? '当前不可签' : (q.left >= 0 ? '换后剩 ' : '换后超帽 ') + '$' + money(Math.abs(q.left)) + 'M' }));
    } else if (full) values.append(el('small', { text: '选择替换' }));
    else if (gap > 0) values.append(el('small', { text: (off.overCap ? '超帽 ' : '差 ') + '$' + money(gap) + 'M' }));
    card.onclick = () => {
      if(official){
        reviewSigning(run,p,{market:true},()=>{toast(p.cn+' 已签约，本轮已结算','good');paint(host,app);},cut?.id,cutId=>commitSummer(d=>playOfficialMarketRound(d,{round:(d.offseason.publicRound||0)+1,playerId:p.id,cutId,deferDex:true}),p.id));return;
      }
      if (!full && gap > 0 && !off.overCap) {
        const bar = host.querySelector('.off-bar');
        bar.querySelector('.market-alert')?.remove();
        const alert = el('div.market-alert', { role: 'status' }, [
          el('span', { text: `还差 $${money(gap)}M` }),
          el('button', { text: '开启超帽', onclick: () => controls.querySelector('button').click() }),
        ]);
        bar.prepend(alert);
        list.querySelector('.is-selected')?.classList.remove('is-selected');
        card.classList.add('is-selected');
        return;
      }
      reviewSigning(run, p, { market: true }, (res) => {
        toast(res.cut ? `${p.cn} 签约，${res.cut.cn} 离队` : `${p.cn} 签约`, 'good');
        if (!res.durable) saveState(run);
        paint(host, app);
      }, cut?.id);
    };
    return card;
  };
  const filters = freeMarketFilters(run, ({ players, cut, needsCut, total }) => {
    list.replaceChildren(...players.map(p => marketCard(p, cut)));
    if (!players.length && !needsCut) list.append(el('p.off-empty', {
      text: total ? '没人符合这组条件，试试别的位置或放宽工资限制。' : '本季自由市场没有待签球员。',
    }));
  });
  sec.append(filters, list);

  if (full) return sec;
  // 兜底：钱花光了也得能把名单凑满，不然开不了下一季
  const walk = el('div.walkon-box');
  walk.append(el('b', { text: '钱花光了？签落选秀凑数' }));
  walk.append(el('p', { text: '$0 合同、综合 60，不占工资帽。练得出来算你赚，练不出来至少能开季。' }));
  const row = el('div.wo-row');
  const POS5 = ['PG', 'SG', 'SF', 'PF', 'C'];
  for (const pos of POS5) {
    const b = el('button.btn.btn-outline.btn-sm', { text: `${pos} · 落选秀` });
    b.onclick = () => {
      if (finalSeasonBudget(run)) {
        if (run.offseason !== off || !commitFinal(run, app, (trial, onDex) => {
          if (trial.roster.length >= ROSTER_SIZE) return false;
          const player = makeWalkOn(trial, pos);
          return signPlayer(trial, player, { walkOn: true, onDex }).ok;
        })) return;
        toast('已签下 $0 落选秀', 'good'); paint(host, app); return;
      }
      const p = makeWalkOn(run, pos);
      const res = signPlayer(run, p, { walkOn: true });
      if (!res.ok) { toast(res.msg, 'bad'); return; }
      toast(`${p.cn}（综合 60）加入，合同 $0`, 'good');
      saveState(run);
      paint(host, app);
    };
    row.append(b);
  }
  walk.append(row);
  sec.append(walk);
  return sec;
}

function tradeStep(run, off, host, app, quoteDock) {
  const sec = el('section.off-sec');
  const t = ensureTrades(run);
  sec.append(sectionTitle('交易市场', `全季常规赛和休赛期合计 3 笔 · 本季还剩 ${tradesLeft(run)} 笔`));
  if (tradeLimitReached(run)) {
    const done = el('div.tr-done');
    done.append(el('h3', { text: '本季三笔交易额度已用完' }));
    done.append(el('p', { text: '下一季常规赛开始时会恢复 3 笔额度。' }));
    sec.append(done);if(usesOfficialTrade(run))sec.append(tradeBooks(run));
    return sec;
  }
  if (!t.offers.length) t.offers = buildOffers(run);
  applyRumorDiscount(run);
  const list = el('div.offers');
  for (const o of t.offers) {
    const { card, btn } = tradeCard(run, o);
    if (!card) continue;
    btn.onclick = () => reviewTrade(run, offerProposal(o), () => paint(host, app));
    list.append(card);
  }
  const market = leagueOffersDisclosure(list);
  sec.append(tradeWorkspace(run, () => paint(host, app), app, { showOffers: market.show, quoteDock }), market.node);
  return sec;
}

function readyStep(run, off, host, app) {
  const sec = el('section.off-sec');
  const ending = run.seasonNo >= DYNASTY_MAX_SEASONS;
  sec.append(ending
    ? sectionTitle('王朝收官', '结算只计已经升上穹顶的退役球衣。')
    : sectionTitle('开赛名单', `第 ${(run.seasonNo || 1) + 1} 季 · ${run.roster.length} / ${ROSTER_SIZE} 人`));
  if (ending) {
    sec.append(el('p.off-note', { text: '没有第16季，不必续签或补人。已记入的胜负、荣誉及退役球衣不变。' }));
    // 原有到期球员的告别仍可触发他实际挣得的球衣；不能签、换或新造队史。
    for (const p of run.roster.filter(p => off.expiring.includes(p.id) && qualifiesForJersey(p))) {
      const b = el('button.btn.btn-outline', { text: '合同到期 · 送别' + p.cn });
      b.onclick = () => modal({ title: '送别' + p.cn + '？', body: '按已有队史结算这份到期合同；也可以保留原名单直接收官。', trapFocus: true,
        actions: [{ label: '取消' }, { label: '确认放走', onClick: () => {
          if (run.offseason === off && commitFinal(run, app, r => release(r, p.id).ok)) paint(host, app);
        }}] });
      sec.append(b);
    }
    return sec;
  }

  if (finalSeasonBudget(run)) sec.append(finalBudgetPanel(run, off, host, app, false));

  // 纸面实力对比：让玩家知道这个夏天是赚了还是亏了
  const now = Math.round(teamProfile(run).overall * 10) / 10;
  const before = run.paperBefore ?? now;
  const d = Math.round((now - before) * 10) / 10;
  const panel = el('div.paper-panel');
  const cell = (label, val) => {
    const c = el('div.pp-cell');
    c.append(el('span', { text: label }));
    c.append(el('b', { text: String(val) }));
    return c;
  };
  panel.append(cell('上季纸面', before.toFixed(1)));
  panel.append(el('div.pp-arrow', { text: '→' }));
  panel.append(cell('现在', now.toFixed(1)));
  const delta = el('div.pp-delta' + (d >= 0 ? '.up' : '.down'));
  delta.append(el('b', { text: `${d >= 0 ? '+' : ''}${d.toFixed(1)}` }));
  delta.append(el('span', { text: d >= 0 ? '这个夏天赚了' : '这个夏天亏了' }));
  panel.append(delta);
  sec.append(panel);

  const tips = el('details.off-tips');
  const dims = { 进攻: 'off', 防守: 'def', 组织: 'play', 篮板: 'reb', 体能: 'phys', 关键球: 'clutch' };
  const ratings = teamProfile(run).ratings;
  const weakest = Object.entries(dims).sort((a, b) => ratings[a[1]] - ratings[b[1]])[0];
  tips.append(el('summary', { text: '补强建议 · ' + weakest[0] + ' ' + Math.round(ratings[weakest[1]]) + ' 分' }));
  tips.append(el('p', { text: '选秀是主要途径：新秀按新秀合同打 6.5 折，而且 25 岁前每年还在涨。' }));
  tips.append(el('p', { text: '老将的合同不会跟着能力降，值不值得续约要算一算；实在留不住就用签位补。' }));
  tips.append(el('p', { text: '基础工资帽每年涨 $1.8M，最高 $158M。超帽会扣税，球市加成另算。' }));
  sec.append(tips);

  const list = el('div.review-list');
  for (const p of run.roster || []) {
    const pending = off.expiring.includes(p.id);
    const row = playerRow(p, 'div', '$' + money(p.price) + 'M · ' + (pending ? '合同到期' : '剩 ' + p.contract + ' 年'));
    if (pending) row.classList.add('is-pending');
    if (p.phenom || p.scout) {
      const note = p.age < 23 ? '球探标记 · 23 岁揭晓' : p.phenom ? '上限 ' + p.ceiling : '普通球员';
      row.querySelector('.market-bio').append(el('span', { text: note }));
    }
    list.append(row);
  }
  sec.append(list);
  return sec;
}

function footer(run, off, host, app, quoteDock) {
  const bar = el('div.off-bar');
  const info = el('div.off-bar-info');
  const step = viewedStep(off);
  const steps = stepsFor(off);
  const idx = steps.findIndex((s) => s.id === step);
  const picks = step === 'draft' || step === 'ready' ? unusedSummerPicks(run) : 0;
  const need = ROSTER_SIZE - run.roster.length;
  const pending = off.expiring.filter(id => run.roster.some(p => p.id === id)).length;
  const hints = {
    summary: '本季回顾',
    resign: pending ? `待处理 ${pending} 份合同` : '合同已处理',
    draft: picks ? `剩余 ${picks} 个选秀签` : '选秀已结束',
    fill: need ? `还差 ${need} 人补齐名单` : '名单已满',
    trade: `本季还剩 ${tradesLeft(run)} 笔交易`,
  };
  info.textContent = hints[step] || '';
  bar.append(info);
  if (quoteDock?.childElementCount) {
    bar.classList.add('has-trade-quote');
    bar.append(quoteDock);
  }

  if (step === 'ready') {
    const gate = canStartSeason(run);
    const seasons = run.career?.seasons || run.seasonNo || 0;
    const ending = terminal(off) || seasons >= DYNASTY_MAX_SEASONS;
    if (ending) {
      const end = el('button.btn.btn-primary.btn-xl', { text: '结束王朝，算总账' });
      end.onclick = () => {
        if (run.offseason !== off || !commitFinal(run, app, trial => !!endDynasty(trial))) return;
        app.go('legacy');
      };
      bar.append(el('span.off-warn', { text: `已经打满 ${DYNASTY_MAX_SEASONS} 季` }));
      bar.append(end);
      return bar;
    }
    if (!gate.ok) {
      const fix=el('button.btn.btn-primary.btn-xl',{text:gate.code==='official-cap'?'去调整新季工资':pending?'去续约':finalSeasonBudget(run)?'去调整名单':'去补位'});
      info.textContent=gate.msg;
      fix.onclick = () => {
        off.step = pending ? 'resign' : 'fill';
        saveState(run);
        paint(host, app);
      };
      bar.append(fix);
    } else if (gate.tax) bar.append(el('span.off-warn', { text: gate.msg }));
    if (gate.ok && picks) info.textContent = `本届还有 ${picks} 枚选秀签未用`;
    const season = run.seasonNo || 1;
    let started = false;
    if(needsFormatUpgrade(run))bar.append(el('span.off-warn',{text:'新季改用15场赛程；这一季历史和所有已有合同、签位不重算，先备份原档。'}));
    const go = el('button.btn.btn-primary.btn-xl', { text: `开始第 ${season + 1} 季` });
    go.disabled = !gate.ok;
    const start = confirmedCount => {
      if (started || app.state !== run || run.offseason !== off || (run.seasonNo || 1) !== season) return;
      const now = canStartSeason(run);
      if (!now.ok || unusedSummerPicks(run) !== confirmedCount) {
        paint(host, app); toast(now.ok ? '持签情况已改变，请重新确认。' : now.msg, 'bad'); return;
      }
      started = true;
      go.disabled = true;
      const upgrading=needsFormatUpgrade(run);
      if(durableOfficial(run)||upgrading){
        const d=structuredClone(run),flush=stageDex(d);
        try{
          if(upgrading){
            const original=loadState();
            if(original?.saveRevision!==run.saveRevision || original?.saveInstanceId!==run.saveInstanceId || !preserveRosterOriginal(JSON.stringify(original),{formatUpgrade:true}))throw Error('十五场迁移备份未成功，原档未覆盖');
          }
          startNextSeason(d,{unifyFormat:upgrading});if(d.phase!=='season'||!saveState(d,{activate:false,notify:false}))throw Error('新赛季未写入');}
        catch(e){started=false;go.disabled=false;toast(e.message+'，请回标题读档','bad');return;}
        flush();app.state=d;toast('第 '+d.seasonNo+' 季开始','good');app.go('season');return;
      }
      if (finalSeasonBudget(run)) {
        if (!commitFinal(run, app, trial => startNextSeason(trial).seasonNo === DYNASTY_MAX_SEASONS)) {
          started = false; go.disabled = false; return;
        }
      } else { startNextSeason(run); saveState(run); }
      toast(`第 ${run.seasonNo} 季开始`, 'good');
      app.go('season');
    };
    go.onclick = () => {
      if (!gate.ok || started) return;
      const n = unusedSummerPicks(run);
      if (!n) { start(0); return; }
      const title = `本届还有 ${n} 枚签未用`;
      modal({ title, trapFocus:true, body: '现在开赛会放弃这些签，之后不能补选。未来届的签不受影响。',
        actions: [{ label:'返回选秀', kind:'btn-primary', onClick:() => { reviewDraft.add(off); paint(host, app); } },
          { label:'取消' }, { label:`放弃本届 ${n} 签并开赛`, onClick:() => start(n) }],
        onClose:() => {
          if (go.isConnected) go.focus({ preventScroll:true });
          else if (reviewDraft.has(off)) host.querySelector('.off-step.is-now')?.focus({ preventScroll:true });
        },
      });
    };
    // 提前收尾：把这段王朝结算掉
    const stop = el('button.btn.btn-ghost.btn-sm', { text: '提前结束王朝' });
    stop.onclick = () => modal({
      title: '提前结束王朝？',
      body: '本局将直接结算，无法继续下一季。',
      actions: [{ label: '取消' }, { label: '确认收官', kind: 'btn-primary', onClick: () => {
        const L = endDynasty(run);
        saveState(run);
        toast('穹顶总分 ' + L.score, 'good');
        app.go('legacy');
      } }],
    });
    if (gate.ok) bar.append(stop, go);
    else host.querySelector('.off-body').append(stop);
    return bar;
  }

  const night = step === 'draft' && lotteryNightOf(off);
  if (night && !night.viewed) {
    info.textContent = night.next !== null ? '乐透 · 等待揭晓' : '乐透 · 首轮已揭晓';
    if (night.next === null) {
      const enter = el('button.btn.btn-primary.btn-xl', { text: '进入选秀' });
      enter.onclick = () => {
        if (!continueLotteryNight(off)) return;
        enterDraftAction(off);
        if (!saveState(run)) {
          off.draft.lotteryNight.viewed = false;
          toast('进度未保存，请确认浏览器存储可用再试', 'bad');
          return;
        }
        paint(host, app);
      };
      bar.append(enter);
    }
    return bar;
  }

  const next = el('button.btn.btn-primary.btn-xl', { text: '下一步' });
  if (step === 'fill' && openBidding(run)?.pending) next.disabled = true;
  next.onclick = () => {
    reviewDraft.delete(off);
    off.step = steps[Math.min(steps.length - 1, idx + 1)].id;
    saveState(run);
    paint(host, app);
  };
  bar.append(next);
  return bar;
}

/* ---------- 穹顶典礼 ---------- */
function honorsCeremony(host, list, run) {
  const ov = el('div.hc');
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  const inner = el('div.hc-inner');
  inner.append(el('p.eyebrow', { html: '<i></i>穹顶' }));
  inner.append(el('h2', { text: list.length > 1 ? '他们的球衣，一起升上穹顶' : '球衣升上穹顶' }));
  inner.append(el('p.hc-sub', { text: '从今天起，这件球衣挂在穹顶。' }));

  const cards = el('div.hc-cards');
  for (const j of list) {
    const card = el('div.hc-card');
    const art = el('div.hc-art');
    const uniform = retiredUniform(j,run);
    art.append(playerFace(j, { cls:'honor-face', num:false, lazy:false, uniform }),kitThumbnail(uniform,j.num));
    card.append(art);
    card.append(el('span.hc-num', { text: `#${j.num}` }));
    card.append(el('b.hc-name', { text: j.cn }));
    card.append(el('span.hc-meta', { text: `${j.pos} · 队史 ${j.seasons} 季` }));

    const stats = el('div.hc-stats');
    for (const [label, value] of [['冠军', j.titles], ['队史得分', j.pts], ['巅峰', j.peak], ['队史评分', j.score]]) {
      const cell = el('div');
      cell.append(el('b', { text: String(value ?? 0) }));
      cell.append(el('span', { text: label }));
      stats.append(cell);
    }
    card.append(stats);

    const h = j.honors || {};
    const bits = [];
    if (h.mvps) bits.push(`MVP ×${h.mvps}`);
    if (h.fmvps) bits.push(`FMVP ×${h.fmvps}`);
    if (h.allNba) bits.push(`一阵 ×${h.allNba}`);
    if (h.allstars) bits.push(`全明星 ×${h.allstars}`);
    if (bits.length) card.append(el('span.hc-honors', { text: bits.join(' · ') }));
    cards.append(card);
  }
  inner.append(cards);

  const btn = el('button.btn.btn-primary.btn-xl', { text: '上穹顶' });
  btn.onclick = () => ov.remove();
  inner.append(btn);
  ov.append(inner);
  ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
  host.append(ov);
}
