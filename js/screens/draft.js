// 选秀：先定体系（另一个界面），然后按 1~5 号位 + 三个替补依次签人。
// 每个签位只出同位置的牌，前两签是核心、体系的核心位置也按核心开牌，最后三签是板凳。
import { el, toast } from '../ui/dom.js';
import { blindCard } from '../ui/cards.js';
import { appBar, money } from '../ui/chrome.js';
import { POOL } from '../data/players.js';
import { overallOf, POS_CN } from '../sim/ratings.js';
import { SYSTEM_BY_ID } from '../data/systems.js';
import {
  dealHand, pickCard, reroll, saveState, ROSTER_SIZE, MIN_PRICE,
  DRAFT_SLOTS, ROLE_CN, slotAt, slotRole,
} from '../state.js';

let selected = -1;

const isFree = (run) => run.mode === 'free';

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  if (run.phase === 'system') { app.go('system'); return; }
  if (run.phase !== 'draft') { app.go(run.phase === 'lineup' ? 'lineup' : 'season'); return; }
  if (!run.draft.hand.length) dealHand(run, POOL);
  selected = -1;
  paint(host, app);
}

function paint(host, app) {
  const run = app.state;
  const free = isFree(run);
  const idx = run.draft.idx || 0;
  const slot = slotAt(idx);
  const role = slotRole(run, idx);
  host.innerHTML = '';

  host.append(appBar(run, {
    step: `${run.challenge && run.challenge.id !== 'standard' ? run.challenge.name + ' · ' : ''}${free ? '自选' : '盲选'} · 第 ${idx + 1} 签`,
    right: [
      {
        label: free ? '切到盲选' : '切到自选',
        onClick: () => {
          run.mode = free ? 'blind' : 'free';
          toast(run.mode === 'blind' ? '盲选模式：牌面回到暗牌' : '自选模式：名字全部摊开');
          selected = -1;
          paint(host, app);
        },
      },
    ],
    onExit: () => { saveState(run); app.go('title'); },
  }));

  const wrap = el('div.draft');
  wrap.append(rosterColumn(run, idx));
  wrap.append(handColumn(run, host, app));
  host.append(wrap);

  const bar = el('div.pickbar');
  host.append(bar);
  paintPickBar(host, app);
  void slot; void role;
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
    const role = i <= 1 ? 'core' : i >= 5 ? 'bench' : (i === idx ? slotRole(run, i) : 'green');
    const li = el('li.slot' + (p ? '.filled' : '.empty') + (i === idx ? '.is-current' : ''));
    li.append(el('span.idx', { text: String(i + 1).padStart(2, '0') }));
    li.append(el('span.pos', { text: s.pos === 'F' ? '锋' : s.pos === 'G' ? '卫' : s.pos }));
    if (p) {
      li.append(el('span.nm', { text: run.draft.revealed || free ? p.cn : '？？？' }));
      li.append(el('span.price', { text: '$' + money(p.price) }));
    } else {
      li.append(el('span.nm', { text: i === idx ? '← 现在这一签' : '待选' }));
      if (i === idx) li.append(el('span.role', { text: ROLE_CN[role] }));
    }
    list.append(li);
  });
  col.append(list);

  const left = ROSTER_SIZE - run.roster.length;
  const note = el('div.roster-note');
  note.innerHTML = left > 0
    ? `还差 <b>${left}</b> 人。每个空位至少要留 $${MIN_PRICE}M，<br>现在最多还能在下一签花 <b>$${money(Math.max(0, run.cap - (left - 1) * MIN_PRICE))}M</b>。`
    : '名单已满，进入建队。';
  col.append(note);

  const sys = SYSTEM_BY_ID[run.system];
  if (sys) {
    const sysNote = el('div.roster-sys');
    sysNote.innerHTML = `体系 <b>${sys.name}</b>　核心位 <b>${(sys.core || []).map((p) => POS_CN[p]).join(' / ')}</b>`;
    col.append(sysNote);
  }
  return col;
}

function colorOf(p) {
  const map = { PG: '#3f7fd1', SG: '#c0563f', SF: '#c9a03c', PF: '#3f9a72', C: '#8a63c9' };
  return map[p.pos] || '#666';
}

