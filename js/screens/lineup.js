import {enterOfficialSeason} from '../sim/official-activation.js';
// 阵容与构筑：揭晓八个人、排首发、选体系、花训练点。
import { el, toast, modal, closeModal } from '../ui/dom.js';
import { lighten, darken } from '../ui/cards.js';
import { createPlayerStage } from '../ui/court-pixel.js';
import { kitButton } from '../ui/kit-editor.js';
import { homeUniform } from '../data/uniforms.js';
import { kitThumbnail } from '../ui/kit-preview.js';
import { faceIndex } from '../data/virtual-face.js';
import { playerFace } from '../ui/photo.js';
import { appBar, money, statBar, sectionTitle } from '../ui/chrome.js';
import { POS_ORDER, POS_CN, teamProfile, fitFactor, posLabel, positionsOf, isShooter } from '../sim/ratings.js';
import { autoLineup, saveState, buildSchedule } from '../state.js';
import { seedContracts } from '../dynasty.js';
import { Sfx } from '../ui/audio.js';
import { personalityOf, personalityPair } from '../data/personalities.js';
import { salaryWillingness } from '../sim/social.js';
import { attackRoleOf } from '../sim/roles.js';
import { editionShort, archiveProse } from '../data/player-editions.js';
import { rookieTrainingPanel } from '../ui/rookie-development.js';
import { coreRotationPanel } from '../ui/core-rotation.js';
import { signedReceipts } from '../sim/signing-receipts.js';
import { signingBook } from '../ui/signing-receipts.js';

let pickSlot = null;

export function render(host, app, { signingFeedback } = {}) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  if (run.phase === 'draft') { app.go('draft'); return; }
  if (!run.lineup.starters.length) autoLineup(run);
  pickSlot = null;

  host.innerHTML = '';
  if (!run.revealDone && run.mode !== 'free') reveal(host, app, signingFeedback);
  else { paint(host, app); if (signingFeedback) toast(signingFeedback, 'good'); }
}

function paint(host, app) {
  const run = app.state;
  host.innerHTML = '';
  host.append(appBar(run, {
    step: '阵容与构筑',
    right: [{ label: '看点提示', onClick: tips }],
    onExit: () => { saveState(run); app.go('title'); },
  }));

  const profile = teamProfile(run);
  const wrap = el('div.lineup');
  wrap.append(mainColumn(run, profile, host, app));
  wrap.append(sidePanel(run, profile));
  host.append(wrap);
  host.append(bottomBar(run, profile, host, app));
}

