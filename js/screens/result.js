import {rankFormat,rankTag} from '../ui/rank-format.js';
import {mayMigrate,enterOfficialSummer,requestOfficialRoster} from '../sim/official-activation.js';
import {markedOfficial} from '../sim/official-mode.js';
import {preserveRosterOriginal} from '../state.js';
import { sealSeasonControl } from '../ui/dynasty-duel.js';
import { inOfflineSpace } from '../save-space.js';
import { seasonDigest } from '../ui/season15-desk.js';
// 结算：夺冠或者出局，都收尾一次。
import { isRescueScenario, isExpandedSeason, allowsOnlineForFormat } from '../sim/season-format.js';
import { el, toast, modal } from '../ui/dom.js';
import { playerFace } from '../ui/photo.js';
import { homeUniform } from '../data/uniforms.js';
import { confirmNewRun } from '../ui/cover.js';
import { goalPanel, trainingModal } from '../ui/season-goals.js';
import { settlePledgeSeason } from '../sim/dynasty-pledges.js';
import { pledgePanel } from '../ui/dynasty-pledges.js';
import { goalProgress } from '../sim/season-goals.js';
import { teamProfile, overallOf, posLabel } from '../sim/ratings.js';
import { pendingSaveFailure, listSaveSlots, saveState, reserveSaveSlot, pushRecord, newRun, CAP } from '../state.js';
import { runOffseason } from '../dynasty.js';
import { buildShareCard, shareCard } from '../ui/share-card.js';
import { checkAchievements, loadUnlocked, ACHIEVEMENTS } from '../data/achievements.js';
import {
  markCleared, loadCleared, canContinueDynasty, singleSeasonRun, singleBadge,
  applyChallenge, CHALLENGE_BY_ID,
} from '../data/challenges.js';
import { markBadge } from '../data/badges.js';
import { submitDaily } from '../ui/online.js';
import { loadNick } from '../ui/player.js';
import { editionShort } from '../data/player-editions.js';
import { recordDaily } from '../ui/daily.js';
import { advanceSocialSeason, marketSummary, capLimit, fmtFans, postSeasonWrap } from '../sim/social.js';
import { seasonNews } from '../sim/news.js';
import {
  recordChainResult, loadChain, CHAIN_REWARDS,
} from '../data/chain-rewards.js';
import { openChampionPaper } from '../ui/chain-paper.js';
import { collectKits, SPECIAL_KITS } from '../data/kit-collection.js';
import { openEditor } from '../ui/kit-editor.js';
import { PLAN_BY_ID } from '../data/scouting.js';
import { planImpactText } from '../sim/settle-game.js';
import { OFF_TACTICS, DEF_TACTICS } from '../sim/engine.js';
import { tacticLedgerLines } from '../sim/tactic-ledger.js';

const ROUND_CN = ['首轮', '半决赛', '总决赛'];

/** 找出我们最后一个打完的系列赛（用于出局文案） */
function lastSeries(run) {
  const b = run.bracket;
  if (!b) return null;
  const round = b.rounds[b.round];
  if (!round) return null;
  const s = round.series.find((x) => x.a === 'me' || x.b === 'me');
  if (!s) return null;
  const myW = s.a === 'me' ? s.w.a : s.w.b;
  const oppW = s.a === 'me' ? s.w.b : s.w.a;
  return { series: s, myW, oppW, roundIndex: b.round, oppId: s.a === 'me' ? s.b : s.a };
}

