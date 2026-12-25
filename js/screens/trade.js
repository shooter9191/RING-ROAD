import {activeTradeSubsidy10,subsidyBuffText,subsidyRate} from '../sim/trade-subsidy.js';
import {usesOfficialTrade} from '../sim/official-trade.js';
import {publicFreeAgents,officialRoster,officialPayroll} from '../sim/ai-contract-ledger.js';
import {noteUserSigning,noteUserDeparture,availableToSign} from '../sim/official-market.js';
// 交易市场：全季三笔额度，AI 问价 + 玩家自建多球员/选秀签打包报价。
import { rookieRightsOf, lockedRealRookiePersons, setRookieRights } from '../sim/real-rookie-draft.js';
import { el, toast, modal } from '../ui/dom.js';
import { appBar, money, sectionTitle } from '../ui/chrome.js';
import { seasonTeams } from '../data/teams.js';
import { ALL_PLAYERS, personIdOf, playerName } from '../data/player-editions.js';
import { overallOf, lineupAssessment, POS_CN, positionsOf, posLabel } from '../sim/ratings.js';
import { preparingFinal, durableSummerAction } from '../ui/final-summer-save.js';
import { saveState } from '../state.js';
import { bumpDex } from '../ui/dex.js';
import { renderRumorList } from './social.js';
import { playerFace } from '../ui/photo.js';
import { tradeDiscount } from '../sim/social.js';
import {
  ensureTrades, tradesLeft, tradeLimitReached, regularTradeWindow, spendTrade, growthLabel, needLabel,
  playerTradeValue, pickTradeValue, marketAgeOf, entryAgeOf, recommendedSlot, TRADE_LIMIT,
} from '../sim/market.js';
import {
  buildOffers, offerPlayers, offerPicks, applyRumorDiscount, evaluateTrade, executeTrade, tradeLineupPreview,
  ensureLeagueRosters, ownedPicks, incomingTradePrice,
} from '../sim/trade-market.js';
import { recommendTrades } from '../sim/trade-assistant.js';
import { removeFromTradeRosters } from '../sim/player-ownership.js';
import { pickLabel } from '../sim/draft-assets.js';
import { renderTradePickInfo } from '../ui/trade-pick-card.js';
import { publicPickMarket } from '../sim/public-pick-market.js';
import { isRankedRun, withinSigningRating } from '../data/challenges.js';
import { reducingFinalSummerDeficit, DYNASTY_MAX_SEASONS, isActive, maybeRetireJersey, updateOffseasonExpiring } from '../dynasty.js';
import { rememberTeamDeparture, restoreTeamCareer } from '../sim/team-career.js';
import { tradeQuoteBar } from '../ui/trade-quote-bar.js';
import { tradeDraft, selectTradeTeam, toggleTradeSide, clearTradeDraft, summarizeTradeSide } from '../ui/trade-workspace-state.js';

import { suggestTradeSweetener, applyTradeSweetener, tradeWatchlist } from '../sim/trade-desk-tools.js';
import { balanceText, tradeBooks, starTradeRow, opponentFinance } from '../ui/trade-desk-books.js';
import { newMarketView, officialGroups, sortMarketPicks } from '../ui/trade-market-view.js';
import { groupedMarket, marketSelect } from '../ui/trade-market-controls.js';

const compactDesk = () => globalThis.matchMedia?.('(max-width: 760px)').matches ?? false;

export function tradeIntelYears(run, picks) {
  if (!isRankedRun(run)) return [];
  const season = run.seasonNo || 1;
  return [...new Set(picks.map((pick) => pick.year).filter((year) =>
    Number.isInteger(year) && year > season && year <= Math.min(season + 2, DYNASTY_MAX_SEASONS)
  ))].sort((a, b) => a - b);
}

export { buildOffers, applyRumorDiscount };

export function offerPlayer(o) {
  if (!o) return null;
  if (o.getPlayer) return o.getPlayer;
  return o.getPlayers?.[0] || null;
}

const ageOf = (p) => (typeof p.age === 'number' ? p.age : entryAgeOf(p));
const ovrOf = (p) => Math.round((p.overall ?? overallOf(p.r)) * 10) / 10;

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  ensureTrades(run);
  const window = regularTradeWindow(run);
  if (!tradeLimitReached(run) && !window.open) {
    host.innerHTML = '';
    const box = el('div.trade.locked');
    box.append(el('h2', { text: '现在还不是交易窗口' }));
    box.append(el('p', { text: `常规赛打完第 ${window.opensAfter} 场后窗口开放。每季常规赛和休赛期合计可交易 ${TRADE_LIMIT} 次。` }));
    const back = el('button.btn.btn-primary', { text: '回到赛季' });
    back.onclick = () => app.go('season');
    box.append(back);
    host.append(box);
    return;
  }
  paint(host, app);
}

function paint(host, app) {
  const run = app.state;
  const t = ensureTrades(run);
  ensureLeagueRosters(run);
  if (!t.offers.length && !tradeLimitReached(run)) t.offers = buildOffers(run);
  applyRumorDiscount(run);
  host.innerHTML = '';
  host.append(appBar(run, {
    step: '交易窗口',
    right: [],
    onExit: () => { saveState(run); app.go('season'); },
    exit: {
      label: '回赛季', title: '先不谈了？', body: '额度与报价会保留，随时可以从赛程页再进来。',
      cancel: '再看看', confirm: '回赛季',
    },
  }));

  const wrap = el('div.trade');
  const head = el('div.tr-head');
  head.append(el('p.eyebrow', { html: '<i></i>交易截止日' }));
  head.append(el('h1', { text: '交易市场' }));
  head.append(el('p.sub', { text: `你可以自己选球队、球员和签，也可以接受联盟报价。全季共有 ${TRADE_LIMIT} 次成交机会。` }));
  const count = el('div.tr-count' + (tradeLimitReached(run) ? '.is-used' : ''));
  count.append(el('span', { text: '本季交易额度' }), el('b', { text: `${t.count} / ${TRADE_LIMIT}` }), el('em', { text: tradeLimitReached(run) ? '已用完' : `还剩 ${tradesLeft(run)} 笔` }));
  head.append(count);
  if (usesOfficialTrade(run)) {
    const gross10=run.roster.reduce((n,p)=>n+Math.round((p.price||0)*10),0), relief10=activeTradeSubsidy10(run);
    head.append(el('p.sub',{text:`本队合同工资 $${money(gross10/10)}M · 当季补贴 $${money(relief10/10)}M · 实际占帽 $${money((gross10-relief10)/10)}M`}));
  }
  wrap.append(head);

  if (tradeLimitReached(run)) {
    const done = el('div.tr-done');
    done.append(el('h3', { text: '本季交易额度已用完' }));
    done.append(el('p', { text: '三笔交易已经完成。下一季常规赛开始时会恢复 3 笔额度。' }));
    const broughtIn = [...new Set(t.bought.map((id) => run.roster.find((p) => p.id === id)?.cn).filter(Boolean))];
    if (broughtIn.length) done.append(el('p', { text: `本季换入：${broughtIn.join('、')}` }));
    const b = el('button.btn.btn-primary', { text: '回到赛季' });
    b.onclick = () => { saveState(run); app.go('season'); };
    done.append(b);
    wrap.append(done);if(usesOfficialTrade(run))wrap.append(tradeBooks(run));
  } else {
    const offers = el('div.offers');
    for (const o of t.offers) {
      const { card, btn } = tradeCard(run, o);
      if (!card) continue;
      btn.onclick = () => reviewTrade(run, offerProposal(o), () => paint(host, app));
      offers.append(card);
    }
    const market = leagueOffersDisclosure(offers);
    wrap.append(tradeWorkspace(run, () => paint(host, app), app, { showOffers: market.show }));
    wrap.append(market.node, needsPanel(run), buyoutSection(run, () => paint(host, app)));
  }

  const rumors = el('section.tr-rumors');
  rumors.append(sectionTitle('流言与回应', subsidyBuffText(run,'回应涨粉，本季交易对方承担 8% 薪资；回应不占交易次数。')));
  const rumorBox = el('div.soc-rumors');
  renderRumorList(rumorBox, run, t.offers, () => paint(host, app));
  rumors.append(rumorBox);
  wrap.append(rumors);
  host.append(wrap);
}