function handColumn(run, host, app) {
  const free = isFree(run);
  const idx = run.draft.idx || 0;
  const slot = slotAt(idx);
  const role = slotRole(run, idx);
  const main = el('main.hand-col');

  const head = el('div.hand-head');
  const t = el('div');
  const slotName = slot.label;
  t.append(el('h2', { html: `第 ${idx + 1} 签 · <b>${slotName}</b> <span class="role-pill ${role}">${ROLE_CN[role]}</span>` }));
  const slotHint = idx < 5
    ? (role === 'core' ? '这一签只出' + slotName + '，牌面按核心档（$20M 起）出。' : '这一签只出' + slotName + '，牌面按绿叶档（$12–20M）出。')
    : '这一签只出' + slotName + '，牌面按板凳档（$4–12M）出。';
  // 池子里这个档位的人不够时，会放宽到更便宜的牌，界面上要说清楚
  const widened = run.draft.widened ? '这个档位可选的人不多，已经放宽到附近价位。' : '';
  const poolNote = run.challenge && run.challenge.id !== 'standard'
    ? `挑战：${run.challenge.desc}`
    : '';
  t.append(el('p', {
    text: free
      ? `名字、球衣号、综合评分都摊开。${slotHint}${widened ? '　' + widened : ''}${poolNote ? '　' + poolNote : ''}`
      : `${slotHint}${widened ? '　' + widened : ''}签满 ${ROSTER_SIZE} 人统一揭晓。${poolNote ? '　' + poolNote : ''}`,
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
  run.draft.hand.forEach((card, i) => {
    const p = POOL.find((x) => x.id === card.pid);
    if (!p) return;
    const node = blindCard({
      price: card.price,
      pos: p.pos,
      num: free ? p.num : null,
      name: free ? p.cn : undefined,
      team: colorOf(p),
      scout: free ? `综合 <b>${Math.round(overallOf(p.r) * 10) / 10}</b>` : card.scout.html,
      clue: free ? '' : card.clue,
      clueSource: free ? '' : card.clueSource,
      clueTrust: free ? '' : card.clueTrust,
      clueVerified: free ? false : card.clueVerified,
      size: 'lg',
    });
    node.dataset.idx = String(i);
    if (i === selected) node.classList.add('is-selected');
    node.addEventListener('click', () => {
      selected = i;
      hand.querySelectorAll('.bcard').forEach((c) => c.classList.toggle('is-selected', Number(c.dataset.idx) === i));
      paintPickBar(host, app);
    });
    hand.append(node);
  });
  if (!run.draft.hand.length) hand.append(el('p.hand-empty', { text: '这个位置没有可签的球员了。' }));
  main.append(hand);

  const foot = el('div.hand-foot');
  foot.append(el('p.hint', {
    html: free
      ? `自选模式没有球探区间，身价是唯一的约束。签满 ${ROSTER_SIZE} 人直接进入建队，不用等揭晓。`
      : `身价不等于实力，球探区间也只是区间。签满 ${ROSTER_SIZE} 人后统一揭晓，那时才知道谁被高估了。`,
  }));
  const rr = el('button.btn.btn-outline', { html: `换一批 <span class="sub">剩 ${run.draft.rerolls}</span>` });
  rr.disabled = run.draft.rerolls <= 0;
  rr.onclick = () => {
    if (reroll(run, POOL)) {
      selected = -1;
      saveState(run);
      paint(host, app);
    }
  };
  foot.append(rr);
  main.append(foot);
  return main;
}

function paintPickBar(host, app) {
  const run = app.state;
  const free = isFree(run);
  const idx = run.draft.idx || 0;
  const slot = slotAt(idx);
  const role = slotRole(run, idx);
  const bar = host.querySelector('.pickbar');
  bar.innerHTML = '';
  bar.classList.add('is-shown');

  if (selected < 0) {
    bar.append(el('div.pickbar-hint', {
      html: free
        ? `点一张牌 → 这里会告诉你签下他要付出什么 <span>这一签只出${slot.label}</span>`
        : `点一张暗牌 → 这里会告诉你签下他要付出什么 <span>这一签只出${slot.label} · ${ROLE_CN[role]}档</span>`,
    }));
    return;
  }

  const card = run.draft.hand[selected];
  const p = POOL.find((x) => x.id === card.pid);
  const trustClass = card.clueTrust === '低' ? 'is-low' : card.clueTrust === '中' ? 'is-mid' : 'is-high';
  const info = el('div.pickbar-info');
  info.innerHTML = free
    ? `<span class="pos-pill">${slot.label}</span>
       <b>$${money(card.price)}M</b>
       <span class="dim">${p.cn} · 综合 ${Math.round(overallOf(p.r) * 10) / 10}</span>
       <span class="dim">巅峰 ${p.peak} · ${p.era_cn}</span>`
    : `<span class="pos-pill">${slot.label}</span>
       <b>$${money(card.price)}M</b>
       <span class="dim">球探报告：${card.scout.html}</span>
       <span class="dim">线索：${card.clue} <em class="clue-src ${trustClass}">${card.clueSource}</em>${card.clueVerified ? ' <em class="clue-src is-ok">已核实</em>' : ''}</span>`;
  bar.append(info);

  const slotsLeft = ROSTER_SIZE - run.roster.length;
  const after = run.cap - card.price;
  const needLeft = (slotsLeft - 1) * MIN_PRICE;
  const bad = after < needLeft;
  if (bad) {
    bar.append(el('div.pickbar-warn', { text: `签下之后只剩 $${money(after)}M，填不满剩下 ${slotsLeft - 1} 个名额` }));
  }

  if (!free && card.clueSource && !card.clueVerified && (run.draft.rerolls || 0) > 0) {
    const verify = el('button.btn.btn-outline', { html: `核实线索<span class="sub">消耗 1 次换牌</span>` });
    verify.onclick = () => {
      run.draft.rerolls--;
      card.clueVerified = true;
      if (card.clueFake) {
        card.clue = card.clueTruth;
        card.clueFake = false;
        toast('核实了：之前那条是烟雾弹', 'bad');
      } else {
        toast('核实了：线索属实', 'good');
      }
      saveState(run);
      paint(host, app);
    };
    bar.append(verify);
  }

  const btn = el('button.btn.btn-primary.btn-xl', { html: `签下这张<span class="sub">$${money(card.price)}M</span>` });
  btn.disabled = bad;
  btn.onclick = () => {
    const res = pickCard(run, POOL, selected);
    if (!res.ok) { toast(res.msg, 'bad'); return; }
    saveState(run);
    toast(free ? `${res.slot.label}：签下 ${res.player.cn}` : `${res.slot.label} 已签下 · ${ROLE_CN[role]}档`, 'good');
    selected = -1;
    if (run.phase === 'lineup') {
      app.go('lineup');
    } else {
      paint(host, app);
    }
  };
  bar.append(btn);
}