/** 挑战链结果块：链环/称号/皮肤/篮球/挑战码/铁链。只展示收藏与外观，没有数值奖励。 */
function chainResultBlock(ev, app) {
  const r = CHAIN_REWARDS[ev.stageId];
  const good = ev.firstClear || ev.reClear || ev.fullClear || ev.echo?.won || ev.gauntlet?.done;
  const box = el('div.res-chain' + (good ? '' : '.is-miss'));
  const head = el('div.res-chain-h');
  let title;
  if (ev.stored === false) {
    head.append(el('em', { text:r.stageName }), el('b', { text:'链上收藏尚未保存' }));
    box.append(head, el('p', { text:'暂时写不进陈列柜。请保留这份结算存档，释放空间后重试。' }),
      el('button.btn.btn-primary.btn-sm', { type:'button', text:'重试保存挑战奖励', onclick:() => app.go('result') }));
    return box;
  }
  if (ev.confirmed) title = '本局链环已入柜';
  else if (ev.fullClear) title = '四环合印 · 链上宗师';
  else if (ev.gauntlet?.done) title = '铁链四连 · 铁链不坏';
  else if (ev.firstClear) title = `链环${r.numeral}「${r.ringName}」入柜`;
  else if (ev.reClear) title = `链环${r.numeral}「${r.ringName}」再次入柜`;
  else if (ev.echo) title = ev.echo.won ? '挑战码已攻克' : '挑战码未攻克';
  else title = '这一关没通';
  box.style.setProperty('--ring', r.ringColor);
  head.append(el('em', { text: r.stageName }), el('b', { text: title }));
  box.append(head);

  const lines = [];
  if (ev.confirmed) lines.push('陈列柜中已有本局凭据，通关次数不重复累加。');
  if (ev.firstClear) lines.push('首通阵容已收录，冠军特刊和纪事已解锁。');
  if (ev.reClear) lines.push('通关次数已更新，保留首通阵容。');
  if (ev.echo) lines.push(ev.echo.won ? `挑战码 ${ev.echo.code}：已攻克${ev.echo.firstWin ? '（首次）' : ''}，记入挑战回响。` : `挑战码 ${ev.echo.code}：这次没攻克，结果已记入挑战回响，可以再试。`);
  if (ev.gauntlet) {
    if (ev.gauntlet.broken) lines.push(`铁链断了：倒在「${CHAIN_REWARDS[ev.gauntlet.stageId]?.stageName || ''}」。可以到陈列柜重新接上。`);
    else if (ev.gauntlet.done) lines.push('铁链四连通关：称号「铁链不坏」已解锁。');
    else lines.push(`铁链已过 ${ev.gauntlet.index + 1} / 4 关：下一关「${CHAIN_REWARDS[ev.gauntlet.nextStage]?.stageName || ''}」。`);
  }
  if (!lines.length) lines.push('本关需要夺冠。已收集的链环、称号和特刊会保留。');
  box.append(el('p', { text: lines.join(' ') }));

  const chips = el('div.res-chain-rewards');
  const kindLabel = { title: '称号', skin: '皮肤', ball: '篮球' };
  for (const nr of ev.newRewards || []) chips.append(el('span', { text: `${kindLabel[nr.kind] || '奖励'}「${nr.name}」` }));
  if (ev.fullClear) chips.append(el('span', { text: '链环印' }), el('span', { text: '冠军特刊合订本' }), el('span', { text: '链上宗师证书' }));
  if (chips.childElementCount) box.append(chips);

  const acts = el('div.res-chain-acts');
  const bRoom = el('button.btn.btn-primary.btn-sm', { text: '打开链上陈列柜', type: 'button' });
  bRoom.onclick = () => app.go('chain', { stage: ev.stageId, from: 'result' });
  acts.append(bRoom);
  const snap = loadChain().stages[ev.stageId];
  if (snap && good) {
    const bPaper = el('button.btn.btn-outline.btn-sm', { text: '看冠军特刊', type: 'button' });
    bPaper.onclick = () => openChampionPaper(ev.stageId, snap);
    acts.append(bPaper);
  }
  if (ev.gauntlet && !ev.gauntlet.done) {
    const bNext = el('button.btn.btn-outline.btn-sm', { text: ev.gauntlet.broken ? '重新接链' : '打下一关铁链', type: 'button' });
    bNext.onclick = () => app.startChainGauntlet();
    acts.append(bNext);
  }
  box.append(acts);
  return box;
}