function needsPanel(run) {
  const a = lineupAssessment(run);
  const box = el('section.tr-needs' + (a.needs.length ? '.is-warn' : '.is-ok'));
  const copy = el('div.trn-copy');
  copy.append(el('b', { text: a.needs.length ? `首发优先补：${a.needs.map(needLabel).join('、')}` : '首发五个位置都有人' }));
  copy.append(el('p', {
    text: a.needs.length
      ? '错位超过一档会明显压低全部能力。别只看综合，先补缺口。'
      : '位置契合正常。补强时再看轮换、年龄与成长空间。',
  }));
  box.append(copy);
  const slots = el('div.trn-slots');
  for (const s of a.slots) {
    const bad = !s.player || s.fit < 0.9;
    const row = el('div.trn-slot' + (bad ? '.is-bad' : ''));
    row.append(el('span', { text: s.slot + ' ' + POS_CN[s.slot] }));
    row.append(el('b', { text: s.player ? s.player.cn : '空缺' }));
    row.append(el('em', { text: s.player ? `${posLabel(s.player)} · 契合 ${Math.round(s.fit * 100)}%` : '需要补人' }));
    slots.append(row);
  }
  box.append(slots);
  return box;
}

export function offerProposal(o) {
  return { teamId: o.fromId, outIds: o.giveIds || [], inIds: o.getIds || [], outPickIds: o.givePickIds || [], inPickIds: o.getPickIds || [] };
}

export function acceptOffer(run, o) {
  const res = executeUITrade(run, offerProposal(o));
  if (res.done) clearTradeDraft(run);
  return res;
}

export function leagueOffersDisclosure(list) {
  const node = el('details.tr-secondary');
  const summary = el('summary', { text: `联盟主动报价 · ${list.childElementCount || 0} 笔` });
  node.append(summary, list);
  if (!list.childElementCount) node.append(el('p.tr-eval-hint', { text: '目前没有主动报价，你仍可自己组交易。' }));
  return {
    node,
    show: () => {
      node.open = true;
      summary.focus({ preventScroll: true });
      node.scrollIntoView({ block: 'start' });
    },
  };
}

function executeUITrade(run,proposal){return executeTrade(run,proposal,usesOfficialTrade(run)?{persist:x=>saveState(x,{activate:false,notify:false})}:{});}

export function reviewTrade(run, proposal, onChange) {
  const final=preparingFinal(run), off=run.offseason;
  const read = () => final ? structuredClone(run) : run;
  const check = evaluateTrade(read(), proposal);
  const commit = (cutIds = []) => {
    if (final && run.offseason !== off) return false;
    const z={...proposal,cutIds};
    const res = final ? durableSummerAction(run,(trial,onDex)=>executeTrade(trial,z,{onDex})) : executeUITrade(run,z);
    if (!res.done) { toast(res.reasons[0] || '报价已失效，请重新选择', 'bad'); return false; }
    clearTradeDraft(run);
    if (!res.durable&&!usesOfficialTrade(run)) saveState(run);
    const names = res.incoming.map((p) => p.cn).join('、');
    const notice = res.cuts.length ? ` · 裁掉 ${res.cuts.map((p) => p.cn).join('、')}`
      : run.roster.length < 8 ? ` · 还差 ${8 - run.roster.length} 人，去自由市场补齐` : '';
    toast(`交易完成${names ? '：换入 ' + names : ''}${notice}`, 'good');
    onChange();
    return true;
  };
  if (!check.cutNeeded || !check.accepted) { commit(); return; }
  const body = el('section');
  body.append(el('p', { text: `这笔交易会有 ${check.newCount} 人。请选 ${check.cutNeeded} 名裁掉，确认后交易和裁员一起生效。` }));
  const choices = el('div.wo-row', { role: 'group', 'aria-label': '选择要裁掉的球员' });
  const live = el('p', { role: 'status' });
  const preview = el('div');
  const chosen = new Set();
  const buttons = [];
  const confirm = el('button.btn.btn-primary', { text: '确认交易并裁员' });
  function update() {
    const view=read();
    const ev = evaluateTrade(view, { ...proposal, cutIds: [...chosen] });
    confirm.disabled = !(ev.ok && ev.accepted);
    for (const [id, b] of buttons) {
      b.setAttribute('aria-pressed', String(chosen.has(id)));
      b.classList.toggle('btn-primary', chosen.has(id));
    }
    live.textContent = chosen.size < check.cutNeeded ? `已选 ${chosen.size} / ${check.cutNeeded}`
      : ev.ok ? `成交后 8 人 · ${ev.left < 0 ? '仍然超帽' : '剩余工资帽'} $${money(Math.abs(ev.left))}M` : ev.reasons.join('；');
    const projected = tradeLineupPreview(view, ev);
    preview.replaceChildren(...(projected ? [lineupPreviewPanel(projected, false)] : []));
  }
  for (const p of check.cutOptions) {
    const b = el('button.btn.btn-outline.btn-sm', {
      type: 'button', text: `${p.cn} · $${money(p.price)}M`,
      onclick: () => {
        if (chosen.has(p.id)) chosen.delete(p.id);
        else if (chosen.size < check.cutNeeded) chosen.add(p.id);
        else if (check.cutNeeded === 1) { chosen.clear(); chosen.add(p.id); }
        update();
      },
    });
    buttons.push([p.id, b]);
    choices.append(b);
  }
  const actions = el('div.modal-actions');
  const cancel = el('button.btn.btn-outline', { text: '取消，不成交' });
  actions.append(cancel, confirm);
  body.append(choices, live, preview, actions);
  const dialog = modal({ title: '名单超员 · 选择裁员', body });
  cancel.onclick = () => dialog.close();
  confirm.onclick = () => { if (commit([...chosen])) dialog.close(); };
  update();
}

