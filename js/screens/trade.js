// 交易市场：全季三笔额度，AI 问价 + 玩家自建多球员/选秀签打包报价。
import { el, toast } from '../ui/dom.js';
import { appBar, money, sectionTitle } from '../ui/chrome.js';
import { seasonTeams } from '../data/teams.js';
import { POOL } from '../data/players.js';
import { overallOf, lineupAssessment, POS_CN, positionsOf, posLabel } from '../sim/ratings.js';
import { saveState } from '../state.js';
import { bumpDex } from '../ui/dex.js';
import { renderRumorList } from './social.js';
import { playerFace } from '../ui/photo.js';
import { tradeDiscount } from '../sim/social.js';
import {
  ensureTrades, tradesLeft, tradeLimitReached, spendTrade, growthLabel, needLabel,
  playerTradeValue, pickTradeValue, marketAgeOf, youngAgeOf, recommendedSlot, TRADE_LIMIT,
} from '../sim/market.js';
import {
  buildOffers, offerPlayers, offerPicks, applyRumorDiscount, evaluateTrade, executeTrade,
  ensureLeagueRosters, ownedPicks, marketTeam,
} from '../sim/trade-market.js';
import { pickLabel } from '../sim/draft-assets.js';

export { buildOffers, applyRumorDiscount };

export function offerPlayer(o) {
  if (!o) return null;
  if (o.getPlayer) return o.getPlayer;
  return o.getPlayers?.[0] || null;
}