export function render(host, app) {
  const run = app.state;
  if (!run) { app.go('title'); return; }
  const champion = !!run.champion;
  const profile = teamProfile(run);
  const socialGain = advanceSocialSeason(run);
  const social = marketSummary(run);

  // 条件链：拿冠军就算通关，记在本机（解锁下一关）
  if (allowsOnlineForFormat(run) && champion && run.challenge && run.challenge.id && run.challenge.id !== 'standard') {
    const before = loadCleared().has(run.challenge.id);
    markCleared(run.challenge.id);
    if (!before) {
      if (!CHAIN_REWARDS[run.challenge.id]) toast(`挑战通关：${run.challenge.name}`, 'good');
      run.challengeCleared = run.challengeCleared || [];
      if (!run.challengeCleared.includes(run.challenge.id)) run.challengeCleared.push(run.challenge.id);
      saveState(run);
    }
  }

  // 挑战链奖励：链环入柜、解锁称号/皮肤/篮球、挑战码回响、铁链推进（只写收藏，不改数值）
  // 从陈列柜或数据馆返回时重用本局结果，不能重复记通关。
  const chainEvents = recordChainResult(run, champion);
  if (chainEvents?.stored !== false && chainEvents && run.chainEvents !== chainEvents) {
    run.chainEvents = chainEvents;
    saveState(run);
  }

  host.innerHTML = '';
  const wrap = el('div.result' + (champion ? '.is-champ' : ''));
  const best = run.roster.slice().sort((a, b) => overallOf(b.r) - overallOf(a.r))[0];
  const series = lastSeries(run);
  const missed = !champion && run.season.seed > 8;
  const round = ROUND_CN[series?.roundIndex ?? 0];
  const title = champion ? '总冠军' : missed ? '无缘季后赛' : round === '总决赛' ? '总决赛惜败' : '止步' + round;
  const result = missed ? '常规赛第 ' + run.season.seed + ' 名'
    : series && (series.myW || series.oppW) ? round + '  ' + series.myW + ' – ' + series.oppW
    : champion ? '赢得总冠军' : '季后赛出局';
  const hero = el('header.result-hero');
  hero.append(el('span.report-label', { text: '第 ' + (run.seasonNo || 1) + ' 季 · ' + run.team.city + run.team.name }),
    el('h1', { text: title }), el('p.series-score', { text: result }));
  if (best) {
    const star = el('div.result-star');
    star.append(el('strong', { text: '#' + best.num }), playerFace(best, { cls: 'star-face', num: false, lazy: false, uniform:homeUniform(run) }),
      el('b', { text: best.cn }), el('small', { text: '队内最高 · 综合 ' + Math.round(overallOf(best.r)) }));
    hero.append(star);
  }
  wrap.append(hero);

  // 单赛季玩法（挑战 / 娱乐局）：夺冠才算通关并点亮徽章；没夺冠就是没通关
  const badge = champion && allowsOnlineForFormat(run) ? singleBadge(run) : null;
  const single = singleSeasonRun(run);
  const newBadge = badge ? markBadge(badge.id) : false;
  if (single) {
    const line = el('p.res-badge' + (badge ? '' : '.is-miss'));
    line.textContent = badge
      ? `单赛季通关 · 点亮徽章「${badge.name}」${newBadge ? '（新徽章）' : ''}`
      : '单赛季玩法没有通关：拿到总冠军才算成功。';
    if (!chainEvents) wrap.append(line);
    if (newBadge && !chainEvents) toast(`点亮徽章：${badge.name}`, 'good');
  }

  // 数据摘要
  const stats = el('div.res-stats');
  const items = [
    ['常规赛', `${run.season.record.w} - ${run.season.record.l}`],
    ['纸面实力', Math.round(profile.overall)],
    ['体系', profile.system.name],
    ['默契', `${profile.chem >= 0 ? '+' : ''}${profile.chem.toFixed(1)}`],
  ];
  for (const [k, v] of items) {
    const cell = el('div.res-cell');
    cell.append(el('span', { text: k }));
    cell.append(el('b', { text: String(v) }));
    stats.append(cell);
  }
  wrap.append(stats);
  const deskSummary = seasonDigest(run);
  if (deskSummary) wrap.append(deskSummary);
  const fans = el('p.report-fans', { text: social.tier.name + ' · ' + fmtFans(social.followers) });
  if (!socialGain.skipped && socialGain.gain) {
    fans.append(el('b', { text: (socialGain.gain > 0 ? '+' : '−') + fmtFans(Math.abs(socialGain.gain)) }));
  }
  wrap.append(fans);
  const kits = collectKits([run]);
  const cabinet = el('button.kr-result', { type: 'button' });
  const names = kits.fresh.map(k => k.name).join('、');
  cabinet.append(el('b', { text: names && kits.stored ? '新球衣入柜 · ' + names : '特别版球衣 · ' + kits.have.size + '/' + SPECIAL_KITS.length }),
    el('span', { text:'查看收藏 ›' }));
  cabinet.onclick = () => openEditor(run, null, true);
  wrap.append(cabinet);
  if (chainEvents) {
    const rewards = chainResultBlock(chainEvents, app);
    if (newBadge) rewards.querySelector('p').append(' 点亮徽章「' + badge.name + '」。');
    wrap.append(rewards);
  }
  const next = el('div.result-next');
  wrap.append(next);
  if (run.social && run.social.wrapSeason !== (run.seasonNo || 1)) {
    const wrapHint = el('p.res-social-hint', {
      text: '赛季总结还没发：不占发帖次数，一季一次，涨粉是普通发帖里最高的。',
    });
    wrapHint.append(el('button.btn.btn-outline.btn-sm', {
      text: '发赛季总结',
      onclick: () => {
        const res = postSeasonWrap(run);
        if (!res.ok) { toast(res.msg, 'bad'); return; }
        saveState(run);
        toast(res.msg, 'good');
        render(host, app);
      },
    }));
    wrap.append(wrapHint);
  }
  const rescue = isRescueScenario(run);
  const fixedChallenge = !!(rescue || run.period || (run.challenge?.id && run.challenge.id !== 'standard'));
  const modeWord = run.mode === 'free' ? '自选' : run.period?.type === 'daily' ? '每日' : run.period?.type === 'weekly' ? '每周' : '盲选';
  const details = el('details.report-info');
  details.append(el('summary', { text: '本局信息' }), el('p.res-seed', {
    text: `种子 #${run.seed} · ${modeWord}模式 · ${isExpandedSeason(run) && !rescue ? '历史实验档仅可继续或归档，不再新开' : fixedChallenge ? '重开请从标题重新进入同一挑战' : '重开一局会换新种子'}`,
  }));
  if (run.lastOppPlan && PLAN_BY_ID[run.lastOppPlan]) {
    wrap.append(el('p.res-seed', { text: `对手本场隐藏计划：${PLAN_BY_ID[run.lastOppPlan].name}` }));
  }
  if (run.lastOurPlan && run.lastPlanImpact) {
    const active = PLAN_BY_ID[run.lastOurPlan];
    wrap.append(el('p.res-seed.res-plan-impact', {
      text: `我方本场部署：${active ? active.name : run.lastOurPlan} · ${planImpactText(run.lastPlanImpact)}`,
    }));
  }
  const ledgerLines = tacticLedgerLines(run.lastTacticLedger, { off: OFF_TACTICS, def: DEF_TACTICS }, { limit: 3 });
  if (ledgerLines.length) {
    const sec = el('details.report-info');
    sec.append(el('summary', { text: '本场攻防账' }));
    for (const line of ledgerLines) sec.append(el('p.res-ledger-line', { text: line }));
    wrap.append(sec);
  }
  const newsItems = seasonNews(run).filter(n => n.tag !== '战绩' && n.tag !== '赛季' && n.tag !== '冠军');
  if (newsItems.length) {
    const sec = el('section.res-news');
    sec.append(el('h3', { text: '赛季新闻' }));
    const list = el('div.res-news-list');
    for (const n of newsItems) {
      const item = el('article.res-news-item');
      item.append(el('span', { text: n.tag }), el('p', { text: n.text }));
      list.append(item);
    }
    sec.append(list);
    wrap.append(sec);
  }
  const goal = goalPanel(run, () => render(host, app));
  if (goal) wrap.append(goal);
  if (run.phase === 'result' && settlePledgeSeason(run)) saveState(run);
  const pledge = pledgePanel(run, null, { paper: true });
  if (pledge) wrap.append(pledge);

  // 阵容回顾
  const rosterSec = el('section.res-roster');
  rosterSec.append(el('h3', { text: '这一届的八个人' }));
  const row = el('div.res-cards');
  for (const p of run.roster) {
    const c = el('div.res-card');
    c.append(playerFace(p, { cls: 'result-face', num: false, uniform:homeUniform(run) }));
    c.append(el('span', { text: posLabel(p) + '  #' + p.num }));
    c.append(el('b', { text: p.cn }));
    if (editionShort(p)) c.append(el('span.edition-tag', { text: editionShort(p) }));
    c.append(el('em', { text: `$${p.price}M` }));
    row.append(c);
  }
  rosterSec.append(row);
  wrap.append(rosterSec);
  const seal = sealSeasonControl(run, () => render(host, app));
  if (seal) wrap.append(seal);

  // 成就
  const fresh = checkAchievements(run);
  const all = isExpandedSeason(run) ? run.achievements || [] : loadUnlocked();
  const achSec = el('section.res-ach');
  if (fresh.length) {
    achSec.append(el('p.ach-fresh', { text: `本次新解锁 ${fresh.length} 个：${fresh.map((a) => a.name).join('、')}` }));
  }
  const achRow = el('div.ach-row');
  for (const a of ACHIEVEMENTS) {
    const on = all.includes(a.id);
    const cell = el('div.ach' + (on ? '.is-on' : ''));
    cell.append(el('i', { text: a.icon }));
    cell.append(el('b', { text: a.name }));
    cell.append(el('span', { text: a.desc }));
    achRow.append(cell);
  }
  achSec.append(achRow);
  const wall = el('details.report-info');
  wall.open = fresh.length > 0;
  wall.append(el('summary', { text: '成就  ' + all.length + ' / ' + ACHIEVEMENTS.length + (fresh.length ? ' · 新解锁 ' + fresh.length + ' 个' : '') }), achSec);
  wrap.append(wall, details);

  // 行动
  const actions = el('div.res-actions');
  // 王朝主线：打完这一季进休赛期，名单和年龄带过去。单赛季玩法 / 每日 1 季 / 每周 5 季到点就结束
  if (canContinueDynasty(run)) {
    const official=markedOfficial(run);
    const offseasonBtn = el('button.btn.btn-primary.btn-xl', { text: official && run.seasonNo===15?'结算第 15 季，结束王朝':'进入休赛期' });
    const commitOfficial=migrate=>{
      if(app.state!==run||run.phase!=='result')return;
      const res=enterOfficialSummer(run,{migrate,backup:preserveRosterOriginal});
      if(!res.ok){toast(res.reason+(migrate?'；也可以按旧制进入休赛期。':''),'bad');return;}
      if(!saveState(res.run,{activate:false,notify:false})){toast('休赛期未写入，请回标题载入最新存档或释放空间。','bad');return;}
      app.state=res.run;app.go(res.run.phase==='legacy'?'legacy':'offseason');
    };
    const proceed = () => {
      if (!archive(run, champion)) return;
      if(official){commitOfficial(false);return;}
      if(!runOffseason(run)){toast('休赛期未能结算','bad');return;}
      saveState(run);
      app.go('offseason');
    };
    offseasonBtn.onclick = () => {
      const progress = goalProgress(run.season);
      if (!progress?.earned || progress.reward) { proceed(); return; }
      modal({
        title: '本季还有一次特训',
        body: '进入休赛期后，这次特训就失效了。',
        actions: [
          { label: '放弃并进入休赛期', onClick: proceed },
          { label: '先去特训', kind: 'btn-primary', keepOpen: true, onClick: () => trainingModal(run, () => render(host, app)) },
        ],
      });
    };
    next.append(offseasonBtn);
    if(mayMigrate(run)){
      const adopt=el('button.btn.btn-outline',{text:'备份旧档，改用正式阵容'});
      adopt.onclick=()=>modal({title:'从下季启用正式阵容？',body:'本季比赛、战报和原有合同保留。只在这个休赛期开始前建账；原档可在「我的存档」恢复。未领的本季特训会结束。',trapFocus:true,
        actions:[{label:'暂不迁移'},{label:'备份并启用',kind:'btn-primary',onClick:()=>commitOfficial(true)}]});
      next.append(adopt);
    }
  } else {
    actions.append(el('p.res-endnote', {
      text: single
        ? '这一局到这里结束（单赛季，不计入王朝排行榜）。'
        : `${run.period?.type === 'daily' ? '每日挑战' : '每周冲刺'}打完了，成绩按种子榜计。`,
    }));
  }

  const again = el('button.btn.btn-outline', { text: rescue ? '回首页重开救火挑战' : isExpandedSeason(run) ? '返回历史实验档案' : '重开一局' });
  again.onclick = () => {
    if (isExpandedSeason(run) && !rescue) {
      if (!archive(run, champion)) return;
      app.state = null;
      app.go('title');
      return;
    }
    // 每日 / 每周 / 挑战赛的种子是固定的，回标题重新入口，别用随机种子顶掉
    if (fixedChallenge) {
      if (!archive(run, champion)) return;
      app.state = null;
      app.go('title');
      return;
    }
    confirmNewRun((o = {}) => {
      if (!archive(run, champion)) return false;
      const next = newRun({ mode: run.mode || 'blind', seasonFormat: 'unified15' });
      applyChallenge(next, CHALLENGE_BY_ID.standard);
      if(next.mode==='blind'&&next.seasonFormat==='unified15'&&!requestOfficialRoster(next))return false;
      next.phase = 'team';
      if (!reserveSaveSlot(next, { replaceSlot: o.replaceSlot })) { toast('6 个存档位都满了，请先选一档覆盖', 'bad'); return false; }
      if (!saveState(next)) { toast('无法保存新局，请检查浏览器存储', 'bad'); return false; }
      app.state = next;
      app.go('team');
      return true;
    });
  };
  const share = el('button.btn.btn-outline', { text: '复制战绩' });
  share.onclick = async () => {
    const w = run.season.record.w;
    const l = run.season.record.l;
    const modeWord = run.mode === 'free' ? '自选' : '盲选';
    const line = champion
      ? `我在《冠军之路》用 $${run.baseCap || CAP}M ${modeWord}了一支扩张队，${w} 胜 ${l} 负，最后拿了总冠军。`
      : `我在《冠军之路》用 $${run.baseCap || CAP}M ${modeWord}了一支扩张队，常规赛 ${w} 胜 ${l} 负${run.season.seed <= 8 ? `，季后赛走到第 ${(run.bracket?.round ?? 0) + 1} 轮` : '，没进季后赛'}。`;
    const text = `${line}\n八个人全靠${modeWord}，来组你的一支：https://ring-road-13k.pages.dev/`;
    try {
      await navigator.clipboard.writeText(text);
      toast('战绩已复制，去发给朋友', 'good');
    } catch (e) {
      toast('复制失败，手动选一下吧', 'bad');
    }
  };
  const img = el('button.btn.btn-outline', { text: '保存战绩图' });
  img.onclick = async () => {
    img.disabled = true;
    try {
      const canvas = await buildShareCard(run, champion);
      await shareCard(canvas, `${run.team.abbr || 'ring'}-road-to-the-ring.png`);
      toast('战绩图已生成', 'good');
    } catch (e) {
      toast('生成失败，换台设备再试', 'bad');
    }
    img.disabled = false;
  };

  const statsBtn = el('button.btn.btn-outline', { text: '查看数据' });
  statsBtn.onclick = () => { if (archive(run, champion)) app.go('stats'); };
  const socialBtn = el('button.btn.btn-outline', { text: '球队社媒' });
  socialBtn.onclick = () => { if (archive(run, champion)) app.go('social'); };
  const almanacBtn = el('button.btn.btn-outline', { text: '王朝年鉴' });
  almanacBtn.onclick = () => { if (archive(run, champion)) app.go('almanac'); };
  const home = el('button.btn.btn-outline', { text: '回标题' });
  home.onclick = () => { if (!archive(run, champion)) return; app.state = null; app.go('title'); };
  next.prepend(img);
  actions.append(statsBtn, socialBtn, almanacBtn, share, again, home);
  wrap.append(actions);
  host.append(wrap);
  archive(run, champion);
  maybeSubmitPeriod(run, champion, app);
}

