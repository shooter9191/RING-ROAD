// 选秀：先定体系（另一个界面），然后按 1~5 号位 + 三个替补依次签人。
// 每个签位只出同位置的牌，前两签是核心、体系的核心位置也按核心开牌，最后三签是板凳。
import { el, toast, rng } from '../ui/dom.js';
import { hashStr } from '../ui/hash.js';
import { blindCard } from '../ui/cards.js';
import { homeUniform, scoutUniform } from '../data/uniforms.js';
import { appBar, money } from '../ui/chrome.js';
import { ALL_PLAYERS, personIdOf } from '../data/player-editions.js';
import { PLAYER_PHOTOS } from '../data/player-photos.js';
import { overallOf, POS_CN, gateProgress, posLabel, identityClue, matchesIdentityClue } from '../sim/ratings.js';
import { draftBudget } from '../sim/draft-budget.js';
import { SYSTEM_BY_ID } from '../data/systems.js';
import { runKind, runLabel } from '../data/challenges.js';
import {
  dealHand, pickCard, reroll, saveState, ROSTER_SIZE, MIN_PRICE,
  BANDS, DRAFT_SLOTS, ROLE_CN, slotAt, slotRole,
} from '../state.js';

let selected = -1;
let stopHandGuide;

const isFree = (run) => run.mode === 'free';
const amount = (value) => `$${money(value)}M`;
const serial = (i) => String(i + 1).padStart(2, '0');

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  // 赛制定死选人方式：娱乐局只能自选；标准局、每日每周、挑战只能盲选
  const wantFree = runKind(run) === 'casual';
  if (wantFree !== (run.mode === 'free')) {
    run.mode = wantFree ? 'free' : 'blind';
    saveState(run);
  }
  if (run.phase === 'system') { app.go('system'); return; }
  if (run.phase !== 'draft') { app.go(run.phase === 'lineup' ? 'lineup' : 'season'); return; }
  if (!run.draft.hand.length) dealHand(run, ALL_PLAYERS);
  selected = -1;
  paint(host, app);
}

function paint(host, app) {
  stopHandGuide?.();
  stopHandGuide = null;
  const run = app.state;
  const free = isFree(run);
  const idx = run.draft.idx || 0;
  host.innerHTML = '';

  host.append(appBar(run, {
    step: `${runLabel(run)} · ${free ? '自选' : '盲选'} · 第 ${idx + 1} 签`,
    right: [],
    onExit: () => { saveState(run); app.go('title'); },
  }));

  const wrap = el('div.draft');
  wrap.append(rosterColumn(run, idx));
  wrap.append(handColumn(run, host, app));
  host.append(wrap);

  const bar = el('div.pickbar', { 'aria-live': 'polite' });
  host.append(bar);
  paintPickBar(host, app);
}

function rosterColumn(run, idx) {
  const free = isFree(run);
  const col = el('aside.roster-col');
  const head = el('div.roster-head');
  head.append(el('h3', { text: '我的名单' }));
  head.append(el('span.badge', { text: `${run.roster.length} / ${ROSTER_SIZE}` }));
  col.append(head);

  const list = el('ul.slot-list');
  DRAFT_SLOTS.forEach((s, i) => {
    const p = run.roster.find((x) => x.slotIndex === i);
    const role = slotRole(run, i);
    const li = el('li.slot' + (p ? '.filled' : '.empty') + (i === idx ? '.is-current' : ''));
    li.append(el('span.idx', { text: serial(i) }));
    li.append(el('span.pos', { text: s.pos === 'F' ? '锋' : s.pos === 'G' ? '卫' : s.pos }));
    if (p) {
      li.append(el('span.nm', { text: run.draft.revealed || free ? p.cn : '已签约' }));
      li.append(el('span.price', { text: amount(p.price) }));
    } else {
      li.append(el('span.nm', { text: i === idx ? '正在选' : s.label }));
      li.append(el('span.role', { text: ROLE_CN[role] }));
    }
    list.append(li);
  });
  col.append(list);

  const budget = draftBudget(run);
  const note = el('div.roster-note');
  note.append(el('span', { text: '本签上限' }), el('b', { text: amount(budget.maxPrice) }));
  note.append(el('p', { text: budget.remaining
    ? `已为后 ${budget.remaining} 签各留 $${MIN_PRICE}M 底薪。`
    : '最后一签，可用完剩余预算。' }));
  col.append(note);

  const sys = SYSTEM_BY_ID[run.system];
  if (sys) {
    const gp = gateProgress(run);
    const sysNote = el('div.roster-sys');
    sysNote.innerHTML = `体系 <b>${sys.name}</b>　核心位 <b>${(sys.core || []).map((p) => POS_CN[p]).join(' / ')}</b>`;
    sysNote.append(el('p', { text: sys.req ? `门槛：${sys.req.label}` : '门槛：无（稳定全额）' }));
    const prog = el('p.roster-gate' + (gp.ok ? '.is-ok' : '.is-miss'));
    if (!sys.req) prog.textContent = '体系加成：全额生效';
    else if (gp.ok) prog.textContent = `${gp.ready ? '门槛达成' : '门槛进度（按已选 ' + gp.picked + '/8 人估算）'}：${gp.text}（全额生效）`;
    else prog.textContent = `${gp.ready ? '门槛未达' : '门槛进度（按已选 ' + gp.picked + '/8 人估算）'}：${gp.text}（按 ${gp.pct}% 生效）`;
    sysNote.append(prog);
    col.append(sysNote);
  }
  return col;
}