function lineupPreviewPanel(preview, picksOnly) {
  const { before, after } = preview;
  const panel = el('section.tr-lineup-preview', { 'aria-label': '成交预演' });
  panel.append(sectionTitle('成交预演', picksOnly
    ? '只换选秀签，名单不变。成交时仍会按原规则自动排首发。'
    : '按成交后自动排阵估算；临场换人和伤病另算。'));
  const lineup = el('table.tr-preview-lineup', { 'aria-label': '首发对比' });
  const header = el('thead', {}, el('tr', {}, ['位置', '当前首发', '预计首发']
    .map((text) => el('th', { scope: 'col', text }))));
  const body = el('tbody');
  for (const [i, slot] of after.slots.entries()) {
    const cell = (s) => {
      const td = el('td', { text: s.player ? playerName(s.player) : '空缺' });
      if (!s.player || s.fit < 0.9) td.append(el('small', { text: s.player ? ' · 错位' : ' · 需补位' }));
      return td;
    };
    body.append(el('tr', {}, [el('th', { scope: 'row', text: POS_CN[slot.slot] }), cell(before.slots[i]), cell(slot)]));
  }
  lineup.append(header, body);
  panel.append(lineup);
  if (after.count < 8) panel.append(el('p.tr-eval-hint', { text: `成交后 ${after.count} / 8 人，补齐前不能继续常规赛。` }));
  const needs = (side) => side.needs.length ? side.needs.map((pos) => POS_CN[pos]).join('、') : '无';
  const cap = (side) => `${side.cap < 0 ? '超帽 ' : '余 '}$${money(Math.abs(side.cap))}M`;
  const change = (label, lhs, rhs) => el('p.tr-eval-hint', { text: `${label}：${lhs} → ${rhs}` });
  panel.append(
    change('首发缺口', needs(before), needs(after)),
    change('体系生效', `${before.gate.pct}%`, `${after.gate.pct}%`),
    el('p.tr-eval-hint', { text: `当前体系门槛：${after.gate.text}` }),
    change('纸面实力', before.overall.toFixed(1), after.overall.toFixed(1)),
    change('工资帽空间', cap(before), cap(after)),
  );
  return panel;
}