function mainColumn(run, profile, host, app) {
  const col = el('div.lu-main');
  const uniform = homeUniform(run);

  // 首发
  const s1 = el('section.lu-sec');
  const startersTitle = sectionTitle('首发五人', '点位置格换人。每人能打两个位置，放到双位置之外会打折。');
  startersTitle.append(kitButton(run, () => paint(host,app)));
  s1.append(startersTitle);
  const starters = el('div.starters');
  POS_ORDER.forEach((slot, i) => {
    const pid = run.lineup.starters[i];
    const p = run.roster.find((x) => x.id === pid);
    starters.append(slotCard(run, slot, p, i, host, app, uniform));
  });
  s1.append(starters);

  // 轮换定位反馈：谁错位了、错位会让哪些维度打折，一眼说清
  const fitRows = POS_ORDER.map((slot, i) => {
    const p = run.roster.find((x) => x.id === run.lineup.starters[i]);
    return { slot, p, fit: p ? fitFactor(p, slot) : 1 };
  }).filter((r) => r.p);
  const off = fitRows.filter((r) => r.fit < 1);
  const fitBox = el('div.lu-fit');
  if (!off.length) {
    fitBox.append(el('i', { text: '✓' }));
    fitBox.append(el('b', { text: '五个位置都有人能打' }));
    fitBox.append(el('span', { text: '都在主位置或第二位置上，进攻防守都不打折。' }));
  } else {
    fitBox.classList.add('is-warn');
    fitBox.append(el('i', { text: '!' }));
    fitBox.append(el('b', { text: `${off.length} 个位置不在双位置范围` }));
    const detail = el('span');
    detail.append(el('em', { text: '错位会明显压低全部能力，跨位置越多扣得越狠（' }));
    for (const r of off) {
      detail.append(el('b', { text: `${r.slot}←${r.p.cn}(${posLabel(r.p)}) ${Math.round(r.fit * 100)}% ` }));
    }
    detail.append(el('em', { text: '）。点位置格可以换人。' }));
    fitBox.append(detail);
  }
  s1.append(fitBox);

  const benchIds = run.lineup.bench;
  const bench = el('div.bench-strip');
  bench.append(el('span.bl', { text: '板凳' }));
  for (const id of benchIds) {
    const p = run.roster.find((x) => x.id === id);
    if (!p) continue;
    const chip = el('button.bench-chip' + (p.locked ? '.is-locked' : '') + (p.injury ? '.is-injured' : ''));
    chip.style.setProperty('--team', posColor(p.pos));
    chip.append(playerFace(p, { cls: 'chip-face', num: false, uniform }));
    chip.append(el('span', { text: posLabel(p) }));
    chip.append(el('b', { text: p.cn }));
    if (editionShort(p)) chip.append(el('i.edition-tag', { text: editionShort(p) }));
    chip.append(el('em', { text: p.injury ? `伤停 ${p.injury} 场` : `$${money(p.price)}M` }));
    chip.onclick = () => playerDetail(p, run);
    bench.append(chip);
  }
  if (!benchIds.length) bench.append(el('span.bl', { text: '暂无替补' }));

  // 交易锁定：锁上的人不会被挂到任何交易报价里
  const lockBar = el('div.lu-locks');
  lockBar.append(el('span.lk-label', { text: '交易锁定' }));
  for (const p of run.roster || []) {
    const b = el('button.lk-chip' + (p.locked ? '.is-on' : ''));
    b.append(el('i', { text: p.locked ? '🔒' : '🔓' }));
    b.append(el('b', { text: p.cn }));
    if (editionShort(p)) b.append(el('em.edition-tag', { text: editionShort(p) }));
    b.title = p.locked ? '已锁定：交易里不会出现他' : '点一下锁住，防止被交易走';
    b.onclick = () => {
      p.locked = !p.locked;
      saveState(run);
      paint(host, app);
      toast(p.locked ? `${p.cn} 已锁定，不会被交易` : `${p.cn} 已解锁`, '');
    };
    lockBar.append(b);
  }
  s1.append(lockBar);
  s1.append(bench);
  s1.append(coreRotationPanel({ starters: profile.starters, bench: profile.bench, plan: run.coreRotation,
    change: plan => { if (plan) run.coreRotation = plan; else delete run.coreRotation; saveState(run); } }));
  col.append(s1);

  // 体系（选秀前就定了，这里只展示）
  const s2 = el('section.lu-sec');
  s2.append(sectionTitle('主打体系', '选秀前定的，已经锁定。门槛未满按达成比例生效（最低 50%）。'));
  const sys = profile.system;
  const card = el('div.sys-card.is-on.is-locked');
  const top = el('div.sys-top');
  top.append(el('b', { text: sys.name }));
  top.append(el('span.tag', { text: sys.tag }));
  card.append(top);
  card.append(el('p.sys-desc', { text: sys.desc }));
  const eff = el('div.sys-effect');
  for (const [k, v] of Object.entries(sys.effect || {})) {
    if (!v) continue;
    const label = { off: '进攻', def: '防守', play: '组织', reb: '篮板', phys: '体能', clutch: '关键', pace: '节奏', chem: '默契' }[k] || k;
    eff.append(el('span' + (v > 0 ? '.up' : '.down'), { text: `${v > 0 ? '+' : ''}${v} ${label}` }));
  }
  card.append(eff);
  const req = el('div.sys-req' + (profile.gate.ok ? '.ok' : '.bad'));
  const gatePct = Math.round((profile.gate.factor ?? 1) * 100);
  req.innerHTML = sys.req
  ? `${profile.gate.ok ? '✓' : '✕'} ${sys.req.label}${profile.gate.ok ? '（已达标，全额生效）' : `（现在 ${profile.gate.note}，按 ${gatePct}% 生效）`}`
  : '✓ 无条件（全额生效）';
  card.append(req);
  if (sys.id === 'pace-space') {
    const names = run.roster.filter(isShooter).map((p) => p.cn);
    card.append(el('p.sys-desc', { text: names.length ? '计入五外：' + names.join('、') : '计入五外：暂无射手' }));
  }
  s2.append(card);
  col.append(s2);

  // 训练
  const s3 = el('section.lu-sec.lu-training', { 'aria-label': '训练营' });
  const used = Object.values(run.training).reduce((a, b) => a + b, 0);
  const left = Math.max(0, 6 - used);
  s3.append(sectionTitle('训练营', `还剩 ${left} 点。进攻/防守每点约 +1.1 分，体能影响节奏与末节。`));
  const train = el('div.train');
  const rows = [
    { k: 'off', label: '进攻', hint: '得分与出手选择' },
    { k: 'def', label: '防守', hint: '对位与协防' },
    { k: 'phys', label: '体能', hint: '节奏与第四节' },
    { k: 'chem', label: '默契', hint: '战术执行' },
  ];
  for (const r of rows) {
    const v = run.training[r.k] || 0;
    const row = el('div.train-row');
    const l = el('div.tr-label');
    l.append(el('b', { text: r.label }));
    l.append(el('span', { text: r.hint }));
    row.append(l);
    const dots = el('div.dots');
    for (let i = 0; i < 3; i++) dots.append(el('i' + (i < v ? '.on' : '')));
    row.append(dots);
    const minus = el('button.tbtn', { text: '−', 'aria-label': '减少' + r.label + '训练', 'data-training': r.k + '-minus' });
    minus.disabled = v <= 0;
    const plus = el('button.tbtn', { text: '+', 'aria-label': '增加' + r.label + '训练', 'data-training': r.k + '-plus' });
    plus.disabled = v >= 3 || left <= 0;
    const change = (delta) => {
      const wasFocused = document.activeElement === (delta > 0 ? plus : minus);
      run.training[r.k] = v + delta;
      saveState(run);
      paint(host, app);
      if (wasFocused) {
        const prefer = delta > 0 ? 'plus' : 'minus';
        const target = host.querySelector('[data-training="' + r.k + '-' + prefer + '"]:not(:disabled)')
          || host.querySelector('[data-training^="' + r.k + '-"]:not(:disabled)');
        target?.focus({ preventScroll: true });
      }
    };
    minus.onclick = () => change(-1);
    plus.onclick = () => change(1);
    row.append(minus, plus);
    train.append(row);
  }
  s3.append(train);
  const personal = rookieTrainingPanel(run, saveState);
  if (personal) s3.append(personal);
  col.append(s3);
  return col;
}