// 盲选只按已公开的球探项目分色。同一维度始终同色，与能力高低无关。
const SCOUT_COLORS = {
  play: '#397bc5', off: '#bd493e', phys: '#8252bc',
  def: '#268d7f', reb: '#b77833', clutch: '#b03e74',
};
const POSITION_COLORS = { PG: '#3f7fd1', SG: '#c0563f', SF: '#c9a03c', PF: '#3f9a72', C: '#8a63c9' };

function handColumn(run, host, app) {
  const free = isFree(run);
  const idx = run.draft.idx || 0;
  const slot = slotAt(idx);
  const role = slotRole(run, idx);
  const main = el('main.hand-col');

  const head = el('div.hand-head');
  const t = el('div');
  const slotName = slot.label;
  t.append(el('h2', { html: `<i>${serial(idx)}</i> <b>${slotName}</b> <span class="role-pill ${role}">${ROLE_CN[role]}档</span>` }));
  const band = BANDS[role];
  const range = role === 'core' ? `$${band[0]}M 起` : `$${band[0]}–${band[1]}M`;
  const slotHint = run.draft.widened ? '同档球员不足，本签已放宽价位。' : `参考身价 ${range}，报价有浮动。`;
  const poolNote = run.challenge && run.challenge.id !== 'standard'
    ? `挑战：${run.challenge.desc}`
    : '';
  t.append(el('p', {
    text: `${slotHint}${free ? '自选模式，身份公开。' : '签满 ' + ROSTER_SIZE + ' 人统一揭晓。'}${poolNote}`,
  }));
  head.append(t);
  main.append(head);

  // 签位进度
  const strip = el('div.slot-strip');
  DRAFT_SLOTS.forEach((s, i) => {
    const chip = el('div.slot-dot' + (i < idx ? '.is-done' : '') + (i === idx ? '.is-now' : ''));
    chip.append(el('em', { text: String(i + 1) }));
    chip.append(el('span', { text: s.label }));
    strip.append(chip);
  });
  main.append(strip);

  const hand = el('div.hand');
  const home = homeUniform(run);
  run.draft.hand.forEach((card, i) => {
    const p = ALL_PLAYERS.find((x) => x.id === card.pid);
    if (!p) return;
    const color = (free ? POSITION_COLORS[p.pos] : SCOUT_COLORS[card.scout.dim]) || '#586478';
    const node = blindCard({
      price: card.price,
      pos: posLabel(p),
      num: free ? p.num : null,
      name: free ? p.cn : undefined,
      photo: free ? (PLAYER_PHOTOS[personIdOf(p)] || PLAYER_PHOTOS[p.id]) : undefined,
      team: color,
      uniform: free ? home : scoutUniform(home,color),
      scout: free ? `综合 <b>${Math.round(overallOf(p.r) * 10) / 10}</b>` : card.scout.html,
      clue: free ? [`#${p.num}`, p.peak, p.edition?.short || '经典'].filter(Boolean).join(' · ') : (card.clueVerified && card.clueTruth ? card.clueTruth : card.clue),
      clueSource: free ? '' : card.clueSource,
      clueTrust: free ? '' : card.clueTrust,
      clueVerified: free ? false : card.clueVerified,
      clueResult: free ? '' : card.clueResult || '',
      size: 'lg',
    });
    node.dataset.idx = String(i);
    node.tabIndex = 0;
    node.setAttribute('role', 'button');
    const ticket = node.querySelector('.teamchip');
    ticket.textContent = serial(i);
    ticket.setAttribute('aria-hidden', 'true');
    const label = node.querySelector('.name');
    if (!free) label.textContent = `候选 ${serial(i)}`;
    else label.title = p.cn;
    node.append(el('div.offer-cost'));
    node.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        node.click();
      }
    };
    node.addEventListener('click', () => {
      selected = i;
      compareOffers(run, hand);
      paintPickBar(host, app);
    });
    hand.append(node);
  });
  if (!run.draft.hand.length) hand.append(el('p.hand-empty', { text: '这个位置没有可签的球员了。' }));
  compareOffers(run, hand);
  // 只给确实可横滑的盲牌带提示；人数来自本签实际候选，不透露球员信息。
  if (!free) {
    const guide = el('p.hand-scroll-guide', { hidden: true, role: 'status' });
    const total = hand.querySelectorAll('[data-idx]').length;
    const sync = () => {
      const limit = hand.scrollWidth - hand.clientWidth;
      guide.hidden = total < 2 || !hand.clientWidth || limit < 2;
      if (guide.hidden) return;
      const text = '共 ' + total + ' 张 · ' + (hand.scrollLeft >= limit - 2 ? '已到最后一张，可往回滑' : '左右滑动看候选');
      if (guide.textContent !== text) guide.textContent = text;
    };
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
    if (resize) resize.observe(hand); else window.addEventListener('resize', sync);
    hand.addEventListener('scroll', sync, { passive: true });
    const frame = requestAnimationFrame(sync);
    stopHandGuide = () => {
      cancelAnimationFrame(frame); resize?.disconnect();
      if (!resize) window.removeEventListener('resize', sync);
      hand.removeEventListener('scroll', sync);
    };
    main.append(guide);
  }
  main.append(hand);

  const foot = el('div.hand-foot');
  foot.append(el('p.hint', {
    text: free
      ? '点一张牌，以它为基准比较其他报价。'
      : '球衣按球探项目分色，签满八人揭晓队服和号码。消息可能有假，核实一次消耗一次换牌。',
  }));
  const rr = el('button.btn.btn-outline', { html: `换一批 <span class="sub">剩 ${run.draft.rerolls}</span>` });
  rr.disabled = run.draft.rerolls <= 0;
  rr.onclick = () => {
    if (!reroll(run, ALL_PLAYERS)) {
      notifyPick(host, '这个位置没有其他候选了，已保留换牌次数');
      return;
    }
    selected = -1;
    saveState(run);
    paint(host, app);
    host.querySelector('.hand-head').scrollIntoView({ block: 'nearest' });
  };
  foot.append(rr);
  main.append(foot);
  return main;
}