export function tradeWorkspace(run, onChange, app, { showOffers, quoteDock } = {}) {
  const teams = seasonTeams(run);
  const state = tradeDraft(run, teams[0]?.id || '');
  let teamNote = '';
  const ai = { position: '', minInput: '', plans: [], note: '', applied: null };
  const official=usesOfficialTrade(run);
  if(official)state.marketView??=newMarketView();
  const wrap = el('section.tr-desk'+(official?'.tr-official-desk':''));
  const bookState={};
  let sweetCache, sweetUndo, dismissed, sweetNote='';
  const resetSweet=()=>{sweetCache=null;sweetUndo=null;dismissed=null;sweetNote='';};
  const clearAi = () => { resetSweet(); ai.plans = []; ai.note = ''; ai.applied = null; };

  const toggle = (arr, id, max, label) => {
    const i = arr.indexOf(id);
    if (i >= 0) arr.splice(i, 1);
    else if (arr.length >= max) toast(`${label}最多选 ${max} 项`, 'bad');
    else arr.push(id);
  };

  function generatePlans() {
    const minOverall = ai.minInput === '' ? 0 : Number(ai.minInput);
    if (!ai.position && !(minOverall > 0)) {
      ai.plans = []; ai.applied = null; ai.note = '先点一个位置，或填一个最低能力值（例如 80）。';
      draw(); return;
    }
    ai.plans = recommendTrades(run, {
      position: ai.position, minOverall: Number.isFinite(minOverall) ? minOverall : 0,
      outIds: state.outIds, outPickIds: state.outPickIds,
    });
    ai.applied = null;
    ai.note = ai.plans.length ? '' : tradesLeft(run) <= 0
      ? '本季交易额度已用完，下季再来。'
      : '没找到合适方案。放宽位置或能力门槛，或先点选一名想送走的球员再生成；已锚定也可以先取消一个。';
    draw();
  }

  function assistantBox() {
    const box = el('section.tr-ai');
    const head = el('div.tr-ai-head');
    const intro = el('div.tr-ai-intro');
    intro.append(el('span.tr-ai-kicker', { text: '交易助手' }), el('h3', { text: '你出谁、想换谁，我来配平' }));
    const anchorNames = [
      ...state.outIds.map((id) => run.roster.find((p) => p.id === id)?.cn).filter(Boolean),
      ...state.outPickIds.map((id) => {
        const pick = ownedPicks(run, 'me').find((p) => p.id === id);
        return pick ? pickLabel(run, pick) : null;
      }).filter(Boolean),
    ];
    const anchor = el('div.tr-ai-anchor');
    anchor.append(el('small', { text: '锚定我方筹码' }), el('b', { text: anchorNames.length ? anchorNames.join('、') : '暂未选人，AI 也会帮你选送谁' }));
    head.append(intro, anchor);
    box.append(head);
    box.append(el('p.tr-ai-lead', {
      text: anchorNames.length
        ? '已选筹码固定留在方案里；AI 会从双方球员和选秀签里补足，只推荐能成交的报价。'
        : '不先在下方选人也行，AI 会连送谁一起推荐。所有方案都过同一套估值、工资帽和名单规则。',
    }));

    const form = el('div.tr-ai-form');
    const posField = el('div.tr-ai-field');
    posField.append(el('span.tr-ai-label', { text: '想要的位置' }));
    const posRow = el('div.tr-ai-pos-row');
    for (const pos of ['PG', 'SG', 'SF', 'PF', 'C']) {
      const b = el('button.tr-ai-pos' + (ai.position === pos ? '.is-on' : ''), {
        type: 'button', 'aria-pressed': ai.position === pos ? 'true' : 'false', title: `${pos} ${POS_CN[pos]}`,
      });
      b.append(el('b', { text: pos }), el('small', { text: POS_CN[pos] }));
      b.onclick = () => { ai.position = ai.position === pos ? '' : pos; clearAi(); draw(); };
      posRow.append(b);
    }
    posField.append(posRow, el('small', { text: '主位置或第二位置都算；不选位置就只按能力值找。' }));
    form.append(posField);

    const minField = el('label.tr-ai-field.tr-ai-min', { for: 'trAiMin' });
    minField.append(el('span.tr-ai-label', { text: '最低能力值（以上）' }));
    const input = el('input', {
      id: 'trAiMin', type: 'number', min: '60', max: '99', step: '1', inputmode: 'decimal',
      placeholder: '不限，例如 80', autocomplete: 'off', value: ai.minInput,
    });
    input.oninput = () => {
      ai.minInput = input.value; clearAi();
      for (const old of box.querySelectorAll('.tr-ai-results,.tr-ai-note')) old.remove();
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); generatePlans(); } };
    minField.append(input);
    form.append(minField);
    const go = el('button.btn.btn-primary.tr-ai-go', { type: 'button', text: '生成方案' });
    go.onclick = generatePlans;
    form.append(go);
    box.append(form);

    if (ai.note) box.append(el('p.tr-ai-note', { text: ai.note }));
    if (ai.plans.length) {
      const results = el('div.tr-ai-results');
      results.append(el('p.tr-ai-summary', { text: `找到 ${ai.plans.length} 个可成交方案。点「套用方案」填入下方报价，核对后再提交。` }));
      for (const plan of ai.plans) {
        const key = `${plan.teamId}|${plan.targetId}`;
        const card = el('article.tr-ai-plan' + (ai.applied === key ? '.is-applied' : ''));
        const planHead = el('div.tr-ai-plan-head');
        const tone = plan.tag === '最省筹码' ? 'is-deal' : plan.tag === '能力最高' ? 'is-star' : plan.tag === '最年轻' ? 'is-young' : 'is-alt';
        planHead.append(el(`span.tr-ai-tag.${tone}`, { text: plan.tag }));
        const team = el('span.tr-ai-team');
        team.style.setProperty('--tc', plan.teamColor || 'var(--amber)');
        team.append(el('i'), plan.teamName);
        planHead.append(team);
        card.append(planHead);

        const who = el('div.tr-ai-who');
        who.append(el('b', { text: plan.targetName }),
          el('small', { text: `${plan.targetPositions.join('/')} · ${plan.targetAge} 岁 · ${growthLabel(plan.targetAge)}` }));
        const ovr = el('div.tr-ai-ovr');
        ovr.append(el('strong', { text: plan.targetOvr.toFixed(1) }), el('small', { text: '目标综合' }));
        card.append(who, ovr);

        const assets = el('div.tr-ai-assets');
        const outLine = el('div.tr-ai-line');
        const outChips = el('p');
        for (const id of plan.outIds) {
          const player = run.roster.find((p) => p.id === id);
          if (!player) continue;
          const anchored = state.outIds.includes(id);
          outChips.append(el('span.tr-ai-asset' + (anchored ? '' : '.is-extra'), { text: anchored ? player.cn : `＋${player.cn}` }));
        }
        for (const id of plan.outPickIds) {
          const pick = ownedPicks(run, 'me').find((p) => p.id === id);
          if (!pick) continue;
          const anchored = state.outPickIds.includes(id);
          outChips.append(el('span.tr-ai-asset.is-pick' + (anchored ? '' : '.is-extra'), { text: anchored ? pickLabel(run, pick) : `＋${pickLabel(run, pick)}` }));
        }
        outLine.append(el('span', { text: '你送出' }), outChips);
        const inLine = el('div.tr-ai-line');
        const inChips = el('p');
        const incomingRoster = ensureLeagueRosters(run)[plan.teamId] || [];
        for (const id of plan.inIds) {
          const player = incomingRoster.find((p) => p.id === id);
          if (!player) continue;
          inChips.append(el('span.tr-ai-asset' + (id === plan.targetId ? '.is-target' : '.is-extra'), { text: id === plan.targetId ? player.cn : `＋${player.cn}` }));
        }
        for (const id of plan.inPickIds) {
          const pick = ownedPicks(run, plan.teamId).find((p) => p.id === id);
          if (!pick) continue;
          inChips.append(el('span.tr-ai-asset.is-pick', { text: `对方贴 ${pickLabel(run, pick)}` }));
        }
        inLine.append(el('span', { text: '你换入' }), inChips);
        assets.append(outLine, inLine);
        card.append(assets);

        const foot = el('div.tr-ai-foot');
        const metrics = el('div.tr-ai-metrics');
        metrics.append(el('span', {}, ['你出估值 ', el('b', { text: plan.outValue.toFixed(2) })]),
          el('span', {}, ['对方要价 ', el('b', { text: plan.ask.toFixed(2) })]),
          el('em', { text: `配平溢价 +${plan.premiumPct.toFixed(1)}%` }),
          el('span', {}, ['成交后帽空间 ', el('b', { text: `$${money(plan.left)}M` })]));
        const apply = el('button.tr-ai-apply', { type: 'button', text: ai.applied === key ? '已填入下方报价' : '套用方案' });
        apply.disabled = ai.applied === key;
        apply.onclick = () => {
          if(official){resetSweet();selectTradeTeam(state,plan.teamId);}else state.teamId=plan.teamId;
          state.outIds = [...plan.outIds]; state.outPickIds = [...plan.outPickIds];
          state.inIds = [...plan.inIds]; state.inPickIds = [...plan.inPickIds];
          ai.applied = key;
          draw();
          const evBox = wrap.querySelector('.tr-eval');
          if (evBox) evBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
        foot.append(metrics, apply);
        card.append(foot);
        results.append(card);
      }
      box.append(results);
    }
    return box;
  }

  const draw = () => {
    ensureTrades(run);
    const rosters = ensureLeagueRosters(run);
    if (!teams.some((t) => t.id === state.teamId)) state.teamId = teams[0]?.id || '';

    state.outIds = state.outIds.filter((id) => run.roster.some((p) => p.id === id && !p.locked));
    state.inIds = state.inIds.filter((id) => (rosters[state.teamId] || []).some((p) => p.id === id));
    const myPicks = ownedPicks(run, 'me');
    const theirPicks = ownedPicks(run, state.teamId);
    const pickMarket = publicPickMarket(run);
    state.outPickIds = state.outPickIds.filter((id) => myPicks.some((p) => p.id === id));
    state.inPickIds = state.inPickIds.filter((id) => theirPicks.some((p) => p.id === id));
    const focused = document.activeElement;
    const focusKey = wrap.contains(focused) ? focused?.dataset?.tradeFocus : null;
    wrap.innerHTML = '';

    const title = sectionTitle('自己组交易', '先选对手，再选你要送出和换来的球员或签。双方各最多 3 名球员、3 个签。');
    wrap.append(title);
    const chooser = el('label.tr-opponent-chooser', {}, el('span', { text: '交易对象' }));
    const select = el('select', { 'aria-label': '交易对象' });
    select.dataset.tradeFocus = 'team';
    for (const team of teams) select.append(el('option', { value: team.id, text: team.name }));
    select.value = state.teamId;
    select.onchange = () => {
      if (select.value === state.teamId) return;
      teamNote = selectTradeTeam(state, select.value)
        ? '已换球队：保留我方筹码，清空原对手的筹码。' : '';
      clearAi();
      draw();
    };
    chooser.append(select);
    wrap.append(chooser);
    const theirPay=official?officialPayroll(run,state.teamId):null;
    if(theirPay)wrap.append(el('small.tr-market-note',{text:'对方现有 '+theirPay.count+' 人 · 合同工资 $'+(theirPay.salary10/10).toFixed(1)+'M · 剩余空间 $'+(theirPay.room10/10).toFixed(1)+'M'}));
    if (teamNote) wrap.append(el('p.tr-eval-hint', { role: 'status', text: teamNote }));
    const secondary = el('div.tr-secondary-links');
    const assistantToggle = el('button.btn.btn-outline.btn-sm', {
      type: 'button', text: 'AI 帮我找', 'aria-controls': 'trade-assist-drawer', 'aria-expanded': String(state.assistantOpen),
    });
    secondary.append(assistantToggle);
    if (showOffers) secondary.append(el('button.btn.btn-outline.btn-sm', { text: '联盟主动报价', onclick: showOffers }));
    const assist = el('div.tr-assist-drawer', { id: 'trade-assist-drawer' }, assistantBox());
    assist.hidden = !state.assistantOpen;
    assistantToggle.onclick = () => {
      state.assistantOpen = !state.assistantOpen;
      assist.hidden = !state.assistantOpen;
      assistantToggle.setAttribute('aria-expanded', String(state.assistantOpen));
    };
    wrap.append(secondary, assist);if(official)wrap.append(tradeBooks(run, id => {
      const w=tradeWatchlist(run).find(x=>x.id===id && x.status==='available');
      const p=w && rosters[w.teamId]?.find(x=>x.id===id && withinSigningRating(run,x));
      if(!p || !teams.some(t=>t.id===w.teamId)){ toast('这张时期卡现在不能交易', 'bad');draw();return; }
      selectTradeTeam(state,w.teamId);
      state.inIds=[id];state.inPickIds=[];state.compactSide='in';state.wideSides.in=true;
      state.marketView.position='';state.marketView.open={first:true,reserve:true};
      clearAi();teamNote='已锁定目标：'+playerName(p)+'，我方筹码保留。';
      bookState.open='';draw();
      const row=[...wrap.querySelectorAll('.tr-asset')].find(n=>n.dataset.kind==='in' && n.dataset.id===id);
      row?.focus({preventScroll:true});row?.scrollIntoView({block:'center'});
    },bookState,draw));
    const selectedPicks = [...myPicks.filter((p) => state.outPickIds.includes(p.id)),
      ...theirPicks.filter((p) => state.inPickIds.includes(p.id))];
    const intelYears = tradeIntelYears(run, selectedPicks.length ? selectedPicks : [...myPicks, ...theirPicks]);
    if (app && intelYears.length) {
      const row = el('div.tr-teams', { role: 'group', 'aria-label': '选秀签情报' });
      for (const year of intelYears) {
        row.append(el('button.btn.btn-ghost.btn-sm', {
          type: 'button', text: `看第 ${year} 届选秀风向`,
          onclick: () => {
            const returnScreen = run.phase === 'offseason' ? 'offseason' : 'trade';
            app.go('social', { tab: 'draft-intel', year, backLabel: '回到交易报价',
              onBack: () => {
                if (app.state !== run) return;
                app.go(returnScreen);
              },
            });
          },
        }));
      }
      wrap.append(row);
    }
    const sides = el('div.tr-sides');
    const outSummary = summarizeTradeSide(state, 'out', (id) => {
      const p = run.roster.find((x) => x.id === id);
      return p ? playerName(p) : null;
    }, (id) => { const p = myPicks.find((x) => x.id === id); return p ? pickLabel(run, p) : null; });
    const view = state.marketView;
    const pickRows = (picks, kind) => {
      if (!picks.length) return [];
      if(!official)return picks.map(p=>pickRow(run,p,kind,pickMarket,state[kind+'PickIds'].includes(p.id),()=>{toggle(state[kind+'PickIds'],p.id,3,kind==='in'?'换入选秀签':'送出选秀签');clearAi();draw();}));
      const field = marketSelect('签位排序', 'pick-sort-' + kind, view.pickSort[kind],
        [['value', '估值从高到低'], ['year', '较近年份优先']], v => { view.pickSort[kind] = v; draw(); });
      return [field, ...sortMarketPicks(picks, view.pickSort[kind], pickMarket).map(pick =>
        pickRow(run, pick, kind, pickMarket, state[kind + 'PickIds'].includes(pick.id), () => {
          toggle(state[kind + 'PickIds'], pick.id, 3, '选秀签'); clearAi(); draw();
        }))];
    };
    const outSide = sideBox('我送出', outSummary, 'out',
      run.roster.slice().sort((a, b) => playerTradeValue(b) - playerTradeValue(a)).map((p) => assetRow(p, {
        run,
        kind: 'out', selected: state.outIds.includes(p.id), locked: !!p.locked,
        onClick: () => { if (p.locked) { toast('锁定球员不能送出，先去阵容页解锁', 'bad'); return; } toggle(state.outIds, p.id, 3, '送出球员'); clearAi(); draw(); },
      })), pickRows(myPicks,'out'));
    const needs = lineupAssessment(run).needs;
    const incoming = (rosters[state.teamId] || []).filter(p => withinSigningRating(run, p)).sort((a, b) => {
      const na = needs.some((x) => positionsOf(a).includes(x)) ? 0 : 1;
      const nb = needs.some((x) => positionsOf(b).includes(x)) ? 0 : 1;
      return na - nb || (b.overall ?? overallOf(b.r)) - (a.overall ?? overallOf(a.r));
    });
    const inSummary = summarizeTradeSide(state, 'in', (id) => {
      const p = incoming.find((x) => x.id === id);
      return p ? playerName(p) : null;
    }, (id) => { const p = theirPicks.find((x) => x.id === id); return p ? pickLabel(run, p) : null; });
    const row=p=>assetRow(p,{run,kind:'in',selected:state.inIds.includes(p.id),need:needs.some(x=>positionsOf(p).includes(x)),needs,
      onClick:()=>{toggle(state.inIds,p.id,3,'换入球员');clearAi();draw();}});
    const inSide=sideBox('我想换来',inSummary,'in',official?[groupedMarket(view,officialGroups(incoming,view,p=>p.price,officialRoster(run,state.teamId)),
      p=>starTradeRow(run,p,row(p),draw),draw)]:incoming.map(row),pickRows(theirPicks,'in'));
    const syncSides = () => {
      const compact = compactDesk();
      for (const [side, item] of [['out', outSide], ['in', inSide]]) {
        const open = compact ? state.compactSide === side : state.wideSides[side];
        item.body.hidden = !open;
        item.head.setAttribute('aria-expanded', String(open));
        item.caret.textContent = open ? '收起' : '展开';
      }
    };
    outSide.head.onclick = () => { toggleTradeSide(state, 'out', compactDesk()); syncSides(); };
    inSide.head.onclick = () => { toggleTradeSide(state, 'in', compactDesk()); syncSides(); };
    sides.append(outSide.head, inSide.head, outSide.body, inSide.body);
    syncSides();
    wrap.append(sides);

    const proposal = { teamId: state.teamId, outIds: state.outIds, inIds: state.inIds, outPickIds: state.outPickIds, inPickIds: state.inPickIds };
    const ev = evaluateTrade(run, proposal);
    const balance=balanceText(ev);
    const quoteKey=JSON.stringify([run.seasonNo,run.phase,run.season?.idx,proposal,ev.ask,ev.outValue,ev.inValue,ev.left,ev.reasons]);
    const liveProposal=()=>({teamId:state.teamId,outIds:state.outIds,inIds:state.inIds,outPickIds:state.outPickIds,inPickIds:state.inPickIds});
    const evBox = el('div.tr-eval.tr-quote-target', { id: 'trade-quote-evaluation', tabindex: '-1', role: 'region', 'aria-label': '报价评估' });
    const haveBoth = state.outIds.length + state.outPickIds.length > 0 && state.inIds.length + state.inPickIds.length > 0;
    if (!haveBoth) {
      evBox.append(el('p.tr-eval-hint', { text: '先选双方筹码。绿色「补强」是对照你首发缺口给出的位置建议，不是能力排名。' }));
      const submit = el('button.btn.btn-primary.btn-xl', { text: '提交报价' });
      submit.disabled = true;
      evBox.append(submit);
    } else {
      evBox.classList.add(ev.ok && ev.accepted ? 'is-ok' : 'is-bad');
      const bar = el('div.tr-eval-bar');
      const info = el('div.tr-eval-copy');
      info.append(el('span', { text: '你的筹码估值' }), el('b', { text: ev.outValue.toFixed(2) }), el('small', { text: `对方要价 ${ev.ask.toFixed(2)}` }));
      const meter = el('div.tr-meter');
      const fill = el('i');
      fill.style.width = Math.max(0, Math.min(100, ev.ask ? (ev.outValue / ev.ask) * 100 : 0)).toFixed(1) + '%';
      meter.append(fill);
      const status = el('strong', { text: ev.accepted ? '筹码足够，对方愿意成交' : ev.inValue > 0 ? `还差 ${ev.gap.toFixed(2)} 交易值` : '等待选择' });
      if(official)status.textContent=ev.accepted?(ev.ok?'筹码与名单条件均满足':'估值达标，仍需处理薪资或名单'):balance.precisionGap?'显示持平，实际报价略低于要价':status.textContent;
      bar.append(info, meter, status);
      evBox.append(bar);
      const salary = el('p.tr-eval-money');
      if (usesOfficialTrade(run)) {
        salary.textContent = `交易后合同工资 $${money(ev.grossSalary10/10)}M · 当季补贴 $${money(ev.subsidy10/10)}M · 实际占帽 $${money((ev.grossSalary10-ev.subsidy10)/10)}M · 剩余 $${money(ev.left)}M`;
      } else salary.innerHTML = `换入薪资 <b>$${money(ev.incomingSalary)}M</b> · 送出腾出 <b>$${money(ev.outgoingSalary)}M</b> · 交易后${ev.left < 0 ? '超帽' : '剩余'} <b class="${ev.left < 0 ? 'neg' : ''}">$${money(Math.abs(ev.left))}M</b>`;
      evBox.append(salary);
      if(official){
      evBox.append(opponentFinance(theirPay,ev));
      evBox.append(el('p.tr-signed-balance',{text:'交易天平：'+balance.net+'；'+balance.ask+'。净差不等于能成交。'}));
      if(sweetUndo){
        const undo=el('button.btn.btn-outline.btn-sm.tr-sweet-undo',{type:'button',text:'撤销这次补价'});
        undo.onclick=()=>{const {key,id}=sweetUndo;state[key]=state[key].filter(x=>x!==id);clearAi();draw();};
        evBox.append(undo);
      }else if(dismissed!==quoteKey && ev.ask>0 && Math.abs(ev.outValue-ev.ask)<=Math.min(1.5,ev.ask*.25)+1e-6){
        if(sweetCache?.key!==quoteKey)sweetCache={key:quoteKey,s:suggestTradeSweetener(run,proposal)};
        const s=sweetCache.s;
        if(s){
          const side=s.side==='out', assets=s.kind==='pick' ? (side?myPicks:theirPicks) : (side?run.roster:incoming);
          const a=assets.find(x=>x.id===s.id);
          if(a){
            const name=s.kind==='pick'?pickLabel(run,a):playerName(a);
            const suggestion=el('div.tr-sweetener');
            suggestion.append(el('span',{text:'补价建议：'+(side?'我方加上 ':'请对方加上 ')+name+'，与要价的距离 '+Math.abs(s.before.askDifference).toFixed(2)+' → '+Math.abs(s.after.askDifference).toFixed(2)}));
            const add=el('button.btn.btn-outline.btn-sm.tr-sweet-add',{type:'button',text:'加入筹码'});
            add.onclick=()=>{
              const updated=applyTradeSweetener(run,liveProposal(),s);clearAi();
              if(updated){const key=s.side+(s.kind==='pick'?'PickIds':'Ids');state[key]=updated[key];sweetUndo={key,id:s.id};}
              else sweetNote='这条建议已失效，未添加筹码。';
              draw();
            };
            const skip=el('button.btn.btn-ghost.btn-sm',{type:'button',text:'暂不用'});
            skip.onclick=()=>{dismissed=quoteKey;draw();};suggestion.append(add,skip);evBox.append(suggestion);
          }
        }
      }
      if(sweetNote)evBox.append(el('p.tr-eval-hint',{role:'status',text:sweetNote}));
      }else if (ev.inValue > 0) {
        const note = ev.accepted
          ? '换入球星的年龄折价/年轻筹码的成长价值已算进估值。'
          : ev.reasons.includes('对方认为筹码还不够')
            ? `还差 ${ev.gap.toFixed(2)}：加一个次轮签（${pickTradeValue({ round: 2 }).toFixed(2)}）通常能补上。`
            : '';
        if (note) evBox.append(el('p.tr-eval-hint', { text: note }));
      }
      if (ev.reasons.length) {
        const ul = el('div.tr-reasons');
        for (const reason of ev.reasons) ul.append(el('span', { text: reason }));
        evBox.append(ul);
      }
      const preview = tradeLineupPreview(run, ev);
      if (preview) evBox.append(lineupPreviewPanel(preview, !ev.inPlayers.length && !ev.outPlayers.length));
      else evBox.append(el('p.tr-eval-hint', { text: '报价满足成交条件后，会在这里显示预计首发和体系变化。' }));
      const needsCut = ev.accepted && ev.cutNeeded > 0;
      const submit = el('button.btn.btn-primary.btn-xl', { text: needsCut ? `选 ${ev.cutNeeded} 人裁掉再确认` : ev.ok && ev.accepted ? `提交报价 · 成交后还剩 ${Math.max(0, tradesLeft(run) - 1)} 笔` : ev.accepted ? '薪资或名单不符' : '对方不会接受' });
      submit.disabled = !(needsCut || (ev.ok && ev.accepted));
      submit.onclick = () => reviewTrade(run, proposal, onChange);
      evBox.append(submit);
    }
    wrap.append(evBox);
    const quote = tradeQuoteBar(proposal, ev, evBox);
    if(official){quote.classList.add('is-official');
    const chips = el('div.tr-quote-chips', { 'aria-label': '已选筹码，点按移除' });
    for (const [side, title, players, picks] of [['out','送出',run.roster,myPicks], ['in','换入',incoming,theirPicks]]) {
      const tray = el('div.tr-quote-tray', { role:'group', 'aria-label':title });
      tray.append(el('b', { text:title }));
      for (const [key, list, label] of [[side + 'Ids',players,playerName], [side + 'PickIds',picks,p => pickLabel(run,p)]]) {
        for (const id of state[key]) {
          const item = list.find(x => x.id === id);
          if (!item) continue;
          const name = label(item);
          const chip = el('button.tr-quote-chip',{ type:'button', text: name + ' ×', title:name, 'aria-label':'移除' + title + '：' + name });
          chip.onclick = () => {
            state[key] = state[key].filter(k => k !== id);
            clearAi(); draw();
            const next = (quoteDock || wrap).querySelector('.tr-quote-chip, .tr-quote-bar .btn');
            next?.focus({ preventScroll: true });
          };
          tray.append(chip);
        }
      }
      if (tray.children.length > 1) chips.append(tray);
    }
    if (chips.childElementCount) {
      quote.querySelector('.tr-quote-report').append(el('small', {
        text: '送出 ' + ev.outValue.toFixed(2) + ' · 换入 ' + ev.inValue.toFixed(2) + ' ｜ ' + balance.net + (haveBoth?' · '+balance.ask:''),
      }));
      quote.append(chips);
    }
    }
    if (quoteDock) quoteDock.replaceChildren(quote); else wrap.append(quote);
    if (focusKey) {
      const replacement = [...wrap.querySelectorAll('[data-trade-focus]')].find((el) => el.dataset.tradeFocus === focusKey);
      replacement?.focus({ preventScroll: true });
    }
  };
  draw();
  return wrap;
}