function slotCard(run, slot, p, i, host, app, uniform) {
  const card = el('button.slot-card');
  if (!p) {
    card.classList.add('is-empty');
    card.append(el('span.sc-pos', { text: slot }));
    card.append(el('div.sc-empty', { text: '待安排' }));
    card.onclick = () => openPicker(run, slot, i, host, app);
    return card;
  }
  const fit = fitFactor(p, slot);
  card.style.setProperty('--team', posColor(p.pos));
  card.style.setProperty('--team-lt', lighten(posColor(p.pos), 0.4));
  card.style.setProperty('--team-dk', darken(posColor(p.pos), 0.4));
  card.style.setProperty('--team2', lighten(posColor(p.pos), 0.75));
  card.append(el('span.sc-pos', { text: slot }));
  const jw = playerFace(p, { cls: 'sc-face', lazy: false, uniform });
  jw.append(kitThumbnail(uniform,p.num,128));
  card.append(jw);
  card.append(el('b', { text: p.cn }));
  if (editionShort(p)) card.append(el('span.edition-tag', { text: editionShort(p) }));
  const sub = el('span.sc-sub');
  const fitTxt = fit === 1
    ? (p.pos === slot ? '<em class="fit-ok">本位</em>' : '<em class="fit-ok">双能位</em>')
    : fit >= 0.9 ? '<em class="fit-ok">相邻</em>' : `<em class="fit-bad">错位 ${Math.round(fit * 100)}%</em>`;
  sub.innerHTML = p.injury ? `<em class="fit-bad">伤停 ${p.injury} 场</em>` : `${posLabel(p)} · ${fitTxt}`;
  if (p.injury) card.classList.add('is-injured');
  card.append(sub);
  card.onclick = () => openPicker(run, slot, i, host, app);
  return card;
}