// 上传中只记在当前页面。刷新或退出后可以重试，只有成功才写入存档。
const posting = new WeakSet();

/** 每日（第 1 季）/ 每周（第 5 季）种子榜自动提交 */
export function maybeSubmitPeriod(run, champion, app = null) {
  if (inOfflineSpace() || !allowsOnlineForFormat(run)) return;
  const p = run.period;
  if (!p || !p.key) return;
  if (run.periodPosted?.[p.type] === true || posting.has(run)) return;
  const seasonNo = run.seasonNo || 1;
  if (p.type === 'daily' && seasonNo !== 1) return;
  if (p.type === 'weekly' && seasonNo < 5) return;

  const rec = run.season.record || { w: 0, l: 0 };
  const weekly = p.type === 'weekly';
  const format=rankFormat(run);if(!format)return;
  const games=format==='unified15'?15:10;
  // run.career 是在休赛期才累加的：第 5 季结算时它只含前 4 季，得把当前这季补上
  const wins = weekly ? (run.career?.w || 0) + rec.w : rec.w;
  const losses = weekly ? (run.career?.l || 0) + rec.l : rec.l;
  const titles = weekly ? (run.career?.titles || 0) + (champion ? 1 : 0) : (champion ? 1 : 0);
  const score = weekly
    ? Math.round(wins * 40 + titles * 300 + Math.max(0, Math.floor(games*5/2) - losses) * 4)
    : Math.round(wins * 100 + (champion ? 1000 : 0) + Math.max(0, games - losses) * 10);
  // 先截断姓名和队名，再按发送值签名。
  const base = run.legacyName || `${run.team.city}${run.team.name}`;
  const nick = loadNick();
  const name = (nick ? `${nick}的${base}` : base).slice(0, 24);
  const team = String(run.team.abbr || '').slice(0, 12);
  const seasons = weekly ? 5 : 1;
  if (!weekly) recordDaily(p.key, score, format);

  run.periodPosted = run.periodPosted || {};
  posting.add(run);
  return submitDaily({
    ...rankTag(run),
    period: p.type,
    key: p.key,
    manager: weekly ? undefined : loadNick() || '匿名经理',
    name,
    team,
    score,
    wins,
    losses,
    champion: champion ? 1 : 0,
    seasons,
  }).then((res) => {
    if (!res.ok) {
      toast(`种子榜未提交成功（${res.msg}），成绩留在本地`, 'bad');
      return;
    }
    run.periodPosted[p.type] = true;
    // 回执只能确认原来的存档。切过槽、同种子重开、另一标签推进都不覆盖新局。
    const saved = listSaveSlots().find(e => e.id === run.slotId
      && run.saveInstanceId && e.run.saveInstanceId === run.saveInstanceId)?.run;
    if (!saved) return;
    const live = app ? app.state : run;
    const matchingLive = live?.slotId === saved.slotId
      && live.saveInstanceId === saved.saveInstanceId && live.saveRevision === saved.saveRevision;
    const target = matchingLive ? live : saved;
    target.periodPosted = { ...target.periodPosted, [p.type]: true };
    // 正在等待救援的当前局不由异步联网回执偷偷解除写盘保护；随后正常保存即可确认。
    if (!matchingLive || !pendingSaveFailure(target)) saveState(target, { activate: false, notify: false });
    const label = p.type === 'daily' ? '今日种子榜' : '本周冲刺榜';
    toast(res.rank ? `${label}第 ${res.rank} 名` : `成绩已提交，未进入${label}前 50 名`, 'good');
  }).finally(() => posting.delete(run));
}