function compareOffers(run, hand) {
  const reference = run.draft.hand[selected];
  for (const node of hand.querySelectorAll('.bcard')) {
    const i = Number(node.dataset.idx);
    const current = selected === i;
    node.classList.toggle('is-selected', current);
    node.setAttribute('aria-pressed', String(current));
    const { price } = run.draft.hand[i];
    const { shortfall, after, average } = draftBudget(run, price);
    node.classList.toggle('over-budget', shortfall > 0);
    const cost = node.querySelector('.offer-cost');
    const diff = reference ? price - reference.price : 0;
    if (shortfall) cost.textContent = `超上限 ${amount(shortfall)}`;
    else if (current) cost.textContent = '✓ 已选中';
    else if (reference) cost.textContent = diff === 0 ? '同价' : `${diff < 0 ? '省' : '多花'} ${amount(Math.abs(diff))}`;
    else cost.textContent = average === null ? `签后剩 ${amount(after)}` : `余签均摊 ${amount(average)}`;
  }
}

// 选秀时把反馈放在操作栏的独立一行，而不是把浮层压在按钮上。
// 选择下一张只重绘操作按钮；已经签约的消息在原位置自然消退。
function notifyPick(host, text, kind = '') {
  const region = host.querySelector('.draft-feedback');
  if (!region) { toast(text, kind); return; }
  const note = el('span', { text, class:kind });
  region.replaceChildren(note);
  setTimeout(() => note.remove(), 3000);
}