function openPicker(run, slot, i, host, app) {
  const box = el('div.picker');
  box.append(el('h3', { html: `谁来打 <b>${slot}</b> · ${POS_CN[slot]}` }));
  const list = el('div.picker-list');
  for (const p of run.roster) {
    const fit = fitFactor(p, slot);
    const row = el('button.picker-row' + (run.lineup.starters[i] === p.id ? '.is-on' : ''));
    row.append(el('span.pr-pos', { text: posLabel(p) }));
    row.append(el('b', { text: p.cn }));
    if (editionShort(p)) row.append(el('span.edition-tag', { text: editionShort(p) }));
    row.append(el('span.pr-num', { text: `火力 ${p.r.off} · 防守 ${p.r.def}` }));
    row.append(el('span.pr-fit' + (fit === 1 ? '.ok' : fit < 0.9 ? '.bad' : ''), { text: `${Math.round(fit * 100)}%` }));
    row.onclick = () => {
      assign(run, p.id, i);
      closeModal();
      saveState(run);
      paint(host, app);
    };
    list.append(row);
  }
  box.append(list);
  const current = run.roster.find(p => p.id === run.lineup.starters[i]);
  const actions = [{ label: '取消' }];
  if (current) actions.unshift({ label: '查看首发档案', onClick: () => playerDetail(current, run) });
  const m = modal({ title: '换人', body: box, actions });
  m.box.querySelector('h3')?.remove();
}

function assign(run, pid, slotIdx) {
  const starters = run.lineup.starters.slice();
  const bench = run.lineup.bench.slice();
  const prevStarter = starters[slotIdx];

  const starterAt = starters.indexOf(pid);
  if (starterAt >= 0) {
    // 首发内部互换
    starters[starterAt] = prevStarter;
    starters[slotIdx] = pid;
  } else {
    const bIdx = bench.indexOf(pid);
    if (bIdx >= 0) bench.splice(bIdx, 1);
    starters[slotIdx] = pid;
    if (prevStarter) bench.push(prevStarter);
  }
  while (starters.length < 5) starters.push(null);
  run.lineup = { starters, bench };
}

function sidePanel(run, profile) {
  const side = el('aside.lu-side');
  const card = el('div.profile-card');
  const head = el('div.pc-head');
  head.append(el('span', { text: '纸面实力' }));
  head.append(el('b.big', { text: Math.round(profile.overall) }));
  card.append(head);

  const bars = el('div.pc-bars');
  const dims = [['off', '进攻'], ['def', '防守'], ['play', '组织'], ['reb', '篮板'], ['phys', '体能'], ['clutch', '关键球']];
  for (const [k, label] of dims) bars.append(statBar(label, profile.ratings[k]));
  card.append(bars);

  const chem = el('div.pc-chem');
  chem.innerHTML = `默契 <b>${profile.chem >= 0 ? '+' : ''}${profile.chem.toFixed(1)}</b>`;
  card.append(chem);
  const notes = el('ul.pc-notes');
  for (const n of profile.chemDetail.notes.slice(0, 5)) {
    notes.append(el('li' + (n.kind === 'bad' ? '.bad' : '.good'), { text: n.text }));
  }
  if (!profile.chemDetail.notes.length) notes.append(el('li', { text: '这五个人暂时没什么化学反应，也没什么矛盾。' }));
  card.append(notes);

  const pace = el('div.pc-pace');
  pace.innerHTML = `节奏 <b>${Math.round(profile.pace)}</b>　体系 <b>${profile.system.name}</b>`;
  card.append(pace);

  if (!profile.gate.ok) {
  const warn = el('div.pc-warn', { text: `体系门槛没达标：${profile.gate.note}，效果按 ${Math.round((profile.gate.factor ?? 1) * 100)}% 生效` });
    card.append(warn);
  }
  side.append(card);
  const receipts = signedReceipts(run);
  if (run.revealDone && run.mode !== 'free') {
    const book = signingBook();
    receipts.forEach(book.add);
    if (!receipts.length) book.empty();
    side.append(book.node);
  }
  return side;
}