function sideBox(title, sub, kind, players, picks) {
  const id = `trade-side-${kind}`;
  const head = el('button.tr-side-toggle.' + kind, { type: 'button', 'aria-controls': id, 'aria-label': `${title}，${sub}` });
  const caret = el('em.tr-side-caret', { 'aria-hidden': 'true' });
  head.append(el('span.tr-side-summary', {}, [el('b', { text: title }), el('small', { text: sub })]), caret);
  const body = el('div.tr-side.' + kind, { id, 'aria-label': title });
  const list = el('div.tr-assets');
  for (const p of players) list.append(p);
  const pickList = el('div.tr-picks');
  for (const p of picks) pickList.append(p);
  body.append(list, pickList);
  if (!players.length && !picks.length) body.append(el('p.off-empty', { text: '没有可交易的资产' }));
  return { head, caret, body };
}

function tradeContractLabel(run, p, kind) {
  const salary = kind === 'in' ? incomingTradePrice(run, p) : p.price ?? p.salary ?? 0;
  const term = (p.realRookie || usesOfficialTrade(run)) && Number.isInteger(p.contract) ? ` · 剩 ${p.contract} 年` : '';
  return `$${money(salary)}M${term}`;
}

function assetRow(p, { run, kind, selected, locked = false, need = false, needs = [], onClick }) {
  const box = el('button.tr-asset' + (selected ? '.is-on' : '') + (locked ? '.is-locked' : '') + (need ? '.is-need' : ''));
  box.type = 'button';
  box.dataset.id = p.id;
  box.dataset.kind = kind;
  box.dataset.tradeFocus = `player:${kind}:${p.id}`;
  box.setAttribute('aria-pressed', String(selected));
  const age = ageOf(p);
  box.append(el('span.tr-pos', { text: posLabel(p) }));
  box.append(playerFace(p, { cls: 'tr-face', num: false, run: kind === 'out' ? run : undefined }));
  const body = el('span.tr-asset-main');
  body.append(el('b', { text: playerName(p) }));
  body.append(el('small', { text: `综合 ${ovrOf(p)} · ${age} 岁 · ${tradeContractLabel(run, p, kind)}` }));
  const tags = el('span.tr-asset-tags');
  tags.append(el('em', { text: growthLabel(age) }));
  if (need) tags.append(el('i', { text: `补强 ${needLabel(recommendedSlot(p, needs))}` }));
  if (locked) tags.append(el('i.is-lock', { text: '已锁定' }));
  body.append(tags);
  box.append(body, el('span.tr-asset-val', { text: playerTradeValue(p).toFixed(2) }));
  box.disabled = locked;
  box.onclick = onClick;
  return box;
}

