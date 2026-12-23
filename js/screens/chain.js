// 链上陈列柜：挑战链四关的非数值奖励——链环、称号、球队皮肤、篮球皮肤、特刊与纪事、挑战码、铁链四连。
// 所有按钮只改收藏与外观；不碰比赛、经营、榜单或签名。
import { listSaveSlots } from '../state.js';
import { inExperimentSpace } from '../save-space.js';
import { el, toast, modal } from '../ui/dom.js';
import { reportTabs } from '../ui/chrome.js';
import { playerFace } from '../ui/photo.js';
import { isUnlocked, CHALLENGE_BY_ID } from '../data/challenges.js';
import { loadNick } from '../ui/player.js';
import { applyTeamTheme, applyGoldTheme } from '../ui/theme.js';
import { applyChainLook } from '../ui/chain-look.js';
import { openChampionPaper, openCertificate } from '../ui/chain-paper.js';
import { loreFor } from '../data/chain-lore.js';
import {
  CHAIN_ORDER, CHAIN_REWARDS, CHAIN_TITLES, CHAIN_SKINS, CHAIN_BALLS,
  TITLE_LIST, SKIN_LIST, BALL_LIST,
  reconcileChainSaves, chainSummary, setActiveTitle, setActiveSkin, setActiveBall,
  clearActiveSkin, codeForStage, parseChainCode, abandonGauntlet,
  localDay,
} from '../data/chain-rewards.js';

function fmtDate(value) {
  return localDay(value);
}

function teamNameOf(team) {
  return `${team?.city || ''}${team?.name || ''}` || '未命名球队';
}

function ringSvg(r, on) {
  const metal = on ? r.ringColor : '#61748d';
  return `<svg class="cr-ring-svg" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="52" r="39" fill="#0a1220" stroke="${metal}" stroke-width="9"/>
    <circle cx="50" cy="50" r="41" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="2"/>
    <circle cx="50" cy="50" r="35" fill="none" stroke="${metal}" stroke-dasharray="2 4" stroke-width="4"/>
    <path d="M50 15 81 32 81 68 50 85 19 68 19 32Z" fill="${metal}" fill-opacity=".2" stroke="${metal}"/>
    <text x="50" y="61" text-anchor="middle" font-size="32" font-weight="900" fill="${on ? '#fff2cd' : '#b5c5da'}">${r.numeral}</text>
  </svg>`;
}

function ballSwatch(ball) {
  const dot = el('i.cr-ball-dot');
  dot.style.setProperty('--b', ball.colors.base);
  dot.style.setProperty('--s', ball.colors.seam);
  dot.style.setProperty('--o', ball.colors.outline);
  return dot;
}

function unlockHintTitle(t) {
  if (t.from) return `通关「${CHAIN_REWARDS[t.from].stageName}」解锁`;
  if (t.id === 'master') return '四关全通解锁';
  if (t.id === 'iron') return '铁链四连达成解锁';
  if (t.id === 'echo') return '用挑战码攻克 2 个不同关卡解锁';
  return '未解锁';
}

function unlockHintSkin(s) {
  if (s.stage === 'full') return '四关全通解锁';
  return `通关「${CHAIN_REWARDS[s.stage]?.stageName || s.stage}」解锁`;
}

function unlockHintBall(b) {
  if (b.id === 'classic') return '默认';
  if (b.stage === 'full') return '四关全通解锁';
  return `通关「${CHAIN_REWARDS[b.stage]?.stageName || b.stage}」解锁`;
}

function stageUnlocked(chain, id) {
  return isUnlocked(CHALLENGE_BY_ID[id]) || !!chain.stages[id]
    || !!chain.stages[CHAIN_ORDER[CHAIN_ORDER.indexOf(id) - 1]];
}

function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => toast('挑战码已复制：' + text, 'good')).catch(() => toast('复制失败，挑战码：' + text, 'bad'));
      return;
    }
  } catch (e) { /* 落到提示 */ }
  toast('挑战码：' + text, 'good');
}