function bottomBar(run, profile, host, app) {
  const bar = el('div.lu-bar');
  const info = el('div.lu-bar-info');
  info.innerHTML = `<span>纸面实力</span><b>${Math.round(profile.overall)}</b>
    <span class="dim">体系 ${profile.system.name} · 默契 ${profile.chem >= 0 ? '+' : ''}${profile.chem.toFixed(1)}</span>`;
  bar.append(info);

  // 赛季已经开始时，这里只负责回赛季，绝不再重新生成赛程
  const seasonStarted = (run.season.games || []).length > 0;
  const btn = el('button.btn.btn-primary.btn-xl', {
    html: seasonStarted
      ? '回到常规赛 <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5l9 7-9 7z" fill="currentColor"/></svg>'
      : '出征常规赛 <svg viewBox="0 0 24 24" width="18" height="18"><path d="M8 5l9 7-9 7z" fill="currentColor"/></svg>',
  });
  const startSeason = () => {
    if(!seasonStarted&&run.rosterLedgerEnrollment===1){
      const res=enterOfficialSeason(run);
      if(!res.ok){toast(res.reason,'bad');return;}
      if(!saveState(res.run,{activate:false,notify:false})){toast('新季未写入，请回标题读最新存档或释放空间。','bad');return;}
      app.state=res.run;app.go('season');return;
    }
    run.revealDone = true;
    seedContracts(run);
    if (!seasonStarted) buildSchedule(run);
    run.phase = 'season';
    saveState(run);
    app.go('season');
  };
  btn.onclick = () => {
    const starters = run.lineup.starters.filter(Boolean);
    if (starters.length < 5) { toast('首发还没排满五人', 'bad'); return; }
    // 首次出征时训练点没花完先提醒：不分配球队会弱一些，但不强制，玩家明确跳过就放行
    const leftPoints = seasonStarted ? 0
      : Math.max(0, (run.trainingPoints || 6) - Object.values(run.training || {}).reduce((a, b) => a + b, 0));
    if (leftPoints > 0) {
      modal({
        title: '训练点还没分配完',
        body: `训练营还有 ${leftPoints} 点没分配。进攻、防守、体能、默契每点都能让球队强一点，不分配就开打，球队会弱一些。`,
        actions: [
          { label: '去分配', kind: 'btn-primary', onClick: () => requestAnimationFrame(() => {
            // 弹窗关闭后再定位。实测顶栏会折行，因此按它的实际高度给训练题头留位。
            const training = host.querySelector('.lu-training');
            if (!training || !host.classList.contains('is-active')) return;
            const barHeight = host.querySelector('.appbar')?.getBoundingClientRect().height || 0;
            training.style.scrollMarginTop = (barHeight + 8) + 'px';
            training.scrollIntoView({ block: 'start', behavior: 'instant' });
            training.querySelector('[data-training$="-plus"]:not(:disabled)')?.focus({ preventScroll: true });
          }) },
          { label: '就这样开始', kind: 'btn-outline', onClick: startSeason },
        ],
      });
      return;
    }
    startSeason();
  };
  bar.append(btn);
  return bar;
}