const ageOf = (p) => (typeof p.age === 'number' ? p.age : youngAgeOf(p));
const ovrOf = (p) => Math.round((p.overall ?? overallOf(p.r)) * 10) / 10;

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  ensureTrades(run);
  // 窗口没开（还没打到第 5 场 / 已经用完 / 常规赛结束）就不让交易
  if (!tradeLimitReached(run) && !(run.phase === 'season' && run.season.idx >= 5 && run.season.idx < run.season.games.length)) {
    host.innerHTML = '';
    const box = el('div.trade.locked');
    box.append(el('h2', { text: '现在还不是交易窗口' }));
    box.append(el('p', { text: `常规赛打到第 5 场之后窗口才会开。每季常规赛和休赛期合计可交易 ${TRADE_LIMIT} 次。` }));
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
  head.append(el('p.sub', { text: `全季常规赛和休赛期合计最多 ${TRADE_LIMIT} 笔。估值同时看即战力、年龄和选秀签；年龄大不等于白送，年轻也不等于只值底薪。` }));
  const count = el('div.tr-count' + (tradeLimitReached(run) ? '.is-used' : ''));
  count.append(el('span', { text: '本季交易额度' }), el('b', { text: `${t.count} / ${TRADE_LIMIT}` }), el('em', { text: tradeLimitReached(run) ? '已用完' : `还剩 ${tradesLeft(run)} 笔` }));
  head.append(count);
  wrap.append(head);
  wrap.append(needsPanel(run));

  if (tradeLimitReached(run)) {
    const done = el('div.tr-done');
    done.append(el('h3', { text: '本季交易额度已用完' }));
    done.append(el('p', { text: '三笔交易已经完成。下一季常规赛开始时会恢复 3 笔额度。' }));
    const broughtIn = [...new Set(t.bought.map((id) => run.roster.find((p) => p.id === id)?.cn).filter(Boolean))];
    if (broughtIn.length) done.append(el('p', { text: `本季换入：${broughtIn.join('、')}` }));
    const b = el('button.btn.btn-primary', { text: '回到赛季' });
    b.onclick = () => { saveState(run); app.go('season'); };
    done.append(b);
    wrap.append(done);
  } else {
    const offers = el('div.offers');
    for (const o of t.offers) {
      const { card, btn } = tradeCard(run, o);
      if (!card) continue;
      btn.onclick = () => {
        const res = acceptOffer(run, o);
        if (!res.done) { toast(res.reasons[0] || '报价已失效，请重新选择', 'bad'); paint(host, app); return; }
        saveState(run);
        toast(`交易完成：${res.incoming.map((p) => p.cn).join('、')} 加入，还剩 ${tradesLeft(run)} 笔额度`, 'good');
        paint(host, app);
      };
      offers.append(card);
    }
    if (offers.childElementCount) {
      wrap.append(sectionTitle('联盟问价', '对方主动出价，同样要过估值这一关。'));
      wrap.append(offers);
    }
    wrap.append(tradeWorkspace(run, () => paint(host, app)));
    wrap.append(buyoutSection(run, () => paint(host, app)));
  }

  const rumors = el('section.tr-rumors');
  rumors.append(sectionTitle('流言与回应', '回应涨粉，本季交易对方承担 8% 薪资；回应不占交易次数。'));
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

export function acceptOffer(run, o) {
  return executeTrade(run, { teamId: o.fromId, outIds: o.giveIds || [], inIds: o.getIds || [], outPickIds: o.givePickIds || [], inPickIds: o.getPickIds || [] });
}

export function tradeWorkspace(run, onChange) {
  const teams = seasonTeams(run);
  const state = { teamId: teams[0]?.id || '', outIds: [], inIds: [], outPickIds: [], inPickIds: [] };
  const wrap = el('section.tr-desk');

  const toggle = (arr, id, max, label) => {
    const i = arr.indexOf(id);
    if (i >= 0) arr.splice(i, 1);
    else if (arr.length >= max) toast(`${label}最多选 ${max} 项`, 'bad');
    else arr.push(id);
  };

  const draw = () => {
    ensureTrades(run);
    const rosters = ensureLeagueRosters(run);
    if (!teams.some((t) => t.id === state.teamId)) state.teamId = teams[0]?.id || '';
    const target = marketTeam(run, state.teamId);
    state.outIds = state.outIds.filter((id) => run.roster.some((p) => p.id === id && !p.locked));
    state.inIds = state.inIds.filter((id) => (rosters[state.teamId] || []).some((p) => p.id === id));
    const myPicks = ownedPicks(run, 'me');
    const theirPicks = ownedPicks(run, state.teamId);
    state.outPickIds = state.outPickIds.filter((id) => myPicks.some((p) => p.id === id));
    state.inPickIds = state.inPickIds.filter((id) => theirPicks.some((p) => p.id === id));
    wrap.innerHTML = '';

    const title = sectionTitle('自建报价', `选 1–3 名球员，可再带最多 3 个选秀签；双方都要出资产。`);
    wrap.append(title);
    const teamBar = el('div.tr-teams');
    for (const team of teams) {
      const b = el('button.tr-team' + (team.id === state.teamId ? '.is-on' : ''));
      b.type = 'button';
      b.dataset.id = team.id;
      b.style.setProperty('--tc', team.color || 'var(--amber)');
      b.append(el('i'), el('b', { text: team.name }));
      b.onclick = () => {
        if (state.teamId === team.id) return;
        state.teamId = team.id; state.inIds = []; state.inPickIds = [];
        draw();
      };
      teamBar.append(b);
    }
    wrap.append(teamBar);

    const sides = el('div.tr-sides');
    sides.append(sideBox('你的筹码', `送出球员 ${state.outIds.length} / 3 · 选秀签 ${state.outPickIds.length} / 3`, 'out',
      run.roster.slice().sort((a, b) => playerTradeValue(b) - playerTradeValue(a)).map((p) => assetRow(p, {
        kind: 'out', selected: state.outIds.includes(p.id), locked: !!p.locked,
        onClick: () => { if (p.locked) { toast('锁定球员不能送出，先去阵容页解锁', 'bad'); return; } toggle(state.outIds, p.id, 3, '送出球员'); draw(); },
      })), myPicks.map((pick) => pickRow(run, pick, 'out', state.outPickIds.includes(pick.id), () => {
        toggle(state.outPickIds, pick.id, 3, '送出选秀签'); draw();
      }))));
    sides.append(el('div.tr-swap-mark', { text: '⇄' }));
    const needs = lineupAssessment(run).needs;
    const incoming = (rosters[state.teamId] || []).slice().sort((a, b) => {
      const na = needs.some((x) => positionsOf(a).includes(x)) ? 0 : 1;
      const nb = needs.some((x) => positionsOf(b).includes(x)) ? 0 : 1;
      return na - nb || (b.overall ?? overallOf(b.r)) - (a.overall ?? overallOf(a.r));
    });
    sides.append(sideBox(`${target?.name || '对方'} 的筹码`, `换入球员 ${state.inIds.length} / 3 · 选秀签 ${state.inPickIds.length} / 3`, 'in',
      incoming.map((p) => assetRow(p, {
        kind: 'in', selected: state.inIds.includes(p.id), need: needs.some((x) => positionsOf(p).includes(x)), needs,
        onClick: () => { toggle(state.inIds, p.id, 3, '换入球员'); draw(); },
      })), theirPicks.map((pick) => pickRow(run, pick, 'in', state.inPickIds.includes(pick.id), () => {
        toggle(state.inPickIds, pick.id, 3, '换入选秀签'); draw();
      }))));
    wrap.append(sides);

    const proposal = { teamId: state.teamId, outIds: state.outIds, inIds: state.inIds, outPickIds: state.outPickIds, inPickIds: state.inPickIds };
    const ev = evaluateTrade(run, proposal);
    const evBox = el('div.tr-eval');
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
      bar.append(info, meter, status);
      evBox.append(bar);
      const salary = el('p.tr-eval-money');
      salary.innerHTML = `换入薪资 <b>$${money(ev.incomingSalary)}M</b> · 送出腾出 <b>$${money(ev.outgoingSalary)}M</b> · 交易后${ev.left < 0 ? '超帽' : '剩余'} <b class="${ev.left < 0 ? 'neg' : ''}">$${money(Math.abs(ev.left))}M</b>`;
      evBox.append(salary);
      if (ev.inValue > 0) {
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
      const submit = el('button.btn.btn-primary.btn-xl', { text: ev.ok && ev.accepted ? `提交报价 · 成交后还剩 ${Math.max(0, tradesLeft(run) - 1)} 笔` : ev.accepted ? '薪资或名单不符' : '对方不会接受' });
      submit.disabled = !(ev.ok && ev.accepted);
      submit.onclick = () => {
        const res = executeTrade(run, proposal);
        if (!res.done) { toast(res.reasons[0] || '报价未通过', 'bad'); draw(); return; }
        saveState(run);
        toast(`交易完成：换入 ${res.incoming.map((p) => p.cn).join('、')}；本季还剩 ${tradesLeft(run)} 笔`, 'good');
        onChange();
      };
      evBox.append(submit);
    }
    wrap.append(evBox);
  };
  draw();
  return wrap;
}

function sideBox(title, sub, kind, players, picks) {
  const box = el('div.tr-side.' + kind);
  const head = el('div.tr-side-head');
  head.append(el('b', { text: title }), el('span', { text: sub }));
  box.append(head);
  const list = el('div.tr-assets');
  for (const p of players) list.append(p);
  const pickList = el('div.tr-picks');
  for (const p of picks) pickList.append(p);
  box.append(list, pickList);
  if (!players.length && !picks.length) box.append(el('p.off-empty', { text: '没有可交易的资产' }));
  return box;
}

function assetRow(p, { kind, selected, locked = false, need = false, needs = [], onClick }) {
  const box = el('button.tr-asset' + (selected ? '.is-on' : '') + (locked ? '.is-locked' : '') + (need ? '.is-need' : ''));
  box.type = 'button';
  box.dataset.id = p.id;
  box.dataset.kind = kind;
  const age = ageOf(p);
  box.append(el('span.tr-pos', { text: posLabel(p) }));
  box.append(playerFace(p, { cls: 'tr-face', num: false }));
  const body = el('span.tr-asset-main');
  body.append(el('b', { text: p.cn }));
  body.append(el('small', { text: `综合 ${ovrOf(p)} · ${age} 岁 · $${money(kind === 'out' ? (p.price ?? p.salary ?? 0) : (p.salary ?? 0))}M` }));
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

function pickRow(run, pick, kind, selected, onClick) {
  const b = el('button.tr-pick' + (selected ? '.is-on' : ''));
  b.type = 'button';
  b.dataset.id = pick.id;
  b.dataset.kind = kind;
  b.append(el('i'), el('b', { text: pickLabel(run, pick) }), el('em', { text: pickTradeValue(pick).toFixed(2) }));
  b.onclick = onClick;
  return b;
}

export function tradeCard(run, o) {
  const outs = offerPlayers(run, o, 'give');
  const ins = offerPlayers(run, o, 'get');
  const outPicks = offerPicks(run, o, 'give');
  const inPicks = offerPicks(run, o, 'get');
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
  for (const p of outs) left.append(playerMini(p, '送出', 'out'));
  for (const p of outPicks) left.append(pickMini(run, p, '送出', 'out'));
  const right = el('div.of-bundle.in');
  for (const p of ins) right.append(playerMini(p, '换入', 'in'));
  for (const p of inPicks) right.append(pickMini(run, p, '换入', 'in'));
  card.append(el('div.of-swap', {}, [left, el('div.of-arrow', { text: '⇄' }), right]));
  const d = tradeDiscount(run) || o.discount || 0;
  if (d) card.append(el('p.of-note', { text: `对方承担 ${Math.round(d * 100)}% 薪资，已计入报价` }));
  const capLeft = Math.round((run.cap - delta) * 10) / 10;
  const btn = el('button.btn.btn-primary', { text: tradeLimitReached(run) ? '交易已用完' : capLeft < 0 ? '空间不足' : '接受交易' });
  btn.disabled = tradeLimitReached(run) || capLeft < 0;
  card.append(el('div.of-decision', {}, [
    el('span', { text: (capLeft < 0 ? '还差 $' : '交易后剩 $') + money(Math.abs(capLeft)) + 'M' }), btn,
  ]));
  return { card, btn };
}

function playerMini(p, label, kind, salary = p.price ?? p.salary) {
  const age = ageOf(p);
  const box = el('div.pmini.' + kind);
  box.append(el('span.pm-label', { text: label + ' · ' + posLabel(p) }));
  box.append(playerFace(p, { cls: 'swap-face', num: false }));
  box.append(el('b', { text: p.cn }));
  box.append(el('span.pm-meta', { text: `综合 ${ovrOf(p)} · ${age} 岁 · $${money(salary ?? 0)}M` }));
  box.append(el('span.pm-growth' + (age >= 30 ? '.old' : ''), { text: growthLabel(age) }));
  return box;
}

function pickMini(run, pick, label, kind) {
  const box = el('div.pmini.pickmini.' + kind);
  box.append(el('span.pm-label', { text: label + ' · 选秀签' }), el('b', { text: pickLabel(run, pick) }));
  box.append(el('span.pm-meta', { text: `交易估值 ${pickTradeValue(pick).toFixed(2)}` }));
  return box;
}

function buyoutSection(run, onChange) {
  const r = rngBuyout(run);
  const debut = run.league?.debut || {};
  const season = run.seasonNo || 1;
  const pool = POOL.filter((p) => !(run.retiredIds || []).includes(p.id)
    && (debut[p.id] ?? 1) <= season
    && !run.roster.some((x) => x.id === p.id)
    && (p.salary ?? 0) <= run.cap + 8);
  const picks = shuffleBy(r, pool).slice(0, 2);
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
    const delta = Math.round((p.salary - (weakest.price || 0)) * 2) / 2;
    const bad = run.cap - delta < 0;
    const age = marketAgeOf(p);
    const card = el('div.buyout-card');
    card.append(playerFace(p, { cls: 'buyout-face', num: false }));
    card.append(el('b', { text: posLabel(p) + ' · ' + p.cn }));
    card.append(el('span.bo-meta', { text: `综合 ${ovrOf(p)} · ${age} 岁 · $${money(p.salary)}M · ${growthLabel(age)}` }));
    card.append(el('span.bo-cut', { text: '替换 ' + weakest.cn }));
    const btn = el('button.btn.btn-outline.btn-sm', { text: tradeLimitReached(run) ? '额度已用完' : bad ? '空间不足' : '签下' });
    btn.disabled = bad || tradeLimitReached(run);
    btn.onclick = () => {
      if (!weakest) return;
      const incoming = {
        ...p, r: { ...p.r }, price: p.salary, bought: true,
        age, contract: age >= 30 ? 2 : 3, teamSeasons: 0, teamPts: 0, teamTitles: 0,
        peakOvr: overallOf(p.r), slotIndex: null, slot: p.pos, role: null,
      };
      run.roster = run.roster.map((x) => (x.id === weakest.id ? incoming : x));
      run.lineup.starters = run.lineup.starters.map((id) => (id === weakest.id ? p.id : id));
      run.lineup.bench = run.lineup.bench.map((id) => (id === weakest.id ? p.id : id));
      run.cap = Math.round((run.cap - delta) * 10) / 10;
      spendTrade(run, [p.id], { seasonNo: season, kind: 'buyout', inIds: [p.id], outIds: [weakest.id], outPickIds: [], inPickIds: [] });
      bumpDex(run, p.id);
      saveState(run);
      toast(`${p.cn} 加入，${weakest.cn} 离队，还剩 ${tradesLeft(run)} 次交易`, 'good');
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