function openLore(id, snapshot) {
  const lore = loreFor(id);
  if (!lore) return;
  const body = el('div.cr-lore');
  body.append(el('p.cr-lore-kicker', { text: lore.kicker || '链上纪事' }));
  body.append(el('h2.cr-lore-title', { text: lore.title || '' }));
  for (const p of lore.body || []) body.append(el('p.cr-lore-p', { text: p }));
  if (snapshot) {
    const mine = el('div.cr-lore-mine');
    mine.append(el('b', { text: '你的那一道解法' }));
    mine.append(el('span', { text: `${snapshot.manager || '匿名经理'} 的 ${teamNameOf(snapshot.team)} · ${snapshot.record?.w ?? 0} 胜 ${snapshot.record?.l ?? 0} 负` }));
    if (snapshot.roster?.length) mine.append(el('em', { text: snapshot.roster.map((p) => p.cn).join(' / ') }));
    body.append(mine);
  }
  modal({ title: `链上纪事 · ${lore.title || ''}`, body, actions: [{ label: '关闭' }], wide: true });
}

function openCompilation(chain) {
  const body = el('div.cr-compile');
  body.append(el('p.cr-compile-lead', { text: '四关全通后，四期冠军特刊可以合成一本合订本。点开任意一期，可以保存成图片。' }));
  const list = el('div.cr-compile-list');
  for (const id of CHAIN_ORDER) {
    const r = CHAIN_REWARDS[id];
    const st = chain.stages[id];
    const row = el('button.cr-compile-row' + (st ? '' : '.is-locked'), { type: 'button', disabled: !st });
    row.style.setProperty('--ring', r.ringColor);
    row.append(el('span.cr-compile-no', { text: `第 0${r.index + 1} 期` }),
      el('b', { text: r.stageName }),
      el('span', { text: st ? `${st.manager || '匿名经理'} 的 ${teamNameOf(st.team)} · ${fmtDate(st.clearedAt)}` : '未通关' }),
      el('em', { text: st ? '查看特刊 →' : '未解锁' }));
    if (st) row.onclick = () => openChampionPaper(id, st);
    list.append(row);
  }
  body.append(list);
  const full = loreFor('full');
  if (full) {
    const ep = el('button.btn.btn-outline.btn-sm', { text: '读终章 · ' + (full.title || '四环合印'), type: 'button' });
    ep.onclick = () => openLore('full', null);
    body.append(ep);
  }
  modal({ title: '链上特刊合订本', body, actions: [{ label: '关闭' }], wide: true });
}