/* ---------- 揭晓 ---------- */
function reveal(host, app, signingFeedback) {
  const run = app.state;
  const uniform = homeUniform(run);
  const ov = el('div.reveal', { 'data-theme': 'paper' });
  const inner = el('div.reveal-inner');
  inner.append(el('p.eyebrow', { html: '<i></i>选秀揭晓' }));
  inner.append(el('h2', { text: '八个名字，一起翻开' }));
  inner.append(el('p.reveal-sub', {
    text: '签满八人，球探报告到此为止。看看这套阵容到底抄到了谁。',
  }));

  if (signingFeedback) inner.append(el('p.reveal-signed', { role:'status', text:signingFeedback }));
  const cards = el('div.reveal-cards');
  const nodes = [];
  const book = signingBook();
  const receipts = new Map(signedReceipts(run).map(r => [r.pid, r]));
  const faces = new Map();
  run.roster.forEach((p, i) => {
    const card = el('div.rc.is-hidden');
    card.style.setProperty('--team', posColor(p.pos));
    card.style.setProperty('--team-lt', lighten(posColor(p.pos), 0.4));
    card.style.setProperty('--team-dk', darken(posColor(p.pos), 0.4));
    card.style.setProperty('--team2', lighten(posColor(p.pos), 0.75));
    card.append(el('div.rc-back', { html: '<b>?</b><span>点击揭晓</span>' }));
    card.setAttribute('aria-label', `揭晓第 ${i + 1} 签`);
    const showFace = () => {
      const face = playerFace(p, { cls:'rc-face', num:false, lazy:false, uniform });
      face.append(kitThumbnail(uniform,p.num,128));
      card.append(face);
      card.append(el('span.rc-slot', { text: `第 ${i + 1} 签` }));
      card.append(el('span.rc-pos', { text: posLabel(p) }));
      card.append(el('b', { text: p.cn }));
      if (editionShort(p)) card.append(el('span.edition-tag', { text: editionShort(p) }));
      const d = p.discount || 0;
      const tag = d > 4.5 ? ['抄底', 'good'] : d < -4.5 ? ['溢价', 'bad'] : ['公道', ''];
      const meta = el('span.rc-meta');
      meta.innerHTML = `$${money(p.price)}M <em class="tag ${tag[1]}">${tag[0]}</em>`;
      card.append(meta);
      card.setAttribute('aria-label', `第 ${i + 1} 签 · ${p.cn}，已揭晓`);
      book.add(receipts.get(p.id));
    };
    faces.set(card, showFace);
    cards.append(card);
    nodes.push(card);
  });
  inner.append(cards);

  const counter = el('p.reveal-count', { text: `已揭晓 0 / ${nodes.length}` });
  inner.insertBefore(counter, cards);

  const total = run.roster.reduce((s, p) => s + p.price, 0);
  const gain = run.roster.reduce((s, p) => s + ((p.salary || 0) - p.price), 0);
  const grade = gain >= 20 ? 'S' : gain >= 10 ? 'A' : gain >= 0 ? 'B' : 'C';
  const best = run.roster.slice().sort((a, b) => (b.discount || 0) - (a.discount || 0))[0];

  const sum = el('div.reveal-summary.is-hidden');
  const verdict = gain < -3
    ? '<span>整体偏溢价，这轮花得有点急。</span>'
    : best && best.discount > 3
      ? `<span>最赚一笔 <b>${best.cn}</b>，真实身价 $${money(best.salary)}M，你花了 $${money(best.price)}M</span>`
      : '<span>标价基本对得起实力，没有明显捡漏。</span>';
  const summaryText = `
    <span class="rs-grade">选秀评级 <b>${grade}</b></span>
    <span>八个人花了 <b>$${money(total)}M</b></span>
    <span>总抄底 <b>${gain >= 0 ? '+' : ''}$${money(gain)}M</b></span>
    ${verdict}
  `;
  inner.append(sum);

  const actions = el('div.reveal-actions');
  const next = el('button.btn.btn-outline', { text: '揭晓下一张' });
  const all = el('button.btn.btn-outline', { text: '一键揭晓' });
  const go = el('button.btn.btn-primary.btn-xl', { text: '看看这支队' });
  actions.append(next, all, go);
  inner.append(actions, book.node);

  ov.append(inner);
  host.append(ov);

  let shown = 0;
  const mark = (n) => {
    if (!n || n.classList.contains('is-shown')) return false;
    faces.get(n)();
    n.classList.add('is-shown');
    shown++;
    counter.textContent = `已揭晓 ${shown} / ${nodes.length}`;
    if (shown === nodes.length) {
      if (!receipts.size) book.empty();
      sum.innerHTML = summaryText;
      sum.classList.remove('is-hidden');
      next.disabled = true;
      all.disabled = true;
      Sfx.horn?.();
    }
    return true;
  };

  nodes.forEach((n) => {
    n.setAttribute('role', 'button');
    n.tabIndex = 0;
    const open = () => { if (mark(n)) Sfx.tick?.(); };
    n.addEventListener('click', open);
    n.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
  });

  next.onclick = () => {
    const n = nodes.find((x) => !x.classList.contains('is-shown'));
    if (n && mark(n)) Sfx.tick?.();
  };
  all.onclick = () => {
    nodes.forEach(mark);
  };
  go.onclick = () => {
    run.revealDone = true;
    saveState(run);
    paint(host, app);
  };
}