function paintPickBar(host, app) {
  const run = app.state;
  const free = isFree(run);
  const idx = run.draft.idx || 0;
  const slot = slotAt(idx);
  const role = slotRole(run, idx);
  const bar = host.querySelector('.pickbar');
  const feedback = bar.querySelector('.draft-feedback') || el('div.draft-feedback');
  bar.replaceChildren(feedback);
  bar.classList.add('is-shown');

  if (selected < 0) {
    bar.append(el('div.pickbar-hint', {
      html: `点选球员，对比差价与签后预算 <span>本签上限 ${amount(draftBudget(run).maxPrice)}</span>`,
    }));
    return;
  }

  const card = run.draft.hand[selected];
  const p = ALL_PLAYERS.find((x) => x.id === card.pid);
  const budget = draftBudget(run, card.price);
  const info = el('div.pickbar-info');
  info.append(el('strong', { text: free ? p.cn : `${slot.label} · 候选 ${serial(selected)}` }));
  const bad = budget.shortfall > 0;
  if (bad) {
    info.append(el('span.pickbar-warn', {
      text: `超上限 ${amount(budget.shortfall)}${budget.remaining ? '，需留底薪 ' + amount(budget.reserve) : ''}`,
    }));
  } else {
    info.append(el('span', { text: `签后剩 ${amount(budget.after)}` }));
    if (budget.remaining) {
      info.append(el('span', { text: `余 ${budget.remaining} 签 · 均 ${amount(budget.average)}` }));
      const gap = budget.after - budget.target;
      info.append(el('small' + (gap < 0 ? '.is-tight' : ''), {
        text: `后续按各档起价预留 ${amount(budget.target)}，${gap < 0 ? '还差' : '可灵活分配'} ${amount(Math.abs(gap))}`,
      }));
    }
  }
  bar.append(info);

  if (!free && card.clueVerified) {
    const kind = card.clueResult === 'fake' ? 'fake' : card.clueResult === 'true' ? 'true' : 'ok';
    const result = el('div.clue-result.is-' + kind, { role: 'status', 'aria-live': 'polite' });
    result.append(el('b', {
      text: kind === 'fake' ? '⚠ 识破烟雾弹' : kind === 'true' ? '✓ 线索核实：属实' : '✓ 已核实线索',
    }));
    result.append(el('span', {
      text: kind === 'fake'
        ? '原线索是假的，已换成真实线索 · 消耗 1 次换牌'
        : kind === 'true'
          ? '这条线索可靠 · 已消耗 1 次换牌'
          : '这条线索已核实 · 已消耗 1 次换牌',
    }));
    bar.append(result);
  }

  if (!free && card.clueSource && !card.clueVerified && (run.draft.rerolls || 0) > 0) {
    const verify = el('button.btn.btn-outline', { html: '核实线索<span class="sub">消耗 1 次换牌</span>' });
    verify.onclick = () => {
      if (!verify.isConnected || card !== run.draft.hand[selected] || card.clueVerified || !run.draft.rerolls) return;
      if (typeof card.clue === 'string') card.clueBeforeCheck = card.clue;
      run.draft.rerolls--;
      card.clueVerified = true;
      // 旧手牌可能把对得上本人的传闻记为假。只纠正当前核实，不回写已签的小票。
      const fake = Boolean(card.clueFake) && !matchesIdentityClue(p, card.clue);
      card.clueResult = fake ? 'fake' : 'true';
      if (fake) {
        if (!matchesIdentityClue(p, card.clueTruth)) {
          const truthRng = rng((run.seed ^ hashStr(`clue-truth:${card.pid}`)) >>> 0);
          card.clueTruth = identityClue(p, truthRng);
        }
        card.clue = card.clueTruth;
      } else {
        card.clueTruth = card.clue;
      }
      card.clueFake = false;
      saveState(run);
      const hand = host.querySelector('.hand');
      const offset = hand.scrollLeft;
      paint(host, app);
      notifyPick(host, fake ? '识破了：之前那条是烟雾弹，真线索已换上' : '核实完成：这条线索属实', fake ? 'warn' : 'good');
      host.querySelector('.hand').scrollLeft = offset;
      host.querySelector('.hand .is-selected')?.focus({ preventScroll: true });
    };
    bar.append(verify);
  }

  const btn = el('button.btn.btn-primary.btn-xl', { text: `签下 · ${amount(card.price)}` });
  btn.disabled = bad;
  btn.onclick = () => {
    const res = pickCard(run, ALL_PLAYERS, selected);
    if (!res.ok) { notifyPick(host, res.msg, 'bad'); return; }
    saveState(run);
    const feedback = free ? `${res.slot.label}：签下 ${res.player.cn}` : `${res.slot.label} 已签下 · ${ROLE_CN[role]}档`;
    selected = -1;
    if (run.phase === 'lineup') {
      app.go('lineup', { signingFeedback:feedback });
    } else {
      paint(host, app);
      notifyPick(host, feedback, 'good');
      host.querySelector('.hand-head').scrollIntoView({ block: 'nearest' });
    }
  };
  bar.append(btn);
}