export function render(host, app, { from = 'title', origin, stage, tab } = {}) {
  if (inExperimentSpace()) { app.go('title'); return; }
  const {chain, pending} = reconcileChainSaves(listSaveSlots().map(s => s.run));
  const sum = chainSummary(chain);
  const manager = loadNick() || '匿名经理';
  host.innerHTML = '';

  let current = CHAIN_ORDER.includes(stage) ? stage : CHAIN_ORDER.find(id => chain.stages[id]) || CHAIN_ORDER[0];
  const redraw = () => {
    const scroll = window.scrollY;
    // 换称号/皮肤/篮球后本页立刻生效；配色跟主题走
    try {
      if (app.state?.team) applyTeamTheme(app.state); else applyGoldTheme();
      applyChainLook(true);
    } catch (e) { /* 主题失败不影响重绘 */ }
    render(host, app, { from, origin, stage: current, tab });
    window.scrollTo(0, scroll);
  };

  const wrap = el('div.chain-room');
  if (pending) wrap.append(el('p.ch-note', { role:'status', text:'链上收藏暂未恢复。请保留结算存档，检查浏览器存储后再打开陈列柜。' }));
  wrap.dataset.chainCount = String(sum.count);
  wrap.dataset.chainTitle = sum.title?.id || '';
  wrap.dataset.chainSkin = sum.skin?.id || '';
  wrap.dataset.chainBall = sum.ball?.id || 'classic';

  /* ---------- 头部 ---------- */
  const head = el('div.cr-head');
  const top = el('div.cr-top');
  top.append(el('span.report-label', { text: '挑战链 · ' + sum.count + ' / ' + sum.total + ' 枚链环' }));
  top.append(el('button.btn.btn-ghost.btn-sm', { text: '← 返回', type: 'button', onclick: () => app.go(from, origin) }));
  head.append(top);
  head.append(el('h1.cr-title', { text: '链上陈列柜' }));
  const who = el('div.cr-who');
  who.append(el('span.cr-who-label', { text: '经理' }), el('b.cr-who-name', { text: manager }));
  if (sum.title) who.append(el('em.cr-active-title', { text: sum.title.name }));
  head.append(who);
  wrap.append(head);

  /* ---------- 四环进度 ---------- */
  const strip = el('div.cr-strip');
  const stageList = el('div.cr-stage-list');
  const selectRing = id => {
    current = id;
    for (const cell of strip.children) cell.setAttribute('aria-pressed', String(cell.dataset.stage === id));
    for (const card of stageList.children) card.hidden = card.dataset.stage !== id;
  };
  for (const id of CHAIN_ORDER) {
    const r = CHAIN_REWARDS[id];
    const st = chain.stages[id];
    const cell = el('button.cr-ring' + (st ? '.is-on' : '.is-off'), { 'data-stage': id });
    cell.style.setProperty('--ring', r.ringColor);
    cell.append(el('span.cr-ring-art', { html: ringSvg(r, !!st) }));
    cell.append(el('b.cr-ring-name', { text: r.ringName }));
    cell.append(el('span.cr-ring-state', { text: st ? '已收集' : stageUnlocked(chain, id) ? '可挑战' : '未解锁' }));
    cell.onclick = () => selectRing(id);
    strip.append(cell);
  }

  /* ---------- 链环印 / 全通 ---------- */
  const master = el('section.cr-sec.cr-master' + (sum.complete ? '.is-on' : '.is-off'));
  const mh = el('div.cr-sec-head');
  mh.append(el('h3', { text: '链环印' }), el('em', { text: sum.complete ? '四环合印 · 链上宗师' : '四关全通解锁' }));
  master.append(mh);
  if (sum.complete) {
    const seal = el('div.cr-seal');
    seal.append(el('div.cr-seal-rings'));
    for (const id of CHAIN_ORDER) {
      const r = CHAIN_REWARDS[id];
      const mini = el('i.cr-mini-ring', { text: r.ringWord });
      mini.style.setProperty('--ring', r.ringColor);
      seal.firstChild.append(mini);
    }
    seal.append(el('div.cr-seal-copy'));
    seal.lastChild.append(
      el('b', { text: '链环印' }),
      el('span', { text: `四枚链环合而为一：${CHAIN_ORDER.map((id) => CHAIN_REWARDS[id].short).join(' · ')}` }),
    );
    master.append(seal);
    const acts = el('div.cr-actions');
    const btnPaper = el('button.btn.btn-primary.btn-sm', { text: '冠军特刊合订本', type: 'button' });
    btnPaper.onclick = () => openCompilation(chain);
    const btnCert = el('button.btn.btn-outline.btn-sm', { text: '链上宗师证书', type: 'button' });
    btnCert.onclick = () => openCertificate(chain);
    const btnLore = el('button.btn.btn-outline.btn-sm', { text: '读终章 · 四环合印', type: 'button' });
    btnLore.onclick = () => openLore('full', null);
    acts.append(btnPaper, btnCert, btnLore);
    master.append(acts);
  } else {
    master.append(el('p.cr-master-hint', { text: '集齐四环可领取宗师证书、特刊合订本和链环金套装。' }));
  }

  /* ---------- 称号 ---------- */
  const secTitle = el('section.cr-sec');
  const th = el('div.cr-sec-head');
  th.append(el('h3', { text: '称号' }), el('em', { text: '再点一次可卸下' }));
  secTitle.append(th);
  const titleList = el('div.cr-titles');
  for (const t of TITLE_LIST) {
    const on = sum.title?.id === t.id;
    const unlocked = sum.titles.some((x) => x.id === t.id);
    const b = el('button.cr-title-chip' + (on ? '.is-on' : unlocked ? '.is-open' : '.is-locked'), {
      type: 'button', 'data-title': t.id, title: t.desc, 'aria-pressed': String(on), disabled: !unlocked,
    });
    b.append(el('b', { text: t.name }), el('span', { text: on ? '佩戴中' : unlocked ? '可佩戴' : unlockHintTitle(t) }));
    if (unlocked) b.onclick = () => { if (on) { setActiveTitle(chain, null); redraw(); } else { setActiveTitle(chain, t.id); redraw(); } };
    titleList.append(b);
  }
  secTitle.append(titleList);
  /* ---------- 外观：球队皮肤 + 篮球皮肤 ---------- */
  const secLook = el('section.cr-sec');
  const lh = el('div.cr-sec-head');
  lh.append(el('h3', { text: '外观' }), el('em', { text: '只改变画面，不影响比赛数值' }));
  secLook.append(lh);
  secLook.append(el('p.cr-note', { text: '球队皮肤同步改变球衣、界面和主场配色。在建队页改色会卸下皮肤。' }));
  const skinWrap = el('div.cr-look-group');
  skinWrap.append(el('h4', { text: '球队皮肤' }));
  const skinRow = el('div.cr-skins');
  for (const s of SKIN_LIST) {
    const on = sum.skin?.id === s.id;
    const unlocked = sum.skins.some((x) => x.id === s.id);
    const b = el('button.cr-skin' + (on ? '.is-on' : unlocked ? '.is-open' : '.is-locked'), {
      type: 'button', 'data-skin': s.id, title: s.desc, 'aria-pressed': String(on), disabled: !unlocked,
    });
    const sw = el('span.cr-skin-swatch');
    sw.append(el('i', { style: { background: s.palette.primary } }), el('i', { style: { background: s.palette.secondary } }));
    b.append(sw, el('b', { text: s.name }), el('span', { text: on ? '使用中' : unlocked ? '可换上' : unlockHintSkin(s) }));
    if (unlocked) b.onclick = () => { if (on) { setActiveSkin(chain, null); redraw(); } else { setActiveSkin(chain, s.id); redraw(); } };
    skinRow.append(b);
  }
  skinWrap.append(skinRow);
  if (sum.skin) {
    const reset = el('button.btn.btn-ghost.btn-sm', { text: '恢复本队配色', type: 'button' });
    reset.onclick = () => { clearActiveSkin(chain); redraw(); };
    skinWrap.append(reset);
  }
  secLook.append(skinWrap);

  const ballWrap = el('div.cr-look-group');
  ballWrap.append(el('h4', { text: '篮球皮肤' }));
  const ballRow = el('div.cr-balls');
  for (const ball of BALL_LIST) {
    const on = sum.ball?.id === ball.id;
    const unlocked = sum.balls.some((x) => x.id === ball.id);
    const b = el('button.cr-ball' + (on ? '.is-on' : unlocked ? '.is-open' : '.is-locked'), {
      type: 'button', 'data-ball': ball.id, title: ball.desc, 'aria-pressed': String(on), disabled: !unlocked,
    });
    b.append(ballSwatch(ball), el('b', { text: ball.name }), el('span', { text: on ? '使用中' : unlocked ? '可换上' : unlockHintBall(ball) }));
    if (unlocked) b.onclick = () => { if (!on) { setActiveBall(chain, ball.id); redraw(); } };
    ballRow.append(b);
  }
  ballWrap.append(ballRow);
  secLook.append(ballWrap);

  /* ---------- 链环展品 ---------- */
  const secStages = el('section.cr-exhibit');
  secStages.append(strip);
  for (const id of CHAIN_ORDER) {
    const r = CHAIN_REWARDS[id];
    const st = chain.stages[id];
    const card = el('article.cr-stage' + (st ? '.is-on' : '.is-off'), { 'data-stage': id });
    card.style.setProperty('--ring', r.ringColor);
    const body = el('div.cr-stage-body');
    const bh = el('div.cr-stage-head');
    bh.append(el('b', { text: r.stageName }), el('em', { text: st ? (st.recovered ? '存档留存阵容' : '首通阵容') : r.ringName }));
    body.append(bh);
    if (st) {
      body.append(el('p.cr-stage-meta', {
        text: `${st.manager || '匿名经理'} 的 ${teamNameOf(st.team)} · ${fmtDate(st.clearedAt) || '—'} · 常规赛 ${st.record.w}-${st.record.l}${(st.clearCount || 1) > 1 ? ` · 第 ${st.clearCount} 次通关` : ''}`,
      }));
      body.append(el('p.cr-stage-cond', { text: `条件：${st.condition || r.rule}` }));
      const roster = el('div.cr-stage-roster');
      for (const p of st.roster || []) {
        roster.append(el('span.cr-player', { title: `${p.pos || ''} · 综合 ${p.ovr ?? '—'}` }, [
          playerFace(p, { cls: 'cr-face', num: false }),
          el('i', { text: (p.pos || '') + (p.num != null ? '  #' + p.num : '') }),
          el('b', { text: p.cn }),
          p.ovr != null ? el('em', { text: String(p.ovr) }) : null,
        ].filter(Boolean)));
      }
      if (roster.childElementCount) body.append(roster);
      const quote = el('p.cr-stage-quote', { text: `“${st.quote || r.quote}”` });
      body.append(quote);
      const acts = el('div.cr-actions');
      const bPaper = el('button.btn.btn-primary.btn-sm', { text: '冠军特刊', type: 'button', 'data-paper': id });
      bPaper.onclick = () => openChampionPaper(id, st);
      const bLore = el('button.btn.btn-outline.btn-sm', { text: '链上纪事', type: 'button', 'data-lore': id });
      bLore.onclick = () => openLore(id, st);
      acts.append(bPaper, bLore);
      const code = codeForStage(chain, id);
      if (code) {
        const bCode = el('button.btn.btn-ghost.btn-sm', { text: `复制挑战码 ${code}`, type: 'button', 'data-copy-code': code });
        bCode.onclick = () => copyText(code);
        acts.append(bCode);
      }
      body.append(acts);
    } else {
      const unlocked = stageUnlocked(chain, id);
      body.append(el('p.cr-stage-cond', { text: `条件：${r.rule}` }));
      const rewards = el('div.cr-drops');
      for (const [label, name] of [['称号', CHAIN_TITLES[r.title].name], ['球队皮肤', CHAIN_SKINS[r.skin].name], ['篮球', CHAIN_BALLS[r.ball].name]]) {
        rewards.append(el('div', {}, [el('small', { text: label }), el('b', { text: name })]));
      }
      body.append(rewards);
      body.append(el('p.cr-note', { text: unlocked ? '夺冠后收录阵容，解锁本关特刊和纪事。' : '通关「' + CHAIN_REWARDS[CHAIN_ORDER[r.index - 1]].short + '」后解锁。' }));
      const bGo = el('button.btn.btn-primary.btn-sm', { text: '挑战本关', type: 'button' });
      bGo.onclick = () => app.startChainStage(id);
      if (unlocked) body.append(bGo);
    }
    card.append(body);
    stageList.append(card);
  }
  secStages.append(stageList);
  selectRing(current);

  /* ---------- 铁链四连 ---------- */
  const secG = el('section.cr-sec.cr-gauntlet');
  const gh = el('div.cr-sec-head');
  gh.append(el('h3', { text: '铁链四连' }), el('em', { text: '四关全通后解锁 · 四关连打' }));
  secG.append(gh);
  secG.append(el('p.cr-note', { text: '每关重新盲选，连续夺冠四次可获「铁链不坏」称号。中途失利须从首关重来。' }));
  const g = sum.gauntlet;
  if (!sum.complete) {
    secG.append(el('p.cr-locked-line', { text: '还差 ' + (sum.total - sum.count) + ' 枚链环' }));
  } else {
    const dots = el('div.cr-gdots');
    for (const id of CHAIN_ORDER) {
      const r = CHAIN_REWARDS[id];
      const d = el('span.cr-gdot' + ((g.cleared || []).includes(id) ? '.is-on' : ''));
      d.style.setProperty('--ring', r.ringColor);
      d.textContent = r.ringWord;
      dots.append(d);
    }
    secG.append(dots);
    const line = el('p.cr-gauntlet-status');
    if (g.active) {
      const nextId = CHAIN_ORDER[g.next];
      line.textContent = `铁链进行中：已过 ${(g.cleared || []).length} / 4 关，下一关「${CHAIN_REWARDS[nextId]?.stageName || ''}」。`;
    } else if (g.broken) {
      line.textContent = `铁链断了：上次倒在「${CHAIN_REWARDS[g.brokenAt]?.stageName || '未知关卡'}」。重新接上，再打一轮。`;
    } else if (g.wins > 0) {
      line.textContent = `铁链已成 ${g.wins} 次${g.completedAt ? `（最近一次 ${fmtDate(g.completedAt)}）` : ''}。`;
    } else {
      line.textContent = '铁链还没接上：四关连打，从链一开始。';
    }
    secG.append(line);
    const gActs = el('div.cr-actions');
    const bStart = el('button.btn.btn-primary.btn-sm', { text: g.active ? '继续铁链' : g.wins > 0 ? '再打一轮铁链' : '开打铁链四连', type: 'button', 'data-act': 'gauntlet' });
    bStart.onclick = () => app.startChainGauntlet();
    gActs.append(bStart);
    if (g.active) {
      const bDrop = el('button.btn.btn-ghost.btn-sm', { text: '放弃这一轮', type: 'button' });
      bDrop.onclick = () => modal({
        title: '放弃本轮铁链？', body: '本轮进度会清零，已获得的收藏保留。',
        actions: [{ label: '继续保留' }, { label: '放弃本轮', onClick: () => { abandonGauntlet(chain); redraw(); } }],
      });
      gActs.append(bDrop);
    }
    secG.append(gActs);
  }

  /* ---------- 挑战码 / 挑战回响 ---------- */
  const secCode = el('section.cr-sec');
  const ch = el('div.cr-sec-head');
  ch.append(el('h3', { text: '挑战码 · 挑战回响' }), el('em', { text: '同一关、同一个选秀种子，发给朋友同题比拼' }));
  secCode.append(ch);
  secCode.append(el('p.cr-note', { text: '攻克两个不同的挑战码可解锁「回响猎手」。' }));
  const codeBox = el('div.cr-code-entry');
  const codeInput = el('input', { id: 'crCodeInput', 'aria-label': '挑战码', type: 'text', maxlength: 16, placeholder: '例如 RR1-8K3M2A', autocomplete: 'off', spellcheck: 'false' });
  const codeGo = el('button.btn.btn-primary.btn-sm', { text: '按码开打', type: 'button' });
  codeGo.onclick = () => {
    const parsed = parseChainCode(codeInput.value);
    if (!parsed) { toast('挑战码格式不对（例：RR1-8K3M2A）', 'bad'); codeInput.focus(); return; }
    if (!stageUnlocked(chain, parsed.stageId)) {
      toast(`先通关「${CHAIN_REWARDS[parsed.stageId].stageName}」的前一关，才能打这个码`, 'bad');
      return;
    }
    app.startChainStage(parsed.stageId, { code: parsed.code });
  };
  codeInput.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); codeGo.click(); } };
  codeBox.append(codeInput, codeGo);
  secCode.append(codeBox);

  const codeList = el('div.cr-code-list');
  for (const id of CHAIN_ORDER) {
    const code = codeForStage(chain, id);
    if (!code) continue;
    const r = CHAIN_REWARDS[id];
    const row = el('div.cr-code-row');
    row.append(el('span.cr-code-stage', { text: r.stageName }), el('code.cr-code', { text: code }),
      el('span.cr-code-meta', { text: `${chain.stages[id].manager || '匿名经理'} 的 ${teamNameOf(chain.stages[id].team)}` }));
    const b = el('button.btn.btn-ghost.btn-sm', { text: '复制', type: 'button' });
    b.onclick = () => copyText(code);
    row.append(b);
    codeList.append(row);
  }
  if (codeList.childElementCount) secCode.append(codeList);

  const echoHead = el('div.cr-sub-head');
  echoHead.append(el('h4', { text: '挑战回响' }), el('span', { text: sum.echoWins ? `已攻克 ${sum.echoWins} 个不同挑战码` : '还没有攻克记录' }));
  secCode.append(echoHead);
  const echoes = el('div.cr-echo-list');
  if (!sum.echoes.length) echoes.append(el('p.cr-empty', { text: '还没有人用挑战码打出结果。通关后用码开一局，结果会记在这里。' }));
  for (const e of sum.echoes) {
    const r = CHAIN_REWARDS[e.stage];
    const row = el('div.cr-echo' + (e.won ? '.is-won' : '.is-lost'));
    row.append(
      el('span.cr-echo-state', { text: e.won ? '已攻克' : '未攻克' }),
      el('code.cr-code', { text: e.code }),
      el('span.cr-echo-meta', { text: `${r?.stageName || e.stage || ''} · ${e.manager || '匿名经理'} 的 ${teamNameOf(e.team)} · ${e.record?.w ?? 0}-${e.record?.l ?? 0} · ${fmtDate(e.at)}${(e.attempts || 1) > 1 ? ` · 第 ${e.attempts} 次` : ''}` }),
    );
    echoes.append(row);
  }
  secCode.append(echoes);
  const pages = {
    链环: () => [secStages, master],
    称号外观: () => [secTitle, secLook],
    挑战码: () => [secCode],
    铁链四连: () => [secG],
  };
  wrap.append(...reportTabs('陈列柜栏目', pages, tab, name => { tab = name; }));

  /* ---------- 尾部 ---------- */
  const foot = el('div.cr-foot');
  const bGo = el('button.btn.btn-primary', { text: '选择关卡', type: 'button', 'data-act': 'mode-challenge' });
  const bCodex = el('button.btn.btn-outline', { text: '球员图鉴', type: 'button', onclick: () => app.go('codex', { from: 'chain', origin: { from, origin, stage: current, tab } }) });
  foot.append(bCodex, bGo);
  wrap.append(foot);

  host.append(wrap);
}