function pickRow(run, pick, kind, market, selected, onClick) {
  const b = el('button.tr-pick' + (selected ? '.is-on' : ''));
  b.type = 'button';
  b.dataset.id = pick.id;
  b.dataset.kind = kind;
  b.dataset.tradeFocus = `pick:${kind}:${pick.id}`;
  b.setAttribute('aria-pressed', String(selected));
  b.append(el('i'), renderTradePickInfo(run, pick, market), el('em', { text: pickTradeValue(pick, market).toFixed(2) }));
  b.onclick = onClick;
  return b;
}

export function tradeCard(run, o) {
  const outs = offerPlayers(run, o, 'give');
  const ins = offerPlayers(run, o, 'get');
  const outPicks = offerPicks(run, o, 'give');
  const inPicks = offerPicks(run, o, 'get');
  if (ins.some(p => !withinSigningRating(run, p)) || outPicks.length !== (o.givePickIds || []).length
    || inPicks.length !== (o.getPickIds || []).length) return { card: null, btn: null };
  if (!outs.length && !outPicks.length || !ins.length && !inPicks.length) return { card: null, btn: null };
  const card = el('article.offer');
  card.style.setProperty('--from', o.fromColor || 'var(--amber)');
  const delta = Number(o.delta) || 0;
  const change = delta ? (delta > 0 ? '吃下 ' : '省下 ') + '$' + money(Math.abs(delta)) + 'M' : '薪资不变';
  card.append(el('div.of-top', {}, [
    el('span.of-team', { text: o.fromName }),
    el('strong.of-delta' + (delta > 0 ? '.neg' : '.pos'), { text: change }),
  ]));
  const left = el('div.of-bundle.out');
  for (const p of outs) left.append(playerMini(p, '送出', 'out', run));
  for (const p of outPicks) left.append(pickMini(run, p, '送出', 'out'));
  const right = el('div.of-bundle.in');
  for (const p of ins) right.append(playerMini(p, '换入', 'in', run));
  for (const p of inPicks) right.append(pickMini(run, p, '换入', 'in'));
  card.append(el('div.of-swap', {}, [left, el('div.of-arrow', { text: '⇄' }), right]));
  const officialQuote=usesOfficialTrade(run)?evaluateTrade(run,{teamId:o.fromId,outIds:o.giveIds,inIds:o.getIds,outPickIds:o.givePickIds,inPickIds:o.getPickIds}):null;
  const d = officialQuote ? subsidyRate(run) : tradeDiscount(run) || o.discount || 0;
  if (d) card.append(el('p.of-note', { text: officialQuote ? `当季补贴 $${money(officialQuote.subsidy10/10)}M，原合同工资不变` : `对方承担 ${Math.round(d * 100)}% 薪资，已计入报价` }));
  const capLeft = officialQuote?.left ?? Math.round((run.cap - delta) * 10) / 10;
  const newCount = run.roster.length + ins.length - outs.length;
  const needsCut = isRankedRun(run) && newCount > 8;
  const tooExpensive = capLeft < 0 && !reducingFinalSummerDeficit(run, capLeft);
  if (needsCut || newCount < 8) card.append(el('p.of-note', { text: needsCut ? (officialQuote ? `成交后多 ${newCount-8} 人，开赛前由你决定裁谁。` : `名额多 ${newCount - 8} 人，确认时由你决定裁谁。`) : `成交后 ${newCount} / 8 人，需去自由市场补位。` }));
  const btn = el('button.btn.btn-primary', { text: tradeLimitReached(run) ? '交易已用完' : needsCut ? (officialQuote?'接受，赛前裁员':'选裁员再接受') : tooExpensive ? '空间不足' : '接受交易' });
  btn.disabled = tradeLimitReached(run) || (tooExpensive && !needsCut);
  card.append(el('div.of-decision', {}, [
    el('span', { text: (capLeft < 0 ? '还差 $' : '交易后剩 $') + money(Math.abs(capLeft)) + 'M' + (needsCut ? '（未计裁员）' : '') }), btn,
  ]));
  return { card, btn };
}