function playerDetail(p, run) {
  const box = el('div.pdetail');
  const uniform = homeUniform(run);
  const virtual = faceIndex(p) != null;
  let stage, canvas, shoot;
  const head = el('div.pd-head');
  head.append(playerFace(p, { cls: 'pd-face', num: false, uniform }));
  head.append(el('span.pd-pos', { text: posLabel(p) }));
  const t = el('div');
  t.append(el('b', { text: p.cn }));
  if (editionShort(p)) t.append(el('span.edition-tag.pd-edition-tag', { text: editionShort(p) }));
  t.append(el('span', { text: virtual ? `#${p.num} · ${p.age} 岁 · 效力第 ${(p.teamSeasons || 0) + 1} 季` : `${p.en}${p.peak ? ` · 巅峰 ${p.peak}` : ''}` }));
  head.append(t,kitThumbnail(uniform,p.num));
  box.append(head);
  if (virtual) {
    const preview = el('div.pd-stage');
    preview.style.setProperty('--pd-team', uniform.base);
    canvas = el('canvas.pd-stage-canvas', { 'aria-label': p.cn + ' 场边运球' });
    shoot = el('button.pd-stage-btn', { text: '试投' });
    preview.append(canvas, el('div.pd-stage-foot', {}, [el('b', { text: '比赛形象' }), shoot]));
    box.append(preview);
  }
  const stats = el('div.pd-stats');
  // 新秀 / 自由球员 / 落选秀没有生涯场均数据，给个占位，别让档案页崩
  const line = run.stats?.players?.[p.id];
  const st = virtual && line?.gp ? { ppg: line.pts / line.gp, rpg: line.reb / line.gp, apg: line.ast / line.gp } : p.stats || {};
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(1) : '0.0');
  stats.innerHTML = `<span>${num(st.ppg)} 分</span><span>${num(st.rpg)} 篮板</span><span>${num(st.apg)} 助攻</span>`;
  if (virtual && !line?.gp) stats.textContent = '本季尚未出场';
  box.append(stats);
  const bars = el('div.pd-bars');
  for (const [k, label] of [['off', '得分'], ['def', '防守'], ['play', '组织'], ['reb', '篮板'], ['phys', '身体'], ['clutch', '关键']]) {
    bars.append(statBar(label, p.r[k]));
  }
  box.append(bars);
  const traits = el('div.pd-traits');
  for (const tr of p.traits || []) traits.append(el('span.tag.amber', { text: tr }));
  traits.append(el('span.tag', { text: `${virtual ? (p.teamTitles || 0) : p.rings} 冠` }));
  if (!virtual) traits.append(el('span.tag', { text: `${p.allstars} 次全明星` }));
  box.append(traits);
  const story = archiveProse(p);
  if (story.bio) box.append(el('p.pd-blurb', { text: story.bio }));
  if (story.tagline) box.append(el('p.pd-blurb.pd-era-tagline', { text: story.tagline }));
  if (story.intro) box.append(el('p.pd-blurb.pd-era-intro', { text: story.intro }));
  if (story.highlights.length) {
    const list = el('ul.pd-era-list');
    for (const h of story.highlights) list.append(el('li', { text: h }));
    box.append(list);
  }
  const persona = personalityOf(p);
  const pr = el('div.pd-persona');
  pr.append(el('span.pd-persona-glyph', { text: persona.glyph }));
  pr.append(el('b', { text: persona.name }));
  pr.append(el('span', { text: persona.desc }));
  box.append(pr);
  const role = attackRoleOf(p);
  box.append(el('p.pd-blurb.pd-role', { html: `进攻角色：<b>${role.name}</b>　角色决定球权倾向，位置决定出手偏好` }));
  // 更衣室关系：队里最合拍和最不对付的人各说一个
  const mates = (run?.roster || []).filter((x) => x.id !== p.id)
    .map((x) => ({ x, rel: personalityPair(persona, personalityOf(x)) }))
    .filter((r) => r.rel.v);
  if (mates.length) {
    const best = mates.slice().sort((a, b) => b.rel.v - a.rel.v)[0];
    const worst = mates.slice().sort((a, b) => a.rel.v - b.rel.v)[0];
    const rel = el('div.pd-rel');
    if (best && best.rel.v > 0) rel.append(el('p', { text: `更衣室最合拍：${best.x.cn}——${best.rel.text}` }));
    if (worst && worst.rel.v < 0) rel.append(el('p', { text: `有点不对付：${worst.x.cn}——${worst.rel.text}` }));
    if (rel.childNodes.length) box.append(rel);
  }
  box.append(el('p.pd-money', { html: `身价 <b>$${money(p.salary)}M</b>　占帽 <b>$${money(p.price)}M</b>` }));
  if (p.salaryCut?.used) {
    box.append(el('p.pd-blurb', {
      text: p.salaryCut.failed
        ? '这份合同已经谈崩过，本季不能再谈降薪。'
        : `已降薪 ${Math.round((p.salaryCut.pct || 0) * 100)}%${p.salaryCut.voluntary ? '（主动降薪）' : ''}，原占帽 $${money(p.salaryCut.oldPrice || p.price)}M。`,
    }));
  } else if (run?.phase === 'offseason' && Number(p.contract) >= 1 && Number(p.price) > 0) {
    const w = salaryWillingness(run, p);
    box.append(el('p.pd-blurb', { text: `降薪意愿：${w.label}（大概可接受 ${Math.round(w.acceptPct * 100)}% 以内）` }));
  }
  modal({ title: '球员档案', body: box, actions: [{ label: '关闭', kind: 'btn-primary' }], onClose: () => stage?.destroy() });
  if (canvas) {
    stage = createPlayerStage(canvas, p, { uniform });
    canvas.onclick = shoot.onclick = stage.shoot;
  }
}

function tips() {
  modal({
    title: '建队要点',
    body: `<p style="margin-bottom:8px"><b style="color:#e9e7e1">位置契合</b>　把球员放在陌生位置，能力打 8-10% 折扣。首发的五个位置尽量各就各位。</p>
           <p style="margin-bottom:8px"><b style="color:#e9e7e1">默契</b>　同队效力过、同时代、位置不重叠会加分；两个持球大核放一起会抢球权。</p>
           <p><b style="color:#e9e7e1">体系门槛</b>　比如「跑轰七秒」要求全队平均体能 76，达不到就只吃一半加成。</p>`,
    actions: [{ label: '明白了', kind: 'btn-primary' }],
  });
}

function posColor(pos) {
  return { PG: '#3f7fd1', SG: '#c0563f', SF: '#c9a03c', PF: '#3f9a72', C: '#8a63c9' }[pos] || '#666';
}