function archive(run, champion) {
  if (!allowsOnlineForFormat(run)) {
    if (run.experimentArchivedSeason === run.seasonNo) return !pendingSaveFailure(run);
    run.experimentArchivedSeason = run.seasonNo;
    return saveState(run, { activate: false });
  }
  if (run.__archived) return !pendingSaveFailure(run);
  const recorded = pushRecord({
    ...rankTag(run),
    archiveKey: run.saveInstanceId ? `${run.saveInstanceId}|season|${run.seasonNo || 1}` : undefined,
    title: `${run.team.city}${run.team.name}`,
    result: champion ? '总冠军' : `常规赛 ${run.season.record.w}-${run.season.record.l}`,
    date: new Date().toLocaleDateString('zh-CN'),
    champion: !!champion,
    spent: Math.round((capLimit(run) - run.cap) * 10) / 10,
    wins: run.season.record.w,
    losses: run.season.record.l,
    seed: run.season.seed || null,
    mode: run.mode,
    system: run.system,
    challenge: run.challenge && run.challenge.id !== 'standard' ? run.challenge.name : null,
    season: run.seasonNo || 1,
  });
  if (!recorded) {
    toast('战绩归档失败，当前存档未覆盖。请释放浏览器存储空间后重试。', 'bad');
    return false;
  }
  run.__archived = true;
  // 归档旧局不抢回当前槽。
  return saveState(run, { activate: false });
}