function playerMini(p, label, kind, run) {
  const age = ageOf(p);
  const box = el('div.pmini.' + kind);
  box.append(el('span.pm-label', { text: label + ' · ' + posLabel(p) }));
  box.append(playerFace(p, { cls: 'swap-face', num: false, run: kind === 'out' ? run : undefined }));
  box.append(el('b', { text: playerName(p) }));
  box.append(el('span.pm-meta', { text: `综合 ${ovrOf(p)} · ${age} 岁 · ${tradeContractLabel(run, p, kind)}` }));
  box.append(el('span.pm-growth' + (age >= 30 ? '.old' : ''), { text: growthLabel(age) }));
  return box;
}

function pickMini(run, pick, label, kind) {
  const box = el('div.pmini.pickmini.' + kind);
  box.append(el('span.pm-label', { text: label + ' · 选秀签' }), el('b', { text: pickLabel(run, pick) }));
  box.append(el('span.pm-meta', { text: `交易估值 ${pickTradeValue(pick, publicPickMarket(run)).toFixed(2)}` }));
  return box;
}

function buyoutEligible(run, p, locked) {
  const person = personIdOf(p);
  // 登场/退场是每张时期卡的窗口；退休、真人签约权与队内重名仍按本人判断。
  return (!usesOfficialTrade(run)||availableToSign(run,p)) && isActive(run, p) && withinSigningRating(run, p) && !rookieRightsOf(run, p) && !locked.has(person)
    && !(run.retiredIds || []).includes(person) && !run.roster.some(x => personIdOf(x) === person)
    && (p.salary ?? 0) <= run.cap + 8;
}

export function buyoutCandidates(run) {
  const locked = lockedRealRookiePersons(run);
  return shuffleBy(rngBuyout(run), (usesOfficialTrade(run)?publicFreeAgents(run):ALL_PLAYERS).filter(p => buyoutEligible(run, p, locked))).slice(0, 2);
}

function buyoutSection(run, onChange) {
  const season = run.seasonNo || 1;
  const picks = buyoutCandidates(run);
  const sec = el('section.tr-buyout');
  sec.append(sectionTitle('买断市场', '被裁掉的即战力老将与年轻面孔都能看年龄。签一个替换队里最弱且未锁定的人，同样占 1 次交易额度。'));
  const row = el('div.buyout-row');
  const weakest = run.roster.filter((p) => !p.locked).sort((a, b) => overallOf(a.r) - overallOf(b.r))[0] || null;
  if (!weakest) {
    row.append(el('span.bu-note', { text: '全队都锁定了，买断市场也不动你的人。要签就先解锁。' }));
    sec.append(row);
    return sec;
  }
  for (const p of picks) {
    const scale=usesOfficialTrade(run)?10:2;
    const delta = Math.round((p.salary - (weakest.price || 0)) * scale) / scale + activeTradeSubsidy10(run,[weakest])/10;
    const bad = run.cap - delta < 0;
    const age = marketAgeOf(p);
    const card = el('div.buyout-card');
    card.append(playerFace(p, { cls: 'buyout-face', num: false }));
    card.append(el('b', { text: posLabel(p) + ' · ' + playerName(p) }));
    card.append(el('span.bo-meta', { text: `综合 ${ovrOf(p)} · ${age} 岁 · $${money(p.salary)}M · ${growthLabel(age)}` }));
    card.append(el('span.bo-cut', { text: '替换 ' + playerName(weakest) }));
    const btn = el('button.btn.btn-outline.btn-sm', { text: tradeLimitReached(run) ? '额度已用完' : bad ? '空间不足' : '签下' });
    btn.disabled = bad || tradeLimitReached(run);
    btn.onclick = () => {
      if (!regularTradeWindow(run).open || (run.seasonNo || 1) !== season || !run.roster.includes(weakest)
        || weakest.locked || run.cap - delta < 0 || !buyoutEligible(run, p, lockedRealRookiePersons(run))) return;
      const incoming = restoreTeamCareer(run, {
        ...p, r: { ...p.r }, price: p.salary, bought: true,
        age, contract: age >= 30 ? 2 : 3, teamSeasons: 0, teamPts: 0, teamTitles: 0,
        peakOvr: overallOf(p.r), slotIndex: null, slot: p.pos, role: null,
      });
      rememberTeamDeparture(run, weakest);
      maybeRetireJersey(run, weakest);
      setRookieRights(run, weakest, 'fa');
      if(usesOfficialTrade(run)){noteUserDeparture(run,weakest);noteUserSigning(run,incoming,false);}
      run.roster = run.roster.map((x) => (x.id === weakest.id ? incoming : x));
      updateOffseasonExpiring(run, [weakest.id], [incoming]);
      if(!usesOfficialTrade(run))removeFromTradeRosters(run, [incoming.id]);
      run.lineup.starters = run.lineup.starters.map((id) => (id === weakest.id ? p.id : id));
      run.lineup.bench = run.lineup.bench.map((id) => (id === weakest.id ? p.id : id));
      run.cap = Math.round((run.cap - delta) * 10) / 10;
      spendTrade(run, [p.id], { seasonNo: season, kind: 'buyout', inIds: [p.id], outIds: [weakest.id], outPickIds: [], inPickIds: [] });
      bumpDex(run, p.id);
      saveState(run);
      toast(`${playerName(p)} 加入，${playerName(weakest)} 离队，还剩 ${tradesLeft(run)} 次交易`, 'good');
      onChange();
    };
    card.append(btn);
    row.append(card);
  }
  if (!picks.length) row.append(el('p.off-empty', { text: '暂无符合预算的球员' }));
  sec.append(row);
  return sec;
}

function rngBuyout(run) {
  // 沿用原买断市场的固定种子；UI 重绘不会换掉同一批候选人。
  let x = (run.seed ^ 0x1f83d9ab ^ ((run.seasonNo || 1) * 2654435761)) >>> 0;
  return () => {
    x = (x + 0x6D2B79F5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleBy(r, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
